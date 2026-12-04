import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getOverlayRoot } from '../lib/viewport';
import { visibleNotices } from '../features/messaging/notices';
import { stripRichText } from '../features/messaging/richTextFormat';
import { useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toDate } from '../utils/dates';
import { canViewVideo, isAdminProfile } from '../utils/videoVisibility';

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;
const popIn = keyframes`from { opacity: 0; transform: translateY(-8px) scale(0.98); } to { opacity: 1; transform: none; }`;

const Overlay = styled.div`
  position: fixed; inset: 0; z-index: 700; background: rgba(20, 10, 0, 0.5);
  display: flex; justify-content: center; align-items: flex-start; padding: 8vh 0.75rem 1rem;
  animation: ${fadeIn} 0.15s ease-out;
`;
const Panel = styled.div`
  width: min(560px, 100%); max-height: 78vh; display: flex; flex-direction: column; overflow: hidden;
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 18px;
  box-shadow: var(--shadow-lg); animation: ${popIn} 0.18s ease-out;
`;
const InputRow = styled.div`
  display: flex; align-items: center; gap: 0.6rem; padding: 0.85rem 1rem; border-bottom: 1px solid var(--border);
  input { flex: 1; border: none; background: transparent; font-size: 1rem; color: var(--text-primary); outline: none; min-width: 0; }
  kbd { font-size: 0.65rem; color: var(--text-muted); border: 1px solid var(--border); border-radius: 5px; padding: 0.1rem 0.35rem; }
`;
const Results = styled.div`overflow-y: auto; padding: 0.4rem;`;
const GroupLabel = styled.p`
  font-size: 0.68rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--text-muted); margin: 0.6rem 0.6rem 0.25rem;
`;
const Row = styled.button`
  width: 100%; display: flex; align-items: center; gap: 0.7rem; text-align: left; border: none;
  background: ${p => (p.$active ? 'var(--bg-secondary)' : 'transparent')}; border-radius: 10px;
  padding: 0.6rem 0.65rem; cursor: pointer; color: var(--text-primary);
  outline: ${p => (p.$active ? '1.5px solid var(--amber)' : 'none')};
  .icon { font-size: 1.15rem; width: 24px; text-align: center; flex-shrink: 0; }
  .text { min-width: 0; flex: 1; }
  .title { font-size: 0.9rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 0.75rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;
const Note = styled.p`padding: 1.5rem 1rem; text-align: center; font-size: 0.875rem; color: var(--text-muted); margin: 0;`;

const PAGES = [
  { icon: '🏠', title: 'Home', path: '/home', words: 'dashboard' },
  { icon: '📅', title: 'Calendar', path: '/schedule', words: 'schedule classes subscribe reminders' },
  { icon: '💬', title: 'Class Chat', path: '/class-chat', words: 'messages chat' },
  { icon: '🎬', title: 'Videos', path: '/videos', words: 'recordings audio recorded classes' },
  { icon: '🔴', title: 'Live', path: '/live', words: 'stream broadcast watch live class camera' },
  { icon: '🔴', title: 'Live classes', path: '/live', words: 'live stream class watch' },
  { icon: '💳', title: 'Billing', path: '/billing', words: 'sessions payment card receipts' },
  { icon: '📊', title: 'My stats', path: '/stats', words: 'stats progress watched history' },
  { icon: '👤', title: 'Account', path: '/account', words: 'profile settings photo password' },
  { icon: '🚩', title: 'Report', path: '/report', words: 'bug feature suggestion feedback' },
  { icon: '🧑‍💻', title: 'Dev Info', path: '/dev-info', words: 'developer' },
  { icon: 'ℹ️', title: 'About', path: '/about', words: 'studio' },
  { icon: '📚', title: 'Resources', path: '/resources', words: 'links help' },
];

const clip = (text, n = 90) => (text && text.length > n ? `${text.slice(0, n)}…` : text || '');
const includes = (hay, needle) => String(hay || '').toLowerCase().includes(needle);

export default function GlobalSearch({ open, onClose, userProfile }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const [data, setData] = useState({ announcements: [], videos: [], messages: [], loaded: false });

  // Fetched fresh each time the search opens, so results are never stale.
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    // Resets the box each time it opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTerm('');
    setActive(0);
    setData(d => ({ ...d, loaded: false }));
    inputRef.current?.focus();

    const safe = (promise) => promise.then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []);
    Promise.all([
      safe(getDocs(collection(db, 'notices'))).then(rows => visibleNotices(rows, { user: userProfile, isAdmin: isAdminProfile(userProfile) })),
      safe(getDocs(query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(100)))),
      safe(getDocs(query(collection(db, 'messages'), where('room', '==', 'class-chat'), orderBy('createdAt', 'desc'), limit(200)))),
    ]).then(([announcements, videos, messages]) => {
      if (cancelled) return;
      setData({
        announcements,
        videos: videos.filter(v => canViewVideo(v.visibleTo, userProfile)),
        messages,
        loaded: true,
      });
    });
    return () => { cancelled = true; };
  }, [open, userProfile]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  const groups = useMemo(() => {
    const q = term.trim().toLowerCase();
    const pages = [...PAGES, ...(isAdminProfile(userProfile) ? [{ icon: '🛡️', title: 'Admin panel', path: '/admin', words: 'admin manage users' }] : [])]
      .filter(p => !q || includes(`${p.title} ${p.words}`, q))
      .map(p => ({ key: `p:${p.path}`, icon: p.icon, title: p.title, sub: '', path: p.path }));
    if (!q) return [{ label: 'Jump to', rows: pages }];

    const announcements = data.announcements
      .map(a => ({ ...a, plainTitle: stripRichText(a.title || ''), plainBody: stripRichText(a.details || '') }))
      .filter(a => includes(`${a.plainTitle} ${a.plainBody}`, q)).slice(0, 5)
      .map(a => ({ key: `a:${a.id}`, icon: '📌', title: a.plainTitle, sub: clip(a.plainBody), path: '/home' }));
    const videos = data.videos
      .filter(v => includes(`${v.title} ${v.instructor} ${v.description} ${(v.tags || []).join(' ')}`, q)).slice(0, 5)
      .map(v => ({ key: `v:${v.id}`, icon: v.mediaType === 'video' ? '🎬' : '🎧', title: v.title, sub: [v.instructor, v.date].filter(Boolean).join(' · '), path: `/videos?q=${encodeURIComponent(v.title)}` }));
    const messages = data.messages
      .filter(m => includes(`${m.text} ${m.senderName}`, q)).slice(0, 5)
      .map(m => ({
        key: `m:${m.id}`, icon: '💬', title: clip(m.text || 'Attachment', 70),
        sub: `${m.senderName || 'Student'} · ${toDate(m.createdAt)?.toLocaleDateString([], { month: 'short', day: 'numeric' }) || ''}`,
        path: `/class-chat?m=${m.id}`,
      }));
    return [
      { label: 'Pages', rows: pages },
      { label: 'Notices', rows: announcements },
      { label: 'Videos', rows: videos },
      { label: 'Class Chat', rows: messages },
    ].filter(g => g.rows.length);
  }, [term, data, userProfile]);

  const flat = groups.flatMap(g => g.rows);

  function go(row) {
    onClose();
    navigate(row.path);
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, flat.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && flat[active]) { e.preventDefault(); go(flat[active]); }
  }

  if (!open) return null;

  let index = -1;
  return createPortal(
    <Overlay onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <Panel role="dialog" aria-modal="true" aria-label="Search">
        <InputRow>
          <span aria-hidden="true">🔍</span>
          <input
            ref={inputRef}
            value={term}
            onChange={(e) => { setTerm(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Search pages, notices, videos, chat…"
            aria-label="Search"
            autoFocus
          />
          <kbd>esc</kbd>
        </InputRow>
        <Results>
          {groups.map(group => (
            <div key={group.label}>
              <GroupLabel>{group.label}</GroupLabel>
              {group.rows.map((row) => {
                index += 1;
                const i = index;
                return (
                  <Row key={row.key} $active={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(row)}>
                    <span className="icon">{row.icon}</span>
                    <span className="text">
                      <div className="title">{row.title}</div>
                      {row.sub && <div className="sub">{row.sub}</div>}
                    </span>
                  </Row>
                );
              })}
            </div>
          ))}
          {term.trim() && !flat.length && <Note>{data.loaded ? `Nothing found for “${term.trim()}”.` : 'Searching…'}</Note>}
          {term.trim() && flat.length > 0 && !data.loaded && <Note>Still searching…</Note>}
        </Results>
      </Panel>
    </Overlay>,
    getOverlayRoot(),
  );
}
