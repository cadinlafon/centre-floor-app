// Class chat toolbar data: the Board (pinned messages), Threads and Shared files.
//
//   messages/{id}                 pinned, pinnedAt, pinnedBy, pinnedByName  → on the Board
//   messages/{id} type 'system'   "Coach pinned a message to the board" line in the chat
//   chatThreads/{rootMessageId}   one thread per message (hidden by admins → members can't read it)
//     /replies/{id}
//   chatShared/{id}               files and links admins share with the class
import {
  addDoc, collection, deleteDoc, doc, getDocs, increment, runTransaction, serverTimestamp, updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';

// ── Board ────────────────────────────────────────────────────────────────────
export async function pinToBoard(msg, admin) {
  await updateDoc(doc(db, 'messages', msg.id), {
    pinned: true, pinnedAt: serverTimestamp(), pinnedBy: admin.uid, pinnedByName: admin.name || 'Admin',
  });
  // A small line in the chat that moves up with the messages; tapping it opens the Board.
  await addDoc(collection(db, 'messages'), {
    room: msg.room, type: 'system', kind: 'pin', boardMessageId: msg.id,
    text: `${admin.name || 'An admin'} pinned a message to the board`,
    senderId: admin.uid, senderName: admin.name || 'Admin', createdAt: serverTimestamp(),
  });
}

export async function unpinFromBoard(msg) {
  await updateDoc(doc(db, 'messages', msg.id), { pinned: false, pinnedAt: null });
}

// ── Threads ──────────────────────────────────────────────────────────────────
/** Opens (creating if needed) the thread that hangs off a message. Returns its id. */
export async function ensureThread(msg, user) {
  const ref = doc(db, 'chatThreads', msg.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) return;
    tx.set(ref, {
      room: msg.room, rootMessageId: msg.id, rootText: (msg.text || (msg.attachments?.length ? '📎 Attachment' : '')).slice(0, 300),
      rootSenderName: msg.senderName || 'Student', rootSenderId: msg.senderId || '',
      createdBy: user.uid, createdByName: user.name || 'Student', createdAt: serverTimestamp(),
      lastReplyAt: serverTimestamp(), replyCount: 0, hidden: false,
    });
  });
  return msg.id;
}

export async function addThreadReply(threadId, user, text) {
  const t = text.trim().slice(0, 2000);
  if (!t) return;
  const ref = await addDoc(collection(db, 'chatThreads', threadId, 'replies'), {
    text: t, senderId: user.uid, senderName: user.name || 'Student', createdAt: serverTimestamp(),
  });
  await updateDoc(doc(db, 'chatThreads', threadId), {
    replyCount: increment(1), lastReplyAt: serverTimestamp(), lastReplyBy: user.name || 'Student',
  });
  return ref.id;
}

export const setThreadHidden = (threadId, hidden) => updateDoc(doc(db, 'chatThreads', threadId), { hidden });

export async function deleteThread(threadId) {
  const replies = await getDocs(collection(db, 'chatThreads', threadId, 'replies'));
  await Promise.all(replies.docs.map(d => deleteDoc(d.ref)));
  await deleteDoc(doc(db, 'chatThreads', threadId));
}

export const deleteThreadReply = (threadId, replyId) => deleteDoc(doc(db, 'chatThreads', threadId, 'replies', replyId));

// ── Shared ───────────────────────────────────────────────────────────────────
export function addSharedItem(room, admin, item) {
  return addDoc(collection(db, 'chatShared'), {
    room, ...item, addedBy: admin.uid, addedByName: admin.name || 'Admin', createdAt: serverTimestamp(),
  });
}
export const deleteSharedItem = (id) => deleteDoc(doc(db, 'chatShared', id));
