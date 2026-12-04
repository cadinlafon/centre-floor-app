import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { canViewVideo } from '../utils/videoVisibility';

const millis = (v) => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : v ?? null);

/**
 * The class an admin has put on air (`live`) and the scheduled ones (`scheduledList`,
 * soonest first). Members only see sessions their account is allowed to watch; pass
 * { all: true } (admin pages) to see everything. Session docs hold no secrets —
 * actually joining still needs the server to approve.
 */
export function useLiveSession({ profile = null, all = false, enabled = true } = {}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) return undefined;
    const q = query(collection(db, 'liveSessions'), where('status', 'in', ['live', 'scheduled']));
    return onSnapshot(
      q,
      (snap) => {
        setRows(snap.docs.map(d => {
          const data = d.data();
          return { id: d.id, ...data, scheduledFor: millis(data.scheduledFor), startedAt: millis(data.startedAt), endedAt: millis(data.endedAt) };
        }));
        setLoading(false);
      },
      (err) => {
        console.error('Live sessions listener failed', err);
        setRows([]);
        setLoading(false);
      },
    );
  }, [enabled]);

  return useMemo(() => {
    const visible = all ? rows : rows.filter(r => canViewVideo(r.visibleTo, profile));
    return {
      live: visible.filter(r => r.status === 'live').sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0] || null,
      scheduledList: visible.filter(r => r.status === 'scheduled').sort((a, b) => (a.scheduledFor || 0) - (b.scheduledFor || 0)),
      loading,
    };
  }, [rows, loading, profile, all]);
}
