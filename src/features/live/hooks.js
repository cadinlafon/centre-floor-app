import { useEffect, useState } from 'react';
import { collection, doc, limit, limitToLast, onSnapshot, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';

/** Live list for a query built from `build()`. Skips (empty) when `build` returns null. */
export function useQueryRows(build, deps) {
  const [state, setState] = useState({ key: null, rows: [] });
  const key = JSON.stringify(deps);
  useEffect(() => {
    const q = build();
    if (!q) return undefined;
    return onSnapshot(q, snap => setState({ key, rows: snap.docs.map(d => ({ id: d.id, ...d.data() })) }), err => console.error('Listener failed', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state.rows : [];
}

/** Everything member-visible inside one class. Needs the server to have recorded the member as joined. */
export function useClassFeeds(sessionId) {
  const on = Boolean(sessionId);
  const sub = (name) => collection(db, 'liveSessions', sessionId, name);
  const comments = useQueryRows(() => (on ? query(sub('comments'), orderBy('createdAt', 'asc'), limitToLast(120)) : null), [sessionId, 'c']);
  const questions = useQueryRows(() => (on ? query(sub('questions'), orderBy('createdAt', 'asc'), limitToLast(80)) : null), [sessionId, 'q']);
  const polls = useQueryRows(() => (on ? query(sub('polls'), orderBy('createdAt', 'desc'), limit(10)) : null), [sessionId, 'p']);
  const captions = useQueryRows(() => (on ? query(sub('captions'), orderBy('createdAt', 'desc'), limit(1)) : null), [sessionId, 'cap']);
  const reactions = useQueryRows(() => (on ? query(sub('reactions'), where('createdAt', '>', Timestamp.fromMillis(Date.now() - 20_000)), limit(40)) : null), [sessionId, 'r']);
  return { comments, questions, polls, captions, reactions };
}

/** The signed-in member's own docs for this class (their hand, their vote, their feedback). */
export function useOwnDoc(path) {
  const [state, setState] = useState({ path: null, data: null });
  useEffect(() => {
    if (!path) return undefined;
    return onSnapshot(doc(db, ...path.split('/')), snap => setState({ path, data: snap.exists() ? snap.data() : null }), () => setState({ path, data: null }));
  }, [path]);
  return state.path === path ? state.data : null;
}

/** The class's instructors (for profile pop-ups). */
export function useInstructors() {
  return useQueryRows(() => collection(db, 'instructors'), ['instructors']);
}

