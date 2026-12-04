// Turns the raw numbers collected during a class into the figures shown on the
// analytics pages. Pure functions, so they behave the same wherever they run.

const sum = (list) => list.reduce((a, b) => a + b, 0);
const avg = (list) => (list.length ? sum(list) / list.length : 0);

/**
 * On-air time from the broadcaster's periodic samples: each gap between samples counts
 * as on-air unless it is longer than `maxGapMs` (then the stream was down in between).
 */
export function onAirMsFromSamples(samples, intervalMs = 10_000) {
  const times = samples.map(s => s.at).filter(n => typeof n === 'number').sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    total += gap <= intervalMs * 2.5 ? gap : intervalMs;
  }
  return total + (times.length ? intervalMs : 0);
}

/**
 * @param {object} p
 * @param {Array<{at:number, viewers:number, bitrateKbps?:number, droppedFrames?:number}>} p.samples  broadcaster samples
 * @param {Array<{id?:string, uid?:string, watchedMs?:number, errorCount?:number, bufferCount?:number}>} p.viewers  per-viewer heartbeat docs
 * @param {Array<{id?:string, uid?:string, watchMs?:number}>} p.attendees  who joined (server record)
 * @param {{reconnects?:number, audioFailures?:number, freezes?:number, onAirMs?:number}} p.counters
 * @param {number|null} p.startedAt  ms
 * @param {number} p.endedAt  ms
 */
export function summarizeSession({ samples = [], viewers = [], attendees = [], counters = {}, startedAt = null, endedAt }) {
  const wallMs = startedAt != null ? Math.max(0, endedAt - startedAt) : 0;
  const onAirMs = Math.min(wallMs || Infinity, counters.onAirMs ?? (samples.length ? onAirMsFromSamples(samples) : wallMs));

  // Watch time per person: the larger of what the server recorded (join → leave) and what the viewer's own heartbeat reported.
  const byUid = new Map();
  const keyOf = (x) => x.uid || x.id;
  for (const a of attendees) byUid.set(keyOf(a), a.watchMs || 0);
  for (const v of viewers) byUid.set(keyOf(v), Math.max(byUid.get(keyOf(v)) || 0, v.watchedMs || 0));
  const watch = [...byUid.values()].filter(ms => ms > 0);

  const bitrates = samples.map(s => s.bitrateKbps).filter(v => typeof v === 'number' && v > 0);
  // droppedFrames is reported as a running total, so the largest reading is the session total.
  const dropped = samples.reduce((max, s) => Math.max(max, s.droppedFrames || 0), 0);

  return {
    peakViewers: samples.reduce((max, s) => Math.max(max, s.viewers || 0), 0),
    totalViewers: attendees.length,
    avgWatchSec: Math.round(avg(watch) / 1000),
    durationSec: Math.round(wallMs / 1000),
    uptimeSec: Math.round(onAirMs / 1000),
    uptimePct: wallMs ? Math.min(100, Math.round((onAirMs / wallMs) * 100)) : 0,
    avgBitrateKbps: Math.round(avg(bitrates)),
    droppedFrames: dropped,
    reconnects: counters.reconnects || 0,
    audioFailures: counters.audioFailures || 0,
    freezes: counters.freezes || 0,
    playbackFailures: sum(viewers.map(v => v.errorCount || 0)),
    bufferEvents: sum(viewers.map(v => v.bufferCount || 0)),
  };
}

/** Roll many session summaries up for the historical view. */
export function aggregateSummaries(summaries) {
  const list = summaries.filter(Boolean);
  return {
    classes: list.length,
    totalViewers: sum(list.map(s => s.totalViewers || 0)),
    peakViewers: list.reduce((max, s) => Math.max(max, s.peakViewers || 0), 0),
    avgViewersPerClass: list.length ? Math.round(sum(list.map(s => s.totalViewers || 0)) / list.length) : 0,
    avgWatchSec: Math.round(avg(list.map(s => s.avgWatchSec || 0).filter(Boolean))),
    avgUptimePct: Math.round(avg(list.map(s => s.uptimePct || 0))),
    reconnects: sum(list.map(s => s.reconnects || 0)),
    playbackFailures: sum(list.map(s => s.playbackFailures || 0)),
    audioFailures: sum(list.map(s => s.audioFailures || 0)),
  };
}

export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}
