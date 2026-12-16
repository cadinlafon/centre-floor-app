import { FieldValue } from 'firebase-admin/firestore';

// Hands a trusted server event to the notifications Worker (Cloudflare), which picks it up
// on its next cron tick (≤ 1 minute) and sends the push. Browsers can't write this queue
// (firestore.rules), so these events can't be faked. Never throws: a notification must not
// break the action that caused it.
//   type: 'invite-approved' | 'invite-accepted' | 'invite-expired' | 'invite-error' | 'live-cancelled'
//   key:  optional — same key ⇒ same queue doc, so a repeated event is queued once
export async function queueNotification(db, type, data = {}, key = null) {
  try {
    const col = db.collection('notificationQueue');
    const ref = key ? col.doc(`${type}_${String(key).replace(/[^\w-]/g, '').slice(0, 80)}`) : col.doc();
    await ref.set({ type, data: { id: key || ref.id, ...data }, createdAt: FieldValue.serverTimestamp() });
    await db.doc('notificationSettings/config').set({ queuePending: true }, { merge: true });
  } catch (err) {
    console.error('queueNotification failed', type, err.message);
  }
}
