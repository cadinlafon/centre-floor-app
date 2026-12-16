import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { testMedia } from '../lib/testMedia';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { callLive } from '@shared/lib/live';
import { Broadcaster } from '../lib/broadcaster';
import { bumpCounter, logActivity, writeHealth } from '../lib/actions';
import { BroadcastContext } from './contexts';

// Owns the camera for the whole control center, so moving between pages never cuts the
// broadcast. It also persists what the broadcaster measures (health + analytics samples).

export function BroadcastProvider({ profile, session, children }) {
  const [broadcaster] = useState(() => new Broadcaster({
    ...(import.meta.env.VITE_TEST_MEDIA === '1' ? { media: testMedia } : {}),
    getToken: async (camera) => {
      const data = await callLive('broadcast-token', { camera });
      if (!data.configured) throw new Error('Live streaming isn’t connected yet — add the LiveKit secrets on the Cloudflare Worker.');
      return data;
    },
    onEvent: ({ type, message, level }, { session: s, profile: p } = {}) => {
      if (type.startsWith('count:')) { if (s) bumpCounter(s.id, type.slice(6)).catch(() => {}); return; }
      if (['audio-failure', 'video-freeze', 'disconnected', 'recovered', 'recovery-failed', 'reconnected'].includes(type)) {
        logActivity(type, message, { level, sessionId: s?.id || null, actorName: p?.name });
      }
    },
    onSample: (sample, state, { session: s } = {}) => {
      if (!s) return;
      // Viewer count comes from the status poll in the layout; keep the last known value on the sample.
      addDoc(collection(db, 'liveSessions', s.id, 'stats'), { ...sample, viewers: window.__liveViewers ?? 0, createdAt: serverTimestamp() }).catch(() => {});
      writeHealth(s.id, { level: state.health.level, score: state.health.score, reasons: state.health.reasons, fps: state.fps, bitrateKbps: state.bitrateKbps, quality: state.quality }).catch(() => {});
    },
  }));

  // The broadcaster outlives renders; it learns which class and admin it's working for here.
  useEffect(() => { broadcaster.setContext({ session, profile }); }, [broadcaster, session, profile]);

  const state = useSyncExternalStore(broadcaster.subscribe, broadcaster.getSnapshot);

  // The screen stays awake while broadcasting.
  const wake = useRef(null);
  useEffect(() => {
    const on = ['live', 'reconnecting'].includes(state.phase);
    const acquire = async () => { try { wake.current = await navigator.wakeLock?.request('screen'); } catch { /* best effort */ } };
    const reacquire = () => { if (document.visibilityState === 'visible' && on) acquire(); };
    if (on) { acquire(); document.addEventListener('visibilitychange', reacquire); }
    return () => { document.removeEventListener('visibilitychange', reacquire); wake.current?.release?.().catch(() => {}); wake.current = null; };
  }, [state.phase]);

  // Warn before closing the tab mid-broadcast.
  useEffect(() => {
    const warn = (e) => { if (['live', 'reconnecting'].includes(broadcaster.getSnapshot().phase)) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [broadcaster]);

  useEffect(() => () => { broadcaster.stop(); }, [broadcaster]);

  const startCamera = useCallback((camera = 1) => broadcaster.start({ camera }), [broadcaster]);
  const stopCamera = useCallback(() => broadcaster.stop(), [broadcaster]);

  const value = useMemo(() => ({ broadcaster, state, startCamera, stopCamera }), [broadcaster, state, startCamera, stopCamera]);
  return <BroadcastContext.Provider value={value}>{children}</BroadcastContext.Provider>;
}
