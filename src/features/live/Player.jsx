import { useCallback, useEffect, useRef, useState } from 'react';
import styled, { css, keyframes } from 'styled-components';
import { VIEW_QUALITIES } from './shared/constants.js';
import { useNow } from '../../hooks/useNow';
import { useLive } from './liveContext';

const spin = keyframes`to { transform: rotate(360deg); }`;
const pulse = keyframes`0%, 100% { opacity: 1; } 50% { opacity: 0.4; }`;

const Wrap = styled.div`
  position: relative; width: 100%; background: #000; border-radius: ${p => (p.$full ? '0' : '14px')}; overflow: hidden; user-select: none;
  aspect-ratio: ${p => p.$ratio}; @media (max-width: 520px) { min-height: 260px; } max-height: ${p => (p.$theater ? '100vh' : '72vh')}; margin: 0 auto;
  ${p => p.$full && 'max-height: none; height: 100%; aspect-ratio: auto;'}
  .mount { position: absolute; inset: 0; }
  .mount video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
`;
const Badge = styled.span`
  display: inline-flex; align-items: center; gap: 0.35rem; background: ${p => p.$bg || '#dc2626'}; color: white; font-size: 0.7rem; font-weight: 800; letter-spacing: 0.07em;
  padding: 0.22rem 0.6rem; border-radius: 999px;
  ${p => p.$dot && css`&::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: white; animation: ${pulse} 1.4s ease-in-out infinite; }`}
`;
const Top = styled.div`position: absolute; top: 0; left: 0; right: 0; padding: 0.7rem; display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; pointer-events: none; background: linear-gradient(rgba(0,0,0,0.5), transparent); .r { display: flex; gap: 0.4rem; flex-wrap: wrap; justify-content: flex-end; }`;
const Chip = styled.span`background: rgba(0,0,0,0.55); color: white; font-size: 0.7rem; padding: 0.2rem 0.5rem; border-radius: 999px; white-space: nowrap;`;
const Cover = styled.div`position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.7rem; color: white; text-align: center; padding: 1.2rem; padding-bottom: 6rem; background: rgba(0,0,0,${p => p.$alpha ?? 0.6}); h3 { margin: 0; font-family: Georgia, serif; font-size: 1.1rem; color: #fff; } p { margin: 0; font-size: 0.85rem; opacity: 0.9; max-width: 340px; line-height: 1.45; }`;
const Spinner = styled.div`width: 38px; height: 38px; border-radius: 50%; border: 3px solid rgba(255,255,255,0.3); border-top-color: white; animation: ${spin} 0.8s linear infinite;`;
const Pill = styled.button`border: none; border-radius: 999px; padding: 0.65rem 1.2rem; font-size: 0.9rem; font-weight: 700; cursor: pointer; color: white; background: linear-gradient(135deg, #78350f, #d97706); box-shadow: 0 6px 20px rgba(0,0,0,0.5);`;
const Bar = styled.div`
  position: absolute; left: 0; right: 0; bottom: 0; padding: 1.4rem 0.6rem 0.55rem; display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap;
  background: linear-gradient(transparent, rgba(0,0,0,0.75)); transition: opacity 0.25s; opacity: ${p => (p.$show ? 1 : 0)}; pointer-events: ${p => (p.$show ? 'auto' : 'none')};
  .grow { flex: 1; }
  input[type='range'] { width: 84px; accent-color: #d97706; }
`;
const Ctl = styled.button`border: none; background: rgba(255,255,255,${p => (p.$on ? 0.3 : 0.14)}); color: white; border-radius: 9px; min-width: 38px; height: 38px; padding: 0 0.5rem; cursor: pointer; font-size: 0.95rem; display: inline-flex; align-items: center; justify-content: center; gap: 0.3rem; &:focus-visible { outline: 2px solid #fff; } &:disabled { opacity: 0.4; cursor: default; }`;
const Menu = styled.div`position: absolute; right: 0.6rem; bottom: 3.6rem; background: rgba(20,16,12,0.96); color: white; border-radius: 12px; padding: 0.4rem; min-width: 190px; z-index: 5; box-shadow: 0 8px 30px rgba(0,0,0,0.5); button { display: flex; width: 100%; justify-content: space-between; gap: 1rem; border: none; background: none; color: inherit; padding: 0.55rem 0.7rem; border-radius: 8px; cursor: pointer; font-size: 0.85rem; text-align: left; } button:hover, button[aria-checked='true'] { background: rgba(255,255,255,0.14); } .h { font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.6; padding: 0.4rem 0.7rem 0.1rem; }`;
const Captions = styled.div`position: absolute; left: 50%; transform: translateX(-50%); bottom: 4rem; max-width: 88%; text-align: center; background: rgba(0,0,0,0.72); color: white; padding: 0.3rem 0.7rem; border-radius: 8px; font-size: ${p => (p.$big ? '1.15rem' : '0.9rem')}; line-height: 1.35; pointer-events: none;`;
const Bars = styled.span`display: inline-flex; align-items: flex-end; gap: 2px; height: 12px; i { width: 3px; background: ${p => ({ good: '#4ade80', fair: '#fbbf24', poor: '#f87171', offline: '#f87171' }[p.$level] || '#9ca3af')}; border-radius: 1px; } i:nth-child(1) { height: 4px; } i:nth-child(2) { height: 7px; opacity: ${p => (p.$level === 'poor' || p.$level === 'offline' ? 0.25 : 1)}; } i:nth-child(3) { height: 11px; opacity: ${p => (p.$level === 'good' ? 1 : 0.25)}; }`;

const STATUS_TEXT = { connecting: 'Connecting…', waiting: 'Waiting for the instructor…', buffering: 'Buffering…', reconnecting: 'Reconnecting…' };

export default function Player({ theater, onTheater, onDiagnostics, onCast, captionsText, bigText }) {
  const { engine, state, sessionDoc } = useLive();
  const now = useNow(5000);
  const wrapRef = useRef(null);
  const mountRef = useRef(null);
  const hideTimer = useRef(null);
  const [show, setShow] = useState(true);
  const [menu, setMenu] = useState(false);
  const [full, setFull] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [hint, setHint] = useState('');

  // The <video> belongs to the engine; we just give it a place to live.
  useEffect(() => { engine.mountVideo(mountRef.current); return () => engine.mountVideo(null); }, [engine]);

  // Controls fade out a few seconds after the video starts; any tap or mouse move brings them back.
  const armHide = useCallback(() => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => { if (engine.getSnapshot().status === 'playing') { setShow(false); setMenu(false); } }, 3200);
  }, [engine]);
  const poke = useCallback(() => { setShow(true); armHide(); }, [armHide]);
  useEffect(() => { armHide(); return () => clearTimeout(hideTimer.current); }, [armHide, state.status]);
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const playing = state.status === 'playing';
  const ratio = state.width && state.height ? `${state.width} / ${state.height}` : '16 / 9';
  const canPip = typeof document !== 'undefined' && (document.pictureInPictureEnabled || engine.videoEl.webkitSupportsPresentationMode?.('picture-in-picture'));
  const canSink = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

  async function fullscreen(landscape = false) {
    const el = wrapRef.current;
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); screen.orientation?.unlock?.(); return; }
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        if (landscape) {
          try { await screen.orientation.lock('landscape'); } catch { setHint('Turn your phone sideways for the widest view.'); setTimeout(() => setHint(''), 4000); }
        }
      } else if (engine.videoEl.webkitEnterFullscreen) engine.videoEl.webkitEnterFullscreen();   // iPhone Safari
    } catch { setHint('Full screen isn’t available here.'); setTimeout(() => setHint(''), 3000); }
  }

  async function pip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (engine.videoEl.requestPictureInPicture) await engine.videoEl.requestPictureInPicture();
      else engine.videoEl.webkitSetPresentationMode?.('picture-in-picture');
    } catch { setHint('Picture-in-picture isn’t available right now.'); setTimeout(() => setHint(''), 3000); }
  }

  const qualityLabel = state.lowData ? 'Low data' : VIEW_QUALITIES.find(q => q.value === state.quality)?.label || 'Auto';
  const latency = state.latencySec != null && playing ? `≈ ${state.latencySec.toFixed(1)} s behind live` : '';
  const health = sessionDoc?.health;
  const healthFresh = health?.at && now - (health.at.toMillis?.() ?? 0) < 45_000;

  return (
    <Wrap ref={wrapRef} $ratio={ratio} $theater={theater} $full={full} onMouseMove={poke} onTouchStart={poke} onClick={(e) => { if (e.target === e.currentTarget || e.target.closest('.mount')) (show ? setShow(false) : poke()); }}>
      <div className="mount" ref={mountRef} />

      <Top>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {playing && <Badge $dot>LIVE</Badge>}
          {state.status === 'buffering' && <Badge $bg="#d97706">BUFFERING</Badge>}
          {state.status === 'reconnecting' && <Badge $bg="#d97706">RECONNECTING</Badge>}
          {state.audioOnly && <Badge $bg="#2563eb">AUDIO ONLY</Badge>}
        </div>
        <div className="r">
          {playing && state.viewers > 0 && <Chip>👁 {state.viewers}</Chip>}
          {latency && <Chip title="How far behind the live broadcast you are (approximate)">{latency}</Chip>}
          <Chip title={`Connection: ${state.level}`}><Bars $level={state.level}><i /><i /><i /></Bars></Chip>
          {playing && <Chip>{qualityLabel}</Chip>}
        </div>
      </Top>

      {healthFresh && ['degraded', 'poor'].includes(health.level) && playing && (
        <div style={{ position: 'absolute', top: '3rem', left: '0.7rem', right: '0.7rem', pointerEvents: 'none' }}>
          <Chip style={{ background: 'rgba(217,119,6,0.92)', display: 'inline-block', whiteSpace: 'normal' }}>⚠️ The instructor’s stream is having technical problems. It may be choppy.</Chip>
        </div>
      )}

      {captionsOn && captionsText && playing && <Captions $big={bigText} aria-live="polite">{captionsText}</Captions>}
      {hint && <Captions style={{ bottom: '6rem' }} role="status">{hint}</Captions>}

      {/* States that replace the picture */}
      {['connecting', 'reconnecting'].includes(state.status) && !state.hasVideo && <Cover role="status"><Spinner /><p>{STATUS_TEXT[state.status]}</p></Cover>}
      {state.status === 'waiting' && !state.audioOnly && <Cover role="status"><Spinner /><h3>Waiting for the instructor</h3><p>{state.hostPresent ? 'The video is about to start…' : 'The class will begin playing here the moment they go live.'}</p></Cover>}
      {state.status === 'buffering' && <Cover $alpha={0.35} role="status"><Spinner /><p>Buffering…</p></Cover>}
      {state.status === 'error' && (
        <Cover role="alert"><h3>We can’t play the class</h3><p>{state.error || 'Something went wrong.'}</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}><Pill type="button" onClick={() => engine.reconnect()}>↻ Reconnect</Pill><Pill type="button" onClick={onDiagnostics} style={{ background: 'rgba(255,255,255,0.2)' }}>Check my connection</Pill></div>
        </Cover>
      )}
      {state.audioOnly && state.hasAudio && state.status !== 'error' && <Cover $alpha={0.8}><h3>🎧 Audio only</h3><p>The video is turned off to save data. You’ll still hear the class.</p></Cover>}
      {state.audioBlocked && playing && <Cover $alpha={0.35}><Pill type="button" onClick={() => engine.startAudio()}>🔊 Tap to turn on sound</Pill></Cover>}

      <Bar $show={show || !playing} onClick={e => e.stopPropagation()}>
        <Ctl type="button" aria-label={state.muted ? 'Unmute' : 'Mute'} onClick={() => engine.setMuted(!state.muted)}>{state.muted || state.volume === 0 ? '🔇' : '🔊'}</Ctl>
        <input type="range" min="0" max="1" step="0.05" value={state.muted ? 0 : state.volume} aria-label="Volume" onChange={e => engine.setVolume(Number(e.target.value))} />
        {!state.audioOk && state.hasAudio && <Ctl type="button" title="No sound is arriving — tap to try to fix it" onClick={() => engine.recoverAudio()}>🛠 Fix audio</Ctl>}
        {state.cameras.length > 1 && state.cameras.map((c, i) => <Ctl key={c} type="button" $on={c === state.activeCamera} aria-label={`Camera ${i + 1}`} onClick={() => engine.switchCamera(c)}>📷{i + 1}</Ctl>)}
        <span className="grow" />
        {captionsText !== undefined && <Ctl type="button" $on={captionsOn} aria-pressed={captionsOn} aria-label="Captions" onClick={() => setCaptionsOn(!captionsOn)}>CC</Ctl>}
        <Ctl type="button" $on={state.audioOnly} aria-pressed={state.audioOnly} aria-label="Audio only" title="Audio only (saves data)" onClick={() => engine.setAudioOnly(!state.audioOnly)}>🎧</Ctl>
        <Ctl type="button" $on={menu} aria-haspopup="menu" aria-expanded={menu} aria-label="Quality and sound settings" onClick={() => setMenu(!menu)}>⚙️ {qualityLabel}</Ctl>
        {canPip && <Ctl type="button" aria-label="Picture in picture" title="Picture in picture" onClick={pip}>⧉</Ctl>}
        <Ctl type="button" aria-label="Landscape full screen" title="Landscape" onClick={() => fullscreen(true)}>↔</Ctl>
        <Ctl type="button" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={() => fullscreen(false)}>⛶</Ctl>
        <Ctl type="button" $on={theater} aria-pressed={theater} aria-label="Theater mode" title="Theater mode" onClick={onTheater}>🎭</Ctl>
        <Ctl type="button" aria-label="Stream info and help" title="Connection and help" onClick={onDiagnostics}>ⓘ</Ctl>
        <Ctl type="button" aria-label="Cast to TV" title="Show on a TV" onClick={onCast}>📺</Ctl>
        {menu && (
          <Menu role="menu">
            <div className="h">Video quality</div>
            {VIEW_QUALITIES.map(q => <button key={q.value} type="button" role="menuitemradio" aria-checked={state.quality === q.value && !state.lowData} onClick={() => { engine.setLowData(false); engine.setQuality(q.value); }}>{q.label}{state.quality === q.value && !state.lowData ? <span>✓</span> : null}</button>)}
            <button type="button" role="menuitemcheckbox" aria-checked={state.lowData} onClick={() => engine.setLowData(!state.lowData)}>Low data mode{state.lowData ? <span>✓</span> : null}</button>
            {canSink && <><div className="h">Sound output</div><button type="button" onClick={async () => { const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'); const next = devs[(devs.findIndex(d => d.deviceId === state.sinkId) + 1) % Math.max(1, devs.length)]; if (next) engine.setSink(next.deviceId); }}>Switch speaker<span>↻</span></button></>}
          </Menu>
        )}
      </Bar>
    </Wrap>
  );
}
