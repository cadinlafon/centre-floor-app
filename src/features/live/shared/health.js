// Pure helpers that judge how a stream is doing. No browser or network access
// in here on purpose, so they are easy to test and are used on both sides
// (the broadcaster measures; viewers and admins read the verdict).

/** LiveKit ConnectionQuality ('excellent' | 'good' | 'poor' | 'lost' | 'unknown') → 0-100. */
export function qualityScore(quality) {
  return { excellent: 100, good: 75, poor: 35, lost: 0 }[String(quality)] ?? 60;
}

/**
 * Overall stream health from what the broadcaster can measure.
 * Returns { level: 'good' | 'degraded' | 'poor' | 'down', score, reasons[] }.
 */
export function computeStreamHealth({
  connected = true, quality = 'unknown', fps = null, targetFps = 30, bitrateKbps = null, targetKbps = null,
  frozen = false, audioFailed = false, lossPct = null, rttMs = null,
} = {}) {
  const reasons = [];
  if (!connected) return { level: 'down', score: 0, reasons: ['Not connected to the streaming service'] };

  let score = qualityScore(quality);
  if (quality === 'poor') reasons.push('Weak connection');
  if (quality === 'lost') reasons.push('Connection lost');

  if (frozen) { score -= 45; reasons.push('Video appears frozen'); }
  if (audioFailed) { score -= 35; reasons.push('No audio is coming in'); }
  if (fps != null && targetFps && fps < targetFps * 0.6) { score -= 15; reasons.push(`Low frame rate (${Math.round(fps)} fps)`); }
  if (bitrateKbps != null && targetKbps && bitrateKbps < targetKbps * 0.4) { score -= 12; reasons.push('Bitrate is far below the target'); }
  if (lossPct != null && lossPct > 5) { score -= 15; reasons.push(`Packet loss ${lossPct.toFixed(1)}%`); }
  if (rttMs != null && rttMs > 500) { score -= 8; reasons.push(`High latency (${Math.round(rttMs)} ms)`); }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = score >= 70 ? 'good' : score >= 40 ? 'degraded' : 'poor';
  return { level, score, reasons };
}

/**
 * Notices when something that should be changing stops changing. Feed it a
 * counter (e.g. decoded frame count) and the time; it reports a freeze once the
 * counter hasn't advanced for `thresholdMs`.
 */
export class FreezeDetector {
  constructor(thresholdMs = 4000) {
    this.thresholdMs = thresholdMs;
    this.lastValue = null;
    this.lastChangeAt = null;
  }

  update(value, nowMs) {
    if (value == null) return false;
    if (this.lastValue === null || value !== this.lastValue) {
      this.lastValue = value;
      this.lastChangeAt = nowMs;
      return false;
    }
    return nowMs - this.lastChangeAt >= this.thresholdMs;
  }

  reset() { this.lastValue = null; this.lastChangeAt = null; }
}

/**
 * Watches microphone levels (0..1). Flags:
 *  - silent:  no signal for `silenceMs` while the mic is supposed to be on  → audio failure
 *  - noisy:   loud AND steady for `noiseMs` (fan, hum, music bleed — speech varies a lot)
 * `muted` samples are ignored, so muting never counts as a failure.
 */
export class AudioWatch {
  constructor({ silenceMs = 10_000, noiseMs = 12_000, silenceLevel = 0.004, noiseLevel = 0.25, noiseVariance = 0.0015 } = {}) {
    Object.assign(this, { silenceMs, noiseMs, silenceLevel, noiseLevel, noiseVariance });
    this.silentSince = null;
    this.window = [];
  }

  update(level, nowMs, { muted = false } = {}) {
    if (muted) { this.silentSince = null; this.window = []; return { silent: false, noisy: false }; }

    if (level < this.silenceLevel) { this.silentSince ??= nowMs; } else { this.silentSince = null; }
    const silent = this.silentSince !== null && nowMs - this.silentSince >= this.silenceMs;

    this.window.push({ level, at: nowMs });
    while (this.window.length && nowMs - this.window[0].at > this.noiseMs) this.window.shift();
    let noisy = false;
    const span = this.window.length ? nowMs - this.window[0].at : 0;
    if (this.window.length >= 8 && span >= this.noiseMs * 0.9) {
      const mean = this.window.reduce((a, s) => a + s.level, 0) / this.window.length;
      const variance = this.window.reduce((a, s) => a + (s.level - mean) ** 2, 0) / this.window.length;
      noisy = mean >= this.noiseLevel && variance <= this.noiseVariance;
    }
    return { silent, noisy };
  }
}

/** Sound with no moving picture (or the reverse) usually means the two have drifted apart or one stalled. */
export function avSyncSuspect({ audioActive, videoFrozen, videoMoving }) {
  if (audioActive && videoFrozen) return 'Audio is playing but the picture has stopped.';
  if (!audioActive && videoMoving) return 'The picture is moving but there is no sound.';
  return '';
}

/** Rough "how far behind live" for a WebRTC viewer, in seconds. */
export function estimateLatencySeconds({ rttMs = 0, jitterBufferMs = 0 } = {}) {
  return Math.max(0, (rttMs / 2 + jitterBufferMs + 150) / 1000);
}

/** Viewer-side verdict from player facts. */
export function viewerConnectionLevel({ online = true, state = 'connecting', quality = 'unknown', bufferCount = 0 } = {}) {
  if (!online) return 'offline';
  if (state === 'error') return 'poor';
  if (quality === 'lost') return 'poor';
  if (quality === 'poor' || state === 'buffering' || state === 'reconnecting' || bufferCount >= 3) return 'fair';
  return 'good';
}
