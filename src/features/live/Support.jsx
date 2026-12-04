import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { ISSUE_KINDS } from './shared/constants.js';
import { useLive } from './liveContext';

const Scrim = styled.div`position: fixed; inset: 0; z-index: 400; background: rgba(0,0,0,0.55); display: flex; align-items: flex-end; justify-content: center; @media (min-width: 640px) { align-items: center; }`;
const Sheet = styled.div`background: var(--bg-card); color: var(--text-primary); width: min(100%, 520px); max-height: 88vh; overflow-y: auto; border-radius: 18px 18px 0 0; padding: 1.1rem 1.2rem 1.4rem; @media (min-width: 640px) { border-radius: 18px; }
  h3 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.7rem; font-size: 1.15rem; }
  h4 { margin: 1rem 0 0.35rem; font-size: 0.9rem; color: var(--brown-dark); }
  p, li { font-size: 0.88rem; line-height: 1.5; color: var(--text-secondary); margin: 0.25rem 0; }
  ul { padding-left: 1.1rem; margin: 0.2rem 0; }
  .close { float: right; border: none; background: var(--bg-secondary); color: var(--text-primary); width: 34px; height: 34px; border-radius: 50%; cursor: pointer; font-size: 1rem; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem 0.8rem; font-size: 0.85rem; } .grid b { color: var(--text-primary); } .grid span { color: var(--text-muted); }
  select, textarea { width: 100%; box-sizing: border-box; padding: 0.55rem 0.7rem; border: 1.5px solid var(--border); border-radius: 10px; background: var(--bg-secondary); color: var(--text-primary); font-family: inherit; font-size: 0.9rem; margin: 0.3rem 0; }
  .primary { border: none; border-radius: 12px; padding: 0.65rem 1.1rem; font-weight: 700; color: white; cursor: pointer; background: linear-gradient(135deg, #78350f, #d97706); margin-top: 0.4rem; &:disabled { opacity: 0.5; } }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.45rem 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
`;
const Tone = styled.span`color: ${p => ({ good: '#16a34a', fair: '#d97706', poor: '#dc2626', offline: '#dc2626' }[p.$l] || 'var(--text-muted)')}; font-weight: 700;`;

function Modal({ title, onClose, children }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <Scrim onClick={onClose}>
      <Sheet role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <button type="button" className="close" aria-label="Close" onClick={onClose}>✕</button>
        <h3>{title}</h3>
        {children}
      </Sheet>
    </Scrim>
  );
}

const LEVEL_WORDS = { good: 'Good', fair: 'Fair', poor: 'Poor', offline: 'Offline' };
const fixes = {
  video: ['Choose a lower quality (⚙️) or turn on Low data mode.', 'Move closer to your Wi-Fi router or switch between Wi-Fi and mobile data.', 'Close other apps or tabs that use the internet.'],
  audio: ['Check the volume slider and your phone’s ring/silent switch.', 'Tap “Fix audio” on the player if it appears.', 'Try a different speaker or headphones.'],
  sync: ['Tap “Fix audio” on the player — it re-syncs the sound.', 'Bluetooth headphones can add delay; try the phone speaker.'],
  connect: ['Check you’re online, then use “Reconnect” below.', 'Leave and join again from the Live page.'],
};

/** Connection diagnostics, stream info, internet check and "report a problem". */
export function DiagnosticsModal({ onClose, sessionId, profile }) {
  const { engine, state, sessionDoc } = useLive();
  const [speed, setSpeed] = useState(null);
  const [kind, setKind] = useState('video');
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState('');

  async function checkInternet() {
    setSpeed({ busy: true });
    const t = performance.now();
    try { await fetch(`${location.origin}/favicon.ico?x=${Date.now()}`, { cache: 'no-store' }); setSpeed({ ms: Math.round(performance.now() - t), online: navigator.onLine }); }
    catch { setSpeed({ ms: null, online: false }); }
  }
  async function report(e) {
    e.preventDefault();
    try {
      await addDoc(collection(db, 'liveSessions', sessionId, 'issues'), {
        uid: profile.uid, name: profile.name || 'Member', kind, details: details.trim().slice(0, 300),
        state: { status: state.status, level: state.level, fps: state.fps, kbps: state.bitrateKbps, loss: state.packetLossPct, rtt: state.rttMs, buffers: state.bufferCount, reconnects: state.reconnects },
        quality: state.lowData ? 'lowData' : state.quality, createdAt: serverTimestamp(),
      });
      setSent('Thanks — the instructor’s team can see this now.'); setDetails('');
    } catch { setSent('Couldn’t send the report. Please try again.'); }
  }
  const h = sessionDoc?.health;
  return (
    <Modal title="Connection & help" onClose={onClose}>
      <div className="grid">
        <span>Connection</span><b><Tone $l={state.level}>{LEVEL_WORDS[state.level] || state.level}</Tone>{!state.online && ' (you’re offline)'}</b>
        <span>Status</span><b>{state.status}</b>
        <span>Resolution</span><b>{state.width ? `${state.width}×${state.height}` : '—'}</b>
        <span>Frame rate</span><b>{state.fps ? `${Math.round(state.fps)} fps` : '—'}</b>
        <span>Bitrate</span><b>{state.bitrateKbps ? `${state.bitrateKbps} kbps` : '—'}</b>
        <span>Packet loss</span><b>{state.packetLossPct != null ? `${state.packetLossPct.toFixed(1)}%` : '—'}</b>
        <span>Server response time</span><b>{state.rttMs != null ? `${state.rttMs} ms` : '—'}</b>
        <span>Behind live</span><b>{state.latencySec != null ? `≈ ${state.latencySec.toFixed(1)} s` : '—'}</b>
        <span>Buffering events</span><b>{state.bufferCount}</b>
        <span>Reconnects</span><b>{state.reconnects}</b>
        <span>Sound</span><b>{state.hasAudio ? (state.audioOk ? 'Arriving' : 'Silent — tap Fix audio') : 'No audio track'}</b>
      </div>
      {h && ['degraded', 'poor'].includes(h.level) && <p style={{ color: 'var(--warning)' }}>⚠️ The instructor’s stream is having technical problems — that’s on their end, not yours.</p>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.7rem' }}>
        <button type="button" className="primary" onClick={() => engine.reconnect()}>Reconnect</button>
        <button type="button" className="primary" onClick={checkInternet} disabled={speed?.busy}>{speed?.busy ? 'Checking…' : 'Check my internet'}</button>
      </div>
      {speed && !speed.busy && <p>{speed.online === false ? '❌ Your device can’t reach the internet.' : `✅ Internet reachable (${speed.ms} ms round trip).`}</p>}

      <h4>Troubleshooting</h4>
      <ul>
        <li>Lower the video quality (⚙️) or use Low data mode on a slow connection.</li>
        <li>🎧 Audio-only mode keeps the sound going with very little data.</li>
        <li>Move closer to your router, or switch between Wi-Fi and mobile data.</li>
        <li>Still stuck? Reload the page, then tap “Join class” again — your spot is waiting.</li>
      </ul>

      <h4>Report a playback problem</h4>
      <form onSubmit={report}>
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="What's wrong?">{ISSUE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
        {fixes[kind] && <ul>{fixes[kind].map(f => <li key={f}>{f}</li>)}</ul>}
        <textarea rows={2} maxLength={300} value={details} onChange={e => setDetails(e.target.value)} placeholder="Anything else we should know? (optional)" aria-label="Details" />
        <button type="submit" className="primary">Send report</button>
        {sent && <p role="status">{sent}</p>}
      </form>
    </Modal>
  );
}

/** Cast / AirPlay help. A WebRTC class can't be handed to a Chromecast, so we explain the screen-mirroring route. */
export function CastModal({ onClose }) {
  return (
    <Modal title="Watch on a TV" onClose={onClose}>
      <p>Live classes stream in real time, so a TV can’t take over playback the way it does with recorded videos. The easy way is to <b>mirror your screen</b>:</p>
      <h4>iPhone / iPad (AirPlay)</h4>
      <ul><li>Open Control Center → <b>Screen Mirroring</b> → pick your Apple TV or AirPlay TV.</li><li>Or tap ⛶ for full screen first.</li></ul>
      <h4>Android (Chromecast / Smart View)</h4>
      <ul><li>Pull down Quick Settings → <b>Cast</b> / <b>Smart View</b> → choose your TV.</li></ul>
      <h4>Computer</h4>
      <ul><li>Chrome: ⋮ menu → <b>Cast…</b> → choose “Cast tab”. Or connect with an HDMI cable.</li></ul>
      <p>Tip: use full screen + landscape (↔) so the picture fills the TV.</p>
    </Modal>
  );
}

const Row = styled.div`display: flex; flex-direction: column;`;
/** Accessibility options for the class page. */
export function AccessibilityModal({ onClose, prefs, setPrefs }) {
  const toggle = (k) => setPrefs({ ...prefs, [k]: !prefs[k] });
  return (
    <Modal title="Accessibility" onClose={onClose}>
      <Row>
        <label className="row"><span>High contrast</span><input type="checkbox" checked={prefs.contrast} onChange={() => toggle('contrast')} /></label>
        <label className="row"><span>Larger text (chat &amp; captions)</span><input type="checkbox" checked={prefs.bigText} onChange={() => toggle('bigText')} /></label>
        <label className="row"><span>Theater mode (hide the menus)</span><input type="checkbox" checked={prefs.theater} onChange={() => toggle('theater')} /></label>
      </Row>
      <p style={{ marginTop: '0.8rem' }}>Captions appear when the instructor turns them on — use the <b>CC</b> button on the video.</p>
    </Modal>
  );
}
