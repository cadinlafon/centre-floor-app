import { useEffect, useMemo, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useTeacherThreads } from '../../lib/teacherChat';
import { usePresence } from '../../lib/chatPeople';
import { toDate } from '../../utils/dates';
import { sortStudents } from './shared';

// The teacher's side of Teacher Chat: every student, unread messages on top.

const rise = keyframes`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; }`;
// The width is set outright: inside Élan Admin's column, auto margins would otherwise let long previews widen the page.
const Page = styled.div`width: 100%; box-sizing: border-box; padding: 1.25rem; max-width: 640px; margin: 0 auto;
  h1 { font-family: var(--font-display, Georgia, serif); font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.15rem; }
  .sub { font-size: 0.85rem; color: var(--text-muted); margin: 0 0 0.9rem; }`;
const Search = styled.input`width: 100%; box-sizing: border-box; padding: 0.7rem 0.95rem; margin-bottom: 0.9rem; border-radius: 14px;
  border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-primary); font-size: 0.9rem;
  &:focus { outline: none; border-color: var(--amber); }`;
const Row = styled.button`
  width: 100%; display: flex; align-items: center; gap: 0.75rem; text-align: left; cursor: pointer; color: var(--text-primary);
  background: ${p => (p.$unread ? 'var(--warning-bg)' : 'var(--bg-card)')}; border: 1.5px solid ${p => (p.$unread ? 'var(--amber)' : 'var(--border)')};
  border-radius: 16px; padding: 0.7rem 0.85rem; margin-bottom: 0.5rem; animation: ${rise} 0.25s ease-out backwards;
  .av { position: relative; width: 44px; height: 44px; border-radius: 50%; flex-shrink: 0; background: linear-gradient(135deg, #78350f, #d97706); color: white; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
  .av i { position: absolute; right: -1px; bottom: -1px; width: 12px; height: 12px; border-radius: 50%; background: #22c55e; border: 2px solid var(--bg-card); }
  .m { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .n { font-weight: ${p => (p.$unread ? 800 : 600)}; font-size: 0.95rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .p { font-size: 0.82rem; color: ${p => (p.$unread ? 'var(--text-primary)' : 'var(--text-muted)')}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .r { display: flex; flex-direction: column; align-items: flex-end; gap: 0.25rem; flex-shrink: 0; font-size: 0.72rem; color: var(--text-muted); }
  .b { min-width: 20px; padding: 0 0.35rem; height: 20px; border-radius: 999px; background: #dc2626; color: white; font-weight: 800; display: flex; align-items: center; justify-content: center; }`;
const Empty = styled.p`text-align: center; color: var(--text-muted); padding: 2.5rem 1rem; font-size: 0.9rem;`;

function when(ts) {
  const d = toDate(ts);
  if (!d) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (now - d < 6 * 86400_000) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function StudentList({ teacherUid, onOpen }) {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const threads = useTeacherThreads(teacherUid, true);
  const presence = usePresence(true);

  // Only admins can list users — and the teacher is always an admin.
  useEffect(() => onSnapshot(
    query(collection(db, 'users'), where('status', '==', 'approved')),
    s => setPeople(s.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => u.uid !== teacherUid && u.disabled !== true)),
    () => setError('Couldn’t load your students.'),
  ), [teacherUid]);

  const rows = useMemo(() => sortStudents(people || [], threads), [people, threads]);
  const term = search.trim().toLowerCase();
  const shown = rows.filter(r => !term || String(r.name || '').toLowerCase().includes(term));
  const unread = rows.filter(r => r.unread).length;

  return (
    <Page>
      <h1>Student Chat</h1>
      <p className="sub">{unread ? `${unread} waiting for a reply` : 'You’re all caught up'} · private, one to one</p>
      <Search type="search" placeholder="Find a student…" aria-label="Find a student" value={search} onChange={e => setSearch(e.target.value)} />
      {error && <Empty role="alert">{error}</Empty>}
      {!error && !people && <Empty>Loading…</Empty>}
      {people && !shown.length && <Empty>{term ? 'Nobody matches.' : 'No students yet.'}</Empty>}
      {shown.map(r => (
        <Row key={r.uid} type="button" $unread={r.unread} onClick={() => onOpen(r.uid)}>
          <span className="av">{r.photoURL ? <img src={r.photoURL} alt="" /> : (r.name || '?')[0].toUpperCase()}{presence.isActive(r.uid) && <i aria-label="Active now" />}</span>
          <span className="m">
            <span className="n">{r.name || r.email || 'Student'}</span>
            <span className="p">{r.thread?.lastMessageText ? `${r.thread.lastSenderId === teacherUid ? 'You: ' : ''}${r.thread.lastMessageText}` : 'No messages yet'}</span>
          </span>
          <span className="r">{when(r.thread?.lastMessageAt)}{r.unread && <span className="b" aria-label={`${r.thread.teacherUnread} unread`}>{r.thread.teacherUnread}</span>}</span>
        </Row>
      ))}
    </Page>
  );
}
