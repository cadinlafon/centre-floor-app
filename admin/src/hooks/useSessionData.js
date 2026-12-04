import { collection, limit, limitToLast, orderBy, query, where, Timestamp } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { useCollection } from './useCollection';

/** Everything happening inside one class, live. Pass the session id (or null to pause). */
export function useSessionData(sessionId, { stats = false } = {}) {
  const on = Boolean(sessionId);
  const sub = (name) => collection(db, 'liveSessions', sessionId, name);
  const comments = useCollection(() => query(sub('comments'), orderBy('createdAt', 'asc'), limitToLast(150)), [sessionId], { enabled: on });
  const questions = useCollection(() => query(sub('questions'), orderBy('createdAt', 'asc'), limitToLast(100)), [sessionId], { enabled: on });
  const hands = useCollection(() => sub('hands'), [sessionId], { enabled: on });
  const polls = useCollection(() => query(sub('polls'), orderBy('createdAt', 'desc'), limit(20)), [sessionId], { enabled: on });
  const attendees = useCollection(() => sub('attendees'), [sessionId], { enabled: on });
  const viewers = useCollection(() => sub('viewers'), [sessionId], { enabled: on });
  const events = useCollection(() => query(sub('events'), orderBy('at', 'desc'), limit(80)), [sessionId], { enabled: on });
  const issues = useCollection(() => query(sub('issues'), orderBy('createdAt', 'desc'), limit(50)), [sessionId], { enabled: on });
  const feedback = useCollection(() => sub('feedback'), [sessionId], { enabled: on });
  const reactions = useCollection(() => query(sub('reactions'), where('createdAt', '>', Timestamp.fromMillis(Date.now() - 30_000)), limit(60)), [sessionId], { enabled: on });
  const samples = useCollection(() => query(sub('stats'), orderBy('at', 'asc'), limitToLast(360)), [sessionId], { enabled: on && stats });
  return { comments, questions, hands, polls, attendees, viewers, events, issues, feedback, reactions, samples };
}
