import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Timestamp, collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { reasonOf } from '../../lib/absences';
import { toDate } from '../../utils/dates';

// Élan Admin → Can't Make It: who told you they'll miss which class (from the member app's
// Calendar page), grouped by class. Marking them seen shows "Seen ✓" to the member.

const Page = styled.div`display: flex; flex-direction: column; gap: 1rem; max-width: 900px;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0; font-size: 1.5rem; } .sub { color: var(--text-muted); font-size: 0.88rem; margin: 0.2rem 0 0; }`;
const Tabs = styled.div`display: flex; gap: 0.4rem; flex-wrap: wrap;
  button { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.45rem 0.95rem; font-weight: 600; font-size: 0.85rem; cursor: pointer; }
  button[aria-selected='true'] { background: #78350f; border-color: #78350f; color: white; }`;
const ClassCard = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; box-shadow: 0 2px 10px var(--shadow); overflow: hidden;
  .head { display: flex; align-items: center; gap: 0.75rem; padding: 0.8rem 1rem; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
  .date { width: 48px; text-align: center; border-radius: 10px; background: var(--bg-secondary); border: 1px solid var(--border); padding: 0.25rem 0; flex-shrink: 0;
    .m { font-size: 0.6rem; font-weight: 700; text-transform: uppercase; color: var(--amber); } .d { font-family: Georgia, serif; font-weight: 700; font-size: 1.1rem; } }
  .title { flex: 1; min-width: 140px; b { display: block; color: var(--text-primary); } span { font-size: 0.8rem; color: var(--text-muted); } }
  .count { font-weight: 800; font-size: 0.8rem; color: #b45309; background: var(--warning-bg); border-radius: 999px; padding: 0.2rem 0.6rem; }`;
const Row = styled.div`display: flex; gap: 0.75rem; align-items: flex-start; padding: 0.7rem 1rem; border-bottom: 1px solid var(--border); &:last-child { border-bottom: none; }
  background: ${p => (p.$new ? 'rgba(217,119,6,0.06)' : 'transparent')};
  .who { flex: 1; min-width: 0; b { color: var(--text-primary); font-size: 0.92rem; } .r { font-size: 0.82rem; color: var(--text-secondary); margin-top: 0.1rem; }
    .n { font-size: 0.84rem; color: var(--text-primary); background: var(--bg-secondary); border-radius: 8px; padding: 0.4rem 0.55rem; margin-top: 0.35rem; white-space: pre-wrap; word-break: break-word; }
    .t { font-size: 0.72rem; color: var(--text-muted); margin-top: 0.25rem; } }
  .new { font-size: 0.62rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; background: #d97706; color: white; border-radius: 999px; padding: 0.1rem 0.45rem; margin-left: 0.35rem; }`;
const Btn = styled.button`border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 9px; padding: 0.35rem 0.7rem; font-size: 0.78rem; font-weight: 600; cursor: pointer; white-space: nowrap;
  &:disabled { opacity: 0.5; cursor: default; }`;
const Empty = styled.div`text-align: center; padding: 2.5rem 1rem; color: var(--text-muted); background: var(--bg-card); border: 1.5px dashed var(--border); border-radius: 14px;`;

const DAY = 86400_000;
const fmt = (d, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', ...opts }).format(d);
const ago = (d) => {
  if (!d) return '';
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hr${h === 1 ? '' : 's'} ago`;
  return fmt(d, { month: 'short', day: 'numeric' });
};

export default function AdminAbsences() {
  const [tab, setTab] = useState('upcoming');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    // Upcoming: classes from today on. Past: the last 30 days.
    const from = Timestamp.fromMillis(Date.now() - (tab === 'past' ? 30 * DAY : 6 * 3600_000));
    const q = tab === 'past'
      ? query(collection(db, 'absences'), where('classStart', '>=', from), where('classStart', '<', Timestamp.fromMillis(Date.now() - 6 * 3600_000)), orderBy('classStart', 'desc'))
      : query(collection(db, 'absences'), where('classStart', '>=', from), orderBy('classStart', 'asc'));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null);
    return onSnapshot(q, s => setRows(s.docs.map(d => ({ id: d.id, ...d.data() }))), err => { console.error(err); setError('Couldn’t load the list.'); setRows([]); });
  }, [tab]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const r of rows || []) {
      const key = r.eventId;
      if (!map.has(key)) map.set(key, { key, title: r.eventTitle, start: toDate(r.classStart), people: [] });
      map.get(key).people.push(r);
    }
    for (const g of map.values()) g.people.sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
    return [...map.values()];
  }, [rows]);
  const unseen = (rows || []).filter(r => !r.seenAt).length;

  const seenBy = () => auth.currentUser?.uid || null;
  async function markSeen(r) {
    try { await updateDoc(doc(db, 'absences', r.id), { seenAt: serverTimestamp(), seenBy: seenBy() }); } catch (err) { console.error(err); setError('Couldn’t mark that as seen.'); }
  }
  async function markGroupSeen(g) {
    const b = writeBatch(db);
    g.people.filter(r => !r.seenAt).forEach(r => b.update(doc(db, 'absences', r.id), { seenAt: serverTimestamp(), seenBy: seenBy() }));
    try { await b.commit(); } catch (err) { console.error(err); setError('Couldn’t mark those as seen.'); }
  }

  return (
    <Page>
      <div>
        <h1>Can’t Make It</h1>
        <p className="sub">Members tell you from the app’s Calendar page when they’ll miss a class. You also get a push for each one. Marking one seen shows “Seen ✓” to that member.</p>
      </div>
      <Tabs role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')}>Upcoming{tab === 'upcoming' && unseen ? ` · ${unseen} new` : ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'past'} onClick={() => setTab('past')}>Past 30 days</button>
      </Tabs>
      {error && <p style={{ color: 'var(--error)', margin: 0 }}>{error}</p>}
      {rows === null ? <Empty>Loading…</Empty> : !groups.length ? (
        <Empty>{tab === 'upcoming' ? '🎉 Nobody has said they’ll miss an upcoming class.' : 'Nothing in the last 30 days.'}</Empty>
      ) : groups.map(g => (
        <ClassCard key={g.key}>
          <div className="head">
            {g.start && <div className="date"><div className="m">{fmt(g.start, { month: 'short' })}</div><div className="d">{fmt(g.start, { day: 'numeric' })}</div></div>}
            <div className="title"><b>{g.title}</b><span>{g.start ? fmt(g.start, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : ''}</span></div>
            <span className="count">{g.people.length} can’t make it</span>
            {g.people.some(r => !r.seenAt) && <Btn type="button" onClick={() => markGroupSeen(g)}>Mark all seen</Btn>}
          </div>
          {g.people.map(r => {
            const reason = reasonOf(r.reason);
            return (
              <Row key={r.id} $new={!r.seenAt}>
                <div className="who">
                  <b>{r.authorName}</b>{!r.seenAt && <span className="new">New</span>}
                  <div className="r">{reason.icon} {reason.label}</div>
                  {r.note && <div className="n">{r.note}</div>}
                  <div className="t">Told you {ago(toDate(r.createdAt))}{r.seenAt ? ' · Seen ✓' : ''}</div>
                </div>
                {!r.seenAt && <Btn type="button" onClick={() => markSeen(r)}>Mark seen</Btn>}
              </Row>
            );
          })}
        </ClassCard>
      ))}
    </Page>
  );
}
