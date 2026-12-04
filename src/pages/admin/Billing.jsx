import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callBilling, useBillingSettings, usePlans } from '../../lib/billing';
import { PLAN_KINDS, PLAN_TYPES, availableSessions, cardExpiryText, cardStatus, formatMoney, parsePrice, planSummary } from '../../features/billing/shared';
import { Alert, Field, GhostBtn, PrimaryBtn, Row2 } from '../../components/billingStyles';

const Title = styled.h1`font-family: Georgia, serif; font-size: 1.5rem; color: var(--brown-dark); margin: 0 0 0.2rem;`;
const Sub = styled.p`color: var(--text-muted); font-size: 0.88rem; margin: 0 0 1rem;`;
const Tabs = styled.div`display: flex; gap: 0.35rem; flex-wrap: wrap; margin-bottom: 1rem;
  button { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.45rem 0.9rem; font-weight: 600; font-size: 0.85rem; cursor: pointer; }
  button[aria-selected='true'] { border-color: var(--amber); color: var(--brown-dark); background: var(--warning-bg); }
  .n { margin-left: 0.3rem; background: #dc2626; color: white; border-radius: 999px; padding: 0 0.4rem; font-size: 0.7rem; }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 1rem; margin-bottom: 1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-size: 1rem; margin: 0 0 0.7rem; color: var(--text-primary); }`;
const Table = styled.div`overflow-x: auto; table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
  th { text-align: left; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); padding: 0.4rem 0.5rem; border-bottom: 1.5px solid var(--border); white-space: nowrap; }
  td { padding: 0.55rem 0.5rem; border-bottom: 1px solid var(--border); color: var(--text-primary); vertical-align: top; }
  .m { color: var(--text-muted); font-size: 0.78rem; }`;
const Pill = styled.span`font-size: 0.68rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; border-radius: 999px; padding: 0.12rem 0.5rem;
  background: ${p => ({ good: 'var(--success-bg)', warn: 'var(--warning-bg)', bad: 'var(--error-bg)' }[p.$tone] || 'var(--bg-secondary)')};
  color: ${p => ({ good: 'var(--success)', warn: 'var(--warning)', bad: 'var(--error)' }[p.$tone] || 'var(--text-secondary)')};`;
const Tiles = styled.div`display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.6rem; margin-bottom: 1rem;
  div { background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 12px; padding: 0.7rem 0.85rem; }
  b { display: block; font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); } span { font-size: 0.76rem; color: var(--text-muted); }`;
const Scrim = styled.div`position: fixed; inset: 0; z-index: 400; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; padding: 1rem;`;
const Sheet = styled.form`background: var(--bg-card); width: min(100%, 520px); max-height: 92%; overflow-y: auto; border-radius: 16px; padding: 1.1rem;
  h3 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.9rem; }`;
const Check = styled.label`display: flex; gap: 0.5rem; align-items: flex-start; font-size: 0.9rem; color: var(--text-primary); margin-bottom: 0.8rem; cursor: pointer;
  input { margin-top: 0.2rem; accent-color: #d97706; } small { display: block; color: var(--text-muted); font-size: 0.78rem; }`;
const Warn = styled.div`background: var(--warning-bg); color: var(--warning); border: 1.5px solid var(--amber); border-radius: 12px; padding: 0.7rem 0.9rem; font-size: 0.86rem; margin-bottom: 1rem; line-height: 1.45;`;
const Btns = styled.div`display: flex; gap: 0.4rem; flex-wrap: wrap;`;

const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : 0);
const fmt = (v) => (ms(v) ? new Date(ms(v)).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const STATUS_TONE = { succeeded: 'good', free: 'good', skipped: 'warn', failed: 'bad' };

function useRows(build, deps) {
  const [rows, setRows] = useState(null);
  useEffect(() => onSnapshot(build(), snap => setRows(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => setRows([])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps);
  return rows;
}

// ── plans ────────────────────────────────────────────────────────────────────
const BLANK = { name: '', description: '', kind: 'online', type: 'pack', sessions: '1', price: '', active: true, highlight: false, sort: '0' };

function PlanEditor({ plan, onClose }) {
  const [f, setF] = useState(plan ? { ...plan, sessions: String(plan.sessions), price: (plan.priceCents / 100).toFixed(2), sort: String(plan.sort) } : BLANK);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    const priceCents = parsePrice(f.price);
    const sessions = Math.floor(Number(f.sessions));
    if (!f.name.trim()) return setErr('Give the plan a name.');
    if (priceCents == null) return setErr('Enter a price, like 20 or 19.99.');
    if (!Number.isFinite(sessions) || sessions < 0 || (f.type === 'pack' && sessions < 1)) return setErr(f.type === 'pack' ? 'A pack needs at least 1 session.' : 'Sessions per month (0 = unlimited).');
    const data = { name: f.name.trim(), description: f.description.trim(), kind: f.kind, type: f.type, sessions, priceCents, active: f.active, highlight: f.highlight, sort: Number(f.sort) || 0, updatedAt: serverTimestamp() };
    setBusy(true);
    try {
      if (plan?.id) await setDoc(doc(db, 'billingPlans', plan.id), data, { merge: true });
      else await addDoc(collection(db, 'billingPlans'), { ...data, createdAt: serverTimestamp() });
      onClose();
    } catch (er) { setErr(er.message); setBusy(false); }
  }

  return (
    <Scrim onClick={onClose}>
      <Sheet onClick={e => e.stopPropagation()} onSubmit={save} noValidate aria-label="Plan">
        <h3>{plan ? 'Edit plan' : 'New plan'}</h3>
        <Field><label htmlFor="p-name">Name</label><input id="p-name" value={f.name} onChange={set('name')} placeholder="e.g. 5-class pack" maxLength={80} /></Field>
        <Field><label htmlFor="p-desc">Description (optional)</label><textarea id="p-desc" rows={2} value={f.description} onChange={set('description')} maxLength={400} /></Field>
        <Row2>
          <Field><label htmlFor="p-kind">Who buys it</label><select id="p-kind" value={f.kind} onChange={set('kind')}>{Object.entries(PLAN_KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field><label htmlFor="p-type">Type</label><select id="p-type" value={f.type} onChange={set('type')}>{Object.entries(PLAN_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </Row2>
        <Row2>
          <Field><label htmlFor="p-price">Price ($){f.type === 'subscription' ? ' per month' : ''}</label><input id="p-price" inputMode="decimal" value={f.price} onChange={set('price')} placeholder="20.00" /></Field>
          <Field><label htmlFor="p-sessions">{f.type === 'pack' ? 'Sessions in pack' : 'Sessions per month (0 = unlimited)'}</label><input id="p-sessions" inputMode="numeric" value={f.sessions} onChange={set('sessions')} /></Field>
        </Row2>
        <Field><label htmlFor="p-sort">Display order</label><input id="p-sort" inputMode="numeric" value={f.sort} onChange={set('sort')} /><div className="hint">Lower numbers show first.</div></Field>
        {f.kind === 'studio' && <Alert $ok style={{ marginBottom: '0.8rem' }}>Studio plans are shown on the landing page for information; people sign up for them through the studio registration link.</Alert>}
        <Check><input type="checkbox" checked={f.active} onChange={set('active')} /> <span>Available<small>Hidden from the landing page and the app when off. Existing members keep what they bought.</small></span></Check>
        <Check><input type="checkbox" checked={f.highlight} onChange={set('highlight')} /> <span>Mark as “Popular”</span></Check>
        {err && <Alert role="alert">{err}</Alert>}
        <Btns style={{ marginTop: '0.8rem' }}><GhostBtn type="button" onClick={onClose}>Cancel</GhostBtn><PrimaryBtn type="submit" disabled={busy} style={{ flex: 1 }}>{busy ? 'Saving…' : 'Save plan'}</PrimaryBtn></Btns>
      </Sheet>
    </Scrim>
  );
}

function PlansTab({ currency }) {
  const { plans, loading } = usePlans({ all: true });
  const [editing, setEditing] = useState(null);
  return (
    <>
      <Card>
        <Btns style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.7rem' }}>
          <h2 style={{ margin: 0 }}>Plans & prices</h2>
          <PrimaryBtn type="button" style={{ width: 'auto', padding: '0.55rem 1rem' }} onClick={() => setEditing({})}>＋ New plan</PrimaryBtn>
        </Btns>
        {loading ? 'Loading…' : !plans.length ? <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No plans yet. Online members pay by the session — add a drop-in and a few session packs, and optionally a monthly plan.</p> : (
          <Table><table>
            <thead><tr><th>Plan</th><th>For</th><th>Price</th><th>Status</th><th /></tr></thead>
            <tbody>{plans.map(p => (
              <tr key={p.id}>
                <td><b>{p.name}</b>{p.highlight && <> <Pill $tone="warn">Popular</Pill></>}<div className="m">{PLAN_TYPES[p.type]}</div></td>
                <td>{p.kind === 'online' ? 'Online' : 'Studio'}</td>
                <td>{planSummary(p, currency)}</td>
                <td>{p.active ? <Pill $tone="good">Available</Pill> : <Pill>Hidden</Pill>}</td>
                <td><Btns style={{ flexWrap: 'nowrap' }}><GhostBtn type="button" onClick={() => setEditing(p)}>Edit</GhostBtn><GhostBtn type="button" onClick={() => { if (window.confirm(`Delete “${p.name}”? Members keep what they already bought.`)) deleteDoc(doc(db, 'billingPlans', p.id)); }}>Delete</GhostBtn></Btns></td>
              </tr>
            ))}</tbody>
          </table></Table>
        )}
      </Card>
      {editing && <PlanEditor plan={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </>
  );
}

// ── members ──────────────────────────────────────────────────────────────────
function MembersTab() {
  const users = useRows(() => query(collection(db, 'users'), where('class', '==', 'online')), []);
  const billing = useRows(() => collection(db, 'billing'), []);
  const [adjust, setAdjust] = useState(null);
  const [msg, setMsg] = useState(null);
  const byUid = useMemo(() => Object.fromEntries((billing || []).map(b => [b.id, b])), [billing]);

  async function saveAdjust(e) {
    e.preventDefault();
    try {
      await callBilling('admin-adjust', { uid: adjust.uid, delta: Number(adjust.delta), note: adjust.note });
      setMsg({ ok: true, text: `Updated ${adjust.name}’s sessions.` }); setAdjust(null);
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  return (
    <Card>
      <h2>Online members</h2>
      {msg && <Alert $ok={msg.ok} style={{ marginBottom: '0.7rem' }}>{msg.text}</Alert>}
      {(() => {
        const expired = (users || []).filter(u => cardStatus(byUid[u.id]?.card) === 'expired');
        const soon = (users || []).filter(u => cardStatus(byUid[u.id]?.card) === 'expiring');
        if (!expired.length && !soon.length) return null;
        return (
          <Alert role="alert" style={{ margin: '0 0 0.7rem' }}>
            {expired.length > 0 && <><b>⛔ {expired.length} expired card{expired.length === 1 ? '' : 's'} on file:</b> {expired.map(u => u.name || u.email).join(', ')}. Their renewals will fail until they add a new card.</>}
            {expired.length > 0 && soon.length > 0 && <br />}
            {soon.length > 0 && <><b>⚠️ Expiring within 30 days:</b> {soon.map(u => u.name || u.email).join(', ')}.</>}
          </Alert>
        );
      })()}
      {!users ? 'Loading…' : !users.length ? <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No online members yet.</p> : (
        <Table><table>
          <thead><tr><th>Member</th><th>Sessions</th><th>Monthly plan</th><th>Card</th><th /></tr></thead>
          <tbody>{users.map(u => {
            const b = byUid[u.id] || {};
            const a = availableSessions(b);
            const s = b.subscription;
            return (
              <tr key={u.id}>
                <td><b>{u.name}</b><div className="m">{u.email}</div></td>
                <td>{a.unlimited ? 'Unlimited' : a.total}<div className="m">{a.packs} pack{a.subLeft ? ` · ${a.subLeft} monthly` : ''}</div></td>
                <td>{s ? <>{s.name}<div className="m">{s.status === 'active' ? (s.cancelAtPeriodEnd ? `ends ${fmt(s.periodEnd)}` : `renews ${fmt(s.periodEnd)}`) : s.status}</div></> : '—'}</td>
                <td>{b.card ? <>{b.card.brand} •••• {b.card.last4}{b.card.expMonth ? <div className="m" style={cardStatus(b.card) === 'expired' ? { color: 'var(--error)', fontWeight: 700 } : cardStatus(b.card) === 'expiring' ? { color: '#b45309', fontWeight: 700 } : undefined}>{cardStatus(b.card) === 'expired' ? 'Expired' : 'Exp.'} {cardExpiryText(b.card)}</div> : null}</> : '—'}</td>
                <td><GhostBtn type="button" onClick={() => setAdjust({ uid: u.id, name: u.name, delta: '1', note: '' })}>Adjust</GhostBtn></td>
              </tr>
            );
          })}</tbody>
        </table></Table>
      )}
      {adjust && (
        <Scrim onClick={() => setAdjust(null)}>
          <Sheet onClick={e => e.stopPropagation()} onSubmit={saveAdjust} noValidate aria-label="Adjust sessions">
            <h3>Adjust {adjust.name}’s sessions</h3>
            <Field><label htmlFor="a-delta">Sessions to add (negative to remove)</label><input id="a-delta" inputMode="numeric" value={adjust.delta} onChange={e => setAdjust({ ...adjust, delta: e.target.value })} /></Field>
            <Field><label htmlFor="a-note">Note (shown to the member)</label><input id="a-note" value={adjust.note} onChange={e => setAdjust({ ...adjust, note: e.target.value })} placeholder="e.g. Make-up for cancelled class" maxLength={200} /></Field>
            <Btns><GhostBtn type="button" onClick={() => setAdjust(null)}>Cancel</GhostBtn><PrimaryBtn type="submit" style={{ flex: 1 }}>Save</PrimaryBtn></Btns>
          </Sheet>
        </Scrim>
      )}
    </Card>
  );
}

// ── payments ─────────────────────────────────────────────────────────────────
function PaymentsTab() {
  const rows = useRows(() => query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(200)), []);
  const stats = useMemo(() => {
    const now = new Date(); const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const paid = (rows || []).filter(p => p.status === 'succeeded');
    return { month: paid.filter(p => ms(p.createdAt) >= monthStart).reduce((s, p) => s + p.amountCents, 0), all: paid.reduce((s, p) => s + p.amountCents, 0), skipped: (rows || []).filter(p => p.status === 'skipped').length };
  }, [rows]);
  return (
    <>
      <Tiles><div><b>{formatMoney(stats.month)}</b><span>Paid this month</span></div><div><b>{formatMoney(stats.all)}</b><span>Paid (last 200 payments)</span></div><div><b>{stats.skipped}</b><span>Test sign-ups with payment skipped</span></div></Tiles>
      <Card>
        <h2>Payments</h2>
        {!rows ? 'Loading…' : !rows.length ? <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No payments yet.</p> : (
          <Table><table>
            <thead><tr><th>When</th><th>Member</th><th>For</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>{rows.map(p => (
              <tr key={p.id}>
                <td className="m">{fmt(p.createdAt)}</td>
                <td>{p.name}<div className="m">{p.email}</div></td>
                <td>{p.description}<div className="m">{p.card ? `${p.card.brand} •••• ${p.card.last4}` : ''}{p.provider === 'test' ? ' · test' : ''}</div></td>
                <td>{formatMoney(p.amountCents, p.currency)}</td>
                <td><Pill $tone={STATUS_TONE[p.status]}>{p.status}</Pill></td>
              </tr>
            ))}</tbody>
          </table></Table>
        )}
      </Card>
    </>
  );
}

// ── contact messages ─────────────────────────────────────────────────────────
function MessagesTab({ rows }) {
  return (
    <Card>
      <h2>Messages from the Contact page</h2>
      {!rows ? 'Loading…' : !rows.length ? <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No messages yet.</p> : rows.map(m => (
        <div key={m.id} style={{ borderTop: '1px solid var(--border)', padding: '0.75rem 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span><b>{m.name}</b> <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{m.email} · {fmt(m.createdAt)}</span></span>
            {m.status === 'new' && <Pill $tone="warn">New</Pill>}
          </div>
          <p style={{ margin: '0.4rem 0', whiteSpace: 'pre-wrap', fontSize: '0.9rem', color: 'var(--text-primary)' }}>{m.message}</p>
          <Btns>
            <GhostBtn as="a" href={`mailto:${m.email}?subject=${encodeURIComponent('Re: your message to Élan')}`} style={{ textDecoration: 'none' }}>Reply by email</GhostBtn>
            {m.status === 'new' && <GhostBtn type="button" onClick={() => updateDoc(doc(db, 'contactMessages', m.id), { status: 'read' })}>Mark read</GhostBtn>}
            <GhostBtn type="button" onClick={() => { if (window.confirm('Delete this message?')) deleteDoc(doc(db, 'contactMessages', m.id)); }}>Delete</GhostBtn>
          </Btns>
        </div>
      ))}
    </Card>
  );
}

// ── settings ─────────────────────────────────────────────────────────────────
function SettingsTab({ settings }) {
  const [draft, setDraft] = useState(null);
  const f = draft || settings;
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setDraft({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    try {
      const url = String(f.studioSignupUrl || '').trim();
      if (url && !/^https:\/\//.test(url)) return setMsg({ ok: false, text: 'The studio registration link must start with https://' });
      await setDoc(doc(db, 'billingSettings', 'public'), {
        paymentsMode: f.paymentsMode === 'off' ? 'off' : 'test', chargeLiveClasses: Boolean(f.chargeLiveClasses), studioSignupUrl: url,
        contactEmail: String(f.contactEmail || '').trim(), contactPhone: String(f.contactPhone || '').trim(), contactInstagram: String(f.contactInstagram || '').trim(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setDraft(null); setMsg({ ok: true, text: 'Settings saved.' });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  return (
    <Card as="form" onSubmit={save} noValidate>
      <h2>Payments</h2>
      <Field><label htmlFor="s-mode">Online sales</label>
        <select id="s-mode" value={f.paymentsMode} onChange={set('paymentsMode')}>
          <option value="test">Test mode — fake cards, “skip payment” allowed</option>
          <option value="off">Closed — no online registration or purchases</option>
        </select>
        <div className="hint">Real card payments arrive when Stripe is connected.</div>
      </Field>
      <Check><input type="checkbox" checked={f.chargeLiveClasses !== false} onChange={set('chargeLiveClasses')} /> <span>Online members use one session per live class<small>Studio members are never charged. Rejoining the same class is free.</small></span></Check>
      <h2 style={{ marginTop: '1rem' }}>Registration</h2>
      <Field><label htmlFor="s-url">Studio registration link</label><input id="s-url" value={f.studioSignupUrl} onChange={set('studioSignupUrl')} /></Field>
      <h2 style={{ marginTop: '1rem' }}>Contact details (shown on the Contact page)</h2>
      <Field><label htmlFor="s-email">Email</label><input id="s-email" type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
      <Row2>
        <Field><label htmlFor="s-phone">Phone</label><input id="s-phone" value={f.contactPhone} onChange={set('contactPhone')} /></Field>
        <Field><label htmlFor="s-ig">Instagram</label><input id="s-ig" value={f.contactInstagram} onChange={set('contactInstagram')} placeholder="@studio" /></Field>
      </Row2>
      {msg && <Alert $ok={msg.ok} style={{ marginBottom: '0.7rem' }}>{msg.text}</Alert>}
      <PrimaryBtn type="submit" disabled={!draft}>Save settings</PrimaryBtn>
    </Card>
  );
}

export default function AdminBilling() {
  const { settings } = useBillingSettings();
  const [tab, setTab] = useState('plans');
  const messages = useRows(() => query(collection(db, 'contactMessages'), orderBy('createdAt', 'desc'), limit(100)), []);
  const unread = (messages || []).filter(m => m.status === 'new').length;
  const tabs = [['plans', 'Plans & prices'], ['members', 'Members'], ['payments', 'Payments'], ['messages', 'Messages'], ['settings', 'Settings']];
  return (
    <div>
      <Title>Billing</Title>
      <Sub>Prices, online members’ sessions, payments and contact messages.</Sub>
      {settings.paymentsMode === 'test' && <Warn>🧪 <b>Test mode.</b> Payments are simulated and anyone can register with “skip payment”. Switch online sales to Closed in Settings before sharing the site publicly, until Stripe is connected.</Warn>}
      <Tabs role="tablist">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}{id === 'messages' && unread > 0 && <span className="n">{unread}</span>}</button>)}</Tabs>
      {tab === 'plans' && <PlansTab currency={settings.currency} />}
      {tab === 'members' && <MembersTab />}
      {tab === 'payments' && <PaymentsTab />}
      {tab === 'messages' && <MessagesTab rows={messages} />}
      {tab === 'settings' && <SettingsTab settings={settings} />}
    </div>
  );
}
