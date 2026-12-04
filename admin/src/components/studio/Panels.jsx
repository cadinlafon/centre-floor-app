import { useEffect, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { BROADCAST_PRESETS } from '@shared/features/live/shared/constants.js';
import { avSyncSuspect } from '@shared/features/live/shared/health.js';
import { Banner, Bar, Btn, BtnRow, Check, Field, Pill, Small, Spark, Stat, Tile, Tiles, spin } from '../../ui';

const fade = keyframes`from { opacity: 0; } to { opacity: 1; }`;

const Frame = styled.div`
  position: relative; background: #000; border-radius: 12px; overflow: hidden; width: 100%; max-height: 62vh; margin: 0 auto;
  aspect-ratio: ${p => p.$ratio || '16 / 9'};
  video { width: 100%; height: 100%; object-fit: contain; display: block; transform: ${p => (p.$mirror ? 'scaleX(-1)' : 'none')}; }
  .tl { position: absolute; top: 0.6rem; left: 0.6rem; display: flex; gap: 0.4rem; }
  .tr { position: absolute; top: 0.6rem; right: 0.6rem; background: rgba(0,0,0,0.55); color: white; font-size: 0.72rem; padding: 0.2rem 0.5rem; border-radius: 6px; font-variant-numeric: tabular-nums; }
  .bl { position: absolute; left: 0.6rem; right: 0.6rem; bottom: 0.6rem; display: flex; align-items: center; gap: 0.5rem; color: white; font-size: 0.75rem; }
  .cover { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.6rem; color: white; background: rgba(0,0,0,0.6); text-align: center; padding: 1rem; animation: ${fade} 0.2s; }
  .spinner { width: 34px; height: 34px; border-radius: 50%; border: 3px solid rgba(255,255,255,0.3); border-top-color: white; animation: ${spin} 0.8s linear infinite; }
`;

const PHASE_TEXT = { connecting: 'Connecting…', reconnecting: 'Connection unstable — reconnecting…', dropped: 'Connection lost' };

export function PreviewPanel({ broadcaster, state, hasSession }) {
  const ref = useCallbackRef(el => broadcaster.attachPreview(el));
  const live = ['live', 'reconnecting'].includes(state.phase);
  const ratio = state.width && state.height ? `${state.width} / ${state.height}` : '16 / 9';
  return (
    <Frame $ratio={ratio} $mirror={state.facing === 'user' && state.camera === 1}>
      <video ref={ref} muted playsInline autoPlay aria-label="Camera preview" />
      <div className="tl">{live && <Pill $tone="live" $dot>ON AIR</Pill>}{state.camera > 1 && <Pill $tone="info">Angle {state.camera}</Pill>}</div>
      {live && <div className="tr">{state.width}×{state.height} · {state.fps} fps · {state.bitrateKbps} kbps</div>}
      {live && (
        <div className="bl">
          <span>{state.audio.muted ? '🔇 Muted' : '🎙'}</span>
          <div style={{ flex: 1, maxWidth: 220 }}><Bar pct={state.audio.muted ? 0 : state.audio.level * 100} color={state.audio.level > 0.85 ? '#dc2626' : '#16a34a'} h="6px" /></div>
        </div>
      )}
      {state.frozen && live && <div className="cover" role="alert">⚠️ The video has stopped updating<Small style={{ color: '#fff' }}>Check the camera, or flip it and back.</Small></div>}
      {PHASE_TEXT[state.phase] && state.phase !== 'live' && <div className="cover" role="status"><span className="spinner" />{PHASE_TEXT[state.phase]}</div>}
      {state.phase === 'idle' && <div className="cover">{hasSession ? '📷 Camera is off' : 'Start a class to turn the camera on'}</div>}
    </Frame>
  );
}

/** A ref callback whose identity is stable, so the preview element is attached once. */
function useCallbackRef(fn) {
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const [stable] = useState(() => (el) => fnRef.current(el));
  return stable;
}

export function CameraPanel({ broadcaster, state }) {
  const live = ['live', 'reconnecting'].includes(state.phase);
  const preset = BROADCAST_PRESETS.find(p => p.id === state.presetId);
  const { brightness, exposureCompensation } = state.capabilities;
  return (
    <div>
      <Field><label htmlFor="cam-sel">Camera</label>
        <select id="cam-sel" value={state.cameraId} onChange={e => broadcaster.setCamera(e.target.value)}>
          {state.cameras.length === 0 && <option value="">Default camera</option>}
          {state.cameras.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <small>{live ? 'Switch cameras any time — viewers keep watching.' : 'Choose before you start, or after.'}</small>
      </Field>
      <BtnRow style={{ marginBottom: '0.8rem' }}><Btn onClick={() => broadcaster.flipCamera()}>🔄 Flip front/back</Btn></BtnRow>
      <Field><label htmlFor="res-sel">Video quality</label>
        <select id="res-sel" value={state.presetId} onChange={e => broadcaster.setPreset(e.target.value)}>
          {BROADCAST_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label} · {p.fps} fps · ~{(p.kbps / 1000).toFixed(1)} Mbps</option>)}
        </select>
        <small>Higher quality needs more upload speed. Changing it while live causes a one-second blip.</small>
      </Field>
      <Field><span className="l">Orientation</span>
        {['auto', 'landscape', 'portrait'].map(o => <Check key={o}><input type="radio" name="orient" checked={state.orientation === o} onChange={() => broadcaster.setOrientation(o)} />{o === 'auto' ? 'Automatic (follow the device)' : o[0].toUpperCase() + o.slice(1)}</Check>)}
      </Field>
      <Stat><span>Resolution</span><span>{state.width && state.height ? `${state.width}×${state.height} (${state.height > state.width ? 'portrait' : 'landscape'})` : '—'}</span></Stat>
      <Stat><span>Frame rate</span><span>{live ? `${state.fps} fps` : '—'}{preset && live ? <Small> / target {preset.fps}</Small> : null}</span></Stat>
      <Stat><span>Frozen?</span><span>{live ? (state.frozen ? '⚠️ Yes' : 'No') : '—'}</span></Stat>
      {(brightness || exposureCompensation) ? (
        <div style={{ marginTop: '0.8rem' }}>
          {brightness && <Field><label htmlFor="br">Brightness</label><input id="br" type="range" min={brightness.min} max={brightness.max} step={brightness.step} defaultValue={brightness.value} onChange={e => broadcaster.setImageSetting('brightness', Number(e.target.value))} /></Field>}
          {exposureCompensation && <Field><label htmlFor="ex">Exposure</label><input id="ex" type="range" min={exposureCompensation.min} max={exposureCompensation.max} step={exposureCompensation.step} defaultValue={exposureCompensation.value} onChange={e => broadcaster.setImageSetting('exposureCompensation', Number(e.target.value))} /></Field>}
        </div>
      ) : <Small style={{ display: 'block', marginTop: '0.6rem' }}>Brightness and exposure sliders appear when this camera supports them (most iPhones don’t allow it in the browser).</Small>}
    </div>
  );
}

export function AudioPanel({ broadcaster, state }) {
  const live = ['live', 'reconnecting'].includes(state.phase);
  const a = state.audio;
  const sync = avSyncSuspect({ audioActive: a.level > 0.03 && !a.muted, videoFrozen: state.frozen, videoMoving: state.fps > 5 });
  const status = !a.available ? ['off', 'Not used on this angle'] : a.muted ? ['warn', 'Muted'] : a.silent ? ['bad', 'No audio detected'] : a.noisy ? ['warn', 'Noisy background'] : live ? ['good', 'Audio OK'] : ['off', 'Idle'];
  return (
    <div>
      <div style={{ marginBottom: '0.8rem' }}><Pill $tone={status[0]}>{status[1]}</Pill></div>
      <Field><label htmlFor="mic-sel">Microphone</label>
        <select id="mic-sel" value={state.micId} onChange={e => broadcaster.setMicDevice(e.target.value)} disabled={!a.available}>
          {state.mics.length === 0 && <option value="">Default microphone</option>}
          {state.mics.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <Field><label htmlFor="vol">Microphone volume — {Math.round(a.gain * 100)}%</label>
        <input id="vol" type="range" min="0" max="2" step="0.05" value={a.gain} onChange={e => broadcaster.setGain(Number(e.target.value))} disabled={!a.available} />
      </Field>
      <Field><span className="l">Level</span><Bar pct={a.muted ? 0 : a.level * 100} color={a.level > 0.85 ? '#dc2626' : '#16a34a'} h="12px" /><small>{a.level > 0.85 ? 'Too loud — turn the volume down.' : 'Aim for the bar to move around the middle while you speak.'}</small></Field>
      <BtnRow style={{ marginBottom: '0.8rem' }}>
        <Btn $v={a.muted ? 'warn' : undefined} disabled={!live || !a.available} onClick={() => broadcaster.setMuted(!a.muted)}>{a.muted ? '🔇 Unmute' : '🎙 Mute'}</Btn>
      </BtnRow>
      <Check><input type="checkbox" checked={a.monitoring} disabled={!a.available} onChange={e => broadcaster.setMonitoring(e.target.checked)} />Hear my microphone (audio monitoring)</Check>
      {a.monitoring && <Banner $tone="warn" style={{ margin: '0.4rem 0' }}>Use headphones — otherwise the speaker feeds back into the microphone.</Banner>}
      {a.silent && !a.muted && <Banner $tone="bad" role="alert" style={{ marginTop: '0.6rem' }}>No sound has come from the microphone for 10+ seconds. Check it isn’t covered or muted in the system, or pick another microphone.</Banner>}
      {a.noisy && <Banner $tone="warn" style={{ marginTop: '0.6rem' }}>There’s steady loud background noise (fan, music, humming). Members may struggle to hear you.</Banner>}
      {sync && <Banner $tone="warn" style={{ marginTop: '0.6rem' }}>⏱ Possible audio/video sync problem: {sync}</Banner>}
    </div>
  );
}

const HEALTH_TONE = { good: 'good', degraded: 'warn', poor: 'bad', down: 'bad' };
const QUALITY_TEXT = { excellent: 'Excellent', good: 'Good', poor: 'Poor', lost: 'Lost', unknown: '—' };

export function HealthPanel({ state, session }) {
  const live = ['live', 'reconnecting'].includes(state.phase);
  const bitrate = state.history.bitrate;
  const fps = state.history.fps;
  const h = state.health;
  const preset = BROADCAST_PRESETS.find(p => p.id === state.presetId);
  return (
    <div>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.7rem' }}>
        <Pill $tone={live ? HEALTH_TONE[h.level] : 'off'}>{live ? `Stream ${h.level} · ${h.score}/100` : 'Not broadcasting'}</Pill>
        <Pill $tone={{ excellent: 'good', good: 'good', poor: 'warn', lost: 'bad' }[state.quality] || 'off'}>Connection: {QUALITY_TEXT[state.quality]}</Pill>
      </div>
      {live && h.reasons.length > 0 && <Banner $tone={h.level === 'good' ? 'info' : 'warn'} style={{ marginBottom: '0.7rem' }}>{h.reasons.map(r => <div key={r}>• {r}</div>)}</Banner>}
      <Tiles>
        <Tile label="Frame rate" value={live ? `${state.fps}` : '—'} sub={preset ? `target ${preset.fps}` : ''} tone={live && state.fps < (preset?.fps || 30) * 0.6 ? 'warn' : undefined} />
        <Tile label="Bitrate" value={live ? `${state.bitrateKbps}` : '—'} sub={preset ? `kbps · target ${preset.kbps}` : 'kbps'} />
        <Tile label="Latency" value={state.rttMs != null && live ? `${Math.round(state.rttMs)}` : '—'} sub="ms round trip" tone={state.rttMs > 500 ? 'warn' : undefined} />
        <Tile label="Packet loss" value={state.lossPct != null && live ? `${state.lossPct.toFixed(1)}%` : '—'} tone={state.lossPct > 5 ? 'bad' : undefined} />
        <Tile label="Dropped (≈)" value={live ? state.droppedFrames : '—'} sub="frames" />
        <Tile label="Reconnects" value={session?.counters?.reconnects ?? state.counters.reconnects} sub={`${session?.counters?.freezes ?? state.counters.freezes} freezes · ${session?.counters?.audioFailures ?? state.counters.audioFailures} audio drops`} />
      </Tiles>
      <div style={{ marginTop: '0.8rem' }}><Small>Bitrate (kbps)</Small><Spark values={bitrate} /></div>
      <div><Small>Frame rate</Small><Spark values={fps} color="#16a34a" /></div>
      {state.qualityLimit && state.qualityLimit !== 'none' && live && <Small style={{ display: 'block', marginTop: '0.4rem' }}>The encoder is limiting quality because of the <strong>{state.qualityLimit}</strong>.</Small>}
    </div>
  );
}
