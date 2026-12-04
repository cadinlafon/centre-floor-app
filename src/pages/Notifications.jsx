import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { callNotify } from '../lib/notify';
import { linkTarget } from '../lib/adminSite';
import { disablePushHere, enablePush, isIOS, pushStatus, sendTestPush } from '../lib/push';
import { useNotifications } from '../hooks/notificationsContext';
import { CATEGORIES, DEFAULT_PREFS, normalizePrefs } from '../features/notifications/shared';
import { toDate } from '../utils/dates';
import { openInstallPrompt } from '../utils/install';

// /notifications — everything the notifications service has sent you, and your settings.
// (The profile sidebar shows just the unread ones.)

const Page = styled.div`padding: 1.25rem; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem;
  h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0; } .sub { font-size: 0.85rem; color: var(--text-muted); margin: 0.15rem 0 0; }`;
const Tabs = styled.div`display: flex; gap: 0.4rem; border-bottom: 1.5px solid var(--border);
  button { border: none; background: none; padding: 0.55rem 0.9rem; font-weight: 700; font-size: 0.9rem; color: var(--text-muted); cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -1.5px; }
  button[aria-selected='true'] { color: var(--brown-dark); border-bottom-color: #d97706; }
  .n { margin-left: 0.35rem; background: #d97706; color: white; border-radius: 999px; padding: 0 0.45rem; font-size: 0.72rem; }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-family: Georgia, serif; font-size: 1.05rem; color: var(--brown-dark); margin: 0 0 0.4rem; }
  p { font-size: 0.88rem; color: var(--text-secondary); line-height: 1.5; margin: 0 0 0.6rem; }
  ol { margin: 0.2rem 0 0.6rem 1.1rem; padding: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.6; }`;
const Chips = styled.div`display: flex; gap: 0.35rem; flex-wrap: wrap;
  button { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.3rem 0.75rem; font-size: 0.78rem; font-weight: 600; cursor: pointer; }
  button[aria-pressed='true'] { background: #d97706; border-color: #d97706; color: white; }`;
const Row = styled.div`display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.75rem 0.2rem; border-top: 1px solid var(--border);
  &:first-child { border-top: none; }
  .icon { font-size: 1.3rem; line-height: 1.2; } .main { flex: 1; min-width: 0; cursor: pointer; background: none; border: none; text-align: left; padding: 0; color: inherit; font: inherit; }
  .t { font-weight: ${p => (p.$unread ? 800 : 600)}; color: var(--text-primary); font-size: 0.92rem; display: flex; gap: 0.4rem; align-items: center; }
  .t::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: ${p => (p.$unread ? '#d97706' : 'transparent')}; flex-shrink: 0; }
  .b { font-size: 0.85rem; color: var(--text-secondary); line-height: 1.45; margin-top: 0.15rem; overflow-wrap: anywhere; }
  .m { font-size: 0.74rem; color: var(--text-muted); margin-top: 0.25rem; }
  .acts { display: flex; gap: 0.25rem; }
  .acts button { border: none; background: var(--bg-secondary); border-radius: 8px; padding: 0.3rem 0.5rem; font-size: 0.75rem; cursor: pointer; color: var(--text-secondary); }`;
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

const ICON = { chat: '💬', thread: '🧵', notice: '📌', class: '🗓️', liveSoon: '⏰', liveStarted: '🔴', general: '📣', admin: '🛡️' };
function when(ts) {
  const d = toDate(ts);
  if (!d) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
const toPath = linkTarget;

export default function Notifications({ userProfile }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'settings' ? 'settings' : 'inbox';
  const { inbox, setInboxRead, removeInboxItem } = useNotifications();
  const unread = inbox.filter(n => !n.read).length;
  return (
    <Page>
      <div><h1>Notifications</h1><p className="sub">Updates from the studio, your classes and chat.</p></div>
      <Tabs role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'inbox'} onClick={() => setParams({})}>All{unread > 0 && <span className="n">{unread}</span>}</button>
        <button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setParams({ tab: 'settings' })}>Settings</button>
      </Tabs>
      {tab === 'inbox' ? <Inbox items={inbox} setRead={setInboxRead} remove={removeInboxItem} isAdmin={['admin', 'superadmin'].includes(userProfile?.role)} />
        : <Settings userProfile={userProfile} />}
    </Page>
  );
}

function Inbox({ items, setRead, remove, isAdmin }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const cats = CATEGORIES.filter(c => (!c.adminOnly || isAdmin) && items.some(n => n.category === c.id));
  const shown = filter === 'all' ? items : filter === 'unread' ? items.filter(n => !n.read) : items.filter(n => n.category === filter);
  const unreadIds = items.filter(n => !n.read).map(n => n.id);
  function open(n) {
    if (!n.read) setRead([n.id]);
    const t = toPath(n.link || '/home');
    if (t.path) navigate(t.path); else window.location.assign(t.href);
  }
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <Chips role="group" aria-label="Filter">
          {[['all', 'All'], ['unread', 'Unread'], ...cats.map(c => [c.id, c.label])].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </Chips>
        <Btn $ghost type="button" disabled={!unreadIds.length} onClick={() => setRead(unreadIds)}>Mark all as read</Btn>
      </div>
      <Card>
        {!shown.length ? <p style={{ textAlign: 'center', margin: '1rem 0' }}>{items.length ? 'Nothing here.' : '🎉 No notifications yet. Live class reminders, replies and studio news will show up here.'}</p> : shown.map(n => (
          <Row key={n.id} $unread={!n.read}>
            <span className="icon" aria-hidden="true">{n.category === 'admin' ? <img src="/icons/icon-admin-192.png" alt="" width="28" height="28" style={{ borderRadius: '50%', display: 'block' }} /> : ICON[n.category] || '🔔'}</span>
            <button type="button" className="main" onClick={() => open(n)}>
              <div className="t">{n.title}</div>
              {n.body && <div className="b">{n.body}</div>}
              <div className="m">{when(n.createdAt)} · {CATEGORIES.find(c => c.id === n.category)?.label || 'Notification'}{n.count > 1 ? ` · ${n.count} updates` : ''}</div>
            </button>
            <span className="acts">
              <button type="button" onClick={() => setRead([n.id], !n.read)} aria-label={n.read ? 'Mark as unread' : 'Mark as read'} title={n.read ? 'Mark as unread' : 'Mark as read'}>{n.read ? '◉' : '✓'}</button>
              <button type="button" onClick={() => remove(n.id)} aria-label="Delete notification" title="Delete">✕</button>
            </span>
          </Row>
        ))}
      </Card>
    </>
  );
}

function Settings({ userProfile }) {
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
