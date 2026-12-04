import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStreamHealth, FreezeDetector, AudioWatch, avSyncSuspect, estimateLatencySeconds, viewerConnectionLevel, qualityScore } from '../src/features/live/shared/health.js';
import { summarizeSession, aggregateSummaries, formatDuration, formatBytes, onAirMsFromSamples } from '../src/features/live/shared/summary.js';
import { checkComment, containsBlockedWord } from '../src/features/live/shared/moderation.js';

test('health: good stream, degraded stream, poor stream, down', () => {
  assert.equal(computeStreamHealth({ quality: 'excellent', fps: 30, bitrateKbps: 2400, targetKbps: 2500 }).level, 'good');
  const degraded = computeStreamHealth({ quality: 'good', fps: 12, targetFps: 30 });
  assert.equal(degraded.level, 'degraded'); assert.match(degraded.reasons.join(), /frame rate/i);
  assert.equal(computeStreamHealth({ quality: 'poor', frozen: true }).level, 'poor');
  assert.equal(computeStreamHealth({ connected: false }).level, 'down');
  assert.equal(computeStreamHealth({ quality: 'excellent', audioFailed: true }).level, 'degraded');
  assert.equal(computeStreamHealth({ quality: 'excellent', audioFailed: true, frozen: true }).level, 'poor');
});

test('health: score stays within 0-100 and unknown quality is neutral', () => {
  const worst = computeStreamHealth({ quality: 'lost', frozen: true, audioFailed: true, lossPct: 50, rttMs: 2000, fps: 1, bitrateKbps: 1, targetKbps: 2500 });
  assert.equal(worst.score, 0);
  assert.ok(qualityScore('???') > 0 && qualityScore('???') < 100);
});

test('FreezeDetector: moving frames never freeze; a stalled counter freezes after the threshold', () => {
  const d = new FreezeDetector(4000);
  assert.equal(d.update(10, 0), false);
  assert.equal(d.update(20, 1000), false);
  assert.equal(d.update(20, 4000), false);   // stalled 3 s — not yet
  assert.equal(d.update(20, 5000), true);    // stalled 4 s
  assert.equal(d.update(21, 5500), false);   // recovered
  assert.equal(d.update(null, 6000), false); // missing data is not a freeze
});

test('AudioWatch: silence while unmuted is a failure; muting is not', () => {
  const w = new AudioWatch({ silenceMs: 10_000 });
  let r;
  for (let t = 0; t <= 9000; t += 1000) r = w.update(0.0, t);
  assert.equal(r.silent, false);
  r = w.update(0.0, 10_000);
  assert.equal(r.silent, true);
  r = w.update(0.2, 11_000);                      // sound returns
  assert.equal(r.silent, false);
  for (let t = 12_000; t <= 40_000; t += 1000) r = w.update(0.0, t, { muted: true });
  assert.equal(r.silent, false);                  // muted for 28 s: fine
});

test('AudioWatch: steady loud hum is "noisy"; lively speech at the same volume is not', () => {
  const hum = new AudioWatch({ noiseMs: 12_000 });
  let r;
  for (let t = 0; t <= 14_000; t += 500) r = hum.update(0.4 + (t % 1000 ? 0.005 : 0), t);
  assert.equal(r.noisy, true);

  const speech = new AudioWatch({ noiseMs: 12_000 });
  for (let t = 0; t <= 14_000; t += 500) r = speech.update(t % 1500 === 0 ? 0.05 : 0.6, t);
  assert.equal(r.noisy, false);

  const quiet = new AudioWatch({ noiseMs: 12_000 });
  for (let t = 0; t <= 14_000; t += 500) r = quiet.update(0.05, t);
  assert.equal(r.noisy, false);
});

test('A/V sync suspicion and latency estimate', () => {
  assert.match(avSyncSuspect({ audioActive: true, videoFrozen: true, videoMoving: false }), /picture has stopped/);
  assert.match(avSyncSuspect({ audioActive: false, videoFrozen: false, videoMoving: true }), /no sound/);
  assert.equal(avSyncSuspect({ audioActive: true, videoFrozen: false, videoMoving: true }), '');
  const l = estimateLatencySeconds({ rttMs: 100, jitterBufferMs: 80 });
  assert.ok(l > 0.2 && l < 0.5);
});

test('viewer connection level', () => {
  assert.equal(viewerConnectionLevel({ online: false }), 'offline');
  assert.equal(viewerConnectionLevel({ state: 'error' }), 'poor');
  assert.equal(viewerConnectionLevel({ state: 'buffering' }), 'fair');
  assert.equal(viewerConnectionLevel({ state: 'playing', quality: 'excellent' }), 'good');
  assert.equal(viewerConnectionLevel({ state: 'playing', bufferCount: 4 }), 'fair');
});

test('onAirMsFromSamples: continuous samples count fully; a long gap (stream down) does not', () => {
  const steady = Array.from({ length: 7 }, (_, i) => ({ at: i * 10_000 }));            // 0..60s every 10s
  assert.equal(onAirMsFromSamples(steady), 70_000);
  const withOutage = [{ at: 0 }, { at: 10_000 }, { at: 20_000 }, { at: 620_000 }, { at: 630_000 }]; // 10-minute hole
  assert.ok(onAirMsFromSamples(withOutage) < 100_000);
  assert.equal(onAirMsFromSamples([]), 0);
});

test('summarizeSession: peaks, averages, totals, merged watch time', () => {
  const s = summarizeSession({
    startedAt: 0, endedAt: 3_600_000,
    samples: [{ at: 0, viewers: 3, bitrateKbps: 2000, droppedFrames: 5 }, { at: 10_000, viewers: 9, bitrateKbps: 2400, droppedFrames: 40 }, { at: 20_000, viewers: 6, bitrateKbps: 0, droppedFrames: 40 }],
    viewers: [{ uid: 'a', watchedMs: 600_000, errorCount: 1, bufferCount: 2 }, { uid: 'b', watchedMs: 1_800_000 }, { uid: 'c', watchedMs: 0 }],
    attendees: [{ uid: 'a', watchMs: 700_000 }, { uid: 'b' }, { uid: 'c' }, { uid: 'd', watchMs: 500_000 }],
    counters: { reconnects: 2, audioFailures: 1, onAirMs: 3_240_000 },
  });
  assert.equal(s.peakViewers, 9); assert.equal(s.totalViewers, 4);
  assert.equal(s.avgWatchSec, 1000);              // a: max(700,600)=700, b: 1800, d: 500 → mean 1000 s
  assert.equal(s.avgBitrateKbps, 2200);           // zero readings ignored
  assert.equal(s.droppedFrames, 40);              // running total → max
  assert.equal(s.uptimePct, 90); assert.equal(s.reconnects, 2); assert.equal(s.playbackFailures, 1);
});

test('summarizeSession: uptime falls back to the sample gaps, and never exceeds the class length', () => {
  const samples = Array.from({ length: 31 }, (_, i) => ({ at: i * 10_000, viewers: 1 })); // 5 minutes on air
  const s = summarizeSession({ startedAt: 0, endedAt: 600_000, samples });
  assert.equal(s.uptimePct, 52);                  // 310 s of 600 s
  const over = summarizeSession({ startedAt: 0, endedAt: 60_000, samples });
  assert.equal(over.uptimePct, 100);
});

test('summarizeSession: empty class is all zeros, no NaN', () => {
  const s = summarizeSession({ endedAt: 1000 });
  for (const v of Object.values(s)) assert.ok(Number.isFinite(v));
  assert.equal(s.peakViewers, 0);
});

test('aggregateSummaries and formatters', () => {
  const a = aggregateSummaries([{ totalViewers: 10, peakViewers: 8, avgWatchSec: 1000, uptimePct: 100 }, { totalViewers: 20, peakViewers: 15, avgWatchSec: 2000, uptimePct: 80 }, null]);
  assert.equal(a.classes, 2); assert.equal(a.totalViewers, 30); assert.equal(a.peakViewers, 15);
  assert.equal(a.avgWatchSec, 1500); assert.equal(a.avgUptimePct, 90);
  assert.equal(formatDuration(3725), '1:02:05'); assert.equal(formatDuration(65), '1:05');
  assert.equal(formatBytes(0), '0 B'); assert.equal(formatBytes(1536), '1.5 KB'); assert.equal(formatBytes(5 * 1024 ** 3), '5.0 GB');
});

test('moderation: blocks profanity and common dodges', () => {
  for (const bad of ['fuck', 'what the f*ck', 'sh1t', 'b.i.t.c.h', 'f u c k', 'fuuuuck', 'you bitches', 'SHIT!', 'f#ck', 'a$$hole'.replace('$$', 'ss')]) {
    assert.equal(containsBlockedWord(bad), true, `should block: ${bad}`);
  }
});

test('moderation: does NOT block innocent words that merely contain a bad one', () => {
  for (const fine of ['Scunthorpe', 'classic', 'class was great', 'Dickens', 'shiitake mushrooms', 'assist me', 'passion', 'therapist', 'grassland', 'Bastille day', 'cocktail', 'I love this burn!']) {
    assert.equal(containsBlockedWord(fine), false, `should allow: ${fine}`);
  }
});

test('moderation: length, spam, links and whitespace', () => {
  assert.equal(checkComment('Great class, thank you!').ok, true);
  assert.equal(checkComment('   ').ok, false);
  assert.equal(checkComment('aaaaaaaaaaaa').ok, false);
  assert.equal(checkComment('x'.repeat(301)).ok, false);
  assert.equal(checkComment('see https://a.com and https://b.com').ok, false);
  assert.equal(checkComment('see https://a.com').ok, true);
  assert.equal(checkComment('  lots   of   space ').text, 'lots of space');
});
