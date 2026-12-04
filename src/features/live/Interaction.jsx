import { useEffect, useMemo, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { addDoc, collection, deleteDoc, doc, query, orderBy, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { MAX_COMMENT_LENGTH, MAX_QUESTION_LENGTH, REACTIONS } from './shared/constants.js';
import { checkComment } from './shared/moderation.js';
import { toDate } from '../../utils/dates';
import { useOwnDoc, useQueryRows } from './hooks';

const rise = keyframes`0% { opacity: 0; transform: translateY(0) scale(0.6); } 15% { opacity: 1; } 100% { opacity: 0; transform: translateY(-220px) scale(1.4); }`;
const Floaty = styled.span`position: absolute; bottom: 4.5rem; right: ${p => p.$right}%; font-size: 1.7rem; animation: ${rise} 3.4s ease-out forwards; pointer-events: none; @media (prefers-reduced-motion: reduce) { animation: none; opacity: 0; }`;

/** Emoji from everyone in the class drifting up over the video. Derived from the last few seconds of reactions. */
export function FloatingReactions({ reactions, now }) {
  const fresh = reactions.filter(r => now - (r.createdAt?.toMillis?.() ?? now) < 3400).slice(-14);
  return <>{fresh.map(r => <Floaty key={r.id} aria-hidden="true" $right={4 + ((r.id.charCodeAt(0) + r.id.charCodeAt(1)) % 18)}>{r.emoji}</Floaty>)}</>;
}

const Row = styled.div`display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center;`;
const Emoji = styled.button`border: 1.5px solid var(--border); background: var(--bg-card); border-radius: 999px; font-size: 1.25rem; width: 44px; height: 44px; cursor: pointer; &:active { transform: scale(1.25); } &:disabled { opacity: 0.5; }`;
const Hand = styled.button`border: 1.5px solid ${p => (p.$on ? '#d97706' : 'var(--border)')}; background: ${p => (p.$on ? 'var(--warning-bg)' : 'var(--bg-card)')}; color: var(--text-primary); border-radius: 999px; padding: 0 1rem; height: 44px; cursor: pointer; font-weight: 700; font-size: 0.88rem;`;

export function ReactionBar({ sessionId, profile }) {
  const [wait, setWait] = useState(false);
  const hand = useOwnDoc(sessionId && profile?.uid ? `liveSessions/${sessionId}/hands/${profile.uid}` : null);
  const raised = Boolean(hand?.raised);

  async function react(emoji) {
    if (wait) return;
    setWait(true); setTimeout(() => setWait(false), 900);
    try { await addDoc(collection(db, 'liveSessions', sessionId, 'reactions'), { uid: profile.uid, name: profile.name || 'Member', emoji, createdAt: serverTimestamp() }); } catch { /* a missed emoji is fine */ }
  }
  async function toggleHand() {
    const ref = doc(db, 'liveSessions', sessionId, 'hands', profile.uid);
    try { if (raised) await deleteDoc(ref); else await setDoc(ref, { uid: profile.uid, name: profile.name || 'Member', raised: true, at: serverTimestamp() }); } catch { /* ignore */ }
  }
  return (
    <Row role="group" aria-label="Reactions">
      {REACTIONS.map(e => <Emoji key={e} type="button" aria-label={`React ${e}`} disabled={wait} onClick={() => react(e)}>{e}</Emoji>)}
      <Hand type="button" $on={raised} aria-pressed={raised} onClick={toggleHand}>{raised ? '✋ Hand raised — tap to lower' : '✋ Raise hand'}</Hand>
    </Row>
  );
}

const Tabs = styled.div`display: flex; border-bottom: 1.5px solid var(--border); overflow-x: auto; button { flex: 1; border: none; background: none; padding: 0.7rem 0.6rem; font-size: 0.85rem; font-weight: 700; color: var(--text-muted); cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -1.5px; white-space: nowrap; } button[aria-selected='true'] { color: var(--brown-dark); border-bottom-color: var(--amber); }`;
const Panel = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; overflow: hidden; box-shadow: 0 2px 10px var(--shadow);`;
const List = styled.div`max-height: ${p => p.$h || '300px'}; min-height: 120px; overflow-y: auto; padding: 0.7rem 1rem; display: flex; flex-direction: column; gap: 0.5rem; overscroll-behavior: contain; .empty { color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1.4rem 0; }`;
const Msg = styled.div`font-size: ${p => (p.$big ? '1rem' : '0.88rem')}; line-height: 1.4; word-break: break-word; color: var(--text-primary); display: flex; gap: 0.4rem; .who { font-weight: 700; color: ${p => (p.$coach ? '#dc2626' : 'var(--brown-dark)')}; margin-right: 0.3rem; } .badge { font-size: 0.6rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: white; background: #dc2626; border-radius: 999px; padding: 0.05rem 0.4rem; margin-right: 0.3rem; } .t { color: var(--text-muted); font-size: 0.7rem; margin-left: 0.3rem; } .del { margin-left: auto; border: none; background: none; cursor: pointer; opacity: 0.5; }`;
const Form = styled.form`display: flex; gap: 0.5rem; padding: 0.6rem 0.8rem 0.8rem; border-top: 1px solid var(--border); input, textarea { flex: 1; min-width: 0; padding: 0.6rem 0.85rem; border: 1.5px solid var(--border); border-radius: 18px; background: var(--bg-secondary); color: var(--text-primary); font-size: 0.9rem; font-family: inherit; } button { border: none; border-radius: 18px; padding: 0 1rem; font-weight: 700; color: white; cursor: pointer; background: linear-gradient(135deg, #78350f, #d97706); &:disabled { opacity: 0.5; cursor: default; } }`;
const Note = styled.p`font-size: 0.78rem; margin: 0; padding: 0 1rem 0.5rem; color: ${p => (p.$bad ? 'var(--error)' : 'var(--text-muted)')};`;
const time = (ts) => toDate(ts)?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) || '';

function ChatTab({ sessionId, profile, sessionDoc, comments, bigText }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [tick, setTick] = useState(Date.now);
  const box = useRef(null);
  useEffect(() => { const id = setInterval(() => setTick(Date.now()), 500); return () => clearInterval(id); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [comments.length]);

  const muted = (sessionDoc?.mutedUids || []).includes(profile.uid);
  const off = sessionDoc?.chatEnabled === false;
  const wait = Math.max(0, Math.ceil((cooldownUntil - tick) / 1000));

  async function send(e) {
    e.preventDefault();
    const c = checkComment(text, { maxLength: MAX_COMMENT_LENGTH });
    if (!c.ok) return setNote(c.reason);
    if (wait > 0) return setNote(`Slow mode — wait ${wait}s.`);
    setNote('');
    try {
      await addDoc(collection(db, 'liveSessions', sessionId, 'comments'), { uid: profile.uid, name: profile.name || 'Member', text: c.text, isAdmin: false, createdAt: serverTimestamp() });
      setText('');
      if (sessionDoc?.slowModeSec) setCooldownUntil(Date.now() + sessionDoc.slowModeSec * 1000);
    } catch (err) { setNote(err.code === 'permission-denied' ? 'You can’t post right now.' : 'Couldn’t send that.'); }
  }

  return (
    <div>
      <List ref={box}>
        {comments.length === 0 && <div className="empty">No messages yet — say hello! 👋</div>}
        {comments.map(c => (
          <Msg key={c.id} $coach={c.isAdmin} $big={bigText}>
            <span><span className="who">{c.name}</span>{c.isAdmin && <span className="badge">Instructor</span>}{c.text}<span className="t">{time(c.createdAt)}</span></span>
            {c.uid === profile.uid && <button type="button" className="del" aria-label="Delete my message" onClick={() => deleteDoc(doc(db, 'liveSessions', sessionId, 'comments', c.id)).catch(() => {})}>🗑</button>}
          </Msg>
        ))}
      </List>
      {off ? <Note>Chat is turned off for this class.</Note> : muted ? <Note $bad>An instructor has turned off your chat for this class.</Note> : (
        <>
          {note && <Note $bad role="alert">{note}</Note>}
          {sessionDoc?.slowModeSec > 0 && !note && <Note>Slow mode: one message every {sessionDoc.slowModeSec}s{wait ? ` (${wait}s left)` : ''}.</Note>}
          <Form onSubmit={send}><input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_COMMENT_LENGTH} placeholder="Say something nice…" aria-label="Chat message" /><button type="submit" disabled={!text.trim() || wait > 0}>Send</button></Form>
        </>
      )}
    </div>
  );
}

function QuestionsTab({ sessionId, profile, sessionDoc, questions }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const off = sessionDoc?.questionsEnabled === false;
  // My questions, plus any the instructor has answered (so everyone benefits).
  const visible = questions.filter(q => q.uid === profile.uid || q.status === 'answered');

  async function ask(e) {
    e.preventDefault();
    const c = checkComment(text, { maxLength: MAX_QUESTION_LENGTH });
    if (!c.ok) return setNote(c.reason);
    setNote('');
    try { await addDoc(collection(db, 'liveSessions', sessionId, 'questions'), { uid: profile.uid, name: profile.name || 'Member', text: c.text, status: 'open', createdAt: serverTimestamp() }); setText(''); setNote('Sent to the instructor ✓'); setTimeout(() => setNote(''), 2500); }
    catch { setNote('Couldn’t send your question.'); }
  }
  return (
    <div>
      <List>
        {visible.length === 0 && <div className="empty">Ask the instructor a question — they’ll see it in their list.</div>}
        {visible.map(q => (
          <Msg key={q.id}><span><span className="who">{q.uid === profile.uid ? 'You' : q.name}</span>{q.text}<span className="t">{q.status === 'answered' ? '✓ answered' : q.status === 'dismissed' ? 'dismissed' : 'waiting'}</span></span></Msg>
        ))}
      </List>
      {off ? <Note>Questions are turned off for this class.</Note> : (
        <>
          {note && <Note $bad={!note.includes('✓')}>{note}</Note>}
          <Form onSubmit={ask}><input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_QUESTION_LENGTH} placeholder="Ask the instructor…" aria-label="Your question" /><button type="submit" disabled={!text.trim()}>Ask</button></Form>
        </>
      )}
    </div>
  );
}

const PollBox = styled.div`padding: 0.8rem 1rem; border-bottom: 1px solid var(--border); h4 { margin: 0 0 0.5rem; font-size: 0.95rem; color: var(--text-primary); font-family: inherit; } .opt { display: block; width: 100%; text-align: left; border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 10px; padding: 0.6rem 0.8rem; margin-bottom: 0.4rem; cursor: pointer; font-size: 0.88rem; position: relative; overflow: hidden; } .opt .fill { position: absolute; inset: 0 auto 0 0; background: rgba(217,119,6,0.25); } .opt span { position: relative; } .opt .n { float: right; } small { color: var(--text-muted); }`;
function Poll({ sessionId, poll, uid }) {
  const votes = useQueryRows(() => query(collection(db, 'liveSessions', sessionId, 'polls', poll.id, 'votes'), orderBy('createdAt', 'asc')), [sessionId, poll.id]);
  const mine = votes.find(v => v.id === uid);
  const counts = poll.options.map((_, i) => votes.filter(v => v.option === i).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const showResults = Boolean(mine) || poll.status === 'closed';
  const vote = (i) => setDoc(doc(db, 'liveSessions', sessionId, 'polls', poll.id, 'votes', uid), { uid, option: i, createdAt: serverTimestamp() }).catch(() => {});
  return (
    <PollBox>
      <h4>{poll.question}</h4>
      {poll.options.map((o, i) => (
        <button key={i} type="button" className="opt" disabled={showResults} onClick={() => vote(i)} aria-label={showResults ? `${o}: ${counts[i]} votes` : `Vote ${o}`}>
          {showResults && <span className="fill" style={{ width: `${total ? (counts[i] / total) * 100 : 0}%` }} />}
          <span>{o}{mine?.option === i ? ' ✓' : ''}</span>{showResults && <span className="n">{total ? Math.round((counts[i] / total) * 100) : 0}%</span>}
        </button>
      ))}
      <small>{total} vote{total === 1 ? '' : 's'} · {poll.status === 'closed' ? 'closed' : mine ? 'thanks for voting' : 'tap to vote'}</small>
    </PollBox>
  );
}

function PollsTab({ sessionId, uid, polls }) {
  const open = polls.filter(p => p.status === 'open');
  if (!polls.length) return <List><div className="empty">No polls right now. The instructor can launch one any time.</div></List>;
  return <div style={{ maxHeight: 360, overflowY: 'auto' }}>{[...open, ...polls.filter(p => p.status !== 'open')].map(p => <Poll key={p.id} sessionId={sessionId} poll={p} uid={uid} />)}</div>;
}

/** Private notes for this class, saved to the member's own account (nobody else can read them). */
function NotesTab({ sessionId, uid, sessionTitle }) {
  const saved = useOwnDoc(`users/${uid}/liveNotes/${sessionId}`);
  const [draft, setDraft] = useState(null);                  // null until they type; then it's what they typed
  const [state, setState] = useState('');
  const value = draft ?? saved?.text ?? '';
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function change(text) {
    setDraft(text); setState('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try { await setDoc(doc(db, 'users', uid, 'liveNotes', sessionId), { text, title: sessionTitle || '', updatedAt: serverTimestamp() }); setState('Saved ✓'); } catch { setState('Couldn’t save'); }
    }, 1200);
  }
  return (
    <div style={{ padding: '0.8rem 1rem 1rem' }}>
      <textarea value={value} onChange={e => change(e.target.value)} maxLength={4000} aria-label="My notes" placeholder="Jot down modifications, songs, things to remember… only you can see this." style={{ width: '100%', minHeight: 180, padding: '0.7rem', border: '1.5px solid var(--border)', borderRadius: 12, background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: '0.92rem', boxSizing: 'border-box', resize: 'vertical' }} />
      <Note>{state || 'Private to you — saved automatically.'}</Note>
    </div>
  );
}

export function InteractionTabs({ sessionId, profile, sessionDoc, feeds, sessionTitle, bigText }) {
  const [tab, setTab] = useState('chat');
  const openPolls = useMemo(() => feeds.polls.filter(p => p.status === 'open').length, [feeds.polls]);
  const tabs = [['chat', '💬 Chat'], ['questions', '❓ Ask'], ['polls', `📊 Polls${openPolls ? ` (${openPolls})` : ''}`], ['notes', '📝 Notes']];
  return (
    <Panel>
      <Tabs role="tablist">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</Tabs>
      {tab === 'chat' && <ChatTab sessionId={sessionId} profile={profile} sessionDoc={sessionDoc} comments={feeds.comments} bigText={bigText} />}
      {tab === 'questions' && <QuestionsTab sessionId={sessionId} profile={profile} sessionDoc={sessionDoc} questions={feeds.questions} />}
      {tab === 'polls' && <PollsTab sessionId={sessionId} uid={profile.uid} polls={feeds.polls} />}
      {tab === 'notes' && <NotesTab sessionId={sessionId} uid={profile.uid} sessionTitle={sessionTitle} />}
    </Panel>
  );
}
