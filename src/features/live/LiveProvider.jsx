import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callLive } from '../../lib/live';
import { ViewerEngine } from './viewerEngine';
import { LiveContext } from './liveContext';

const toMs = (v) => (v?.toMillis ? v.toMillis() : v ?? null);

/**
 * Holds the member's live-class connection ABOVE the router, so the video keeps playing
 * (in the floating mini player) when they browse the rest of the app.
 */
export default function LiveProvider({ userProfile, children }) {
  const [engine] = useState(() => new ViewerEngine({
    api: { join: (payload) => callLive('join', payload), leave: (payload) => callLive('leave', payload) },
    // Each viewer's playback health, so admins can see who is struggling.
    onHeartbeat: ({ sessionId, uid, name, data }) => {
      if (!uid) return;
      setDoc(doc(db, 'liveSessions', sessionId, 'viewers', uid), { uid, name: name || 'Member', ...data, lastSeen: serverTimestamp() }).catch(() => {});
    },
  }));

  useEffect(() => { engine.setIdentity({ uid: userProfile?.uid || null, name: userProfile?.name || '' }); }, [engine, userProfile?.uid, userProfile?.name]);

  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const sessionId = state.sessionId;

  // The class's own document: announcements, pinned message, timer, health… and "is it over?".
  const [docState, setDocState] = useState({ id: null, data: null });
  useEffect(() => {
    if (!sessionId) return undefined;
    return onSnapshot(
      doc(db, 'liveSessions', sessionId),
      (snap) => {
        if (!snap.exists()) { setDocState({ id: sessionId, data: null }); engine.markEnded('ended'); return; }
        const d = snap.data();
        setDocState({ id: sessionId, data: { id: snap.id, ...d, startedAt: toMs(d.startedAt), endsAt: toMs(d.endsAt), scheduledFor: toMs(d.scheduledFor), endedAt: toMs(d.endedAt) } });
        if (d.status === 'ended') engine.markEnded('ended');
        else if (d.status === 'cancelled') engine.markEnded('cancelled');
      },
      (err) => console.error('Class listener failed', err),
    );
  }, [engine, sessionId]);
  const sessionDoc = docState.id === sessionId ? docState.data : null;

  // Keep the screen awake while watching.
  useEffect(() => {
    if (!['playing', 'buffering', 'waiting', 'reconnecting'].includes(state.status)) return undefined;
    let lock = null;
    const acquire = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* best effort */ } };
    const reacquire = () => { if (document.visibilityState === 'visible') acquire(); };
    acquire();
    document.addEventListener('visibilitychange', reacquire);
    return () => { document.removeEventListener('visibilitychange', reacquire); lock?.release?.().catch(() => {}); };
  }, [state.status]);

  // Closing the tab counts as leaving.
  useEffect(() => {
    const bye = () => { const s = engine.getSnapshot(); if (s.sessionId && !['idle', 'ended'].includes(s.status)) callLive('leave', { sessionId: s.sessionId }, { keepalive: true }).catch(() => {}); };
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [engine]);

  useEffect(() => { engine.activate(); return () => engine.dispose(); }, [engine]);

  const join = useCallback((id) => engine.join(id), [engine]);
  const leave = useCallback(() => engine.leave(), [engine]);

  const value = useMemo(() => ({ engine, state, sessionDoc, join, leave }), [engine, state, sessionDoc, join, leave]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
