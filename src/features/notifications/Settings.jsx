import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callNotify } from '../../lib/notify';
import { disablePushHere, enablePush, isIOS, pushStatus, sendTestPush } from '../../lib/push';
import { openInstallPrompt } from '../../utils/install';
import { CATEGORIES, DEFAULT_PREFS, normalizePrefs } from './shared';

// Push notification settings, shown on Notifications → Settings and on My Account.

const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-family: var(--font-display, Georgia, serif); font-size: 1.05rem; color: var(--brown-dark); margin: 0 0 0.4rem; }
  p { font-size: 0.88rem; color: var(--text-secondary); line-height: 1.5; margin: 0 0 0.6rem; }
  ol { margin: 0.2rem 0 0.6rem 1.1rem; padding: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.6; }`;
const Btn = styled.button`border: none; border-radius: 10px; padding: 0.6rem 1rem; font-weight: 700; font-size: 0.88rem; cursor: pointer;
  background: ${p => (p.$ghost ? 'var(--bg-secondary)' : 'linear-gradient(135deg, #78350f, #d97706)')}; color: ${p => (p.$ghost ? 'var(--text-primary)' : 'white')};
  &:disabled { opacity: 0.55; cursor: not-allowed; }`;
const Toggle = styled.label`display: flex; justify-content: space-between; align-items: center; gap: 0.8rem; padding: 0.65rem 0; border-top: 1px solid var(--border); cursor: pointer;
  &:first-of-type { border-top: none; }
  .l { font-weight: 600; font-size: 0.9rem; color: var(--text-primary); } .h { font-size: 0.76rem; color: var(--text-muted); }
  input { width: 1.2rem; height: 1.2rem; accent-color: #d97706; flex-shrink: 0; }
  &[data-off='true'] { opacity: 0.5; }`;
const Note = styled.div`font-size: 0.84rem; border-radius: 10px; padding: 0.6rem 0.8rem; margin-top: 0.6rem;
  background: ${p => (p.$bad ? 'var(--error-bg)' : 'var(--success-bg, #ecfdf5)')}; color: ${p => (p.$bad ? 'var(--error)' : 'var(--success, #047857)')};`;

export default function NotificationSettings({ userProfile }) {
  const uid = userProfile?.uid;
  const isAdmin = ['admin', 'superadmin'].includes(userProfile?.role);
  const [status, setStatus] = useState(pushStatus);
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (!uid) return undefined;
    let off = false;
    getDoc(doc(db, 'notificationPrefs', uid))
      .then(s => { if (!off) setPrefs(normalizePrefs(s.exists() ? s.data() : { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })); })
      .catch(() => { if (!off) setPrefs(normalizePrefs(DEFAULT_PREFS)); });
    return () => { off = true; };
  }, [uid]);

  const cats = useMemo(() => CATEGORIES.filter(c => !c.adminOnly || isAdmin), [isAdmin]);

  async function run(name, fn, ok) {
    setBusy(name); setMsg(null);
    try { await fn(); if (ok) setMsg({ ok: true, text: ok }); } catch (err) { setMsg({ ok: false, text: err.message }); }
    setStatus(pushStatus()); setBusy('');
  }
  async function save(next) {
    setPrefs(next);
    await run('prefs', async () => { const r = await callNotify('/preferences', { prefs: { ...next, timeZone: next.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone } }, { method: 'PUT' }); setPrefs(r.prefs); });
  }

  return (
    <>
      <Card>
        <h2>On this device</h2>
        {status === 'on' && <p>✅ Push notifications are <b>on</b> for this device.</p>}
        {status === 'off' && <p>Get a notification on this {isIOS() ? 'iPhone' : 'device'} when a live class is about to start, someone replies to your thread, or the studio posts news. You can choose exactly which below.</p>}
        {status === 'ios-needs-install' && (
          <>
            <p>On iPhone and iPad, notifications only work in the installed app (iOS 16.4 or later):</p>
            <ol><li>Tap the <b>Share</b> button in Safari</li><li>Choose <b>Add to Home Screen</b></li><li>Open Élan from your Home Screen and come back here</li></ol>
            <Btn type="button" onClick={openInstallPrompt}>Show me how</Btn>
          </>
        )}
        {status === 'denied' && <p>Notifications are blocked for Élan. Turn them on in your {isIOS() ? 'iPhone Settings → Notifications → Élan' : 'browser’s site settings (the lock icon next to the address)'}, then come back.</p>}
        {status === 'unsupported' && <p>This browser can’t receive push notifications. Try Chrome, Edge, Firefox or Safari — or install the app on your phone. You’ll still see everything here.</p>}
        {status === 'not-configured' && <p>Push notifications aren’t switched on for the app yet. You’ll still see everything on this page.</p>}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {status === 'off' && <Btn type="button" disabled={busy === 'enable'} onClick={() => run('enable', enablePush, 'Notifications are on for this device.')}>{busy === 'enable' ? 'Turning on…' : '🔔 Turn on notifications'}</Btn>}
          {status === 'on' && <Btn $ghost type="button" disabled={!!busy} onClick={() => run('test', sendTestPush, 'Test sent — it should arrive in a few seconds.')}>{busy === 'test' ? 'Sending…' : 'Send a test'}</Btn>}
          {status === 'on' && <Btn $ghost type="button" disabled={!!busy} onClick={() => run('disable', disablePushHere, 'Turned off on this device.')}>Turn off on this device</Btn>}
        </div>
        {msg && <Note $bad={!msg.ok} role={msg.ok ? 'status' : 'alert'}>{msg.text}</Note>}
      </Card>

      <Card>
        <h2>What to notify me about</h2>
        {!prefs ? <p>Loading…</p> : (
          <>
            <Toggle><span><div className="l">All push notifications</div><div className="h">Applies to all your devices. The list on this page always keeps everything.</div></span>
              <input type="checkbox" checked={prefs.enabled} disabled={busy === 'prefs'} onChange={e => save({ ...prefs, enabled: e.target.checked })} /></Toggle>
            {cats.map(c => (
              <Toggle key={c.id} data-off={!prefs.enabled}><span><div className="l">{c.label}</div><div className="h">{c.hint}</div></span>
                <input type="checkbox" checked={prefs.categories[c.id]} disabled={!prefs.enabled || busy === 'prefs'} onChange={e => save({ ...prefs, categories: { ...prefs.categories, [c.id]: e.target.checked } })} /></Toggle>
            ))}
            <Toggle data-off={!prefs.enabled}><span><div className="l">Quiet hours</div><div className="h">No pushes during these hours ({prefs.timeZone.replace(/_/g, ' ')})</div></span>
              <input type="checkbox" checked={prefs.quietHours.enabled} disabled={!prefs.enabled || busy === 'prefs'} onChange={e => save({ ...prefs, quietHours: { ...prefs.quietHours, enabled: e.target.checked } })} /></Toggle>
            {prefs.quietHours.enabled && (
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                <label>From <input type="time" value={prefs.quietHours.start} onChange={e => save({ ...prefs, quietHours: { ...prefs.quietHours, start: e.target.value } })} /></label>
                <label>to <input type="time" value={prefs.quietHours.end} onChange={e => save({ ...prefs, quietHours: { ...prefs.quietHours, end: e.target.value } })} /></label>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
