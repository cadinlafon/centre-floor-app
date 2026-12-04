import { useState } from 'react';
import { callLive } from '@shared/lib/live';
import { audienceLabel } from '@shared/utils/videoVisibility.js';
import { formatCompact } from '@shared/utils/countdown.js';
import { useNow } from '@shared/hooks/useNow';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { useBroadcast, useLiveAdmin } from '../context/contexts';
import { useSessionData } from '../hooks/useSessionData';
import { useAutoRecord } from '../hooks/useAutoRecord';
import { createSession, startScheduledSession } from '../lib/actions';
import ClassForm from '../components/ClassForm';
import { AnnouncePanel, ClassControls } from '../components/studio/ClassPanels';
import { AudioPanel, CameraPanel, HealthPanel, PreviewPanel } from '../components/studio/Panels';
import { ChatPanel, HandsPanel, IssuesPanel, PollsPanel, QuestionsPanel, ReactionsStrip } from '../components/Interaction';
import { ViewersList } from '../components/ViewersList';
import { useViewerRows } from '../hooks/useViewerRows';
import { loadPrefs } from './prefs';
import { Banner, Btn, BtnRow, Card, Empty, ErrorText, Field, Grid, Modal, Page, PageHead, Pill, Small, Tabs, Tile, Tiles, fmtTime } from '../ui';

const STATUS = {
  idle: ['off', 'Camera off'], connecting: ['warn', 'Connecting'], live: ['live', 'Live'], reconnecting: ['warn', 'Reconnecting'], dropped: ['bad', 'Disconnected'],
};

function StartPanel({ onStarted }) {
  const { scheduledList, profile } = useLiveAdmin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [angle, setAngle] = useState(1);

  async function go(fn) {
    setBusy(true); setError('');
    try { await fn(); onStarted(angle); } catch (err) { console.error(err); setError(err.message || 'Couldn’t start the class.'); } finally { setBusy(false); }
  }

  return (
    <Page>
      <PageHead title="Studio" sub="Nothing is on air. Start a class to turn the camera on." />
      {error && <ErrorText role="alert">{error}</ErrorText>}
      {scheduledList.length > 0 && (
        <Card title="Scheduled classes">
          {scheduledList.map(s => (
            <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', padding: '0.5rem 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
              <div><strong>{s.title}</strong><br /><Small>{fmtTime(s.scheduledFor)} · {s.instructor} · {audienceLabel(s.visibleTo)}</Small></div>
              <Btn $v="danger" disabled={busy} onClick={() => go(() => startScheduledSession(s, { actorName: profile?.name }))}>🔴 Start this class</Btn>
            </div>
          ))}
        </Card>
      )}
      <Card title="Quick start a new class">
        <Field style={{ maxWidth: 300 }}><label htmlFor="angle0">This device is…</label>
          <select id="angle0" value={angle} onChange={e => setAngle(Number(e.target.value))}><option value={1}>The main camera</option></select>
          <small>To add extra camera angles, start the class here first, then open Élan Admin → Live on another phone and choose “Angle 2”.</small>
        </Field>
        <ClassForm busy={busy} onSubmit={(values, action) => go(async () => {
          await createSession(values, { goLive: action === 'live', actorName: profile?.name });
          if (action === 'schedule') throw new Error('Scheduled — it will appear above. Press “Start this class” when it’s time.');
        })} />
      </Card>
    </Page>
  );
}

export default function Studio() {
  const { liveSession: session, server, profile } = useLiveAdmin();
  const { broadcaster, state, startCamera, stopCamera } = useBroadcast();
  const data = useSessionData(session?.id);
  const now = useNow(1000);
  const [tab, setTab] = useState(() => loadPrefs().studioTab || 'camera');
  const [rtab, setRtab] = useState(() => loadPrefs().sideTab || 'chat');
  const [angle, setAngle] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);

  const flowing = state.phase === 'live';
  const broadcasting = ['live', 'reconnecting'].includes(state.phase);
  useAutoRecord(session, flowing);
  const rows = useViewerRows({ attendees: data.attendees.rows, viewers: data.viewers.rows, participants: server?.participants, now });

  async function begin() {
    setError('');
    try { await startCamera(angle); } catch (err) { setError(err.message || 'Couldn’t start the camera.'); }
  }

  async function endClass() {
    if (!confirm('End this live class for everyone? Members will be disconnected and the class analytics are saved.')) return;
    setBusy(true); setError('');
    try {
      const result = await callLive('end-session', { sessionId: session.id });
      await stopCamera();
      setSummary(result.summary || {});
    } catch (err) { setError(err.message || 'Couldn’t end the class.'); } finally { setBusy(false); }
  }

  if (!session && !summary) return <StartPanel onStarted={(a) => { setAngle(a); startCamera(a).catch((e) => setError(e.message)); }} />;

  const endingSoon = session?.endsAt && session.endsAt - now < 5 * 60_000 && session.endsAt > now;
  const [statusTone, statusText] = !session ? ['off', 'Ended'] : endingSoon ? ['warn', 'Ending soon'] : state.phase === 'idle' && server?.live ? ['live', 'Live (other device)'] : STATUS[state.phase];
  const viewers = server?.viewers ?? 0;

  return (
    <Page>
      <PageHead title="Studio" sub={session ? `${session.title} · ${session.instructor || 'No instructor'} · ${audienceLabel(session.visibleTo)}` : ''}>
        {session && state.phase === 'idle' && (
          <>
            <select aria-label="Camera angle" value={angle} onChange={e => setAngle(Number(e.target.value))} style={{ padding: '0.5rem', borderRadius: 9, border: '1.5px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
              <option value={1}>Main camera</option><option value={2}>Angle 2</option><option value={3}>Angle 3</option>
            </select>
            <Btn $v="primary" onClick={begin}>📷 Start camera</Btn>
          </>
        )}
        {session && broadcasting && <Btn onClick={() => stopCamera()}>⏸ Stop camera</Btn>}
        {session && state.phase === 'dropped' && <Btn $v="warn" onClick={() => broadcaster.resume().catch(e => setError(e.message))}>↻ Reconnect now</Btn>}
        {session && <Btn $v="danger" disabled={busy} onClick={endClass}>⏹ End class</Btn>}
      </PageHead>

      {error && <ErrorText role="alert">{error}</ErrorText>}
      {state.error && <Banner $tone="bad" role="alert">{state.error}</Banner>}
      {session?.announcement && <Banner $tone={session.announcement.kind === 'emergency' ? 'bad' : 'warn'}>📣 Members are seeing: {session.announcement.text}</Banner>}
      {endingSoon && <Banner $tone="warn">⏰ This class ends in {formatCompact(session.endsAt - now)}. Use “Time” in the Class tab to extend it.</Banner>}
      {session && state.phase === 'idle' && server?.hostConnected && <Banner $tone="info">Another device is already broadcasting this class. Starting the camera here adds a second feed (use “Angle 2/3” for an extra camera).</Banner>}

      {session && (
        <Tiles $min="120px">
          <Tile label="Status" value={<Pill $tone={statusTone} $dot={statusTone === 'live'}>{statusText}</Pill>} />
          <Tile label="Duration" value={session.startedAt ? formatDuration((now - session.startedAt) / 1000) : '—'} sub={session.endsAt ? `ends in ${formatCompact(Math.max(0, session.endsAt - now))}` : 'no auto-end'} />
          <Tile label="Watching" value={viewers} sub={`${rows.length} joined`} />
          <Tile label="Stream health" value={broadcasting ? state.health.level : '—'} sub={broadcasting ? `${state.health.score}/100` : ''} tone={{ good: 'good', degraded: 'warn', poor: 'bad', down: 'bad' }[state.health.level]} />
          <Tile label="Connection" value={state.quality === 'unknown' ? '—' : state.quality} tone={{ excellent: 'good', good: 'good', poor: 'warn', lost: 'bad' }[state.quality]} />
          <Tile label="Reactions (30s)" value={data.reactions.rows.length} sub={`${data.hands.rows.filter(h => h.raised).length} hands up`} />
        </Tiles>
      )}

      <Grid $cols="minmax(0, 1.35fr) minmax(0, 1fr)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: 0 }}>
          <Card title="Camera preview"><PreviewPanel broadcaster={broadcaster} state={state} hasSession={Boolean(session)} /></Card>
          <Card flush>
            <Tabs value={tab} onChange={setTab} tabs={[{ id: 'camera', label: '📷 Camera' }, { id: 'audio', label: '🎙 Audio' }, { id: 'health', label: '❤️ Health' }, { id: 'class', label: '⚙️ Class' }, { id: 'announce', label: '📣 Announce' }]} />
            <div style={{ padding: '1rem 1.1rem' }}>
              {tab === 'camera' && <CameraPanel broadcaster={broadcaster} state={state} />}
              {tab === 'audio' && <AudioPanel broadcaster={broadcaster} state={state} />}
              {tab === 'health' && <HealthPanel state={state} session={session} />}
              {tab === 'class' && session && <ClassControls session={session} broadcasting={flowing} />}
              {tab === 'announce' && session && <AnnouncePanel session={session} profile={profile} />}
            </div>
          </Card>
        </div>

        <Card flush>
          <Tabs value={rtab} onChange={setRtab} tabs={[
            { id: 'chat', label: '💬 Chat' }, { id: 'questions', label: '❓ Questions', count: data.questions.rows.filter(q => q.status === 'open').length },
            { id: 'hands', label: '✋ Hands', count: data.hands.rows.filter(h => h.raised).length }, { id: 'polls', label: '📊 Polls' },
            { id: 'reports', label: '🛠 Reports', count: data.issues.rows.length }, { id: 'viewers', label: '👥 Viewers', count: viewers },
          ]} />
          {session ? (
            <div>
              <div style={{ padding: '0.6rem 1rem 0' }}><ReactionsStrip data={data} /></div>
              {rtab === 'chat' && <ChatPanel session={session} data={data} profile={profile} />}
              {rtab === 'questions' && <QuestionsPanel session={session} data={data} />}
              {rtab === 'hands' && <HandsPanel session={session} data={data} now={now} />}
              {rtab === 'polls' && <PollsPanel session={session} data={data} />}
              {rtab === 'reports' && <IssuesPanel data={data} />}
              {rtab === 'viewers' && <ViewersList session={session} rows={rows} compact />}
            </div>
          ) : <Empty>Class ended.</Empty>}
        </Card>
      </Grid>

      {summary && (
        <Modal title="Class ended" onClose={() => setSummary(null)}>
          <Tiles>
            <Tile label="Joined" value={summary.totalViewers ?? 0} /><Tile label="Peak watching" value={summary.peakViewers ?? 0} />
            <Tile label="Avg watch" value={formatDuration(summary.avgWatchSec || 0)} /><Tile label="Uptime" value={`${summary.uptimePct ?? 0}%`} />
            <Tile label="Reconnects" value={summary.reconnects ?? 0} /><Tile label="Playback errors" value={summary.playbackFailures ?? 0} />
          </Tiles>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Saved under Analytics. If recording was on, the video will appear under Recordings in a few minutes for you to review.</p>
          <BtnRow><Btn $v="primary" onClick={() => setSummary(null)}>Done</Btn></BtnRow>
        </Modal>
      )}
    </Page>
  );
}
