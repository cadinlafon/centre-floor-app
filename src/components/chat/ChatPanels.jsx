import { useEffect, useMemo, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { toDate } from '../../utils/dates';
import { callMedia, uploadChatFile } from '../../lib/media';
import { chatUploadError, isImageUpload } from '../../utils/chatFiles';
import {
  addSharedItem, addThreadReply, deleteSharedItem, deleteThread, deleteThreadReply, setThreadHidden, unpinFromBoard,
} from '../../lib/chatPanels';
import { announce } from '../../lib/notify';
import { MessageText } from './MessageText';

const NO_HANDLES = new Set();

// The class chat's toolbar (Board · Shared · Threads) and the panels it opens.

const slideIn = keyframes`from{transform:translateX(100%);}to{transform:none;}`;
const fade = keyframes`from{opacity:0;}to{opacity:1;}`;

// Sits in the chat's pinned header, to the left of the search bar. Small: icon + short label,
// icon only on narrow phones.
const Bar = styled.div`
  display: flex; gap: 0.1rem; padding: 0.15rem; flex-shrink: 0;
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 999px;
`;
const BarBtn = styled.button`
  position: relative; justify-content: center; border: none; background: transparent; color: var(--text-primary); border-radius: 999px;
  padding: 0.28rem 0.5rem; font-size: 0.7rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.2rem; min-height: 28px;
  &:hover { background: var(--bg-secondary); transform: none; box-shadow: none; }
  .ico { font-size: 0.85rem; line-height: 1; }
  .dot { position: absolute; top: 2px; right: 3px; width: 7px; height: 7px; border-radius: 50%; background: #dc2626; border: 1.5px solid var(--bg-card); }
  @media (max-width: 520px) { padding: 0.28rem 0.45rem; .lbl { display: none; } }
`;

export function ChatToolbar({ onOpen, dots = {} }) {
  const items = [['board', '📌', 'Board'], ['shared', '📁', 'Shared'], ['threads', '🧵', 'Threads']];
  return (
    <Bar role="toolbar" aria-label="Chat tools">
      {items.map(([id, icon, label]) => (
        <BarBtn key={id} type="button" onClick={() => onOpen(id)} aria-label={dots[id] ? `${label} (new)` : label} title={label}>
          <span className="ico" aria-hidden="true">{icon}</span><span className="lbl">{label}</span>{dots[id] && <span className="dot" aria-hidden="true" />}
        </BarBtn>
      ))}
    </Bar>
  );
}

// ── shell for every panel ────────────────────────────────────────────────────
const Scrim = styled.div`position: fixed; inset: 0; z-index: 650; background: rgba(20,10,0,0.4); animation: ${fade} 0.18s ease-out; display: flex; justify-content: flex-end;`;
const Sheet = styled.aside`
  width: min(440px, 100%); height: 100%; background: var(--bg-primary); display: flex; flex-direction: column; box-shadow: -8px 0 30px rgba(0,0,0,0.25);
  animation: ${slideIn} 0.24s cubic-bezier(.2,.9,.3,1); @media (prefers-reduced-motion: reduce) { animation: none; }
`;
const Head = styled.div`
  display: flex; align-items: center; gap: 0.6rem; padding: 0.9rem 1rem; background: var(--bg-card); border-bottom: 1.5px solid var(--border);
  h3 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0; font-size: 1.1rem; flex: 1; }
  button { border: 1px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 10px; min-width: 36px; height: 36px; cursor: pointer; }
`;
const Body = styled.div`flex: 1; overflow-y: auto; padding: 0.85rem; display: flex; flex-direction: column; gap: 0.6rem; overscroll-behavior: contain;`;
const Empty = styled.p`text-align: center; color: var(--text-muted); font-size: 0.9rem; padding: 2rem 1rem; margin: 0; line-height: 1.5;`;
const Item = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 0.75rem 0.85rem;
  .who { font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem; } .who b { color: var(--brown-dark); }
  .text { font-size: 0.92rem; color: var(--text-primary); white-space: pre-wrap; word-break: break-word; line-height: 1.45; }
  .meta { font-size: 0.7rem; color: var(--text-muted); margin-top: 0.4rem; }
  .row { display: flex; gap: 0.35rem; flex-wrap: wrap; margin-top: 0.55rem; }
`;
const Small = styled.button`
  border: 1px solid var(--border); background: var(--bg-secondary); color: var(--text-secondary); border-radius: 999px; padding: 0.28rem 0.7rem;
  font-size: 0.75rem; font-weight: 600; cursor: pointer; ${p => p.$danger && 'color: #dc2626; border-color: #fca5a5;'}
`;
const Pill = styled.span`font-size: 0.62rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border-radius: 999px; padding: 0.1rem 0.45rem; background: var(--warning-bg); color: var(--warning); margin-left: 0.35rem;`;
const Composer = styled.form`
  display: flex; gap: 0.4rem; padding: 0.6rem 0.75rem calc(0.6rem + env(safe-area-inset-bottom)); background: var(--bg-card); border-top: 1.5px solid var(--border);
  textarea, input { flex: 1; min-width: 0; padding: 0.6rem 0.85rem; border: 1.5px solid var(--border); border-radius: 18px; background: var(--bg-secondary); color: var(--text-primary); font: inherit; font-size: 0.9rem; resize: none; }
  button { border: none; border-radius: 18px; padding: 0 1rem; font-weight: 700; color: white; cursor: pointer; background: linear-gradient(135deg, #78350f, #d97706); &:disabled { opacity: 0.5; } }
`;
const when = (ts) => { const d = toDate(ts); return d ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };

function Panel({ title, onClose, onBack, children, footer }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <Scrim onClick={onClose}>
      <Sheet role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <Head>{onBack && <button type="button" onClick={onBack} aria-label="Back">‹</button>}<h3>{title}</h3><button type="button" onClick={onClose} aria-label="Close">✕</button></Head>
        <Body>{children}</Body>
        {footer}
      </Sheet>
    </Scrim>
  );
}

function useSignedUrls(keys) {
  const [urls, setUrls] = useState({});
  const wanted = keys.filter(k => k && !urls[k]).join('|');
  useEffect(() => {
    if (!wanted) return undefined;
    let off = false;
    callMedia('chat-urls', { keys: wanted.split('|') }).then(r => { if (!off) setUrls(u => ({ ...u, ...r.urls })); }).catch(() => {});
    return () => { off = true; };
  }, [wanted]);
  return urls;
}

// ── Board ────────────────────────────────────────────────────────────────────
export function BoardPanel({ messages, isAdmin, onClose, onShowInChat, focusId }) {
  const pinned = useMemo(() => messages.filter(m => m.pinned && m.type !== 'system')
    .sort((a, b) => (toDate(b.pinnedAt)?.getTime() ?? 0) - (toDate(a.pinnedAt)?.getTime() ?? 0)), [messages]);
  const urls = useSignedUrls(pinned.flatMap(m => (m.attachments || []).map(a => a.key)));
  const focusRef = useRef(null);
  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }); }, [focusId]);
  return (
    <Panel title="📌 Board" onClose={onClose}>
      {!pinned.length ? <Empty>Nothing on the board yet.{isAdmin ? ' Press and hold a message, then choose “Pin to board”.' : ' Important messages from your instructor will appear here.'}</Empty> : pinned.map(m => (
        <Item key={m.id} ref={m.id === focusId ? focusRef : undefined} style={m.id === focusId ? { borderColor: 'var(--amber)' } : undefined}>
          <div className="who"><b>{m.senderName}</b> · {when(m.createdAt)}</div>
          {(m.attachments || []).map((a, i) => {
            const href = a.key ? urls[a.key] : a.url;
            return isImageUpload(a.name, a.type)
              ? (href ? <img key={i} src={href} alt={a.name} style={{ maxWidth: '100%', borderRadius: 10, display: 'block', marginBottom: '.35rem' }} /> : <div key={i} className="meta">🖼️ Loading image…</div>)
              : <a key={i} href={href} target="_blank" rel="noreferrer" style={{ display: 'block', fontSize: '.85rem', marginBottom: '.3rem', color: 'var(--amber)' }}>📎 {a.name}</a>;
          })}
          {m.text && <div className="text"><MessageText text={m.text} handles={NO_HANDLES} /></div>}
          <div className="meta">Pinned by {m.pinnedByName || 'an admin'}{m.pinnedAt ? ` · ${when(m.pinnedAt)}` : ''}</div>
          <div className="row">
            <Small type="button" onClick={() => onShowInChat(m.id)}>Show in chat</Small>
            {isAdmin && <Small type="button" $danger onClick={() => unpinFromBoard(m)}>Unpin</Small>}
          </div>
        </Item>
      ))}
    </Panel>
  );
}

// ── Threads ──────────────────────────────────────────────────────────────────
function ThreadView({ thread, user, isAdmin, onBack, onClose }) {
  const [replies, setReplies] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  useEffect(() => onSnapshot(query(collection(db, 'chatThreads', thread.id, 'replies'), orderBy('createdAt', 'asc')),
    s => setReplies(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => console.error('Replies listener failed', e)), [thread.id]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [replies.length]);
  async function send(e) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try { const replyId = await addThreadReply(thread.id, user, text); setText(''); if (replyId) announce('/thread-reply', { threadId: thread.id, replyId }); } catch (err) { console.error(err); }
    setBusy(false);
  }
  return (
    <Panel title="🧵 Thread" onClose={onClose} onBack={onBack}
      footer={thread.hidden && !isAdmin ? null : (
        <Composer onSubmit={send}>
          <textarea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder="Reply in thread…" aria-label="Reply in thread" maxLength={2000}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} />
          <button type="submit" disabled={!text.trim() || busy}>Send</button>
        </Composer>
      )}>
      <Item style={{ borderColor: 'var(--amber)' }}>
        <div className="who"><b>{thread.rootSenderName}</b>{thread.hidden && <Pill>Hidden</Pill>}</div>
        <div className="text">{thread.rootText ? <MessageText text={thread.rootText} handles={NO_HANDLES} /> : '—'}</div>
        <div className="meta">{thread.replyCount || 0} repl{thread.replyCount === 1 ? 'y' : 'ies'} · started by {thread.createdByName}</div>
      </Item>
      {replies.length === 0 && <Empty>No replies yet — start the conversation.</Empty>}
      {replies.map(r => (
        <Item key={r.id}>
          <div className="who"><b>{r.senderName}</b> · {when(r.createdAt)}</div>
          <div className="text"><MessageText text={r.text} handles={NO_HANDLES} /></div>
          {(isAdmin || r.senderId === user.uid) && <div className="row"><Small type="button" $danger onClick={() => { if (window.confirm('Delete this reply?')) deleteThreadReply(thread.id, r.id); }}>Delete</Small></div>}
        </Item>
      ))}
      <div ref={end} />
    </Panel>
  );
}

export function ThreadsPanel({ threads, user, isAdmin, openId, onOpenThread, onClose }) {
  const open = threads.find(t => t.id === openId);
  if (open) return <ThreadView thread={open} user={user} isAdmin={isAdmin} onBack={() => onOpenThread(null)} onClose={onClose} />;
  return (
    <Panel title="🧵 Threads" onClose={onClose}>
      {!threads.length ? <Empty>No threads yet. Press and hold a message and choose “Thread” to start one.</Empty> : threads.map(t => (
        <Item key={t.id} style={t.hidden ? { opacity: 0.65 } : undefined}>
          <div className="who"><b>{t.rootSenderName}</b>{t.hidden && <Pill>Hidden</Pill>}</div>
          <div className="text" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t.rootText || '—'}</div>
          <div className="meta">{t.replyCount || 0} repl{t.replyCount === 1 ? 'y' : 'ies'}{t.lastReplyBy ? ` · last from ${t.lastReplyBy}` : ''} · {when(t.lastReplyAt)}</div>
          <div className="row">
            <Small type="button" onClick={() => onOpenThread(t.id)}>Open</Small>
            {isAdmin && <Small type="button" onClick={() => setThreadHidden(t.id, !t.hidden)}>{t.hidden ? 'Unhide' : 'Hide'}</Small>}
            {isAdmin && <Small type="button" $danger onClick={() => { if (window.confirm('Delete this thread and all its replies?')) deleteThread(t.id); }}>Delete</Small>}
          </div>
        </Item>
      ))}
    </Panel>
  );
}

// ── Shared ───────────────────────────────────────────────────────────────────
const ICONS = { pdf: '📄', zip: '🗜️', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊', ppt: '📽️', pptx: '📽️', mp3: '🎵', m4a: '🎵', wav: '🎵', mp4: '🎬', mov: '🎬' };
const iconFor = (it) => (it.kind === 'link' ? '🔗' : isImageUpload(it.name, it.type) ? '🖼️' : ICONS[String(it.name || '').split('.').pop().toLowerCase()] || '📎');
const size = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

export function SharedPanel({ room, items, user, isAdmin, onClose }) {
  const urls = useSignedUrls(items.filter(i => i.kind === 'file').map(i => i.key));
  const [mode, setMode] = useState(null); // 'link' | null
  const [link, setLink] = useState({ title: '', url: '', note: '' });
  const [status, setStatus] = useState('');
  const fileRef = useRef(null);

  async function upload(e) {
    const files = [...e.target.files].slice(0, 10); e.target.value = '';
    for (const f of files) {
      const reason = chatUploadError({ name: f.name, contentType: f.type, size: f.size, isAdmin: true });
      if (reason) { setStatus(`${f.name}: ${reason}`); continue; }
      try {
        setStatus(`Uploading ${f.name}… 0%`);
        const up = await uploadChatFile(room, f, true, p => setStatus(`Uploading ${f.name}… ${Math.round(p * 100)}%`));
        await addSharedItem(room, user, { kind: 'file', title: f.name, ...up });
        setStatus(`${f.name} shared ✓`);
      } catch (err) { setStatus(err.message || 'Upload failed'); }
    }
  }
  async function addLink(e) {
    e.preventDefault();
    const url = link.url.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) { setStatus('Links must start with https://'); return; }
    await addSharedItem(room, user, { kind: 'link', title: link.title.trim().slice(0, 120) || url, url, note: link.note.trim().slice(0, 300) });
    setLink({ title: '', url: '', note: '' }); setMode(null); setStatus('Link shared ✓');
  }

  return (
    <Panel title="📁 Shared" onClose={onClose}>
      {isAdmin && (
        <Item>
          <div className="who"><b>Share with the class</b> (only admins can add here)</div>
          <div className="row">
            <Small type="button" onClick={() => fileRef.current?.click()}>⬆️ Upload files</Small>
            <Small type="button" onClick={() => setMode(mode === 'link' ? null : 'link')}>🔗 Add a link</Small>
          </div>
          <input ref={fileRef} type="file" multiple hidden onChange={upload} />
          {mode === 'link' && (
            <form onSubmit={addLink} style={{ display: 'grid', gap: '.4rem', marginTop: '.6rem' }}>
              {['title', 'url', 'note'].map(k => (
                <input key={k} value={link[k]} onChange={e => setLink({ ...link, [k]: e.target.value })} placeholder={k === 'url' ? 'https://…' : k === 'title' ? 'Title' : 'Note (optional)'} aria-label={k}
                  style={{ padding: '.55rem .75rem', border: '1.5px solid var(--border)', borderRadius: 10, background: 'var(--bg-secondary)', color: 'var(--text-primary)', font: 'inherit' }} />
              ))}
              <Small type="submit" style={{ justifySelf: 'start' }}>Share link</Small>
            </form>
          )}
          {status && <div className="meta" role="status">{status}</div>}
        </Item>
      )}
      {!items.length ? <Empty>Nothing shared yet.{isAdmin ? '' : ' Files and links your instructor shares will appear here.'}</Empty> : items.map(it => {
        const href = it.kind === 'link' ? it.url : urls[it.key];
        return (
          <Item key={it.id}>
            <div style={{ display: 'flex', gap: '.6rem', alignItems: 'flex-start' }}>
              <span style={{ fontSize: '1.5rem' }} aria-hidden="true">{iconFor(it)}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <a href={href || undefined} target="_blank" rel="noreferrer" download={it.kind === 'file' ? it.name : undefined}
                  style={{ fontWeight: 700, color: 'var(--brown-dark)', wordBreak: 'break-word', textDecoration: 'none' }}>{it.title || it.name}</a>
                {it.note && <div className="text" style={{ fontSize: '.85rem' }}>{it.note}</div>}
                <div className="meta">{it.kind === 'file' ? `${size(it.size)} · ` : ''}{it.addedByName} · {when(it.createdAt)}{it.kind === 'file' && !href ? ' · preparing link…' : ''}</div>
              </div>
            </div>
            {isAdmin && <div className="row"><Small type="button" $danger onClick={() => { if (window.confirm(`Remove “${it.title || it.name}” from Shared?`)) deleteSharedItem(it.id); }}>Remove</Small></div>}
          </Item>
        );
      })}
    </Panel>
  );
}
