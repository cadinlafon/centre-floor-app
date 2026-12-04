// The camera/microphone side of a live class: connects to LiveKit, publishes the
// camera and a processed microphone, watches their health, and recovers on its own.
// It has no React in it — `subscribe()` gives a snapshot that a provider turns into UI —
// and the browser pieces (cameras, mic, audio engine) can be swapped for fakes in tests.

import {
  Room, RoomEvent, ParticipantEvent, Track, LocalAudioTrack, VideoPresets, createLocalVideoTrack,
} from 'livekit-client';
import { BROADCAST_PRESETS, DEFAULT_PRESET_ID, STATS_SAMPLE_MS } from '@shared/features/live/shared/constants.js';
import { computeStreamHealth, FreezeDetector, AudioWatch } from '@shared/features/live/shared/health.js';

const RECOVER_DELAYS_MS = [2000, 4000, 8000, 15000, 30000, 30000, 60000, 60000];

export const defaultMedia = {
  /** A camera track configured from the chosen device/preset. */
  createVideoTrack: ({ deviceId, facingMode, width, height, fps }) => createLocalVideoTrack({
    deviceId: deviceId ? { exact: deviceId } : undefined, facingMode: deviceId ? undefined : facingMode,
    resolution: { width, height, frameRate: fps },
  }),
  getAudioStream: ({ deviceId }) => navigator.mediaDevices.getUserMedia({
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  }),
  enumerateDevices: () => navigator.mediaDevices.enumerateDevices(),
  createAudioContext: () => new (window.AudioContext || window.webkitAudioContext)(),
};

export function friendlyMediaError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || /permission/i.test(err?.message || '')) {
    return 'Camera or microphone access was blocked. On iPhone: Settings → Safari → Camera / Microphone → Allow (or tap “aA” in the address bar → Website Settings), then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'That camera or microphone isn’t available. Pick another one.';
  if (name === 'NotReadableError') return 'Another app is using the camera or microphone. Close it and try again.';
  return err?.message || 'Couldn’t start the camera.';
}

const initialState = () => ({
  phase: 'idle',               // idle | connecting | live | reconnecting | dropped
  error: '',
  camera: 1,                   // which camera angle this device is (1 = main, 2-3 = extra angles)
  cameras: [], mics: [], speakers: [],
  cameraId: '', micId: '', facing: 'user', presetId: DEFAULT_PRESET_ID, orientation: 'auto',
  width: 0, height: 0, fps: 0, bitrateKbps: 0, framesSent: 0, droppedFrames: 0, qualityLimit: 'none', lossPct: null, rttMs: null,
  quality: 'unknown',
  frozen: false,
  audio: { level: 0, muted: false, gain: 1, monitoring: false, silent: false, noisy: false, available: true },
  health: { level: 'down', score: 0, reasons: [] },
  counters: { reconnects: 0, freezes: 0, audioFailures: 0 },
  capabilities: { brightness: null, exposureCompensation: null },
  history: { bitrate: [], fps: [] },   // recent readings for the trend charts
  startedAt: null, recoverAttempt: 0,
});

export class Broadcaster {
  constructor({ getToken, media = defaultMedia, autoRecover = true, onEvent = () => {}, onSample = () => {} } = {}) {
    this.getToken = getToken;           // async (cameraNumber) → { url, token }
    this.media = media;
    this.autoRecover = autoRecover;
    this.onEvent = onEvent;             // ({type, message, level}) → for the activity log / alerts
    this.onSample = onSample;           // periodic measurements for analytics
    this.context = {};                  // whatever the host app wants handed back to those callbacks (class, admin…)
    this.state = initialState();
    this.snapshot = this.state;
    this.listeners = new Set();
    this.room = null; this.videoTrack = null; this.audioTrack = null; this.preview = null;
    this.ctx = null; this.audioNodes = null; this.micStream = null;
    this.timers = []; this.stopping = false; this.recovering = false;
    this.freeze = new FreezeDetector(4000);
    this.audioWatch = new AudioWatch();
    this.last = { bytes: 0, at: 0, framesSent: 0 };
    this.lastSampleAt = 0;
    this.wasFrozen = false; this.wasSilent = false;
    this.subscribe = this.subscribe.bind(this);
    this.getSnapshot = this.getSnapshot.bind(this);
  }

  setContext(context) { this.context = context || {}; }

  // ── observable state ────────────────────────────────────────────────────
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  getSnapshot() { return this.snapshot; }
  #set(patch) {
    this.state = { ...this.state, ...patch };
    this.snapshot = this.state;
    this.listeners.forEach(fn => fn());
  }
  #setAudio(patch) { this.#set({ audio: { ...this.state.audio, ...patch } }); }
  #emit(type, message, level = 'info') { try { this.onEvent({ type, message, level }, this.context); } catch { /* never let logging break the broadcast */ } }
  get preset() { return BROADCAST_PRESETS.find(p => p.id === this.state.presetId) || BROADCAST_PRESETS[2]; }

  /** Show the camera in a <video>. Safe to call before or after starting. */
  attachPreview(el) {
    this.preview = el || null;
    if (el && this.videoTrack) this.videoTrack.attach(el);
  }

  // ── devices ─────────────────────────────────────────────────────────────
  async refreshDevices() {
    try {
      const list = await this.media.enumerateDevices();
      const pick = (kind) => list.filter(d => d.kind === kind && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `${kind === 'videoinput' ? 'Camera' : kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${i + 1}` }));
      this.#set({ cameras: pick('videoinput'), mics: pick('audioinput'), speakers: pick('audiooutput') });
    } catch { /* device listing is a convenience */ }
  }

  // ── going on air ────────────────────────────────────────────────────────
  async start({ camera = 1 } = {}) {
    if (['connecting', 'live', 'reconnecting'].includes(this.state.phase)) return;
    this.stopping = false;
    this.#set({ phase: 'connecting', error: '', camera, counters: this.state.counters });
    try {
      await this.#connectAndPublish(camera);
      this.#set({ phase: 'live', startedAt: Date.now(), recoverAttempt: 0 });
      this.#startTimers();
      await this.refreshDevices();
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
        this.onDeviceChange = () => this.refreshDevices();
        navigator.mediaDevices.addEventListener('devicechange', this.onDeviceChange);
      }
    } catch (err) {
      console.error('Starting the broadcast failed', err);
      await this.#teardown();
      this.#set({ phase: 'idle', error: friendlyMediaError(err) });
      throw err;
    }
  }

  async #connectAndPublish(camera) {
    const { url, token } = await this.getToken(camera);
    const preset = this.preset;
    const room = new Room({
      publishDefaults: { videoEncoding: { maxBitrate: preset.kbps * 1000, maxFramerate: preset.fps }, simulcast: true, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360], dtx: true, red: true },
      // Dynacast would pause the encoder whenever nobody is watching — which would look exactly like a
      // frozen camera to the monitoring below (and delay the first frame for the next person to join).
      dynacast: false,
    });
    this.room = room;
    room.on(RoomEvent.Reconnecting, () => { if (this.state.phase === 'live') this.#set({ phase: 'reconnecting' }); });
    room.on(RoomEvent.Reconnected, () => { this.#set({ phase: 'live' }); this.#count('reconnects'); this.#emit('reconnected', 'Connection restored', 'info'); });
    room.on(RoomEvent.Disconnected, () => { if (!this.stopping && this.room === room) this.#onDropped(); });
    room.localParticipant.on(ParticipantEvent.ConnectionQualityChanged, (q) => this.#set({ quality: q }));

    await room.connect(url, token);
    await this.#publishVideo();
    if (camera === 1) await this.#publishAudio();
    else this.#setAudio({ available: false });
  }

  async #publishVideo() {
    const preset = this.preset;
    const portrait = this.state.orientation === 'portrait';
    const track = await this.media.createVideoTrack({
      deviceId: this.state.cameraId, facingMode: this.state.facing,
      width: portrait ? preset.height : preset.width, height: portrait ? preset.width : preset.height, fps: preset.fps,
    });
    this.videoTrack = track;
    if (this.preview) track.attach(this.preview);
    await this.room.localParticipant.publishTrack(track, {
      source: Track.Source.Camera, videoEncoding: { maxBitrate: preset.kbps * 1000, maxFramerate: preset.fps }, simulcast: true,
    });
    const settings = track.mediaStreamTrack?.getSettings?.() || {};
    this.#set({ width: settings.width || preset.width, height: settings.height || preset.height, cameraId: settings.deviceId || this.state.cameraId });
    this.#readCapabilities();
  }

  #readCapabilities() {
    const mst = this.videoTrack?.mediaStreamTrack;
    const caps = mst?.getCapabilities?.() || {};
    const settings = mst?.getSettings?.() || {};
    const range = (key) => (caps[key] && typeof caps[key].min === 'number' ? { min: caps[key].min, max: caps[key].max, step: caps[key].step || (caps[key].max - caps[key].min) / 100, value: settings[key] ?? caps[key].min } : null);
    this.#set({ capabilities: { brightness: range('brightness'), exposureCompensation: range('exposureCompensation') } });
  }

  async #publishAudio() {
    this.micStream = await this.media.getAudioStream({ deviceId: this.state.micId });
    const ctx = this.media.createAudioContext();
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const source = ctx.createMediaStreamSource(this.micStream);
    const gain = ctx.createGain(); gain.gain.value = this.state.audio.gain;
    const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
    const dest = ctx.createMediaStreamDestination();
    const monitor = ctx.createGain(); monitor.gain.value = this.state.audio.monitoring ? 1 : 0;
    source.connect(gain); gain.connect(analyser); gain.connect(dest); gain.connect(monitor); monitor.connect(ctx.destination);
    this.ctx = ctx; this.audioNodes = { source, gain, analyser, dest, monitor, buffer: new Float32Array(analyser.fftSize) };

    this.audioTrack = new LocalAudioTrack(dest.stream.getAudioTracks()[0]);
    await this.room.localParticipant.publishTrack(this.audioTrack, { source: Track.Source.Microphone });
    if (this.state.audio.muted) await this.audioTrack.mute();
    this.#setAudio({ available: true, silent: false, noisy: false });
  }

  // ── controls ────────────────────────────────────────────────────────────
  async setCamera(deviceId) {
    this.#set({ cameraId: deviceId });
    if (this.videoTrack) await this.#restartVideo();
  }

  async flipCamera() {
    this.#set({ facing: this.state.facing === 'user' ? 'environment' : 'user', cameraId: '' });
    if (this.videoTrack) await this.#restartVideo();
  }

  async setPreset(id) {
    this.#set({ presetId: id });
    if (this.videoTrack) await this.#republishVideo();
  }

  async setOrientation(orientation) {
    this.#set({ orientation });
    if (this.videoTrack) await this.#restartVideo();
  }

  async #restartVideo() {
    const preset = this.preset;
    const portrait = this.state.orientation === 'portrait';
    try {
      await this.videoTrack.restartTrack({
        deviceId: this.state.cameraId ? { exact: this.state.cameraId } : undefined, facingMode: this.state.cameraId ? undefined : this.state.facing,
        resolution: { width: portrait ? preset.height : preset.width, height: portrait ? preset.width : preset.height, frameRate: preset.fps },
      });
      const settings = this.videoTrack.mediaStreamTrack?.getSettings?.() || {};
      this.#set({ width: settings.width || preset.width, height: settings.height || preset.height, cameraId: settings.deviceId || this.state.cameraId, error: '' });
      this.#readCapabilities();
    } catch (err) { this.#set({ error: friendlyMediaError(err) }); }
  }

  /** A new quality preset changes the encoder's bitrate target, which needs a fresh publication. */
  async #republishVideo() {
    try {
      if (this.videoTrack) {
        await this.room.localParticipant.unpublishTrack(this.videoTrack, true);
        this.videoTrack = null;
      }
      await this.#publishVideo();
      this.freeze.reset();
      this.#emit('preset', `Video quality changed to ${this.preset.label}`, 'info');
    } catch (err) { this.#set({ error: friendlyMediaError(err) }); }
  }

  async setMicDevice(deviceId) {
    this.#set({ micId: deviceId });
    if (!this.audioTrack) return;
    try {
      await this.room.localParticipant.unpublishTrack(this.audioTrack, true);
      this.#closeAudioGraph();
      await this.#publishAudio();
    } catch (err) { this.#set({ error: friendlyMediaError(err) }); }
  }

  setGain(value) {
    const gain = Math.max(0, Math.min(2, value));
    if (this.audioNodes) this.audioNodes.gain.gain.value = gain;
    this.#setAudio({ gain });
  }

  async setMuted(muted) {
    this.#setAudio({ muted });
    try { await (muted ? this.audioTrack?.mute() : this.audioTrack?.unmute()); } catch { /* UI already reflects it */ }
  }

  /** Hear your own microphone (use headphones, or it will echo). */
  setMonitoring(on) {
    if (this.audioNodes) this.audioNodes.monitor.gain.value = on ? 1 : 0;
    this.#setAudio({ monitoring: on });
  }

  async setImageSetting(key, value) {
    const mst = this.videoTrack?.mediaStreamTrack;
    if (!mst?.applyConstraints) return;
    try {
      await mst.applyConstraints({ advanced: [{ [key]: value }] });
      this.#readCapabilities();
    } catch { /* not every device honours it — the control just doesn't move */ }
  }

  // ── monitoring ──────────────────────────────────────────────────────────
  #startTimers() {
    this.last = { bytes: 0, at: 0, framesSent: 0 };
    this.lastSampleAt = Date.now();
    this.timers.push(setInterval(() => this.#tickAudio(), 200));
    this.timers.push(setInterval(() => this.#tickStats(), 2000));
  }

  #tickAudio() {
    const n = this.audioNodes;
    if (!n) return;
    n.analyser.getFloatTimeDomainData(n.buffer);
    let sum = 0;
    for (let i = 0; i < n.buffer.length; i++) sum += n.buffer[i] * n.buffer[i];
    const rms = Math.sqrt(sum / n.buffer.length);
    const level = Math.min(1, rms * 3);                   // a speaking voice sits around 0.1–0.4 on this scale
    const { silent, noisy } = this.audioWatch.update(rms, Date.now(), { muted: this.state.audio.muted });
    if (silent && !this.wasSilent) { this.#count('audioFailures'); this.#emit('audio-failure', 'No audio is coming from the microphone', 'error'); }
    this.wasSilent = silent;
    this.#setAudio({ level, silent, noisy });
  }

  async #tickStats() {
    if (!this.videoTrack) return;
    let stats;
    try { stats = await this.videoTrack.getSenderStats(); } catch { return; }
    if (!stats?.length) return;
    const now = Date.now();
    const top = stats.reduce((a, b) => ((b.frameWidth || 0) > (a.frameWidth || 0) ? b : a), stats[0]);
    const bytes = stats.reduce((n, s) => n + (s.bytesSent || 0), 0);
    const framesSent = stats.reduce((n, s) => n + (s.framesSent || 0), 0);
    const dt = (now - (this.last.at || now)) / 1000;
    const bitrateKbps = this.last.at && dt > 0 ? Math.max(0, Math.round(((bytes - this.last.bytes) * 8) / 1000 / dt)) : this.state.bitrateKbps;
    this.last = { bytes, at: now, framesSent };

    const frozen = this.freeze.update(framesSent, now);
    if (frozen && !this.wasFrozen) { this.#count('freezes'); this.#emit('video-freeze', 'The video stopped updating', 'error'); }
    this.wasFrozen = frozen;

    const lost = stats.reduce((n, s) => n + (s.packetsLost || 0), 0);
    const sent = stats.reduce((n, s) => n + (s.packetsSent || 0), 0);
    const lossPct = sent ? (lost / (sent + lost)) * 100 : null;
    const rttMs = top.roundTripTime != null ? top.roundTripTime * 1000 : this.state.rttMs;
    // "Dropped" = frames the camera produced that never went out (approximate: capture rate × time − frames sent).
    const targetFps = this.preset.fps;

    const connected = ['live', 'reconnecting'].includes(this.state.phase);
    const health = computeStreamHealth({
      connected: this.state.phase !== 'dropped' && connected, quality: this.state.quality, fps: top.framesPerSecond, targetFps,
      bitrateKbps, targetKbps: this.preset.kbps, frozen, audioFailed: this.state.audio.silent && !this.state.audio.muted, lossPct, rttMs,
    });
    this.#set({
      width: top.frameWidth || this.state.width, height: top.frameHeight || this.state.height, fps: Math.round(top.framesPerSecond || 0),
      bitrateKbps, framesSent, qualityLimit: top.qualityLimitationReason || 'none', lossPct, rttMs, frozen, health,
      history: { bitrate: [...this.state.history.bitrate.slice(-39), bitrateKbps], fps: [...this.state.history.fps.slice(-39), Math.round(top.framesPerSecond || 0)] },
    });

    if (now - this.lastSampleAt >= STATS_SAMPLE_MS) {
      this.lastSampleAt = now;
      const expected = Math.round(((now - (this.state.startedAt || now)) / 1000) * targetFps);
      const dropped = Math.max(0, expected - framesSent);
      this.#set({ droppedFrames: dropped });
      try { this.onSample({ at: now, bitrateKbps, fps: this.state.fps, width: this.state.width, height: this.state.height, droppedFrames: dropped, quality: this.state.quality, healthScore: health.score, rttMs: rttMs == null ? null : Math.round(rttMs), lossPct: lossPct == null ? null : Math.round(lossPct * 10) / 10, audioLevel: Math.round(this.state.audio.level * 100) / 100 }, this.state, this.context); } catch { /* ignore */ }
    }
  }

  #count(key) { this.#set({ counters: { ...this.state.counters, [key]: this.state.counters[key] + 1 } }); this.#emit(`count:${key}`, '', 'debug'); }

  // ── recovery ────────────────────────────────────────────────────────────
  #onDropped() {
    this.#set({ phase: 'dropped', health: computeStreamHealth({ connected: false }) });
    this.#emit('disconnected', 'The broadcast lost its connection', 'error');
    if (this.autoRecover) this.#recover();
  }

  async #recover() {
    if (this.recovering) return;
    this.recovering = true;
    for (let attempt = 0; attempt < RECOVER_DELAYS_MS.length && !this.stopping; attempt++) {
      this.#set({ recoverAttempt: attempt + 1 });
      await new Promise(r => setTimeout(r, RECOVER_DELAYS_MS[attempt]));
      if (this.stopping) break;
      try {
        await this.#teardown({ keepStopFlag: true });
        this.#set({ phase: 'connecting' });
        await this.#connectAndPublish(this.state.camera);
        this.#set({ phase: 'live', recoverAttempt: 0 });
        this.#startTimers();
        this.#count('reconnects');
        this.#emit('recovered', `Broadcast restored automatically (attempt ${attempt + 1})`, 'info');
        this.recovering = false;
        return;
      } catch (err) {
        console.warn('Recovery attempt failed', attempt + 1, err);
        this.#set({ phase: 'dropped' });
      }
    }
    this.recovering = false;
    if (!this.stopping) this.#emit('recovery-failed', 'Could not restore the broadcast automatically', 'error');
  }

  /** Manual retry button. */
  async resume() {
    this.stopping = false;
    this.recovering = false;
    await this.#teardown({ keepStopFlag: true });
    this.#set({ phase: 'idle' });
    return this.start({ camera: this.state.camera });
  }

  // ── stopping ────────────────────────────────────────────────────────────
  #closeAudioGraph() {
    try { this.audioNodes?.source.disconnect(); this.audioNodes?.gain.disconnect(); this.audioNodes?.monitor.disconnect(); } catch { /* already gone */ }
    this.micStream?.getTracks().forEach(t => t.stop());
    this.ctx?.close?.().catch?.(() => {});
    this.ctx = null; this.audioNodes = null; this.micStream = null; this.audioTrack = null;
  }

  async #teardown({ keepStopFlag = false } = {}) {
    this.timers.forEach(clearInterval); this.timers = [];
    if (this.onDeviceChange) { navigator.mediaDevices?.removeEventListener?.('devicechange', this.onDeviceChange); this.onDeviceChange = null; }
    const room = this.room; this.room = null;
    if (!keepStopFlag) this.stopping = true;
    if (room) { room.removeAllListeners(); try { await room.disconnect(); } catch { /* already disconnected */ } }
    this.videoTrack?.stop(); this.videoTrack = null;
    this.audioTrack?.stop?.();
    this.#closeAudioGraph();
    this.freeze.reset(); this.audioWatch = new AudioWatch();
    this.wasFrozen = false; this.wasSilent = false;
  }

  async stop() {
    this.stopping = true;
    await this.#teardown();
    this.#set({ phase: 'idle', startedAt: null, fps: 0, bitrateKbps: 0, history: { bitrate: [], fps: [] }, frozen: false, quality: 'unknown', recoverAttempt: 0, health: computeStreamHealth({ connected: false }), audio: { ...this.state.audio, level: 0, silent: false, noisy: false } });
  }
}
