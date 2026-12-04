import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export async function addReaction({ room, messageId, uid, userName, emoji }) {
  const id = `${messageId}_${uid}`;
  await setDoc(doc(db, 'messageReactions', id), {
    room,
    messageId,
    userId: uid,
    userName: userName || 'Student',
    emoji,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function removeReaction(messageId, uid) {
  await deleteDoc(doc(db, 'messageReactions', `${messageId}_${uid}`));
}
