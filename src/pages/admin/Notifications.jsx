import { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { callNotify, notifyConfigured } from '../../lib/notify';
import { AUDIENCE_OPTIONS, audienceLabel, isAdminProfile } from '../../utils/videoVisibility';
import { cancelScheduled, scheduleItem, watchScheduled } from '../../features/notifications/schedule';
import { toLocalInput } from '../../utils/dates';
import { categoryLabel, normalizeReminderMinutes } from '../../features/notifications/shared';

// Élan Admin → Notifications: send a push, see what was delivered, set live-class reminders.
// Sending goes through the notifications Worker, which re-checks that you're an admin and
// works out the recipients itself.

const Page = styled.div`display: flex; flex-direction: column; gap: 1rem; max-width: 980px;
  h1 { font-family: var(--font-display, Georgia, serif); color: var(--brown-dark); margin: 0; font-size: 1.5rem; } .sub { color: var(--text-muted); font-size: 0.88rem; margin: 0.2rem 0 0; }`;
const Tabs = styled.div`display: flex; gap: 0.4rem; flex-wrap: wrap;
  button { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.45rem 0.95rem; font-weight: 600; font-size: 0.85rem; cursor: pointer; }
  button[aria-selected='true'] { background: #78350f; border-color: #78350f; color: white; }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-size: 1rem; margin: 0 0 0.7rem; color: var(--text-primary); } p { font-size: 0.86rem; color: var(--text-secondary); line-height: 1.5; margin: 0 0 0.6rem; }`;
const Field = styled.div`margin-bottom: 0.85rem;
  label { display: block; font-weight: 600; font-size: 0.84rem; margin-bottom: 0.3rem; color: var(--text-primary); }
  input[type=text], textarea, select { width: 100%; box-sizing: border-box; padding: 0.6rem 0.75rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-size: 0.9rem; }
  textarea { min-height: 80px; resize: vertical; } small { color: var(--text-muted); font-size: 0.76rem; }`;
const Checks = styled.div`display: flex; flex-wrap: wrap; gap: 0.4rem 1rem;
  label { display: inline-flex; gap: 0.35rem; align-items: center; font-weight: 500; font-size: 0.86rem; margin: 0; } input { accent-color: #d97706; }`;
const Btn = styled.button`border: none; border-radius: 10px; padding: 0.6rem 1.05rem; font-weight: 700; font-size: 0.88rem; cursor: pointer;
  background: ${p => (p.$ghost ? 'var(--bg-secondary)' : 'linear-gradient(135deg, #78350f, #d97706)')}; color: ${p => (p.$ghost ? 'var(--text-primary)' : 'white')};
  &:disabled { opacity: 0.5; cursor: not-allowed; }`;
const Table = styled.div`overflow-x: auto;
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  th { text-align: left; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); padding: 0.45rem 0.5rem; border-bottom: 1.5px solid var(--border); }
  td { padding: 0.55rem 0.5rem; border-bottom: 1px solid var(--border); vertical-align: top; } .m { font-size: 0.74rem; color: var(--text-muted); }
  .bad { color: var(--error); font-weight: 700; } .ok { color: var(--success, #047857); font-weight: 700; }`;
const Note = styled.div`font-size: 0.85rem; border-radius: 10px; padding: 0.6rem 0.8rem; margin-top: 0.7rem;
  background: ${p => (p.$bad ? 'var(--error-bg)' : 'var(--success-bg, #ecfdf5)')}; color: ${p => (p.$bad ? 'var(--error)' : 'var(--success, #047857)')};`;
const Phone = styled.aside`position: sticky; top: 1rem; border-radius: 30px; padding: 2.2rem 0.8rem 1.4rem; min-height: 380px;
  background: linear-gradient(160deg, #3b1d06, #92500f 60%, #d97706); border: 7px solid #16120f; box-shadow: 0 14px 34px rgba(0,0,0,0.28); color: white; text-align: center;
  .clock { font-size: 2.6rem; font-weight: 300; line-height: 1; } .day { font-size: 0.78rem; opacity: 0.85; margin-bottom: 1.3rem; }
  .n { display: flex; gap: 0.6rem; text-align: left; background: rgba(255,255,255,0.93); color: #1f1a17; border-radius: 18px; padding: 0.65rem 0.7rem; }
  .n i { width: 34px; height: 34px; border-radius: 8px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #8ac1cb; color: white; font: 700 1.1rem var(--font-display, Georgia, serif); } .n div { min-width: 0; overflow-wrap: anywhere; }
  .n b { display: block; font-size: 0.83rem; } .n span { font-size: 0.79rem; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .app { font-size: 0.64rem; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.06em; }
  @media (max-width: 860px) { position: static; min-height: 0; }`;
const Two = styled.div`@media (max-width: 860px) { grid-template-columns: 1fr !important; }`;
const Emoji = styled.div`display: flex; flex-wrap: wrap; gap: 0.15rem; margin-top: 0.3rem;
  button { border: none; background: none; cursor: pointer; font-size: 1.05rem; padding: 0.15rem 0.25rem; border-radius: 6px; }
  button:hover { background: var(--bg-secondary); }`;
const People = styled.div`max-height: 180px; overflow-y: auto; border: 1.5px solid var(--border); border-radius: 10px; padding: 0.3rem 0.7rem; margin-top: 0.4rem;
  label { display: flex; gap: 0.45rem; align-items: center; font-weight: 500; font-size: 0.85rem; padding: 0.25rem 0; margin: 0; } input { accent-color: #d97706; }`;
const Row = styled.div`display: flex; gap: 0.7rem; align-items: center; flex-wrap: wrap; padding: 0.65rem 0; border-bottom: 1px solid var(--border);
  .m { flex: 1; min-width: 200px; } .m b { display: block; font-size: 0.9rem; } .m span { display: block; font-size: 0.78rem; color: var(--text-muted); }`;
const Small = styled.button`border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 8px; padding: 0.3rem 0.65rem; font-size: 0.78rem; font-weight: 700; cursor: pointer;`;
const Chip = styled.span`display: inline-flex; align-items: center; gap: 0.3rem; background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 999px; padding: 0.25rem 0.4rem 0.25rem 0.7rem; font-weight: 600; font-size: 0.85rem;
  button { border: none; background: none; cursor: pointer; color: var(--text-muted); font-size: 0.85rem; }`;

const LINKS = [['/home', 'Home'], ['/schedule', 'Schedule'], ['/live', 'Live classes'], ['/class-chat', 'Class Chat'], ['/teacher-chat', 'Teacher Chat'], ['/videos', 'Videos'], ['/billing', 'Billing'], ['/account', 'My account'], ['/resources', 'Resources'], ['/notifications', 'Notifications']];
const EMOJI = ['🎉', '💪', '🔥', '📅', '⏰', '📣', '✨', '❤️', '🧘', '⚠️'];
const BLANK = { title: '', body: '', category: 'general', audience: ['all'], link: '/home' };
const SIDE = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(240px, 300px)', gap: '1rem', alignItems: 'start' };
const CATEGORIES = [['general', 'General update'], ['class', 'Class update'], ['notice', 'Announcement'], ['admin', 'Admin alert (admins only)']];
const TYPE_LABEL = {
  'chat-message': 'Chat message', 'thread-reply': 'Thread reply', 'notice-published': 'Notice published', 'live-reminder': 'Live reminder',
  'live-started': 'Live started', 'teacher-chat': 'Teacher Chat', 'video-published': 'New video', 'live-cancelled': 'Class cancelled', 'admin-send': 'Sent by an admin', test: 'Test',
};
const typeLabel = (t = '') => TYPE_LABEL[t] || (t.startsWith('admin:') ? `Admin alert · ${t.slice(6).replace(/-/g, ' ')}` : t);
const newRequestId = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, '').slice(0, 40);
const fmt = (ts) => { const d = ts?.toDate?.(); return d ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; };

export default function AdminNotifications() {
  const [tab, setTab] = useState('send');
  // Filled by "Use again" (history) and "Use" (templates); the new key restarts the form with it.
  const [draft, setDraft] = useState({ n: 0, form: BLANK });
  const reuse = (from) => {
    setDraft(d => ({ n: d.n + 1, form: { title: from.title || '', body: from.body || '', category: from.category || 'general', audience: from.audience?.length ? from.audience : ['all'], link: from.link || '/home' } }));
    setTab('send');
  };
  return (
    <Page>
      <div><h1>Notifications</h1><p className="sub">Push notifications to members’ phones and browsers, plus each person’s in-app notification list.</p></div>
      {!notifyConfigured() && <Note $bad>The notifications service isn’t connected (VITE_NOTIFY_URL isn’t set), so nothing can be sent yet.</Note>}
      <Tabs role="tablist">
        {[['send', 'Send'], ['scheduled', 'Scheduled'], ['templates', 'Templates'], ['history', 'Delivery history'], ['settings', 'Settings']].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </Tabs>
      {tab === 'send' && <Send key={draft.n} initial={draft.form} />}
      {tab === 'scheduled' && <Scheduled />}
      {tab === 'templates' && <Templates onUse={reuse} />}
      {tab === 'history' && <History onUse={reuse} />}
      {tab === 'settings' && <SettingsTab />}
    </Page>
  );
}

function Send({ initial }) {
  const [form, setForm] = useState(initial);
  const [requestId, setRequestId] = useState(newRequestId);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [when, setWhen] = useState('now');
  const [at, setAt] = useState('');
  const [weekly, setWeekly] = useState(false);
  const [users, setUsers] = useState(null);
  const [pick, setPick] = useState(initial.audience.some(r => r.startsWith('user:')));
  const [search, setSearch] = useState('');
  const bodyRef = useRef(null);
  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setPreview(null); };
  const toggle = (rule) => set('audience', form.audience.includes(rule) ? form.audience.filter(r => r !== rule) : [...form.audience, rule]);
  const ready = form.title.trim() && form.body.trim() && (form.category === 'admin' || form.audience.length);
  const later = when === 'later';

  useEffect(() => {
    if (!pick || users) return;
    getDocs(collection(db, 'users'))
      .then(s => setUsers(s.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => u.status === 'approved' || isAdminProfile(u)).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))))
      .catch(() => setUsers([]));
  }, [pick, users]);

  function insert(emoji) {
    const el = bodyRef.current;
    const from = el?.selectionStart ?? form.body.length;
    set('body', `${form.body.slice(0, from)}${emoji}${form.body.slice(el?.selectionEnd ?? from)}`.slice(0, 240));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + emoji.length, from + emoji.length); });
  }

  async function run(kind) {
    setBusy(kind); setMsg(null);
    try {
      const r = await callNotify('/send', { ...form, preview: kind === 'preview', requestId });
      if (kind === 'preview') setPreview(r);
      else if (r.duplicate) setMsg({ ok: true, text: 'Already sent.' });
      else {
        setMsg({ ok: true, text: `Sent to ${r.recipients} ${r.recipients === 1 ? 'person' : 'people'} — ${r.sent} push${r.sent === 1 ? '' : 'es'} delivered now${r.queued ? `, ${r.queued} on the way` : ''}${r.skipped ? `, ${r.skipped} with push turned off (they’ll see it in the app)` : ''}.` });
        setForm(f => ({ ...f, title: '', body: '' })); setPreview(null); setRequestId(newRequestId());
      }
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy('');
  }

  async function schedule() {
    const date = new Date(at);
    if (!(date.getTime() > Date.now())) { setMsg({ ok: false, text: 'Pick a time in the future.' }); return; }
    setBusy('schedule'); setMsg(null);
    try {
      await scheduleItem({ kind: 'send', at: date, repeat: weekly ? 'weekly' : null, title: form.title.trim(), body: form.body.trim(), category: form.category, audience: form.audience, link: form.link });
      setMsg({ ok: true, text: `Scheduled for ${date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${weekly ? ', repeating weekly' : ''}. It’s under Scheduled.` });
      setForm(f => ({ ...f, title: '', body: '' })); setAt(''); setWeekly(false); setWhen('now');
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy('');
  }

  async function saveTemplate() {
    const name = window.prompt('Name this template', form.title.slice(0, 40));
    if (!name?.trim()) return;
    try {
      await addDoc(collection(db, 'notificationTemplates'), { ...form, name: name.trim().slice(0, 60), createdAt: serverTimestamp(), createdBy: auth.currentUser?.uid || null });
      setMsg({ ok: true, text: 'Template saved.' });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  const chosen = form.audience.filter(r => r.startsWith('user:')).length;
  const term = search.trim().toLowerCase();

  return (
    <Two style={SIDE}>
      <Card>
        <h2>Send a notification</h2>
        <Field><label htmlFor="n-title">Title</label><input id="n-title" type="text" maxLength={80} value={form.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Studio closed Monday" /></Field>
        <Field><label htmlFor="n-body">Message</label><textarea ref={bodyRef} id="n-body" maxLength={240} value={form.body} onChange={e => set('body', e.target.value)} placeholder="Keep it short — phones show about two lines." /><small>{form.body.length}/240</small>
          <Emoji aria-label="Add an emoji">{EMOJI.map(x => <button key={x} type="button" onClick={() => insert(x)}>{x}</button>)}</Emoji></Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 1rem' }}>
          <Field><label htmlFor="n-cat">Type</label><select id="n-cat" value={form.category} onChange={e => set('category', e.target.value)}>{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <small>Members can switch off each type in their settings.</small></Field>
          <Field><label htmlFor="n-link">Opens</label><select id="n-link" value={form.link} onChange={e => set('link', e.target.value)}>{LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </div>
        {form.category !== 'admin' && (
          <Field><label>Send to</label>
            <Checks>{AUDIENCE_OPTIONS.map(o => <label key={o.value}><input type="checkbox" checked={form.audience.includes(o.value)} onChange={() => toggle(o.value)} /> {o.label}</label>)}
              <label><input type="checkbox" checked={pick} onChange={() => { setPick(!pick); if (pick) set('audience', form.audience.filter(r => !r.startsWith('user:'))); }} /> Specific people{chosen ? ` (${chosen})` : ''}</label></Checks>
            {pick && (
              <>
                <input type="text" aria-label="Find a person" placeholder="Search by name or email…" value={search} onChange={e => setSearch(e.target.value)} style={{ marginTop: '0.4rem' }} />
                <People>
                  {!users ? <small>Loading…</small> : users.filter(u => !term || `${u.name || ''} ${u.email || ''}`.toLowerCase().includes(term)).map(u => (
                    <label key={u.uid}><input type="checkbox" checked={form.audience.includes(`user:${u.uid}`)} onChange={() => toggle(`user:${u.uid}`)} /> {u.name || u.email || u.uid}</label>
                  ))}
                </People>
                {form.audience.includes('all') && chosen > 0 && <small>“Everyone” is ticked too — untick it to send only to the people you picked.</small>}
              </>
            )}
          </Field>
        )}
        <Field><label htmlFor="n-when">When</label>
          <select id="n-when" value={when} onChange={e => { setWhen(e.target.value); setPreview(null); }}><option value="now">Send now</option><option value="later">Schedule for later</option></select></Field>
        {later && (
          <Field><label htmlFor="n-at">Send on</label>
            <input id="n-at" type="datetime-local" value={at} min={toLocalInput(new Date())} onChange={e => setAt(e.target.value)} />
            <Checks style={{ marginTop: '0.4rem' }}><label><input type="checkbox" checked={weekly} onChange={e => setWeekly(e.target.checked)} /> Repeat every week</label></Checks></Field>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {later ? (
            <Btn type="button" disabled={!ready || !at || !!busy} onClick={schedule}>{busy === 'schedule' ? 'Scheduling…' : 'Schedule'}</Btn>
          ) : (
            <>
              <Btn $ghost type="button" disabled={!ready || !!busy} onClick={() => run('preview')}>{busy === 'preview' ? 'Checking…' : 'Preview'}</Btn>
              <Btn type="button" disabled={!ready || !preview || !!busy} onClick={() => run('send')} title={!preview ? 'Preview first' : ''}>{busy === 'send' ? 'Sending…' : preview ? `Send to ${preview.recipients} ${preview.recipients === 1 ? 'person' : 'people'}` : 'Send'}</Btn>
            </>
          )}
          <Btn $ghost type="button" disabled={!ready || !!busy} onClick={saveTemplate}>Save as template</Btn>
        </div>
        {preview && !later && (
          <Note role="status">Goes to <b>{preview.recipients}</b> {preview.recipients === 1 ? 'person' : 'people'} ({form.category === 'admin' ? 'admins' : audienceLabel(form.audience)}). Everyone sees it in the app; a push goes to those who have notifications on.</Note>
        )}
        {msg && <Note $bad={!msg.ok} role={msg.ok ? 'status' : 'alert'}>{msg.text}</Note>}
      </Card>
      <Phone aria-label="Preview of the notification">
        <div className="clock">9:41</div><div className="day">Lock screen preview</div>
        <div className="n"><i aria-hidden="true">É</i><div><div className="app">Élan · now</div><b>{form.title || 'Your title'}</b><span>{form.body || 'Your message appears here as you type.'}</span></div></div>
      </Phone>
    </Two>
  );
}

const whenText = (ms) => (ms ? new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const KIND = { send: 'Notification', notice: 'Announcement push', video: 'New video push' };

function Scheduled() {
  const [rows, setRows] = useState(null);
  useEffect(() => watchScheduled(r => setRows(r.sort((a, b) => (a.sendAt || 0) - (b.sendAt || 0))), () => setRows([])), []);
  const waiting = (rows || []).filter(r => r.status === 'pending' || r.status === 'sending');
  const done = (rows || []).filter(r => !waiting.includes(r)).reverse().slice(0, 20);
  const row = (r) => (
    <Row key={r.id}>
      <div className="m"><b>{r.title || KIND[r.kind]}</b>
        <span>{KIND[r.kind]} · {r.status === 'pending' ? `goes out ${whenText(r.dueAt)}` : r.status === 'sent' ? `sent ${whenText(r.sendAt)}` : r.status}{r.repeat ? ' · every week' : ''}</span>
        {r.error && <span style={{ color: 'var(--error)' }}>{r.error}</span>}
      </div>
      <Small type="button" onClick={() => { if (confirm(r.status === 'pending' ? 'Cancel this scheduled item?' : 'Remove it from this list?')) cancelScheduled(r.id).catch(e => alert(e.message)); }}>{r.status === 'pending' ? 'Cancel' : 'Remove'}</Small>
    </Row>
  );
  return (
    <Card>
      <h2>Waiting to go out</h2>
      {!rows ? <p>Loading…</p> : !waiting.length ? <p>Nothing scheduled.</p> : waiting.map(row)}
      {done.length > 0 && <><h2 style={{ marginTop: '1.2rem' }}>Recently finished</h2>{done.map(row)}</>}
    </Card>
  );
}

function Templates({ onUse }) {
  const [rows, setRows] = useState(null);
  useEffect(() => onSnapshot(collection(db, 'notificationTemplates'),
    s => setRows(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)))), () => setRows([])), []);
  return (
    <Card>
      <h2>Saved templates</h2>
      {!rows ? <p>Loading…</p> : !rows.length ? <p>No templates yet. Write a notification on the Send tab and press “Save as template”.</p> : rows.map(r => (
        <Row key={r.id}>
          <div className="m"><b>{r.name}</b><span>{r.title} — {r.body}</span></div>
          <Small type="button" onClick={() => onUse(r)}>Use</Small>
          <Small type="button" onClick={() => { if (confirm(`Delete the template “${r.name}”?`)) deleteDoc(doc(db, 'notificationTemplates', r.id)).catch(e => alert(e.message)); }}>Delete</Small>
        </Row>
      ))}
    </Card>
  );
}

function History({ onUse }) {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  useEffect(() => onSnapshot(query(collection(db, 'notificationEvents'), orderBy('createdAt', 'desc'), limit(100)),
    s => setRows(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setRows([])), []);
  const shown = useMemo(() => (rows || []).filter(r => filter === 'all' || (filter === 'admin' ? r.adminOnly || r.category === 'admin' : r.category === filter)), [rows, filter]);
  const cats = [...new Set((rows || []).map(r => r.category).filter(Boolean))];
  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.6rem' }}>
        <h2 style={{ margin: 0 }}>Last 100 notifications</h2>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by type" style={{ padding: '0.35rem 0.5rem', borderRadius: 8 }}>
          <option value="all">All types</option>{cats.map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </select>
      </div>
      {!rows ? <p>Loading…</p> : !shown.length ? <p>Nothing sent yet.</p> : (
        <Table><table>
          <thead><tr><th>When</th><th>What</th><th>People</th><th>Delivered</th><th>Failed</th><th>Pending</th></tr></thead>
          <tbody>{shown.map(r => (
            <tr key={r.id}>
              <td>{fmt(r.createdAt)}{r.sentAt && <div className="m">sent {fmt(r.sentAt)}</div>}</td>
              <td><b>{r.title || '—'}</b><div className="m">{typeLabel(r.type)} · {categoryLabel(r.category)}{r.byName ? ` · by ${r.byName}` : ''}</div>{r.type === 'admin-send' && <Small type="button" style={{ marginTop: '0.3rem' }} onClick={() => onUse(r)}>Use again</Small>}</td>
              <td>{r.recipients ?? '—'}{r.skipped ? <div className="m">{r.skipped} push off / quiet</div> : null}</td>
              <td className={r.sent ? 'ok' : ''}>{r.sent ?? 0}</td>
              <td className={r.failed ? 'bad' : ''}>{r.failed ?? 0}{r.removed ? <div className="m">{r.removed} old device{r.removed === 1 ? '' : 's'} removed</div> : null}</td>
              <td>{r.queued > 0 ? r.queued : '—'}</td>
            </tr>
          ))}</tbody>
        </table></Table>
      )}
    </Card>
  );
}

function SettingsTab() {
  const [cfg, setCfg] = useState(null);
  const [add, setAdd] = useState('');
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    getDoc(doc(db, 'notificationSettings', 'config'))
      .then(s => { const d = s.exists() ? s.data() : {}; setCfg({ liveReminderMinutes: normalizeReminderMinutes(d.liveReminderMinutes), studioTimeZone: d.studioTimeZone || 'America/Phoenix' }); })
      .catch(() => setCfg({ liveReminderMinutes: [30, 10], studioTimeZone: 'America/Phoenix' }));
  }, []);
  async function save(next) {
    const clean = { liveReminderMinutes: normalizeReminderMinutes(next.liveReminderMinutes), studioTimeZone: next.studioTimeZone };
    setCfg(clean); setMsg(null);
    try {
      await setDoc(doc(db, 'notificationSettings', 'config'), { ...clean, updatedAt: serverTimestamp(), updatedBy: auth.currentUser?.uid || null }, { merge: true });
      setMsg({ ok: true, text: 'Saved.' });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }
  if (!cfg) return <Card><p>Loading…</p></Card>;
  return (
    <Card>
      <h2>Live class reminders</h2>
      <p>Members get a “starting soon” push this many minutes before each scheduled live class (up to 4 reminders), and a “we’re live” push when it starts.</p>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.8rem' }}>
        {cfg.liveReminderMinutes.map(m => (
          <Chip key={m}>{m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`} before
            <button type="button" aria-label={`Remove ${m} minute reminder`} disabled={cfg.liveReminderMinutes.length <= 1} onClick={() => save({ ...cfg, liveReminderMinutes: cfg.liveReminderMinutes.filter(x => x !== m) })}>✕</button></Chip>
        ))}
        {cfg.liveReminderMinutes.length < 4 && (
          <form style={{ display: 'inline-flex', gap: '0.3rem' }} onSubmit={e => { e.preventDefault(); if (Number(add) > 0) { save({ ...cfg, liveReminderMinutes: [...cfg.liveReminderMinutes, Number(add)] }); setAdd(''); } }}>
            <input type="number" min="1" max="1440" value={add} onChange={e => setAdd(e.target.value)} placeholder="min" aria-label="Minutes before" style={{ width: 70, padding: '0.35rem', borderRadius: 8, border: '1.5px solid var(--border)' }} />
            <Btn $ghost type="submit" disabled={!(Number(add) > 0)}>Add</Btn>
          </form>
        )}
      </div>
      <Field style={{ maxWidth: 320 }}><label htmlFor="n-tz">Studio time zone (used for times in notifications)</label>
        <select id="n-tz" value={cfg.studioTimeZone} onChange={e => save({ ...cfg, studioTimeZone: e.target.value })}>
          {['America/Phoenix', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'Pacific/Honolulu', 'America/Anchorage'].map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
        </select>
      </Field>
      <h2 style={{ marginTop: '1rem' }}>Admin alerts</h2>
      <p>Admins get an alert for new access requests, approved and accepted invitations, expired or failed invite links, contact-form messages, bug reports and suggestions. Each admin can mute them under Notifications → Settings in the member app; they’re never sent to non-admins.</p>
      {msg && <Note $bad={!msg.ok} role={msg.ok ? 'status' : 'alert'}>{msg.text}</Note>}
    </Card>
  );
}
