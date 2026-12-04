import { useEffect, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getOverlayRoot } from '../lib/viewport';
import { createPortal } from 'react-dom';
import { INSTALL_OPEN_EVENT, capturedInstallEvent, clearInstallEvent, detectInstallDevice, isInstalled } from '../utils/install';

// "Add to Home Screen" — shown once to members using the app in a phone browser
// (not yet installed). iPhone gets a tap-through walkthrough; Android gets Chrome's
// own Install button when it's offered, or the menu steps. "Don't show again" is
// remembered on this device, the profile menu can reopen it any time, and admins
// can switch the automatic prompt off (Admin → Popups).

const HIDE_KEY = 'centre-floor:install-prompt-hidden';
const IOS_STEPS = [
  { title: 'Tap the Share button', detail: 'The square with an arrow in Safari’s toolbar — at the bottom of the screen, or next to the address bar.' },
  { title: 'Choose “Add to Home Screen”', detail: 'Scroll down the share sheet if you don’t see it right away.' },
  { title: 'Turn on “Open as Web App”', detail: 'If you see this switch, make sure it’s green so Élan opens like a real app.' },
  { title: 'Tap “Add”', detail: 'Top-right corner. The Élan icon appears on your Home Screen — open it from there from now on.' },
];
const ANDROID_STEPS = [
  { title: 'Open Chrome’s menu', detail: 'The ⋮ button in the top-right corner.' },
  { title: 'Tap “Install app” or “Add to Home screen”', detail: 'Either one works — the name depends on your phone.' },
  { title: 'Tap “Install”', detail: 'The Élan icon appears on your Home Screen and in your apps list.' },
];

const pop = keyframes`from{opacity:0;transform:translateY(16px) scale(.97);}to{opacity:1;transform:none;}`;
const Scrim = styled.div`position: fixed; inset: 0; z-index: 3400; background: rgba(40,18,0,0.5); display: flex; align-items: flex-end; justify-content: center; padding: 0.75rem; @media (min-width: 640px) { align-items: center; }`;
const Card = styled.div`
  width: min(440px, 100%); max-height: 92%; overflow-y: auto; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 22px; padding: 1.4rem 1.3rem 1.2rem;
  box-shadow: 0 12px 40px rgba(60,30,0,0.3); animation: ${pop} 0.25s ease-out; position: relative; @media (prefers-reduced-motion: reduce) { animation: none; }
  .icon { width: 64px; height: 64px; border-radius: 16px; display: block; margin: 0 auto 0.6rem; box-shadow: 0 4px 14px var(--shadow); }
  h2 { font-family: Georgia, serif; color: var(--brown-dark); text-align: center; margin: 0 0 0.35rem; font-size: 1.3rem; }
  .lead { text-align: center; color: var(--text-secondary); font-size: 0.92rem; line-height: 1.5; margin: 0 0 1rem; }
  ul.perks { margin: 0 0 1rem; padding: 0; list-style: none; display: grid; gap: 0.35rem; font-size: 0.88rem; color: var(--text-primary); }
  .close { position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; border-radius: 50%; border: none; background: var(--bg-secondary); color: var(--text-primary); cursor: pointer; }
  .dont { display: flex; align-items: center; justify-content: center; gap: 0.45rem; margin-top: 0.85rem; font-size: 0.82rem; color: var(--text-muted); cursor: pointer; input { accent-color: #d97706; } }
`;
const Primary = styled.button`width: 100%; padding: 0.85rem; border: none; border-radius: 12px; font-weight: 800; font-size: 1rem; cursor: pointer; color: white; background: linear-gradient(135deg, #78350f, #d97706);`;
const Ghost = styled.button`width: 100%; padding: 0.7rem; border: 1.5px solid var(--border); border-radius: 12px; font-weight: 600; font-size: 0.92rem; cursor: pointer; color: var(--text-secondary); background: var(--bg-card); margin-top: 0.5rem;`;
const Step = styled.li`
  display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.7rem; border-radius: 12px; border: 1.5px solid ${p => (p.$active ? 'var(--amber)' : 'var(--border)')};
  background: ${p => (p.$done ? 'var(--success-bg)' : p.$active ? 'var(--warning-bg)' : 'var(--bg-secondary)')}; opacity: ${p => (p.$done || p.$active ? 1 : 0.7)};
  .n { flex-shrink: 0; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.85rem;
    background: ${p => (p.$done ? 'var(--success)' : '#d97706')}; color: white; }
  .t { font-weight: 700; color: var(--text-primary); font-size: 0.92rem; } .d { font-size: 0.82rem; color: var(--text-secondary); line-height: 1.45; margin-top: 0.15rem; }
  button { margin-top: 0.45rem; border: none; border-radius: 999px; padding: 0.35rem 0.8rem; font-size: 0.78rem; font-weight: 700; cursor: pointer; background: #d97706; color: white; }
`;

const hidden = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } };
const hide = () => { try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* not remembered */ } };

export default function InstallPrompt({ enabledFor }) {
  const [device, setDevice] = useState(null);           // 'iphone' | 'android' while open
  const [stage, setStage] = useState('intro');
  const [done, setDone] = useState(0);
  const [dont, setDont] = useState(false);
  const [adminEnabled, setAdminEnabled] = useState(null);
  const decided = useRef(false);

  // Admin switch: Admin → Popups → "Add to Home Screen prompt".
  useEffect(() => onSnapshot(doc(db, 'popupSettings', 'install'), s => setAdminEnabled(s.exists() ? s.data().enabled !== false : true), () => setAdminEnabled(true)), []);

  // Automatic: once per device, a few seconds after a member signs in on a phone browser.
  useEffect(() => {
    if (!enabledFor || adminEnabled !== true || decided.current) return undefined;
    decided.current = true;
    const found = detectInstallDevice();
    if (!found || isInstalled() || hidden()) return undefined;
    const t = setTimeout(() => setDevice(found), 4000);
    return () => clearTimeout(t);
  }, [enabledFor, adminEnabled]);

  // Manual: "Install the app" in the profile menu.
  useEffect(() => {
    const open = () => { setStage('intro'); setDone(0); setDevice(detectInstallDevice() || 'iphone'); };
    window.addEventListener(INSTALL_OPEN_EVENT, open);
    return () => window.removeEventListener(INSTALL_OPEN_EVENT, open);
  }, []);

  useEffect(() => {
    if (!device) return undefined;
    const k = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  function close() { if (dont) hide(); setDevice(null); setStage('intro'); setDone(0); }

  async function nativeInstall() {
    const ev = capturedInstallEvent();
    if (!ev) { setStage('steps'); return; }
    ev.prompt();
    const choice = await ev.userChoice.catch(() => null);
    clearInstallEvent();
    if (choice?.outcome === 'accepted') { hide(); setDevice(null); }
  }

  if (!device) return null;
  const iphone = device === 'iphone';
  const steps = iphone ? IOS_STEPS : ANDROID_STEPS;
  const canNative = !iphone && Boolean(capturedInstallEvent());

  return createPortal(
    <Scrim onClick={close}>
      <Card role="dialog" aria-modal="true" aria-label="Add Élan to your Home Screen" onClick={e => e.stopPropagation()}>
        <button type="button" className="close" aria-label="Close" onClick={close}>✕</button>
        <img className="icon" src="/icons/icon-192.png" alt="" onError={e => { e.currentTarget.style.display = 'none'; }} />
        {stage === 'intro' ? (
          <>
            <h2>Put Élan on your Home Screen</h2>
            <p className="lead">It opens full screen like a real app — no browser bars — and is one tap away before class.</p>
            <ul className="perks"><li>⚡ Opens instantly, full screen</li><li>🔴 Jump straight into live classes</li><li>💬 Class chat and notices at your fingertips</li></ul>
            {canNative ? <Primary type="button" onClick={nativeInstall}>Install the app</Primary> : <Primary type="button" onClick={() => setStage('steps')}>Show me how</Primary>}
            <Ghost type="button" onClick={close}>Not now</Ghost>
          </>
        ) : (
          <>
            <h2>{iphone ? 'Add to Home Screen' : 'Install on Android'}</h2>
            <p className="lead">{iphone ? 'In Safari, follow these steps:' : 'In Chrome, follow these steps:'}</p>
            <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
              {steps.map((s, i) => (
                <Step key={s.title} $done={i < done} $active={i === done}>
                  <span className="n">{i < done ? '✓' : i + 1}</span>
                  <div><div className="t">{s.title}</div><div className="d">{s.detail}</div>{i === done && <button type="button" onClick={() => setDone(done + 1)}>Done</button>}</div>
                </Step>
              ))}
            </ol>
            {done >= steps.length && <p className="lead" style={{ marginTop: '0.8rem' }}>🎉 All set! Open Élan from your Home Screen from now on.</p>}
            <Ghost type="button" onClick={done >= steps.length ? close : () => { setStage('intro'); setDone(0); }}>{done >= steps.length ? 'Close' : 'Back'}</Ghost>
          </>
        )}
        <label className="dont"><input type="checkbox" checked={dont} onChange={e => setDont(e.target.checked)} /> Don’t show this again</label>
      </Card>
    </Scrim>,
    getOverlayRoot(),
  );
}
