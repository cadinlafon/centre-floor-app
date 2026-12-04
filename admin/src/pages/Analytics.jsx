import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { aggregateSummaries, formatDuration } from '@shared/features/live/shared/summary.js';
import { useLiveAdmin } from '../context/contexts';
import { useSessionData } from '../hooks/useSessionData';
import { downloadFile, sessionReport, summariesCsv } from '../lib/reports';
import { Btn, BtnRow, Card, Empty, Grid, Page, PageHead, Small, Table, TableScroll, Tile, Tiles, fmtTime, toMs } from '../ui';

const axis = { fontSize: 11, fill: 'var(--text-muted)' };
const tip = { background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

export default function Analytics() {
  const { historyList, liveSession } = useLiveAdmin();
  const [params, setParams] = useSearchParams();
  const ended = historyList.filter(s => s.status === 'ended' && s.summary);
  const agg = useMemo(() => aggregateSummaries(ended.map(s => s.summary)), [ended]);
  const selected = [...(liveSession ? [liveSession] : []), ...historyList].find(s => s.id === params.get('class')) || null;
  const data = useSessionData(selected?.id, { stats: true });

  const perClass = [...ended].reverse().map(s => ({
    name: s.title.length > 14 ? `${s.title.slice(0, 13)}…` : s.title, joined: s.summary.totalViewers, peak: s.summary.peakViewers,
    watchMin: Math.round(s.summary.avgWatchSec / 60), uptime: s.summary.uptimePct,
  }));
  const timeline = data.samples.rows.map(r => ({ t: new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), viewers: r.viewers || 0, bitrate: r.bitrateKbps || 0, fps: r.fps || 0 }));

  return (
    <Page>
      <PageHead title="Analytics" sub="How your live classes are doing — and how the streams held up.">
        <Btn onClick={() => downloadFile('live-classes.csv', summariesCsv(ended), 'text/csv')} disabled={!ended.length}>⬇ Export all (CSV)</Btn>
      </PageHead>

      <Tiles>
        <Tile label="Classes" value={agg.classes} />
        <Tile label="Total viewers" value={agg.totalViewers} sub="unique, per class summed" />
        <Tile label="Peak viewers" value={agg.peakViewers} sub="highest at once" />
        <Tile label="Avg viewers / class" value={agg.avgViewersPerClass} />
        <Tile label="Avg watch time" value={agg.avgWatchSec ? formatDuration(agg.avgWatchSec) : '—'} />
        <Tile label="Stream uptime" value={agg.classes ? `${agg.avgUptimePct}%` : '—'} sub="average" />
        <Tile label="Reconnects" value={agg.reconnects} tone={agg.reconnects > 5 ? 'warn' : undefined} />
        <Tile label="Playback failures" value={agg.playbackFailures} tone={agg.playbackFailures ? 'warn' : undefined} />
        <Tile label="Audio failures" value={agg.audioFailures} tone={agg.audioFailures ? 'warn' : undefined} />
      </Tiles>

      {ended.length === 0 ? <Card><Empty>Analytics appear after your first completed live class.</Empty></Card> : (
        <Grid>
          <Card title="Viewers per class">
            <ResponsiveContainer width="100%" height={220}><BarChart data={perClass}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={axis} /><YAxis tick={axis} allowDecimals={false} /><Tooltip contentStyle={tip} /><Bar dataKey="joined" name="Joined" fill="#d97706" radius={[5, 5, 0, 0]} /><Bar dataKey="peak" name="Peak" fill="#78350f" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer>
          </Card>
          <Card title="Average watch time (minutes) and uptime (%)">
            <ResponsiveContainer width="100%" height={220}><LineChart data={perClass}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={axis} /><YAxis tick={axis} /><Tooltip contentStyle={tip} /><Line type="monotone" dataKey="watchMin" name="Watch (min)" stroke="#d97706" strokeWidth={2} /><Line type="monotone" dataKey="uptime" name="Uptime %" stroke="#16a34a" strokeWidth={2} /></LineChart></ResponsiveContainer>
          </Card>
        </Grid>
      )}

      <Card title="Class history">
        {historyList.length === 0 ? <Empty>No classes yet.</Empty> : (
          <TableScroll>
            <Table>
              <thead><tr><th>Class</th><th>Date</th><th>Joined</th><th>Peak</th><th>Avg watch</th><th>Uptime</th><th>Bitrate</th><th>Dropped</th><th>Reconnects</th><th>Audio fails</th><th>Playback fails</th><th /></tr></thead>
              <tbody>
                {historyList.map(s => (
                  <tr key={s.id}>
                    <td><strong>{s.title}</strong></td><td>{fmtTime(s.startedAt || s.scheduledFor)}</td>
                    {s.summary ? (<><td>{s.summary.totalViewers}</td><td>{s.summary.peakViewers}</td><td>{formatDuration(s.summary.avgWatchSec)}</td><td>{s.summary.uptimePct}%</td><td>{s.summary.avgBitrateKbps} kbps</td><td>{s.summary.droppedFrames}</td><td>{s.summary.reconnects}</td><td>{s.summary.audioFailures}</td><td>{s.summary.playbackFailures}</td></>) : <td colSpan={9}><Small>{s.status === 'cancelled' ? 'Cancelled' : 'No data'}</Small></td>}
                    <td><Btn $sm onClick={() => setParams({ class: s.id })}>Details</Btn></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>

      {selected && (
        <Card title={`Details — ${selected.title}`} actions={<BtnRow><Btn $sm onClick={() => downloadFile(`report-${selected.id}.json`, JSON.stringify(sessionReport(selected, data), null, 2), 'application/json')}>⬇ Report (JSON)</Btn><Btn $sm onClick={() => window.print()}>🖨 Print</Btn><Btn $sm onClick={() => setParams({})}>Close</Btn></BtnRow>}>
          {selected.summary && (
            <Tiles style={{ marginBottom: '1rem' }}>
              <Tile label="Joined" value={selected.summary.totalViewers} /><Tile label="Peak" value={selected.summary.peakViewers} />
              <Tile label="Length" value={formatDuration(selected.summary.durationSec)} /><Tile label="Uptime" value={`${selected.summary.uptimePct}%`} sub={formatDuration(selected.summary.uptimeSec)} />
              <Tile label="Avg bitrate" value={selected.summary.avgBitrateKbps} sub="kbps" /><Tile label="Dropped frames" value={selected.summary.droppedFrames} />
              <Tile label="Reconnects" value={selected.summary.reconnects} /><Tile label="Freezes" value={selected.summary.freezes} />
              <Tile label="Audio failures" value={selected.summary.audioFailures} /><Tile label="Buffering events" value={selected.summary.bufferEvents} />
            </Tiles>
          )}
          {timeline.length > 1 ? (
            <Grid>
              <div><Small>Viewers over time</Small><ResponsiveContainer width="100%" height={180}><LineChart data={timeline}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="t" tick={axis} minTickGap={30} /><YAxis tick={axis} allowDecimals={false} /><Tooltip contentStyle={tip} /><Line type="stepAfter" dataKey="viewers" stroke="#d97706" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
              <div><Small>Bitrate (kbps) and frame rate</Small><ResponsiveContainer width="100%" height={180}><LineChart data={timeline}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="t" tick={axis} minTickGap={30} /><YAxis tick={axis} /><Tooltip contentStyle={tip} /><Line type="monotone" dataKey="bitrate" name="kbps" stroke="#78350f" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="fps" name="fps" stroke="#16a34a" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>
            </Grid>
          ) : <Small>No time-series samples were recorded for this class.</Small>}
          <Small style={{ display: 'block', marginTop: '0.6rem' }}>Started {fmtTime(selected.startedAt)} · ended {fmtTime(toMs(selected.endedAt))}{selected.endReason ? ` (${selected.endReason})` : ''}</Small>
        </Card>
      )}
    </Page>
  );
}
