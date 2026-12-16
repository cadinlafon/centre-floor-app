import { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { callLive } from '@shared/lib/live';
import { useCollection, useDocument } from '../hooks/useCollection';
import { toMs } from '../ui';
import { LiveAdminContext } from './contexts';

// Everything the control center pages share: the class on air, the schedule, the
// settings, and a periodic read of who is connected (from LiveKit, via the server).

const withMs = (s) => ({ ...s, scheduledFor: toMs(s.scheduledFor), startedAt: toMs(s.startedAt), endedAt: toMs(s.endedAt), endsAt: toMs(s.endsAt) });

export function LiveAdminProvider({ profile, children }) {
  const live = useCollection(() => query(collection(db, 'liveSessions'), where('status', '==', 'live')), []);
  const scheduled = useCollection(() => query(collection(db, 'liveSessions'), where('status', '==', 'scheduled')), []);
  const history = useCollection(() => query(collection(db, 'liveSessions'), where('status', 'in', ['ended', 'cancelled']), orderBy('createdAt', 'desc'), limit(60)), []);
  const publicSettings = useDocument(() => doc(db, 'liveSettings', 'public'), []);
  const adminSettings = useDocument(() => doc(db, 'liveSettings', 'admin'), []);
  const instructors = useCollection(() => collection(db, 'instructors'), []);

  const liveSession = useMemo(() => {
    const rows = live.rows.map(withMs).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    return rows[0] || null;
  }, [live.rows]);
  const scheduledList = useMemo(() => scheduled.rows.map(withMs).sort((a, b) => (a.scheduledFor || 0) - (b.scheduledFor || 0)), [scheduled.rows]);
  const historyList = useMemo(() => history.rows.map(withMs), [history.rows]);

  // Who's connected right now, straight from LiveKit through the server. Every few seconds while
  // a class is on air; otherwise once a minute, and not at all in a hidden tab (the server has a
  // daily request limit).
  const onAir = Boolean(liveSession);
  const [server, setServer] = useState(null);
  const [serverError, setServerError] = useState('');
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      if (document.hidden && !onAir) return;
      try {
        const data = await callLive('admin-status');
        if (cancelled) return;
        setServer(data); setServerError('');
        window.__liveViewers = data.viewers || 0;   // read by the broadcaster's analytics sampler
      } catch (err) { if (!cancelled) setServerError(err.message || 'Couldn’t reach the Élan server.'); }
    };
    poll();
    const id = setInterval(poll, onAir ? 5000 : 60_000);
    document.addEventListener('visibilitychange', poll);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', poll); };
  }, [onAir]);

  const value = useMemo(() => ({
    profile, liveSession, scheduledList, historyList, instructors: instructors.rows,
    publicSettings: publicSettings.data || {}, adminSettings: adminSettings.data || {}, server, serverError,
    loading: live.loading || scheduled.loading,
  }), [profile, liveSession, scheduledList, historyList, instructors.rows, publicSettings.data, adminSettings.data, server, serverError, live.loading, scheduled.loading]);

  return <LiveAdminContext.Provider value={value}>{children}</LiveAdminContext.Provider>;
}
