import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { callAccess } from './access';
import { PRESENCE_BEAT_MS, isActive } from '../features/chat/text';

// Class Chat's people: who's in the app (names + @handles, from the `access` function — members
// can't list users/ themselves) and who's active right now (presence/{uid}).

let cached = null;            // { at, members }
let pending = null;
const listeners = new Set();
const FRESH_MS = 5 * 60_000;

async function loadDirectory(force = false) {
  if (!force && cached && Date.now() - cached.at < FRESH_MS) return cached.members;
  pending ||= callAccess('directory').then(r => {
    cached = { at: Date.now(), members: Array.isArray(r.members) ? r.members : [] };
    listeners.forEach(fn => fn(cached.members));
    return cached.members;
  }).finally(() => { pending = null; });
  return pending;
}

/** Everyone in the app: [{ uid, name, handle, isAdmin }], sorted by name. */
export function useDirectory(enabled = true) {
  const [members, setMembers] = useState(cached?.members || []);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return undefined;
    listeners.add(setMembers);
    loadDirectory().then(setMembers).catch(err => setError(err.message || 'Couldn’t load the member list.'));
    return () => listeners.delete(setMembers);
  }, [enabled]);
  return { members, error, reload: () => loadDirectory(true) };
}

/** presence/{uid} for everyone, plus a clock so "active" fades out on its own. */
export function usePresence(enabled = true) {
  const [rows, setRows] = useState({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    const off = onSnapshot(collection(db, 'presence'), s => setRows(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), () => {});
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => { off(); clearInterval(t); };
  }, [enabled]);
  return useMemo(() => ({ isActive: (uid) => isActive(rows[uid], now), activeCount: Object.values(rows).filter(p => isActive(p, now)).length }), [rows, now]);
}

/** While the app is open and in front, tell everyone this person is active (every minute). */
export function usePresenceBeat(uid, enabled) {
  useEffect(() => {
    if (!uid || !enabled) return undefined;
    const ref = doc(db, 'presence', uid);
    const write = (state) => setDoc(ref, { state, at: Date.now() }).catch(() => {});
    let timer = null;
    const beat = () => { if (document.hidden) return; write('active'); };
    const onVisibility = () => {
      clearInterval(timer);
      if (document.hidden) { write('away'); return; }
      beat();
      timer = setInterval(beat, PRESENCE_BEAT_MS);
    };
    const onHide = () => write('away');
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      write('away');
    };
  }, [uid, enabled]);
}
