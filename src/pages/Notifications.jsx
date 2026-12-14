import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { linkTarget } from '../lib/adminSite';
import { useNotifications } from '../hooks/notificationsContext';
import { CATEGORIES } from '../features/notifications/shared';
import NotificationSettings from '../features/notifications/Settings';
import { toDate } from '../utils/dates';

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
const ICON = { video: '🎬', chat: '💬', mention: '💬', direct: '🎓', thread: '🧵', notice: '📌', class: '🗓️', liveSoon: '⏰', liveStarted: '🔴', general: '📣', admin: '🛡️' };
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
        : <NotificationSettings userProfile={userProfile} />}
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
