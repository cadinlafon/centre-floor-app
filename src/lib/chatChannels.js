// Where a chat's data lives. ChatRoom draws Class Chat and Teacher Chat the same way; these two
// describe the difference.
import {
  addDoc, collection, doc, increment, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { preview, threadId as makeThreadId } from '../features/teacherChat/shared';

export function roomChannel(room) {
  return {
    direct: false,
    key: room,
    uploadTarget: { room },
    messagesQuery: () => query(collection(db, 'messages'), where('room', '==', room), orderBy('createdAt', 'asc')),
    messageRef: (id) => doc(db, 'messages', id),
    async send(data) { return (await addDoc(collection(db, 'messages'), { room, ...data })).id; },
    async afterChange() {},
    reactionsQuery: () => query(collection(db, 'messageReactions'), where('room', '==', room)),
    reactionRef: (messageId, uid) => doc(db, 'messageReactions', `${messageId}_${uid}`),
    reactionBase: { room },
    typingQuery: () => query(collection(db, 'chatTyping'), where('room', '==', room)),
    typingRef: (uid) => doc(db, 'chatTyping', `${room}_${uid}`),
    typingBase: { room },
    subscribeReads: (onPositions, onError) => onSnapshot(
      query(collection(db, 'chatReads'), where('room', '==', room)),
      s => onPositions(Object.fromEntries(s.docs.map(d => [d.data().userId, d.data().readTo || 0]))), onError,
    ),
    writeRead: (uid, readTo) => setDoc(doc(db, 'chatReads', `${room}_${uid}`), { room, userId: uid, readTo, at: serverTimestamp() }),
    announceMessage: (messageId) => ['/chat-message', { messageId }],
    previewBody: (messageId) => ({ messageId }),
  };
}

/** A private conversation. `me` is whichever of the two is signed in. */
export function directChannel({ teacherId, studentId, studentName, me }) {
  const id = makeThreadId(teacherId, studentId);
  const side = me === teacherId ? 'teacher' : 'student';
  const other = side === 'teacher' ? 'student' : 'teacher';
  const thread = doc(db, 'teacherChats', id);
  const messages = collection(thread, 'messages');
  return {
    direct: true,
    key: `teacher:${id}`,
    threadId: id,
    uploadTarget: { thread: id },
    messagesQuery: () => query(messages, orderBy('createdAt', 'asc')),
    messageRef: (messageId) => doc(messages, messageId),
    async send(data) {
      const ref = doc(messages);
      const batch = writeBatch(db);
      batch.set(ref, data);
      batch.set(thread, {
        teacherId, studentId, studentName: String(studentName || 'Student').slice(0, 120),
        lastMessageAt: serverTimestamp(), lastMessageText: preview(data.text, data.attachments), lastSenderId: me,
        [`${other}Unread`]: increment(1),
      }, { merge: true });
      await batch.commit();
      return ref.id;
    },
    // Keeps the list's preview honest when the newest message is edited or deleted.
    async afterChange(text) { await updateDoc(thread, { lastMessageText: preview(text) }).catch(() => {}); },
    reactionsQuery: () => collection(thread, 'reactions'),
    reactionRef: (messageId, uid) => doc(thread, 'reactions', `${messageId}_${uid}`),
    reactionBase: {},
    typingQuery: () => collection(thread, 'typing'),
    typingRef: (uid) => doc(thread, 'typing', uid),
    typingBase: {},
    subscribeReads: (onPositions, onError) => onSnapshot(
      thread,
      s => onPositions({ [teacherId]: s.data()?.teacherReadAt || 0, [studentId]: s.data()?.studentReadAt || 0 }), onError,
    ),
    writeRead: (_uid, readTo) => updateDoc(thread, { [`${side}ReadAt`]: readTo, [`${side}Unread`]: 0 }),
    announceMessage: (messageId) => ['/teacher-chat', { threadId: id, messageId }],
    previewBody: (messageId) => ({ threadId: id, messageId }),
  };
}
