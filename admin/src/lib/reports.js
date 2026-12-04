import { toMs } from '../ui';

export function downloadFile(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function summariesCsv(sessions) {
  const head = ['Title', 'Instructor', 'Started', 'Ended', 'Joined', 'Peak viewers', 'Avg watch (s)', 'Length (s)', 'Uptime %', 'Avg bitrate (kbps)', 'Dropped frames', 'Reconnects', 'Freezes', 'Audio failures', 'Playback failures'];
  const rows = sessions.map(s => [s.title, s.instructor, s.startedAt ? new Date(s.startedAt).toISOString() : '', toMs(s.endedAt) ? new Date(toMs(s.endedAt)).toISOString() : '',
    s.summary.totalViewers, s.summary.peakViewers, s.summary.avgWatchSec, s.summary.durationSec, s.summary.uptimePct, s.summary.avgBitrateKbps, s.summary.droppedFrames, s.summary.reconnects, s.summary.freezes, s.summary.audioFailures, s.summary.playbackFailures]);
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
}

/** A full diagnostic report for one class: summary, attendance, problems reported, and the measurement series. */
export function sessionReport(session, data) {
  return {
    generatedAt: new Date().toISOString(),
    class: { id: session.id, title: session.title, instructor: session.instructor, status: session.status, startedAt: session.startedAt, endedAt: toMs(session.endedAt), endReason: session.endReason || null },
    summary: session.summary || null,
    attendance: data.attendees.rows.map(a => ({ name: a.name, joinedAt: toMs(a.joinedAt), leftAt: toMs(a.lastLeftAt), visits: a.joins, watchSeconds: Math.round((a.watchMs || 0) / 1000) })),
    playbackProblems: data.issues.rows.map(i => ({ name: i.name, kind: i.kind, details: i.details, at: toMs(i.createdAt) })),
    samples: data.samples.rows.map(r => ({ at: r.at, viewers: r.viewers, bitrateKbps: r.bitrateKbps, fps: r.fps, rttMs: r.rttMs, lossPct: r.lossPct, droppedFrames: r.droppedFrames, healthScore: r.healthScore })),
    feedback: data.feedback.rows.map(f => ({ rating: f.rating, comment: f.comment || '' })),
  };
}
