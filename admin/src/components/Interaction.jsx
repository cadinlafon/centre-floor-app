import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { collection, query, orderBy } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { ISSUE_KINDS, MAX_COMMENT_LENGTH, REACTIONS } from '@shared/features/live/shared/constants.js';
import { checkComment } from '@shared/features/live/shared/moderation.js';
import { useCollection } from '../hooks/useCollection';
import {
  answerQuestion, createPoll, deleteComment, deletePoll, lowerHand, muteMember, pinMessage, sendInstructorMessage, setPollStatus, unmuteMember,
} from '../lib/actions';
import { Bar, Btn, BtnRow, Empty, ErrorText, Field, Small, fmtClock, toMs } from '../ui';

const Scroll = styled.div`max-height: ${p => p.$h || '340px'}; overflow-y: auto; display: flex; flex-direction: column; gap: 0.45rem; padding: 0.7rem 1rem; overscroll-behavior: contain;`;
const Msg = styled.div`
  display: flex; gap: 0.5rem; align-items: flex-start; font-size: 0.86rem; line-height: 1.4; word-break: break-word;
  .who { font-weight: 700; color: ${p => (p.$coach ? '#dc2626' : 'var(--brown-dark)')}; margin-right: 0.3rem; }
  .badge { font-size: 0.6rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: white; background: #dc2626; border-radius: 999px; padding: 0.05rem 0.4rem; margin-right: 0.3rem; }
  .acts { margin-left: auto; display: flex; gap: 0.15rem; flex-shrink: 0; opacity: 0.55; }
  &:hover .acts { opacity: 1; }
  .acts button { border: none; background: none; cursor: pointer; font-size: 0.85rem; padding: 0.1rem 0.25rem; }
`;
const Compose = styled.form`display: flex; gap: 0.5rem; padding: 0.6rem 0.8rem 0.8rem; border-top: 1px solid var(--border); input { flex: 1; min-width: 0; padding: 0.55rem 0.8rem; border: 1.5px solid var(--border); border-radius: 20px; background: var(--bg-secondary); color: var(--text-primary); font-size: 0.88rem; font-family: inherit; }`;
const Row = styled.div`display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.55rem 1rem; border-bottom: 1px solid var(--border); font-size: 0.86rem; &:last-child { border-bottom: none; } .m { color: var(--text-muted); font-size: 0.74rem; }`;

export function ChatPanel({ session, data, profile }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const box = useRef(null);
  const rows = data.comments.rows;
  const muted = session.mutedUids || [];
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [rows.length]);

  async function send(e) {
    e.preventDefault();
    const c = checkComment(text, { maxLength: MAX_COMMENT_LENGTH });
    if (!c.ok) { setError(c.reason); return; }
    setError('');
    try { await sendInstructorMessage(session.id, c.text, profile); setText(''); } catch { setError('Couldn’t send that.'); }
  }

  return (
    <div>
      <Scroll ref={box}>
        {rows.length === 0 && <Empty>No messages yet.</Empty>}
        {rows.map(c => (
          <Msg key={c.id} $coach={c.isAdmin}>
            <span><span className="who">{c.name}</span>{c.isAdmin && <span className="badge">Instructor</span>}{c.text} <Small>{fmtClock(toMs(c.createdAt))}</Small></span>
            <span className="acts">
              <button type="button" title="Pin for everyone" onClick={() => pinMessage(session.id, c.text, c.name)}>📌</button>
              {!c.isAdmin && <button type="button" title={muted.includes(c.uid) ? `Unmute ${c.name}` : `Mute ${c.name}`} onClick={() => (muted.includes(c.uid) ? unmuteMember(session.id, c.uid) : muteMember(session.id, c.uid))}>{muted.includes(c.uid) ? '🔊' : '🔇'}</button>}
              <button type="button" title="Delete message" onClick={() => deleteComment(session.id, c.id)}>🗑</button>
            </span>
          </Msg>
        ))}
      </Scroll>
      {error && <ErrorText style={{ padding: '0 1rem' }}>{error}</ErrorText>}
      <Compose onSubmit={send}>
        <input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_COMMENT_LENGTH} placeholder="Message everyone as instructor…" aria-label="Message everyone" />
        <Btn $v="primary" type="submit" disabled={!text.trim()}>Send</Btn>
      </Compose>
      {muted.length > 0 && <div style={{ padding: '0 1rem 0.7rem' }}><Small>{muted.length} member{muted.length > 1 ? 's' : ''} muted in this class.</Small></div>}
    </div>
  );
}

export function QuestionsPanel({ session, data }) {
  const rows = data.questions.rows;
  const open = rows.filter(q => q.status === 'open');
  const done = rows.filter(q => q.status !== 'open');
  if (!rows.length) return <Empty>No questions yet. Members can ask from the class page.</Empty>;
  const item = (q) => (
    <Row key={q.id}>
      <div><strong>{q.name}</strong> <span className="m">{fmtClock(toMs(q.createdAt))}</span><div style={{ opacity: q.status === 'open' ? 1 : 0.6 }}>{q.text}</div></div>
      <BtnRow>
        {q.status === 'open' ? (<><Btn $sm $v="primary" onClick={() => answerQuestion(session.id, q.id, 'answered')}>Answered</Btn><Btn $sm onClick={() => answerQuestion(session.id, q.id, 'dismissed')}>Dismiss</Btn></>)
          : (<><Small>{q.status}</Small><Btn $sm onClick={() => answerQuestion(session.id, q.id, 'open')}>Reopen</Btn></>)}
      </BtnRow>
    </Row>
  );
  return <div style={{ maxHeight: 380, overflowY: 'auto' }}>{open.map(item)}{done.length > 0 && <div style={{ padding: '0.5rem 1rem 0' }}><Small>Handled ({done.length})</Small></div>}{done.map(item)}</div>;
}

export function HandsPanel({ session, data, now }) {
  const rows = data.hands.rows.filter(h => h.raised).sort((a, b) => (toMs(a.at) || 0) - (toMs(b.at) || 0));
  if (!rows.length) return <Empty>No raised hands.</Empty>;
  return <div>{rows.map(h => (
    <Row key={h.id}><div>✋ <strong>{h.name}</strong> <span className="m">{Math.max(0, Math.round((now - (toMs(h.at) || now)) / 1000))}s ago</span></div><Btn $sm onClick={() => lowerHand(session.id, h.id)}>Lower</Btn></Row>
  ))}</div>;
}

function PollCard({ session, poll }) {
  const votes = useCollection(() => query(collection(db, 'liveSessions', session.id, 'polls', poll.id, 'votes'), orderBy('createdAt', 'asc')), [session.id, poll.id]);
  const counts = poll.options.map((_, i) => votes.rows.filter(v => v.option === i).length);
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <div style={{ padding: '0.7rem 1rem', borderBottom: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
        <strong style={{ fontSize: '0.9rem' }}>{poll.question}</strong>
        <BtnRow>
          <Btn $sm onClick={() => setPollStatus(session.id, poll.id, poll.status === 'open' ? 'closed' : 'open')}>{poll.status === 'open' ? 'Close' : 'Reopen'}</Btn>
          <Btn $sm onClick={() => { if (confirm('Delete this poll?')) deletePoll(session.id, poll.id); }}>🗑</Btn>
        </BtnRow>
      </div>
      {poll.options.map((o, i) => (
        <div key={i} style={{ margin: '0.4rem 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}><span>{o}</span><span>{counts[i]} · {total ? Math.round((counts[i] / total) * 100) : 0}%</span></div>
          <Bar pct={total ? (counts[i] / total) * 100 : 0} />
        </div>
      ))}
      <Small>{total} vote{total === 1 ? '' : 's'} · {poll.status}</Small>
    </div>
  );
}

export function PollsPanel({ session, data }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const opts = options.map(o => o.trim()).filter(Boolean);
    if (!question.trim()) return setError('Write the question.');
    if (opts.length < 2) return setError('Add at least two options.');
    setError('');
    try { await createPoll(session.id, { question: question.trim(), options: opts }); setQuestion(''); setOptions(['', '']); } catch { setError('Couldn’t create the poll.'); }
  }
  return (
    <div>
      <form onSubmit={submit} style={{ padding: '0.8rem 1rem', borderBottom: '1px solid var(--border)' }}>
        <Field><label htmlFor="pq">New poll</label><input id="pq" type="text" value={question} onChange={e => setQuestion(e.target.value)} placeholder="e.g. How's the tempo?" /></Field>
        {options.map((o, i) => <Field key={i} style={{ marginBottom: '0.4rem' }}><input type="text" aria-label={`Option ${i + 1}`} value={o} placeholder={`Option ${i + 1}`} onChange={e => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} /></Field>)}
        {error && <ErrorText>{error}</ErrorText>}
        <BtnRow>{options.length < 6 && <Btn $sm type="button" onClick={() => setOptions([...options, ''])}>＋ Option</Btn>}<Btn $sm $v="primary" type="submit">Launch poll</Btn></BtnRow>
      </form>
      {data.polls.rows.length === 0 ? <Empty>No polls yet.</Empty> : data.polls.rows.map(p => <PollCard key={p.id} session={session} poll={p} />)}
    </div>
  );
}

export function IssuesPanel({ data }) {
  const rows = data.issues.rows;
  if (!rows.length) return <Empty>No playback problems reported. 🎉</Empty>;
  return <div style={{ maxHeight: 340, overflowY: 'auto' }}>{rows.map(i => (
    <Row key={i.id}><div><strong>{i.name}</strong> — {ISSUE_KINDS.find(k => k.value === i.kind)?.label || i.kind}{i.details && <div className="m" style={{ fontSize: '0.8rem' }}>{i.details}</div>}<div className="m">{fmtClock(toMs(i.createdAt))} · state {i.state || '?'} · quality {i.quality || '?'}</div></div></Row>
  ))}</div>;
}

/** Last 30 s of emoji reactions, tallied. */
export function ReactionsStrip({ data }) {
  const tally = Object.fromEntries(REACTIONS.map(e => [e, 0]));
  data.reactions.rows.forEach(r => { if (r.emoji in tally) tally[r.emoji] += 1; });
  const any = Object.values(tally).some(Boolean);
  return <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', fontSize: '0.95rem' }}>{any ? REACTIONS.filter(e => tally[e]).map(e => <span key={e}>{e} {tally[e]}</span>) : <Small>No reactions in the last 30 seconds.</Small>}</div>;
}
