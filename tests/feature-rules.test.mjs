// Run with:  npm run test:feature-rules   (starts the Firestore emulator for you)
// Chat toolbar (board, threads, shared), notices & popups, video stats, access requests.
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, collection, collectionGroup, query, where, serverTimestamp, increment } from 'firebase/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = await initializeTestEnvironment({
  projectId: 'demo-elan-feature-rules',
  firestore: { rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8085 },
});
let pass = 0; let fail = 0; const failures = [];
const t = async (name, fn) => {
  try { await fn(); console.log('  ✅', name); pass++; } catch (e) { console.log('  ❌', name, '→', String(e.message).split('\n')[0]); fail++; failures.push(name); }
};

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/admin1'), { name: 'Coach', role: 'admin', status: 'approved' });
  await setDoc(doc(db, 'users/mia'), { name: 'Mia', role: 'student', status: 'approved', class: 'monwed' });
  await setDoc(doc(db, 'users/pat'), { name: 'Pat', role: 'student', status: 'pending' });
  await setDoc(doc(db, 'messages/m1'), { room: 'class-chat', senderId: 'mia', senderName: 'Mia', text: 'Hello' });
  await setDoc(doc(db, 'chatThreads/visible'), { room: 'class-chat', rootMessageId: 'visible', hidden: false, replyCount: 0, createdBy: 'mia' });
  await setDoc(doc(db, 'chatThreads/hid'), { room: 'class-chat', rootMessageId: 'hid', hidden: true, replyCount: 2, createdBy: 'mia' });
  await setDoc(doc(db, 'chatThreads/hid/replies/r1'), { text: 'secret', senderId: 'mia' });
  await setDoc(doc(db, 'chatShared/s1'), { room: 'class-chat', kind: 'link', url: 'https://x.co' });
  await setDoc(doc(db, 'notices/n1'), { title: 'Hi', details: 'x', active: true });
  await setDoc(doc(db, 'popups/p1'), { title: 'Welcome', type: 'modal' });
  await setDoc(doc(db, 'liveSessions/s1/attendees/mia'), { uid: 'mia', watchMs: 1000 });
  await setDoc(doc(db, 'liveSessions/s2/attendees/admin1'), { uid: 'admin1', watchMs: 1000 });
});
const anon = env.unauthenticatedContext().firestore();
const mia = env.authenticatedContext('mia').firestore();
const pat = env.authenticatedContext('pat').firestore();
const admin = env.authenticatedContext('admin1').firestore();
const now = serverTimestamp();

console.log('\nboard');
await t('only admins pin to the board or post "pinned" system lines', async () => {
  await assertFails(updateDoc(doc(mia, 'messages/m1'), { pinned: true, pinnedAt: now, pinnedBy: 'mia', pinnedByName: 'Mia' }));
  await assertSucceeds(updateDoc(doc(admin, 'messages/m1'), { pinned: true, pinnedAt: now, pinnedBy: 'admin1', pinnedByName: 'Coach' }));
  await assertFails(addDoc(collection(mia, 'messages'), { room: 'class-chat', type: 'system', kind: 'pin', text: 'Coach pinned a message', senderId: 'mia' }));
  await assertSucceeds(addDoc(collection(admin, 'messages'), { room: 'class-chat', type: 'system', kind: 'pin', text: 'Coach pinned a message to the board', senderId: 'admin1', boardMessageId: 'm1' }));
  await assertSucceeds(addDoc(collection(mia, 'messages'), { room: 'class-chat', text: 'normal message', senderId: 'mia' }));
});

console.log('\nthreads');
await t('members start a thread (as themselves, visible, zero replies) and can check one exists first', async () => {
  await assertSucceeds(getDoc(doc(mia, 'chatThreads/m1')));               // doesn't exist yet
  await assertFails(setDoc(doc(mia, 'chatThreads/m1'), { room: 'class-chat', rootMessageId: 'm1', createdBy: 'admin1', hidden: false, replyCount: 0 }));
  await assertFails(setDoc(doc(mia, 'chatThreads/m1'), { room: 'class-chat', rootMessageId: 'm1', createdBy: 'mia', hidden: true, replyCount: 0 }));
  await assertFails(setDoc(doc(mia, 'chatThreads/m1'), { room: 'class-chat', rootMessageId: 'other', createdBy: 'mia', hidden: false, replyCount: 0 }));
  await assertSucceeds(setDoc(doc(mia, 'chatThreads/m1'), { room: 'class-chat', rootMessageId: 'm1', createdBy: 'mia', hidden: false, replyCount: 0 }));
});
await t('replying bumps the counter by exactly one; only admins hide or delete', async () => {
  await assertSucceeds(addDoc(collection(mia, 'chatThreads/visible/replies'), { text: 'reply', senderId: 'mia', senderName: 'Mia', createdAt: now }));
  await assertSucceeds(updateDoc(doc(mia, 'chatThreads/visible'), { replyCount: increment(1), lastReplyAt: now, lastReplyBy: 'Mia' }));
  await assertFails(updateDoc(doc(mia, 'chatThreads/visible'), { replyCount: 99 }));
  await assertFails(updateDoc(doc(mia, 'chatThreads/visible'), { hidden: true }));
  await assertFails(deleteDoc(doc(mia, 'chatThreads/visible')));
  await assertSucceeds(updateDoc(doc(admin, 'chatThreads/visible'), { hidden: true }));
  await assertSucceeds(updateDoc(doc(admin, 'chatThreads/visible'), { hidden: false }));
});
await t('hidden threads are invisible to members (doc, list and replies) but not to admins', async () => {
  await assertFails(getDoc(doc(mia, 'chatThreads/hid')));
  await assertFails(getDocs(query(collection(mia, 'chatThreads'), where('room', '==', 'class-chat'))));   // must filter hidden == false
  await assertSucceeds(getDocs(query(collection(mia, 'chatThreads'), where('room', '==', 'class-chat'), where('hidden', '==', false))));
  await assertFails(getDocs(collection(mia, 'chatThreads/hid/replies')));
  await assertFails(addDoc(collection(mia, 'chatThreads/hid/replies'), { text: 'x', senderId: 'mia' }));
  await assertSucceeds(getDocs(collection(admin, 'chatThreads/hid/replies')));
});
await t('pending accounts and strangers see no threads at all', async () => {
  await assertFails(getDocs(query(collection(pat, 'chatThreads'), where('room', '==', 'class-chat'), where('hidden', '==', false))));
  await assertFails(getDoc(doc(anon, 'chatThreads/visible')));
});

console.log('\nshared');
await t('members read Shared; only admins add or remove', async () => {
  await assertSucceeds(getDocs(query(collection(mia, 'chatShared'), where('room', '==', 'class-chat'))));
  await assertFails(addDoc(collection(mia, 'chatShared'), { room: 'class-chat', kind: 'link', url: 'https://evil.co' }));
  await assertFails(deleteDoc(doc(mia, 'chatShared/s1')));
  await assertSucceeds(addDoc(collection(admin, 'chatShared'), { room: 'class-chat', kind: 'link', url: 'https://ok.co' }));
  await assertFails(getDocs(collection(pat, 'chatShared')));
});

console.log('\nnotices & popups');
await t('notices: members read, only admins write; popups: anyone reads, admins write', async () => {
  await assertSucceeds(getDocs(collection(mia, 'notices')));
  await assertFails(getDocs(collection(pat, 'notices')));
  await assertFails(getDocs(collection(anon, 'notices')));
  await assertFails(setDoc(doc(mia, 'notices/n2'), { title: 'x' }));
  await assertSucceeds(setDoc(doc(admin, 'notices/n2'), { title: 'x' }));
  await assertSucceeds(getDocs(collection(anon, 'popups')));
  await assertFails(setDoc(doc(mia, 'popups/p2'), { title: 'x' }));
  await assertSucceeds(getDoc(doc(anon, 'popupSettings/install')));
  await assertFails(setDoc(doc(mia, 'popupSettings/install'), { enabled: false }));
});
await t('form answers: submitted as yourself, never readable by members', async () => {
  const ans = (id, uid) => ({ noticeId: id, createdAt: now, userId: uid, userEmail: null, answers: [{ id: 'f', value: 'Yes' }], inputType: 'yesno', value: 'Yes' });
  await assertSucceeds(addDoc(collection(mia, 'noticeSubmissions'), ans('n1', 'mia')));
  await assertFails(addDoc(collection(mia, 'noticeSubmissions'), ans('n1', 'admin1')));
  await assertFails(addDoc(collection(mia, 'noticeSubmissions'), { ...ans('n1', 'mia'), extra: 1 }));
  await assertFails(getDocs(collection(mia, 'noticeSubmissions')));
  await assertSucceeds(getDocs(collection(admin, 'noticeSubmissions')));
  await assertSucceeds(addDoc(collection(anon, 'popupSubmissions'), { popupId: 'p1', createdAt: now, userId: null, userEmail: null, value: 'hi', inputType: 'text' }));
  await assertFails(addDoc(collection(anon, 'popupSubmissions'), { popupId: 'p1', createdAt: now, userId: 'mia', value: 'spoof' }));
});
await t('view/click stats: logged as yourself, read by admins only', async () => {
  await assertSucceeds(addDoc(collection(mia, 'contentEvents'), { event: 'notice_view', userId: 'mia', email: null, noticeId: 'n1', createdAt: now }));
  await assertFails(addDoc(collection(mia, 'contentEvents'), { event: 'notice_view', userId: 'admin1', createdAt: now }));
  await assertFails(getDocs(collection(mia, 'contentEvents')));
  await assertSucceeds(getDocs(collection(admin, 'contentEvents')));
});

console.log('\nvideo stats');
await t('a member writes only their own watch record, with the right id and fields', async () => {
  const rec = { videoId: 'v1', videoTitle: 'Barre', uid: 'mia', duration: 600, maxPosition: 300, lastPosition: 300, watchedSeconds: 290, plays: 1, completed: false, lastWatchedAt: now };
  await assertSucceeds(setDoc(doc(mia, 'videoViews/v1_mia'), rec));
  await assertFails(setDoc(doc(mia, 'videoViews/v1_admin1'), { ...rec, uid: 'admin1' }));
  await assertFails(setDoc(doc(mia, 'videoViews/v2_mia'), rec));                    // id must match the video
  await assertFails(setDoc(doc(mia, 'videoViews/v1_mia'), { ...rec, hacked: true }));
  await assertFails(setDoc(doc(pat, 'videoViews/v1_pat'), { ...rec, uid: 'pat' }));  // pending accounts don't record
});
await t('members read only their own records; admins read all', async () => {
  await assertSucceeds(getDocs(query(collection(mia, 'videoViews'), where('uid', '==', 'mia'))));
  await assertFails(getDocs(collection(mia, 'videoViews')));
  await assertSucceeds(getDocs(collection(admin, 'videoViews')));
});
await t('a member lists their own live attendance across classes (Stats), nobody else’s', async () => {
  await assertSucceeds(getDocs(query(collectionGroup(mia, 'attendees'), where('uid', '==', 'mia'))));
  await assertFails(getDocs(query(collectionGroup(mia, 'attendees'), where('uid', '==', 'admin1'))));
  await assertFails(getDocs(collectionGroup(mia, 'attendees')));
});

console.log('\naccess requests');
await t('anyone may request access with the expected fields only; nobody reads join links', async () => {
  const req = { name: 'New Person', email: 'new@x.co', status: 'pending', type: 'online', class: 'online', preferredPlanId: null, requestedAt: now };
  await assertSucceeds(addDoc(collection(anon, 'accessRequests'), req));
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, status: 'approved' }));
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, role: 'admin' }));
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, type: 'vip' }));
  await assertFails(getDocs(collection(anon, 'accessRequests')));
  await assertFails(getDocs(collection(admin, 'signupInvites')));
  await assertFails(setDoc(doc(anon, 'signupInvites/abc'), { status: 'pending' }));
});

await t('registration settings: anyone reads, only admins write; grayed-out, hidden or closed options are refused', async () => {
  const req = { name: 'New Person', email: 'new@x.co', status: 'pending', type: 'free', class: 'online', optionId: 'free', optionName: 'Free access', preferredPlanId: null, requestedAt: now };
  await assertSucceeds(addDoc(collection(anon, 'accessRequests'), req));            // before it's ever saved
  await assertFails(setDoc(doc(mia, 'registrationSettings/public'), { open: true }));
  const cfg = { open: true, options: { free: { status: 'open', access: 'free' }, studio: { status: 'grayed', access: 'studio' }, vip: { status: 'hidden', access: 'free' } } };
  await assertSucceeds(setDoc(doc(admin, 'registrationSettings/public'), cfg));
  await assertSucceeds(getDoc(doc(anon, 'registrationSettings/public')));
  await assertSucceeds(addDoc(collection(anon, 'accessRequests'), req));
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, type: 'online' }));                                  // must match the option
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, type: 'studio', class: 'monwed', optionId: 'studio' })); // grayed out
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, optionId: 'vip' }));                                  // hidden
  await assertFails(addDoc(collection(anon, 'accessRequests'), { ...req, optionId: 'made-up' }));
  const { optionId, optionName, ...noOption } = req;                                         // eslint-disable-line no-unused-vars
  await assertFails(addDoc(collection(anon, 'accessRequests'), noOption));                   // once configured, an option is required
  await assertSucceeds(setDoc(doc(admin, 'registrationSettings/public'), { ...cfg, open: false }));
  await assertFails(addDoc(collection(anon, 'accessRequests'), req));                        // registration closed
  await assertSucceeds(deleteDoc(doc(admin, 'registrationSettings/public')));
});

console.log('\nclass chat people, read counts, can\u2019t make it');
await t('presence: members see who is active; each person writes only their own, nothing extra', async () => {
  await assertSucceeds(setDoc(doc(mia, 'presence/mia'), { state: 'active', at: Date.now() }));
  await assertSucceeds(getDocs(collection(admin, 'presence')));
  await assertSucceeds(getDocs(collection(mia, 'presence')));
  await assertFails(getDocs(collection(pat, 'presence')));                                   // not approved
  await assertFails(getDocs(collection(anon, 'presence')));
  await assertFails(setDoc(doc(mia, 'presence/admin1'), { state: 'active', at: Date.now() }));
  await assertFails(setDoc(doc(mia, 'presence/mia'), { state: 'active', at: Date.now(), name: 'x' }));
  await assertFails(setDoc(doc(mia, 'presence/mia'), { state: 'online', at: Date.now() }));
  await assertFails(setDoc(doc(mia, 'presence/mia'), { state: 'active', at: Date.now() + 3600_000 }));   // far future
  await assertFails(setDoc(doc(pat, 'presence/pat'), { state: 'active', at: Date.now() }));
});
await t('chat read positions: your own, for a room, and they only move forward', async () => {
  await assertSucceeds(setDoc(doc(mia, 'chatReads/class-chat_mia'), { room: 'class-chat', userId: 'mia', readTo: 2000, at: now }));
  await assertSucceeds(setDoc(doc(mia, 'chatReads/class-chat_mia'), { room: 'class-chat', userId: 'mia', readTo: 3000, at: now }));
  await assertFails(setDoc(doc(mia, 'chatReads/class-chat_mia'), { room: 'class-chat', userId: 'mia', readTo: 1000, at: now }));
  await assertFails(setDoc(doc(mia, 'chatReads/class-chat_admin1'), { room: 'class-chat', userId: 'admin1', readTo: 9000, at: now }));
  await assertFails(setDoc(doc(mia, 'chatReads/other_mia'), { room: 'class-chat', userId: 'mia', readTo: 9000, at: now }));
  await assertSucceeds(getDocs(query(collection(admin, 'chatReads'), where('room', '==', 'class-chat'))));
  await assertFails(getDocs(collection(pat, 'chatReads')));
});
await t('members can’t give themselves a different @handle', async () => {
  await assertFails(updateDoc(doc(mia, 'users/mia'), { handle: 'coach' }));
  await assertSucceeds(updateDoc(doc(admin, 'users/mia'), { handle: 'mia' }));
});
await t('can’t make it: one per class per person, only yours; admins read all and only mark seen', async () => {
  const a = { authorId: 'mia', authorName: 'Mia', eventId: 'ev1', eventTitle: 'Barre', classStart: new Date(Date.now() + 86400_000), reason: 'sick', note: 'Back Thursday', createdAt: now };
  await assertSucceeds(setDoc(doc(mia, 'absences/ev1_mia'), a));
  await assertFails(setDoc(doc(mia, 'absences/ev1_admin1'), a));                              // id must be yours
  await assertFails(setDoc(doc(mia, 'absences/ev2_mia'), { ...a, eventId: 'ev2', authorId: 'admin1' }));
  await assertFails(setDoc(doc(mia, 'absences/ev2_mia'), { ...a, eventId: 'ev2', reason: 'bored' }));
  await assertFails(setDoc(doc(mia, 'absences/ev2_mia'), { ...a, eventId: 'ev2', note: 'x'.repeat(301) }));
  await assertFails(setDoc(doc(mia, 'absences/ev2_mia'), { ...a, eventId: 'ev2', seenAt: now }));
  await assertFails(setDoc(doc(pat, 'absences/ev1_pat'), { ...a, authorId: 'pat' }));        // not approved
  await assertSucceeds(getDoc(doc(mia, 'absences/ev1_mia')));
  await assertSucceeds(getDocs(query(collection(mia, 'absences'), where('authorId', '==', 'mia'))));
  await assertFails(getDocs(collection(mia, 'absences')));                                     // not everyone's
  await assertFails(updateDoc(doc(mia, 'absences/ev1_mia'), { seenAt: now }));
  await assertSucceeds(getDocs(collection(admin, 'absences')));
  await assertFails(updateDoc(doc(admin, 'absences/ev1_mia'), { note: 'changed' }));
  await assertSucceeds(updateDoc(doc(admin, 'absences/ev1_mia'), { seenAt: now, seenBy: 'admin1' }));
  await assertSucceeds(deleteDoc(doc(mia, 'absences/ev1_mia')));                               // "I can make it"
});

console.log('\nnotifications');
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'notifications/mia/items/a'), { title: 'Starting soon', category: 'liveSoon', read: false });
  await setDoc(doc(db, 'notifications/admin1/items/b'), { title: 'New access request', category: 'admin', read: false });
  await setDoc(doc(db, 'notificationPrefs/mia'), { enabled: true });
  await setDoc(doc(db, 'notificationDevices/d1'), { uid: 'mia', token: 'secret-token', active: true });
  await setDoc(doc(db, 'notificationEvents/e1'), { type: 'admin:access-request', title: 'New User Access Request' });
  await setDoc(doc(db, 'notificationSettings/config'), { liveReminderMinutes: [30, 10], cursors: { accessRequests: 1 } });
});
await t('each person reads and tidies only their own notifications', async () => {
  await assertSucceeds(getDocs(collection(mia, 'notifications/mia/items')));
  await assertFails(getDocs(collection(mia, 'notifications/admin1/items')));          // not someone else's (incl. admin alerts)
  await assertFails(getDoc(doc(anon, 'notifications/mia/items/a')));
  await assertSucceeds(updateDoc(doc(mia, 'notifications/mia/items/a'), { read: true, readAt: now }));
  await assertFails(updateDoc(doc(mia, 'notifications/mia/items/a'), { title: 'Changed' }));
  await assertFails(setDoc(doc(mia, 'notifications/mia/items/new'), { title: 'Fake', read: false }));  // only the server creates them
  await assertFails(deleteDoc(doc(admin, 'notifications/mia/items/a')));
  await assertSucceeds(deleteDoc(doc(mia, 'notifications/mia/items/a')));
});
await t('preferences: read your own; writes go through the server only', async () => {
  await assertSucceeds(getDoc(doc(mia, 'notificationPrefs/mia')));
  await assertFails(getDoc(doc(pat, 'notificationPrefs/mia')));
  await assertFails(setDoc(doc(mia, 'notificationPrefs/mia'), { enabled: false }));
});
await t('devices, queue and outbox are server-only; delivery history is admin-only', async () => {
  await assertFails(getDoc(doc(mia, 'notificationDevices/d1')));
  await assertFails(getDoc(doc(admin, 'notificationDevices/d1')));
  await assertFails(setDoc(doc(mia, 'notificationDevices/x'), { uid: 'admin1', token: 't', active: true }));
  await assertFails(setDoc(doc(admin, 'notificationQueue/x'), { type: 'invite-approved' }));
  await assertFails(setDoc(doc(mia, 'notificationOutbox/x'), { uid: 'mia' }));
  await assertFails(getDocs(collection(mia, 'notificationEvents')));
  await assertSucceeds(getDocs(collection(admin, 'notificationEvents')));
});
await t('notification settings: admins set reminder minutes and time zone, never the server’s own fields', async () => {
  await assertFails(getDoc(doc(mia, 'notificationSettings/config')));
  await assertFails(setDoc(doc(mia, 'notificationSettings/config'), { liveReminderMinutes: [5] }, { merge: true }));
  await assertSucceeds(setDoc(doc(admin, 'notificationSettings/config'), { liveReminderMinutes: [60, 15], studioTimeZone: 'America/Denver', updatedAt: now, updatedBy: 'admin1' }, { merge: true }));
  await assertFails(setDoc(doc(admin, 'notificationSettings/config'), { cursors: { accessRequests: 0 } }, { merge: true }));
  await assertFails(setDoc(doc(admin, 'notificationSettings/config'), { queuePending: true }, { merge: true }));
  await assertFails(setDoc(doc(admin, 'notificationSettings/config'), { liveReminderMinutes: [1, 2, 3, 4, 5] }, { merge: true }));
  await assertFails(setDoc(doc(admin, 'notificationSettings/other'), { liveReminderMinutes: [5] }));
});

console.log('\nteacher chat');
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/admin2'), { name: 'Alex', role: 'admin', status: 'approved' });
  await setDoc(doc(db, 'users/noah'), { name: 'Noah', role: 'student', status: 'approved' });
});
const noah = env.authenticatedContext('noah').firestore();
const alex = env.authenticatedContext('admin2').firestore();
const summary = (studentId, sender, extra = {}) => ({ teacherId: 'admin1', studentId, studentName: 'S', lastMessageAt: serverTimestamp(), lastMessageText: 'hi', lastSenderId: sender, ...extra });
const say = (db, tid, id, sender, extra = {}) => setDoc(doc(db, `teacherChats/${tid}/messages/${id}`), { senderId: sender, senderName: 'S', text: 'hi', edited: false, createdAt: serverTimestamp(), attachments: [], ...extra });

await t('only admins pick the teacher, and the teacher must be an admin', async () => {
  await assertFails(setDoc(doc(mia, 'chatSettings/teacher'), { teacherId: 'admin1', teacherName: 'Coach', updatedAt: serverTimestamp(), updatedBy: 'mia' }));
  await assertFails(setDoc(doc(admin, 'chatSettings/teacher'), { teacherId: 'mia', teacherName: 'Mia', updatedAt: serverTimestamp(), updatedBy: 'admin1' }));
  await assertSucceeds(setDoc(doc(admin, 'chatSettings/teacher'), { teacherId: 'admin1', teacherName: 'Coach', updatedAt: serverTimestamp(), updatedBy: 'admin1' }));
  await assertSucceeds(getDoc(doc(mia, 'chatSettings/teacher')));
  await assertFails(getDoc(doc(pat, 'chatSettings/teacher')));
});
await t('a student and the teacher can talk; nobody else can read it, admins included', async () => {
  await assertSucceeds(say(mia, 'admin1__mia', 'a', 'mia'));
  await assertSucceeds(setDoc(doc(mia, 'teacherChats/admin1__mia'), summary('mia', 'mia', { teacherUnread: increment(1) }), { merge: true }));
  await assertSucceeds(say(admin, 'admin1__mia', 'b', 'admin1'));
  await assertSucceeds(getDoc(doc(admin, 'teacherChats/admin1__mia')));
  await assertSucceeds(getDocs(collection(mia, 'teacherChats/admin1__mia/messages')));
  await assertSucceeds(getDocs(query(collection(admin, 'teacherChats'), where('teacherId', '==', 'admin1'))));
  for (const other of [noah, alex, pat, anon]) {
    await assertFails(getDoc(doc(other, 'teacherChats/admin1__mia')));
    await assertFails(getDocs(collection(other, 'teacherChats/admin1__mia/messages')));
    await assertFails(say(other, 'admin1__mia', 'x', 'noah'));
  }
  await assertFails(getDocs(query(collection(alex, 'teacherChats'), where('teacherId', '==', 'admin1'))));
  await assertFails(getDocs(collection(mia, 'teacherChats')));
});
await t('no impersonation, no chatting with a non-teacher, only your own messages change', async () => {
  await assertFails(say(mia, 'admin1__mia', 'c', 'admin1'));
  await assertFails(say(mia, 'admin2__mia', 'c', 'mia'));                     // admin2 isn't the teacher
  await assertFails(setDoc(doc(mia, 'teacherChats/admin2__mia'), { ...summary('mia', 'mia'), teacherId: 'admin2' }));
  await assertFails(setDoc(doc(mia, 'teacherChats/admin1__mia'), summary('noah', 'mia'), { merge: true }));
  await assertFails(updateDoc(doc(mia, 'teacherChats/admin1__mia'), { lastSenderId: 'admin1' }));
  await assertFails(updateDoc(doc(mia, 'teacherChats/admin1__mia/messages/b'), { text: 'changed' }));
  await assertFails(deleteDoc(doc(mia, 'teacherChats/admin1__mia/messages/b')));
  await assertFails(deleteDoc(doc(mia, 'teacherChats/admin1__mia')));
  await assertSucceeds(updateDoc(doc(mia, 'teacherChats/admin1__mia'), { studentReadAt: 5, studentUnread: 0 }));
  await assertSucceeds(setDoc(doc(mia, 'teacherChats/admin1__mia/reactions/b_mia'), { messageId: 'b', userId: 'mia', userName: 'Mia', emoji: '👍' }));
  await assertSucceeds(setDoc(doc(mia, 'teacherChats/admin1__mia/typing/mia'), { userId: 'mia', userName: 'Mia' }));
  await assertFails(setDoc(doc(mia, 'teacherChats/admin1__mia/typing/admin1'), { userId: 'admin1' }));
});
await t('changing the teacher keeps old conversations private and closes them to new messages', async () => {
  await assertSucceeds(setDoc(doc(admin, 'chatSettings/teacher'), { teacherId: 'admin2', teacherName: 'Alex', updatedAt: serverTimestamp(), updatedBy: 'admin1' }));
  await assertFails(getDocs(collection(alex, 'teacherChats/admin1__mia/messages')));
  await assertSucceeds(getDocs(collection(mia, 'teacherChats/admin1__mia/messages')));
  await assertFails(say(mia, 'admin1__mia', 'late', 'mia'));
  await assertSucceeds(say(mia, 'admin2__mia', 'new', 'mia'));
});

console.log('\nscheduled notifications');
await t('only admins schedule, cancel and save templates', async () => {
  const item = { kind: 'send', dueAt: 1, sendAt: 1, status: 'pending', title: 'T', body: 'B', createdBy: 'admin1' };
  await assertFails(setDoc(doc(mia, 'scheduledNotifications/s1'), item));
  await assertSucceeds(setDoc(doc(admin, 'scheduledNotifications/s1'), item));
  await assertFails(setDoc(doc(admin, 'scheduledNotifications/s2'), { ...item, kind: 'anything' }));
  await assertFails(getDocs(collection(mia, 'scheduledNotifications')));
  await assertFails(deleteDoc(doc(mia, 'scheduledNotifications/s1')));
  await assertSucceeds(deleteDoc(doc(admin, 'scheduledNotifications/s1')));
  await assertFails(setDoc(doc(mia, 'notificationTemplates/x'), { name: 'n' }));
  await assertSucceeds(setDoc(doc(admin, 'notificationTemplates/x'), { name: 'n' }));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log('FAILED:', failures.join(' | '));
console.log('\nadmin lock');
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'users/boss'), { name: 'Boss', role: 'superadmin', status: 'approved' }); });
const boss = env.authenticatedContext('boss').firestore();
const lockSettings = { enabled: true, passkey: true, password: false, pin: false, timeoutEnabled: true, timeoutMinutes: 10, updatedAt: now, updatedBy: 'boss' };
await t('only a superadmin changes the lock settings, and one way to unlock must stay on', async () => {
  await assertFails(setDoc(doc(admin, 'adminSecurity/settings'), { ...lockSettings, enabled: false }));
  await assertSucceeds(setDoc(doc(boss, 'adminSecurity/settings'), lockSettings));
  await assertFails(setDoc(doc(boss, 'adminSecurity/settings'), { ...lockSettings, passkey: false }));
  await assertFails(setDoc(doc(boss, 'adminSecurity/settings'), { ...lockSettings, timeoutMinutes: 0 }));
  await assertSucceeds(getDoc(doc(admin, 'adminSecurity/settings')));
  await assertFails(getDoc(doc(mia, 'adminSecurity/settings')));
});
await t('Face ID keys and PIN are private to their admin; a superadmin can only reset them', async () => {
  await assertSucceeds(getDoc(doc(admin, 'adminKeys/admin1')));                       // not set up yet
  await assertSucceeds(setDoc(doc(admin, 'adminKeys/admin1'), { pin: { salt: 's', hash: 'h' }, updatedAt: now }));
  await assertFails(getDoc(doc(boss, 'adminKeys/admin1')));
  await assertFails(setDoc(doc(boss, 'adminKeys/admin1'), { pin: { salt: 'x', hash: 'y' } }));
  await assertFails(setDoc(doc(mia, 'adminKeys/mia'), { passkeys: [] }));
  await assertFails(setDoc(doc(admin, 'adminKeys/admin1'), { role: 'superadmin' }, { merge: true }));
  await assertSucceeds(deleteDoc(doc(boss, 'adminKeys/admin1')));
});

await env.cleanup();
process.exit(fail ? 1 : 0);
