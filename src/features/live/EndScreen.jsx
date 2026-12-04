import { useState } from 'react';
import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { collection, doc, query, serverTimestamp, setDoc, where, limit } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { formatDuration } from './shared/summary.js';
import { useOwnDoc, useQueryRows } from './hooks';

const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.4rem 1.25rem; box-shadow: 0 2px 10px var(--shadow); text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.7rem;
  h2 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0; font-size: 1.3rem; } p { margin: 0; color: var(--text-secondary); font-size: 0.9rem; line-height: 1.5; max-width: 420px; }
  .stars { display: flex; gap: 0.3rem; } .star { border: none; background: none; font-size: 2rem; cursor: pointer; padding: 0.1rem; filter: grayscale(1); opacity: 0.5; } .star.on { filter: none; opacity: 1; }
  textarea { width: 100%; max-width: 420px; box-sizing: border-box; padding: 0.6rem 0.8rem; border: 1.5px solid var(--border); border-radius: 12px; background: var(--bg-secondary); color: var(--text-primary); font-family: inherit; font-size: 0.9rem; }
  .btn { border: none; border-radius: 12px; padding: 0.7rem 1.3rem; font-weight: 800; color: white; cursor: pointer; text-decoration: none; font-size: 0.92rem; background: linear-gradient(135deg, #78350f, #d97706); &:disabled { opacity: 0.5; } }
  .ghost { background: var(--bg-secondary); color: var(--text-primary); border: 1.5px solid var(--border); }
  .next { width: 100%; max-width: 420px; text-align: left; border: 1.5px solid var(--border); border-radius: 12px; padding: 0.6rem 0.8rem; background: var(--bg-secondary); font-size: 0.88rem; color: var(--text-primary); } .next small { color: var(--text-muted); display: block; }
`;
const Row = styled.div`display: flex; gap: 0.6rem; flex-wrap: wrap; justify-content: center;`;

/** What members see when a class finishes (or is cancelled): thanks, replay, rating, what's next. */
export default function EndScreen({ sessionId, session, reason, profile, watchedMs, upcoming, onDone }) {
  const mine = useOwnDoc(`liveSessions/${sessionId}/feedback/${profile.uid}`);
  const replays = useQueryRows(() => query(collection(db, 'videos'), where('liveSessionId', '==', sessionId), limit(1)), [sessionId]);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [state, setState] = useState('');
  const cancelled = reason === 'cancelled';
  const replay = replays[0];

  async function send() {
    setState('Sending…');
    try {
      await setDoc(doc(db, 'liveSessions', sessionId, 'feedback', profile.uid), { uid: profile.uid, name: profile.name || 'Member', rating, comment: comment.trim().slice(0, 300), createdAt: serverTimestamp() });
      setState('Thank you! 💛');
    } catch { setState('Couldn’t send — please try again.'); }
  }

  return (
    <Card role="status">
      <div style={{ fontSize: '2.4rem' }}>{cancelled ? '📅' : '🎉'}</div>
      <h2>{cancelled ? 'This class was cancelled' : 'Class complete — great work!'}</h2>
      <p>{cancelled ? (session?.cancelReason || 'Sorry about that. Check the schedule for the next class.') : `Thanks for moving with ${session?.instructor || 'us'}${watchedMs > 60_000 ? ` — you were here for ${formatDuration(watchedMs / 1000)}` : ''}.`}</p>
      {!cancelled && (
        <p>{replay ? '▶️ A replay is ready in Videos.' : 'A replay may be added to Videos after the instructor reviews the recording.'}</p>
      )}
      {replay && <Link className="btn" to="/videos">Watch the replay</Link>}
      {!cancelled && !mine && state !== 'Thank you! 💛' && (
        <>
          <p><b>How was it?</b></p>
          <div className="stars" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={`star${n <= rating ? ' on' : ''}`} onClick={() => setRating(n)}>⭐</button>)}</div>
          {rating > 0 && <><textarea rows={2} maxLength={300} value={comment} onChange={e => setComment(e.target.value)} placeholder="Anything to add? (optional)" aria-label="Comment" /><button type="button" className="btn" onClick={send}>Send feedback</button></>}
          {state && <p>{state}</p>}
        </>
      )}
      {(mine || state === 'Thank you! 💛') && !cancelled && <p>You rated this class {'⭐'.repeat(mine?.rating || rating)} — thank you!</p>}
      {upcoming && <div className="next"><small>Next class</small><b>{upcoming.title}</b>{upcoming.scheduledFor && <small>{new Date(upcoming.scheduledFor).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}</small>}</div>}
      <Row><button type="button" className="btn ghost" onClick={onDone}>Back to Live</button><Link className="btn" to="/home">Return home</Link></Row>
    </Card>
  );
}
