import { useCallback, useEffect, useState } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { callLive } from '@shared/lib/live';
import { formatBytes } from '@shared/features/live/shared/summary.js';
import { useNow } from '@shared/hooks/useNow';
import { useCollection } from '../hooks/useCollection';
import { Banner, Btn, Card, Empty, Grid, Page, PageHead, Pill, Small, Stat, Table, TableScroll, Tile, Tiles, fmtClock, toMs } from '../ui';

const tone = (ok) => (ok ? 'good' : 'bad');

function NotAvailable({ title, why }) {
  return <Card title={title} actions={<Pill $tone="off">Not available</Pill>}><Small>{why}</Small></Card>;
}

export default function Infrastructure() {
  const [infra, setInfra] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const now = useNow(5000);
  const activity = useCollection(() => query(collection(db, 'liveActivity'), orderBy('at', 'desc'), limit(120)), []);
  const errors = activity.rows.filter(a => a.level === 'error' || a.level === 'warn').slice(0, 15);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { setInfra(await callLive('admin-infra')); setError(''); } catch (err) { setError(err.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    // First check on arrival, then every 30 seconds while the page is in view.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    const id = setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    return () => clearInterval(id);
  }, [refresh]);

  const lk = infra?.livekit; const sch = infra?.scheduler;
  const schedAge = sch?.at ? now - sch.at : null;
  const schedOk = schedAge != null && schedAge < 7 * 60_000;   // it checks every 5 minutes when nobody is on air

  return (
    <Page>
      <PageHead title="Infrastructure" sub="The services behind Élan Live, checked automatically every minute.">
        <Btn onClick={refresh} disabled={loading}>{loading ? 'Checking…' : '↻ Check now'}</Btn>
      </PageHead>
      {error && <Banner $tone="bad" role="alert">{error}</Banner>}
      <Banner $tone="info">Élan Live runs on <strong>LiveKit Cloud</strong> (video), <strong>Backblaze</strong> (recordings), <strong>Firebase</strong> (database) and <strong>Cloudflare</strong> (the secure server). Hosted services handle their own servers, so figures like CPU, RAM and HLS playlists don’t exist for you to monitor — see “Not available” below.</Banner>

      {infra && (
        <Tiles>
          <Tile label="Streaming service" value={lk?.reachable ? 'Online' : lk?.configured ? 'Unreachable' : 'Not set up'} tone={lk?.reachable ? 'good' : 'bad'} sub={lk?.latencyMs != null ? `${lk.latencyMs} ms` : ''} />
          <Tile label="Active streams" value={lk?.rooms?.reduce((n, r) => n + r.publishers, 0) ?? 0} sub={`${lk?.rooms?.length ?? 0} room(s)`} />
          <Tile label="Connected viewers" value={lk?.viewers ?? 0} />
          <Tile label="Recording service" value={infra.egress?.reachable ? 'Online' : 'Unreachable'} tone={tone(infra.egress?.reachable)} sub={infra.egress?.reachable ? `${infra.egress.active} recording now` : ''} />
          <Tile label="Storage" value={infra.storage?.ok ? 'Online' : infra.storage?.configured ? 'Error' : 'Not set up'} tone={tone(infra.storage?.ok)} sub={infra.storage?.latencyMs != null ? `${infra.storage.latencyMs} ms` : ''} />
          <Tile label="Database" value="Online" tone="good" sub={`${infra.firestore?.latencyMs} ms`} />
          <Tile label="Health checks" value={schedOk ? 'Running' : 'Stalled'} tone={schedOk ? 'good' : 'warn'} sub={schedAge != null ? `last ${Math.round(schedAge / 1000)} s ago` : 'never ran'} />
          <Tile label="Recording storage" value={formatBytes(infra.recordingBytes || 0)} sub={`${infra.recordingCount} file(s)`} />
        </Tiles>
      )}

      <Grid>
        <Card title="Streaming service (LiveKit Cloud)">
          {lk ? (
            <>
              <Stat><span>Status</span><span><Pill $tone={tone(lk.reachable)}>{lk.reachable ? 'Online' : 'Unreachable'}</Pill></span></Stat>
              <Stat><span>Server</span><span>{lk.host || '—'}</span></Stat>
              <Stat><span>Round-trip from server</span><span>{lk.latencyMs != null ? `${lk.latencyMs} ms` : '—'}</span></Stat>
              <Stat><span>Incoming stream protocol</span><span>WebRTC (published from the browser camera)</span></Stat>
              <Stat><span>Broadcaster connected</span><span>{lk.hostConnected ? 'Yes' : 'No'}</span></Stat>
              <Stat><span>Video arriving</span><span>{lk.live ? 'Yes' : 'No'}</span></Stat>
              <Stat><span>Camera feeds</span><span>{lk.cameras?.length ?? 0}</span></Stat>
              <Stat><span>Recording bot in room</span><span>{lk.recording ? 'Yes' : 'No'}</span></Stat>
              {lk.rooms?.length > 0 && <div style={{ marginTop: '0.6rem' }}><Small>Active sessions</Small>{lk.rooms.map(r => <Stat key={r.name}><span>{r.name}</span><span>{r.participants} connected · {r.publishers} publishing</span></Stat>)}</div>}
            </>
          ) : <Empty>Checking…</Empty>}
        </Card>

        <Card title="Background health checks">
          {sch ? (
            <>
              <Stat><span>Last run</span><span>{fmtClock(sch.at)} ({schedAge != null ? `${Math.round(schedAge / 1000)} s ago` : '—'})</span></Stat>
              <Stat><span>Run took</span><span>{sch.tickMs} ms</span></Stat>
              <Stat><span>Streaming service</span><span>{sch.livekit?.reachable ? `OK · ${sch.livekit.latencyMs} ms` : 'Problem'}</span></Stat>
              <Stat><span>Recording service</span><span>{sch.egress?.reachable ? 'OK' : 'Problem'}</span></Stat>
              <Stat><span>Storage</span><span>{sch.storage?.ok ? `OK · ${sch.storage.latencyMs} ms` : sch.storage?.configured ? 'Problem' : 'Not set up'}</span></Stat>
              <Stat><span>Actions taken last run</span><span>{sch.actions}</span></Stat>
              <Small style={{ display: 'block', marginTop: '0.5rem' }}>Every minute the system ends classes at their end time, raises an alert if the broadcast disappears, starts automatic recordings and updates recording status. It only runs on the deployed site.</Small>
            </>
          ) : <Empty>No health check has run yet. They start once the server’s LiveKit and storage secrets are set.</Empty>}
        </Card>
      </Grid>

      <Grid>
        <NotAvailable title="Server CPU" why="LiveKit Cloud manages the video servers and doesn’t expose CPU use. If it ever struggles, the Streaming service tile and viewer playback monitor show the effect instead." />
        <NotAvailable title="Server RAM" why="Not exposed by LiveKit Cloud. Nothing of yours runs on a server with memory to watch." />
        <NotAvailable title="Server network throughput" why="Not exposed. The Studio shows the broadcaster’s upload bitrate, and Analytics shows bitrate over time." />
        <NotAvailable title="HLS playlist / MediaMTX" why="Élan Live uses WebRTC through LiveKit, not an HLS/MediaMTX server, so there are no playlists to check." />
      </Grid>

      <Card title="Recent warnings and errors">
        {errors.length === 0 ? <Empty>Nothing to report. 🎉</Empty> : (
          <TableScroll><Table><thead><tr><th>When</th><th>Level</th><th>What happened</th></tr></thead><tbody>
            {errors.map(e => <tr key={e.id}><td>{fmtClock(toMs(e.at))}</td><td><Pill $tone={e.level === 'error' ? 'bad' : 'warn'}>{e.level}</Pill></td><td>{e.message}</td></tr>)}
          </tbody></Table></TableScroll>
        )}
      </Card>
    </Page>
  );
}
