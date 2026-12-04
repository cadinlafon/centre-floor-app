import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toDate } from '../utils/dates';

// Live lists for the class chat toolbar (see components/chat/ChatPanels.jsx).

export function useThreads(room, isAdmin, enabled) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    // Members can only query visible threads (the rules refuse hidden ones).
    const q = isAdmin ? query(collection(db, 'chatThreads'), where('room', '==', room)) : query(collection(db, 'chatThreads'), where('room', '==', room), where('hidden', '==', false));
    return onSnapshot(q, s => setRows(s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (toDate(b.lastReplyAt)?.getTime() ?? 0) - (toDate(a.lastReplyAt)?.getTime() ?? 0))), e => console.error('Threads listener failed', e));
  }, [room, isAdmin, enabled]);
  return rows;
}

export function useShared(room, enabled) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    return onSnapshot(query(collection(db, 'chatShared'), where('room', '==', room)),
      s => setRows(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0))),
      e => console.error('Shared listener failed', e));
  }, [room, enabled]);
  return rows;
}

