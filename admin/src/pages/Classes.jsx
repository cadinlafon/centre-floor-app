import { useState } from 'react';
import { callLive } from '@shared/lib/live';
import { audienceLabel } from '@shared/utils/videoVisibility.js';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { formatCompact } from '@shared/utils/countdown.js';
import { useNow } from '@shared/hooks/useNow';
import { useLiveAdmin } from '../context/contexts';
import { createSession, deleteSession, saveClassDetails, startScheduledSession } from '../lib/actions';
import { useBroadcast } from '../context/contexts';
import ClassForm from '../components/ClassForm';
import { Btn, BtnRow, Card, Empty, ErrorText, Modal, Page, PageHead, Pill, Small, Table, TableScroll, fmtTime } from '../ui';
import { useNavigate } from 'react-router-dom';

export default function Classes() {
  const { liveSession, scheduledList, historyList, profile } = useLiveAdmin();
  const { startCamera } = useBroadcast();
  const navigate = useNavigate();
  const now = useNow(1000, scheduledList.length > 0);
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(fn) {
    setBusy(true); setError('');
    try { await fn(); } catch (err) { console.error(err); setError(err.message || 'Something went wrong.'); } finally { setBusy(false); }
  }

  const create = (values, action) => run(async () => {
    await createSession(values, { goLive: action === 'live', actorName: profile?.name });
    setShowNew(false);
    if (action === 'live') { navigate('/live'); startCamera(1).catch(() => {}); }
  });

  const startNow = (s) => run(async () => {
    await startScheduledSession(s, { actorName: profile?.name });
    navigate('/live');
    startCamera(1).catch(() => {});
  });

  const cancel = (s) => {
    const reason = prompt(`Cancel “${s.title}”? Members will see that it was cancelled.\n\nReason (shown to members, optional):`, '');
    if (reason === null) return;
    run(() => callLive('cancel-session', { sessionId: s.id, reason }));
  };

  return (
    <Page>
      <PageHead title="Classes" sub="Schedule live classes, assign instructors and review past ones.">
        <Btn $v="primary" onClick={() => setShowNew(true)}>＋ New class</Btn>
      </PageHead>
      {error && <ErrorText role="alert">{error}</ErrorText>}

      {liveSession && (
        <Card title="On air now" actions={<Pill $tone="live" $dot>LIVE</Pill>}>
          <strong>{liveSession.title}</strong> <Small>· {liveSession.instructor} · {audienceLabel(liveSession.visibleTo)}</Small>
          <BtnRow style={{ marginTop: '0.6rem' }}><Btn $v="primary" onClick={() => navigate('/live')}>Open Studio</Btn></BtnRow>
        </Card>
      )}

      <Card title={`Upcoming (${scheduledList.length})`}>
        {scheduledList.length === 0 ? <Empty>No classes scheduled. Press “New class” to add one.</Empty> : (
          <TableScroll>
            <Table>
              <thead><tr><th>Class</th><th>Starts</th><th>Audience</th><th>Length</th><th /></tr></thead>
              <tbody>
                {scheduledList.map(s => (
                  <tr key={s.id}>
                    <td><strong>{s.title}</strong><br /><Small>{s.instructor}{s.category ? ` · ${s.category}` : ''}</Small></td>
                    <td>{fmtTime(s.scheduledFor)}<br /><Small>{s.scheduledFor > now ? `in ${formatCompact(s.scheduledFor - now)}` : 'time reached'}</Small></td>
                    <td>{audienceLabel(s.visibleTo)}</td>
                    <td>{s.durationMin ? `${s.durationMin} min${s.autoEnd ? ' (auto-ends)' : ''}` : '—'}</td>
                    <td><BtnRow>
                      <Btn $sm $v="danger" disabled={busy || Boolean(liveSession)} onClick={() => startNow(s)}>Start</Btn>
                      <Btn $sm onClick={() => setEditing(s)}>Edit</Btn>
                      <Btn $sm onClick={() => cancel(s)}>Cancel</Btn>
                      <Btn $sm onClick={() => { if (confirm(`Delete “${s.title}”?`)) run(() => deleteSession(s.id)); }}>Delete</Btn>
                    </BtnRow></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
        {liveSession && scheduledList.length > 0 && <Small>End the class that’s on air before starting another.</Small>}
      </Card>

      <Card title="Past classes">
        {historyList.length === 0 ? <Empty>Nothing here yet.</Empty> : (
          <TableScroll>
            <Table>
              <thead><tr><th>Class</th><th>When</th><th>Status</th><th>Joined</th><th>Peak</th><th>Avg watch</th><th /></tr></thead>
              <tbody>
                {historyList.map(s => (
                  <tr key={s.id}>
                    <td><strong>{s.title}</strong><br /><Small>{s.instructor}</Small></td>
                    <td>{fmtTime(s.startedAt || s.scheduledFor)}</td>
                    <td><Pill $tone={s.status === 'cancelled' ? 'warn' : s.missed ? 'off' : 'good'}>{s.status === 'cancelled' ? 'Cancelled' : s.missed ? 'Missed' : 'Ended'}</Pill></td>
                    <td>{s.summary?.totalViewers ?? '—'}</td>
                    <td>{s.summary?.peakViewers ?? '—'}</td>
                    <td>{s.summary ? formatDuration(s.summary.avgWatchSec) : '—'}</td>
                    <td><Btn $sm onClick={() => navigate(`/live/analytics?class=${s.id}`)}>Details</Btn></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>

      {showNew && <Modal title="New class" width="760px" onClose={() => setShowNew(false)}><ClassForm onSubmit={create} onCancel={() => setShowNew(false)} busy={busy} /></Modal>}
      {editing && (
        <Modal title="Edit class" width="760px" onClose={() => setEditing(null)}>
          <ClassForm mode="edit" initial={editing} busy={busy} onCancel={() => setEditing(null)}
            onSubmit={(values) => run(async () => { await saveClassDetails(editing.id, values); setEditing(null); })} />
        </Modal>
      )}
    </Page>
  );
}
