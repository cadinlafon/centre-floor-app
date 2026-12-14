// Things set to happen later (or "now", a minute at most): the notifications Worker checks
// scheduledNotifications every minute and sends whatever is due.
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';

const scheduled = () => collection(db, 'scheduledNotifications');

export function scheduleItem({ kind, at, repeat = null, ...rest }) {
  const when = at ? at.getTime() : Date.now();
  return addDoc(scheduled(), {
    kind, dueAt: when, sendAt: when, repeat, status: 'pending', ...rest,
    createdBy: auth.currentUser?.uid || null, createdByName: auth.currentUser?.displayName || '', createdAt: serverTimestamp(),
  });
}

export const notifyNewVideo = ({ videoId, title, at }) => scheduleItem({ kind: 'video', videoId, title: String(title).slice(0, 80), at });
export const scheduleNoticePush = ({ noticeId, title, at }) => scheduleItem({ kind: 'notice', noticeId, title: String(title || '').slice(0, 80), at });

export const cancelScheduled = (id) => deleteDoc(doc(db, 'scheduledNotifications', id));

export function watchScheduled(onRows, onError) {
  return onSnapshot(scheduled(), s => onRows(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError);
}
