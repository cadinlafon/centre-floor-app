// The member's side of a live class: asks the server to let them in, waits for the
// instructor if needed, connects to LiveKit, plays video + audio, keeps an eye on the
// quality of what's arriving and recovers by itself. No React in here — the provider
// turns `getSnapshot()` into UI — so the same engine drives the full player and the
// floating mini player.

import { Room, RoomEvent, ParticipantEvent, Track, VideoQuality } from 'livekit-client';
import { HEARTBEAT_MS, isHostIdentity, isSecondaryCamera } from './shared/constants.js';
import { avSyncSuspect, estimateLatencySeconds, FreezeDetector, viewerConnectionLevel } from './shared/health.js';

const POLL_MS = 10_000;

/** Bits per second between two WebRTC receiver-stat samples (livekit-client doesn't export its own helper). */
function computeBitrate(now, prev) {
  if (!prev || now.bytesReceived == null || prev.bytesReceived == null) return 0;
  const dt = (now.timestamp - prev.timestamp) / 1000;
  return dt > 0 ? Math.max(0, ((now.bytesReceived - prev.bytesReceived) * 8) / dt) : 0;
}
const MAX_RECONNECTS = 6;

const QUALITY_MAP = { low: VideoQuality.LOW, medium: VideoQuality.MEDIUM, high: VideoQuality.HIGH };

const initialState = () => ({
  status: 'idle',            // idle | connecting | waiting | playing | buffering | reconnecting | ended | error
  endReason: '',             // ended | cancelled | removed
  error: '', errorCode: '',
  sessionId: null, session: null,
  hasVideo: false, hasAudio: false, hostPresent: false,
  quality: 'auto', lowData: false, audioOnly: false,
  volume: 1, muted: false, audioBlocked: false, sinkId: '',
  cameras: [], activeCamera: '',
  viewers: 0,
  connQuality: 'unknown',
  fps: 0, width: 0, height: 0, bitrateKbps: 0, packetLossPct: null, jitterBufferMs: 0, rttMs: null, latencySec: null,
  bufferCount: 0, errorCount: 0, reconnects: 0, freezeNow: false,
  audioOk: true, avSync: '', online: true, level: 'good',
  watchedMs: 0, startedWatchingAt: null,
});

export class ViewerEngine {
  constructor({ api, onHeartbeat = () => {}, storage = globalThis.localStorage } = {}) {
    this.api = api;                       // { join({sessionId, fresh}) → server answer, leave({sessionId}) }
    this.onHeartbeat = onHeartbeat;
    this.storage = storage;
    const saved = this.#loadPrefs();
    this.state = { ...initialState(), ...saved };
    this.snapshot = this.state;
    this.listeners = new Set();
    this.identity = { uid: null, name: '' };
    this.room = null; this.timers = []; this.pollTimer = null; this.disposed = false;
    this.videoPubs = new Map(); this.videoTracks = new Map(); this.audioTrack = null;
    this.freeze = new FreezeDetector(4000);
    this.last = { video: null, audioEnergy: null, audioFlatSince: null, tickAt: 0 };
    this.videoEl = document.createElement('video');
    Object.assign(this.videoEl, { playsInline: true, autoplay: true, muted: true });
    this.videoEl.setAttribute('playsinline', ''); this.videoEl.setAttribute('aria-label', 'Live class video');
    this.audioBox = document.createElement('div'); this.audioBox.style.display = 'none';
    document.body.appendChild(this.audioBox);
    this.subscribe = this.subscribe.bind(this);
    this.getSnapshot = this.getSnapshot.bind(this);
    this.onOnline = () => this.#set({ online: true }); this.onOffline = () => this.#set({ online: false });
    if (typeof window !== 'undefined') { window.addEventListener('online', this.onOnline); window.addEventListener('offline', this.onOffline); }
    this.state.online = typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  setIdentity(identity) { this.identity = identity || { uid: null, name: '' }; }

  // ── observable state ────────────────────────────────────────────────────
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  getSnapshot() { return this.snapshot; }
  #set(patch) {
    this.state = { ...this.state, ...patch };
    this.snapshot = this.state;
    this.listeners.forEach(fn => fn());
  }
  #loadPrefs() {
    try {
      const p = JSON.parse(this.storage?.getItem('live:viewer-prefs') || '{}');
      return { quality: p.quality || 'auto', lowData: Boolean(p.lowData), volume: typeof p.volume === 'number' ? p.volume : 1, muted: Boolean(p.muted) };
    } catch { return {}; }
  }
  #savePrefs() {
    try { this.storage?.setItem('live:viewer-prefs', JSON.stringify({ quality: this.state.quality, lowData: this.state.lowData, volume: this.state.volume, muted: this.state.muted })); } catch { /* prefs are a nicety */ }
  }
  get joined() { return Boolean(this.state.sessionId) && !['idle', 'ended'].includes(this.state.status); }

  /** Put the shared <video> inside `container` (or take it out with null). */
  mountVideo(container) {
    if (container && this.videoEl.parentElement !== container) container.appendChild(this.videoEl);
    if (!container && this.videoEl.parentElement) this.videoEl.remove();
  }

  // ── joining ─────────────────────────────────────────────────────────────
  async join(sessionId) {
    if (this.state.sessionId === sessionId && this.joined) return;
    await this.leave();
    this.#set({ ...initialState(), ...this.#loadPrefs(), online: this.state.online, sessionId, status: 'connecting' });
    await this.#ask(true);
  }

  async #ask(fresh) {
    const id = this.state.sessionId;
    if (!id || this.disposed) return;
    const started = performance.now();
    let data;
    try { data = await this.api.join({ sessionId: id, fresh }); } catch (err) {
      if (fresh) this.#set({ status: 'error', error: err.message || 'Couldn’t join the class.' });
      else this.#schedulePoll();
      return;
    }
    if (this.state.sessionId !== id) return;                       // left while asking
    this.#set({ rttMs: Math.round(performance.now() - started) });

    if (data.configured === false) return this.#set({ status: 'error', error: 'Live classes aren’t set up yet.' });
    if (data.ended) return this.#set({ status: 'ended', endReason: 'ended' });
    if (data.cancelled) return this.#set({ status: 'ended', endReason: 'cancelled', error: data.reason || '' });
    if (data.allowed === false) return this.#set({ status: 'error', error: 'This class isn’t available to your account.' });
    if (data.tooEarly) return this.#set({ status: 'error', error: 'The class hasn’t opened yet — try again when the countdown ends.' });

    this.#set({ session: data.session });
    if (data.needsCredits) {
      clearTimeout(this.pollTimer);
      return this.#set({ status: 'error', errorCode: 'credits', error: 'You’re out of class sessions. Buy more on the Billing page, then tap Try again.' });
    }
    if (data.live && data.token) await this.#connect(data);
    else if (!this.room) this.#set({ status: 'waiting', hostPresent: false });
    this.#schedulePoll();   // keeps asking while we're waiting for the instructor's video
  }

  #schedulePoll() {
    clearTimeout(this.pollTimer);
    if (this.disposed || !this.joined) return;
    this.pollTimer = setTimeout(() => { if (!this.room || this.state.status === 'waiting') this.#ask(false); }, POLL_MS);
  }

  // ── connecting ──────────────────────────────────────────────────────────
  async #connect({ url, token }) {
    if (this.room) return;
    const room = new Room({ adaptiveStream: true, dynacast: false });
    this.room = room;
    this.#set({ status: 'connecting' });

    room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => this.#onTrack(track, pub, participant));
    room.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => this.#onTrackGone(track, participant));
    room.on(RoomEvent.ParticipantConnected, () => this.#updateViewers());
    room.on(RoomEvent.ParticipantDisconnected, (p) => { this.#updateViewers(); if (isHostIdentity(p.identity)) this.#onHostGone(p); });
    room.on(RoomEvent.Reconnecting, () => this.#set({ status: 'reconnecting' }));
    room.on(RoomEvent.Reconnected, () => { this.#set({ status: this.state.hasVideo ? 'playing' : 'waiting', reconnects: this.state.reconnects + 1 }); });
    room.on(RoomEvent.Disconnected, () => { if (this.room === room && !this.disposed) this.#onLost(); });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => this.#set({ audioBlocked: !room.canPlaybackAudio }));
    room.localParticipant.on(ParticipantEvent.ConnectionQualityChanged, (q) => this.#set({ connQuality: q }));

    try {
      await room.connect(url, token);
    } catch (err) {
      console.error('Connecting to the class failed', err);
      this.room = null;
      this.#set({ errorCount: this.state.errorCount + 1 });
      this.#onLost();
      return;
    }
    this.#set({ audioBlocked: !room.canPlaybackAudio, startedWatchingAt: Date.now() });
    this.#updateViewers();
    // Anyone already publishing when we arrive is handled by TrackSubscribed events; if nothing shows up, keep asking.
    this.#startTimers();
    this.#schedulePoll();
  }

  #onTrack(track, pub, participant) {
    if (!isHostIdentity(participant.identity)) return;
    if (track.kind === Track.Kind.Video) {
      this.videoTracks.set(participant.identity, track);
      this.videoPubs.set(participant.identity, pub);
      const cameras = [...this.videoTracks.keys()].sort();
      const active = this.state.activeCamera && this.videoTracks.has(this.state.activeCamera) ? this.state.activeCamera : (cameras.find(c => !isSecondaryCamera(c)) || cameras[0]);
      this.#set({ cameras, activeCamera: active, hostPresent: true });
      this.#applyQuality();
      if (participant.identity === active) this.#showCamera(active);
    } else if (track.kind === Track.Kind.Audio && !isSecondaryCamera(participant.identity)) {
      this.audioTrack = track;
      const el = track.attach();
      el.volume = this.state.volume; el.muted = this.state.muted;
      this.audioBox.appendChild(el);
      this.#set({ hasAudio: true, hostPresent: true, audioBlocked: !this.room?.canPlaybackAudio });
    }
  }

  #showCamera(identity) {
    const track = this.videoTracks.get(identity);
    if (!track) return;
    for (const t of this.videoTracks.values()) t.detach(this.videoEl);
    track.attach(this.videoEl);
    this.videoEl.play?.().catch(() => {});
    this.freeze.reset();
    this.#set({ hasVideo: true, activeCamera: identity, status: 'playing' });
  }

  #onTrackGone(track, participant) {
    if (track.kind === Track.Kind.Video) {
      track.detach(this.videoEl);
      this.videoTracks.delete(participant.identity); this.videoPubs.delete(participant.identity);
      const cameras = [...this.videoTracks.keys()].sort();
      this.#set({ cameras });
      if (participant.identity === this.state.activeCamera) {
        if (cameras.length) this.#showCamera(cameras[0]);
        else this.#set({ hasVideo: false, status: 'waiting', activeCamera: '' });
      }
    } else if (track.kind === Track.Kind.Audio) {
      track.detach().forEach(el => el.remove());
      if (this.audioTrack === track) { this.audioTrack = null; this.#set({ hasAudio: false }); }
    }
  }

  #onHostGone(participant) {
    // Another camera angle leaving isn't a problem; the main one leaving means we wait for them.
    this.videoTracks.delete(participant.identity); this.videoPubs.delete(participant.identity);
    const cameras = [...this.videoTracks.keys()].sort();
    if (participant.identity === this.state.activeCamera) {
      if (cameras.length) this.#showCamera(cameras[0]);
      else this.#set({ hasVideo: false, hasAudio: false, hostPresent: false, status: 'waiting', cameras: [], activeCamera: '' });
    } else this.#set({ cameras });
  }

  #updateViewers() {
    if (!this.room) return;
    const others = [...this.room.remoteParticipants.values()].filter(p => !isHostIdentity(p.identity) && !String(p.identity).startsWith('EG_'));
    this.#set({ viewers: others.length + 1 });
  }

  /** The connection dropped for good: ask the server whether the class is still on and come back. */
  async #onLost() {
    if (this.disposed || !this.state.sessionId) return;
    this.#teardownRoom();
    const attempts = this.state.reconnects;
    if (attempts >= MAX_RECONNECTS) { this.#set({ status: 'error', error: 'We couldn’t keep the connection. Check your internet and press Reconnect.' }); return; }
    this.#set({ status: 'reconnecting', reconnects: attempts + 1, hasVideo: false, hasAudio: false });
    setTimeout(() => this.#ask(false), Math.min(1000 * 2 ** attempts, 15000));
  }

  /** Manual "Reconnect" button. */
  async reconnect() {
    const id = this.state.sessionId;
    if (!id) return;
    this.#teardownRoom();
    this.#set({ status: 'connecting', error: '', errorCode: '', reconnects: 0, hasVideo: false, hasAudio: false });
    await this.#ask(true);
  }

  // ── quality, audio and view controls ───────────────────────────────────
  setQuality(q) { this.#set({ quality: q }); this.#savePrefs(); this.#applyQuality(); }
  setLowData(on) { this.#set({ lowData: on }); this.#savePrefs(); this.#applyQuality(); }
  setAudioOnly(on) { this.#set({ audioOnly: on }); this.#applyQuality(); }

  #applyQuality() {
    const { quality, lowData, audioOnly } = this.state;
    for (const pub of this.videoPubs.values()) {
      try {
        pub.setSubscribed(!audioOnly);
        if (!audioOnly) pub.setVideoQuality(QUALITY_MAP[lowData ? 'low' : (quality === 'auto' ? 'high' : quality)]);
      } catch { /* the track may be mid-change */ }
    }
    if (audioOnly) this.#set({ hasVideo: false });
  }

  setVolume(v) {
    const volume = Math.max(0, Math.min(1, v));
    this.audioBox.querySelectorAll('audio').forEach(el => { el.volume = volume; });
    this.#set({ volume });
    if (volume > 0 && this.state.muted) this.setMuted(false); else this.#savePrefs();
  }

  setMuted(muted) {
    this.audioBox.querySelectorAll('audio').forEach(el => { el.muted = muted; });
    this.#set({ muted }); this.#savePrefs();
  }

  async startAudio() { try { await this.room?.startAudio(); this.#set({ audioBlocked: false }); } catch { /* needs a tap */ } }

  async setSink(deviceId) {
    try { await this.room?.switchActiveDevice('audiooutput', deviceId); this.#set({ sinkId: deviceId }); } catch { /* not supported on this browser */ }
  }

  switchCamera(identity) { if (this.videoTracks.has(identity)) this.#showCamera(identity); }

  /** Re-attach the audio and ask the browser to play it (the "audio recovery" button and the automatic retry). */
  async recoverAudio() {
    try {
      if (this.audioTrack) {
        this.audioTrack.detach().forEach(el => el.remove());
        const el = this.audioTrack.attach(); el.volume = this.state.volume; el.muted = this.state.muted; this.audioBox.appendChild(el);
      }
      await this.startAudio();
      this.last.audioFlatSince = null;
    } catch { /* the UI keeps showing the problem */ }
  }

  // ── monitoring ──────────────────────────────────────────────────────────
  #startTimers() {
    this.#stopTimers();
    this.last.tickAt = Date.now();
    this.timers.push(setInterval(() => this.#tickStats(), 2000));
    this.timers.push(setInterval(() => this.#heartbeat(), HEARTBEAT_MS));
  }
  #stopTimers() { this.timers.forEach(clearInterval); this.timers = []; }

  async #tickStats() {
    const now = Date.now();
    const dt = now - (this.last.tickAt || now);
    this.last.tickAt = now;
    if (['playing', 'buffering'].includes(this.state.status)) this.#set({ watchedMs: this.state.watchedMs + dt });

    const vTrack = this.videoTracks.get(this.state.activeCamera);
    let vs = null; let as = null;
    try { vs = await vTrack?.getReceiverStats?.(); } catch { /* stats are best-effort */ }
    try { as = await this.audioTrack?.getReceiverStats?.(); } catch { /* ditto */ }

    let patch = {};
    if (vs) {
      const bitrate = computeBitrate(vs, this.last.video || undefined);
      const frozen = this.freeze.update(vs.framesDecoded, now);
      const lossPct = vs.packetsReceived ? (vs.packetsLost / (vs.packetsReceived + vs.packetsLost)) * 100 : null;
      const jitterBufferMs = vs.jitterBufferDelay != null && vs.framesDecoded ? (vs.jitterBufferDelay / vs.framesDecoded) * 1000 : this.state.jitterBufferMs;
      const buffering = frozen && this.state.status === 'playing';
      patch = {
        fps: Math.round(vs.framesPerSecond || 0), width: vs.frameWidth || this.state.width, height: vs.frameHeight || this.state.height,
        bitrateKbps: Math.round((bitrate || 0) / 1000), packetLossPct: lossPct, jitterBufferMs: Math.round(jitterBufferMs), freezeNow: frozen,
        bufferCount: buffering ? this.state.bufferCount + 1 : this.state.bufferCount,
        ...(buffering ? { status: 'buffering' } : (this.state.status === 'buffering' && !frozen ? { status: 'playing' } : {})),
      };
      this.last.video = vs;
    }
    if (as && as.totalAudioEnergy != null) {
      const moved = this.last.audioEnergy != null && as.totalAudioEnergy > this.last.audioEnergy + 1e-9;
      this.last.audioEnergy = as.totalAudioEnergy;
      if (moved) this.last.audioFlatSince = null; else this.last.audioFlatSince ??= now;
      const flat = this.last.audioFlatSince != null && now - this.last.audioFlatSince > 8000;
      patch.audioOk = !flat;
      // "Audio recovery": if the browser stopped playing it, nudge it once in a while.
      if (this.audioTrack && !this.state.muted && flat && now - (this.last.recovered || 0) > 20000) { this.last.recovered = now; this.recoverAudio(); }
    }
    patch.latencySec = estimateLatencySeconds({ rttMs: this.state.rttMs || 0, jitterBufferMs: patch.jitterBufferMs ?? this.state.jitterBufferMs });
    const audioActive = this.state.hasAudio && (patch.audioOk ?? this.state.audioOk);
    patch.avSync = avSyncSuspect({ audioActive, videoFrozen: Boolean(patch.freezeNow), videoMoving: (patch.fps ?? this.state.fps) > 5 });
    this.#set(patch);
    this.#set({ level: viewerConnectionLevel({ online: this.state.online, state: this.state.status, quality: this.state.connQuality, bufferCount: this.state.bufferCount }) });
  }

  #heartbeat() {
    if (!this.joined || !this.state.sessionId) return;
    const s = this.state;
    try {
      this.onHeartbeat({
        sessionId: s.sessionId, uid: this.identity.uid, name: this.identity.name,
        data: {
          state: ({ idle: 'waiting', connecting: 'connecting', waiting: 'waiting', playing: 'playing', buffering: 'buffering', reconnecting: 'reconnecting', error: 'error', ended: 'error' })[s.status] || 'waiting',
          quality: s.connQuality, bufferCount: s.bufferCount, errorCount: s.errorCount, reconnects: s.reconnects,
          bitrateKbps: s.bitrateKbps, latencyMs: Math.round((s.latencySec || 0) * 1000), audioOk: Boolean(s.audioOk),
          lowData: s.lowData, audioOnly: s.audioOnly, watchedMs: Math.round(s.watchedMs), device: deviceLabel(),
        },
      });
    } catch { /* heartbeats must never break playback */ }
  }

  // ── leaving ─────────────────────────────────────────────────────────────
  #teardownRoom() {
    this.#stopTimers();
    const room = this.room; this.room = null;
    if (room) { room.removeAllListeners(); room.disconnect().catch?.(() => {}); }
    for (const t of this.videoTracks.values()) t.detach(this.videoEl);
    this.audioBox.replaceChildren();
    this.videoTracks.clear(); this.videoPubs.clear(); this.audioTrack = null;
    this.freeze.reset(); this.last = { video: null, audioEnergy: null, audioFlatSince: null, tickAt: 0 };
  }

  async leave() {
    const id = this.state.sessionId;
    const wasIn = this.joined;
    clearTimeout(this.pollTimer);
    this.#teardownRoom();
    if (id && wasIn) this.api.leave({ sessionId: id }).catch(() => {});
    this.#set({ ...initialState(), ...this.#loadPrefs(), online: this.state.online });
  }

  /** The class ended (per the database). Keeps the summary shown, stops everything else. */
  markEnded(reason = 'ended') {
    clearTimeout(this.pollTimer);
    this.#teardownRoom();
    this.#set({ status: 'ended', endReason: reason, hasVideo: false, hasAudio: false });
  }

  /** Undo dispose() — React may unmount and remount the provider (StrictMode, hot reload) around the same engine. */
  activate() {
    if (!this.disposed) return;
    this.disposed = false;
    if (!this.audioBox.isConnected) document.body.appendChild(this.audioBox);
    window.addEventListener('online', this.onOnline); window.addEventListener('offline', this.onOffline);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.pollTimer);
    this.#teardownRoom();
    window.removeEventListener('online', this.onOnline); window.removeEventListener('offline', this.onOffline);
    this.audioBox.remove(); this.videoEl.remove();
  }
}

function deviceLabel() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Other';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'Browser';
  return `${os} · ${browser}`.slice(0, 40);
}
