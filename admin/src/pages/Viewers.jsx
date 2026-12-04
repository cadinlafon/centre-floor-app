import { useState } from 'react';
import { useNow } from '@shared/hooks/useNow';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { useLiveAdmin } from '../context/contexts';
import { useSessionData } from '../hooks/useSessionData';
import { useViewerRows } from '../hooks/useViewerRows';
import { ViewersList } from '../components/ViewersList';
import { ChatPanel, HandsPanel, IssuesPanel, QuestionsPanel } from '../components/Interaction';
import { Card, Empty, Field, Page, PageHead, Pill, Small, Table, TableScroll, Tabs, Tile, Tiles, fmtClock, fmtTime, toMs } from '../ui';

export default function Viewers() {
  const { liveSession, historyList, server, profile } = useLiveAdmin();
  const now = useNow(2000);
  const [pick, setPick] = useState('');
  const [tab, setTab] = useState('chat');
  const options = [...(liveSession ? [liveSession] : []), ...historyList.filter(s => s.status === 'ended')];
  const session = options.find(s => s.id === pick) || options[0] || null;
  const isLive = session?.id === liveSession?.id;
  const data = useSessionData(session?.id);
  const rows = useViewerRows({ attendees: data.attendees.rows, viewers: data.viewers.rows, participants: isLive ? server?.participants : [], now });

  if (!session) return <Page><PageHead title="Viewers" sub="Who’s watching and how it looks on their side." /><Empty>No classes yet. Viewer information appears here once a class has run.</Empty></Page>;

  const watching = isLive ? (server?.viewers ?? 0) : 0;
  const watchTimes = rows.map(r => Math.max(r.watchMs, r.beat?.watchedMs || 0, toMs(data.viewers.rows.find(v => v.id === r.id)?.watchedMs) || 0)).filter(Boolean);
  const avg = watchTimes.length ? watchTimes.reduce((a, b) => a + b, 0) / watchTimes.length / 1000 : 0;
  const problems = rows.filter(r => r.level && r.level !== 'good');
  const ratings = data.feedback.rows.map(f => f.rating).filter(Boolean);
  const avgRating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '—';
  const errorsTotal = data.viewers.rows.reduce((n, v) => n + (v.errorCount || 0), 0);

  return (
    <Page>
      <PageHead title="Viewers" sub="Who joined, who’s watching, and how playback looks on their devices.">
        <Field style={{ margin: 0, minWidth: 260 }}><select aria-label="Class" value={session.id} onChange={e => setPick(e.target.value)}>{options.map(s => <option key={s.id} value={s.id}>{s.id === liveSession?.id ? '🔴 ' : ''}{s.title} — {fmtTime(s.startedAt)}</option>)}</select></Field>
      </PageHead>

      <Tiles>
        <Tile label="Watching now" value={watching} sub={isLive ? 'from LiveKit' : 'class ended'} />
        <Tile label="Unique viewers" value={rows.length} />
        <Tile label="Avg watch time" value={avg ? formatDuration(avg) : '—'} />
        <Tile label="Having trouble" value={isLive ? problems.length : '—'} sub="buffering / poor" tone={problems.length ? 'warn' : undefined} />
        <Tile label="Playback errors" value={errorsTotal} tone={errorsTotal ? 'warn' : undefined} />
        <Tile label="Questions open" value={data.questions.rows.filter(q => q.status === 'open').length} />
        <Tile label="Hands up" value={data.hands.rows.filter(h => h.raised).length} />
        <Tile label="Class rating" value={avgRating} sub={`${ratings.length} rating${ratings.length === 1 ? '' : 's'}`} />
      </Tiles>

      <Card title="Member playback monitor" actions={<Small>Heartbeats update every 10 s</Small>}>
        <ViewersList session={session} rows={rows} />
      </Card>

      <Card flush>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'chat', label: '💬 Messages' }, { id: 'questions', label: '❓ Questions' }, { id: 'hands', label: '✋ Hands' }, { id: 'reports', label: '🛠 Reported problems', count: data.issues.rows.length }, { id: 'activity', label: '🚪 Join / leave' }, { id: 'feedback', label: '⭐ Feedback', count: data.feedback.rows.length }]} />
        {tab === 'chat' && <ChatPanel session={session} data={data} profile={profile} />}
        {tab === 'questions' && <QuestionsPanel session={session} data={data} />}
        {tab === 'hands' && <HandsPanel session={session} data={data} now={now} />}
        {tab === 'reports' && <IssuesPanel data={data} />}
        {tab === 'activity' && (
          data.events.rows.length === 0 ? <Empty>No join or leave activity recorded.</Empty> : (
            <TableScroll style={{ maxHeight: 380, overflowY: 'auto' }}>
              <Table><thead><tr><th>Time</th><th>Member</th><th>Event</th></tr></thead><tbody>
                {data.events.rows.map(e => <tr key={e.id}><td>{fmtClock(toMs(e.at))}</td><td>{e.name}</td><td><Pill $tone={e.type === 'join' ? 'good' : 'off'}>{e.type === 'join' ? (e.first ? 'Joined' : 'Re-joined') : `Left${e.watchedMs ? ` · watched ${formatDuration(e.watchedMs / 1000)}` : ''}`}</Pill></td></tr>)}
              </tbody></Table>
            </TableScroll>
          )
        )}
        {tab === 'feedback' && (
          data.feedback.rows.length === 0 ? <Empty>No feedback yet.</Empty> : (
            <div style={{ padding: '0.5rem 1rem 1rem' }}>{data.feedback.rows.map(f => <div key={f.id} style={{ padding: '0.5rem 0', borderBottom: '1px solid var(--border)' }}><strong>{f.name}</strong> {'★'.repeat(f.rating)}{'☆'.repeat(5 - f.rating)}{f.comment && <div style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>{f.comment}</div>}</div>)}</div>
          )
        )}
      </Card>
    </Page>
  );
}
