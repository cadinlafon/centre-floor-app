// Run with:  npm run test:data   (starts the Firestore + Auth emulators)
// Élan Admin → Data, end to end. Storage is faked: no real files are touched.
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
if (!getApps().length) initializeApp({ projectId: 'demo-elan-data' });
const db = getFirestore();
const people = {
  boss: { id: 'boss', name: 'Boss', status: 'approved', role: 'superadmin' },
  coach: { id: 'coach', name: 'Coach', status: 'approved', role: 'admin' },
  mia: { id: 'mia', name: 'Mia', status: 'approved', role: 'student' },
};
const files = { deleted: [], failing: new Set() };
const fakeDelete = async (key) => { if (files.failing.has(key)) throw new Error('nope'); files.deleted.push(key); };
// The database the server code is given: the Admin SDK, or the Worker's stand-in (see worker-backend-loader.mjs).
const serverDb = process.env.WORKER_BACKEND ? (await import(`${ROOT}/workers/notifications/src/compat/firestore.js`)).getFirestore() : db;
const real = await import(`${ROOT}/server/lib/server.js`);
mock.module(`${ROOT}/server/lib/server.js`, { namedExports: { ...real, getDb: () => serverDb, getCallerUser: async (_d, ev) => people[ev.headers.get('x-test-user')] || null } });
mock.module(`${ROOT}/server/lib/dataStorage.js`, { namedExports: { fileDeleters: () => ({ main: fakeDelete, recording: fakeDelete }) } });
const { default: handler } = await import(`${ROOT}/server/functions/data.js`);
const { runDataSet } = await import(`${ROOT}/server/lib/dataCleanup.js`);

let run = 0;
const call = async (user, body) => {
  const res = await handler(new Request('http://t/data', { method: 'POST', headers: user ? { 'x-test-user': user } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const del = (user, dataset, confirm = dataset === 'everything' ? 'DELETE EVERYTHING' : 'DELETE') => call(user, { action: 'delete', dataset, confirm, runId: `run-${++run}-abcdef` });
const size = async (c) => (await db.collection(c).count().get()).data().count;
const exists = async (p) => (await db.doc(p).get()).exists;

beforeEach(async () => {
  for (const d of await db.listCollections()) await db.recursiveDelete(d);
  const { users } = await getAuth().listUsers();
  if (users.length) await getAuth().deleteUsers(users.map(u => u.uid));
  files.deleted = []; files.failing = new Set();
  for (const [id, u] of Object.entries(people)) {
    await db.doc(`users/${id}`).set(u);
    await getAuth().createUser({ uid: id, email: `${id}@test.dev`, password: 'Strong1pass' });
  }
  await db.doc('users/ola').set({ name: 'Ola', role: 'student', status: 'approved', class: 'online' });
  await db.doc('users/ola/liveNotes/s1').set({ text: 'note' });
  await getAuth().createUser({ uid: 'ola', email: 'ola@test.dev', password: 'Strong1pass' });
  await db.doc('billing/ola').set({ packCredits: 3 });
  await db.doc('billing/ola/ledger/l1').set({ delta: 3 });
  await db.doc('notificationPrefs/ola').set({ enabled: true });
  await db.doc('notificationDevices/d1').set({ uid: 'ola', token: 't' });
  await db.doc('notificationDevices/d2').set({ uid: 'coach', token: 't2' });
  await db.doc('notifications/ola/items/a').set({ category: 'mention', title: 'x' });
  await db.doc('notifications/ola/items/b').set({ category: 'notice', title: 'y' });
  await db.doc('notifications/coach/items/c').set({ category: 'thread', title: 'z' });
  await db.doc('notificationEvents/e1').set({ type: 'chat-message' });
  await db.doc('notificationEvents/e2').set({ type: 'notice-published' });
  await db.doc('messages/m1').set({ room: 'class-chat', text: 'hi', attachments: [{ key: 'chat/a.pdf' }], pinned: true, pinnedBy: 'coach' });
  await db.doc('messages/m2').set({ room: 'class-chat', text: 'yo' });
  await db.doc('messages/sys').set({ room: 'class-chat', type: 'system', text: 'Coach pinned a message' });
  await db.doc('messageReactions/r1').set({ messageId: 'm1' });
  await db.doc('chatReads/class-chat_ola').set({ readTo: 1 });
  await db.doc('chatThreads/m1').set({ room: 'class-chat' });
  await db.doc('chatThreads/m1/replies/x').set({ text: 'reply' });
  await db.doc('chatShared/s1').set({ kind: 'file', key: 'chat/b.png' });
  await db.doc('billingPlans/p1').set({ name: 'Pack' });
  await db.doc('payments/pay1').set({ uid: 'ola' });
  await db.doc('liveRecordings/rec1').set({ status: 'ready', mediaKey: 'recordings/1.mp4', videoId: 'v-rec' });
  await db.doc('liveRecordings/rec2').set({ status: 'recording', mediaKey: 'recordings/2.mp4' });
  await db.doc('videos/v-rec').set({ source: 'live', recordingId: 'rec1', thumbnailKey: 'thumbnails/r.jpg' });
  await db.doc('videos/v1').set({ mediaKey: 'media/1.mp4', thumbnailKey: 'thumbnails/1.jpg' });
  await db.doc('liveSessions/past').set({ status: 'ended' });
  await db.doc('liveSessions/past/attendees/ola').set({ uid: 'ola' });
  await db.doc('liveSessions/now').set({ status: 'live' });
  await db.doc('registrationSettings/public').set({ open: true });
  await db.doc('billingSettings/public').set({ currency: 'usd' });
});

test('summary: admins see counts; members are refused; only a superadmin may delete', async () => {
  assert.equal((await call('mia', { action: 'summary' })).status, 403);
  const s = await call('coach', { action: 'summary' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.counts.members, 2);                  // mia + ola, not the admins
  assert.equal(s.body.counts['chat-messages'], 3);
  assert.equal(s.body.counts['notification-inbox'], 3);
  assert.equal(s.body.canDelete, false);
  assert.equal((await call('boss', { action: 'summary' })).body.canDelete, true);
  assert.equal((await del('coach', 'plans')).status, 403);
  assert.equal((await del('mia', 'plans')).status, 403);
  assert.equal(await size('billingPlans'), 1);
});

test('nothing is deleted without the exact typed confirmation', async () => {
  assert.equal((await del('boss', 'plans', 'delete')).status, 400);
  assert.equal((await del('boss', 'everything', 'DELETE')).status, 400);
  assert.equal((await del('boss', 'nope')).status, 400);
  assert.equal(await size('billingPlans'), 1);
});

test('class chat messages: messages, files, reactions and read positions go; threads and shared stay', async () => {
  const r = await del('boss', 'chat-messages');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.more, false);
  assert.equal(await size('messages'), 0);
  assert.equal(await size('messageReactions'), 0);
  assert.equal(await size('chatReads'), 0);
  assert.deepEqual(files.deleted, ['chat/a.pdf']);
  assert.equal(await size('chatThreads'), 1);
  assert.equal(await size('chatShared'), 1);
  const log = (await db.collection('dataDeletions').get()).docs[0].data();
  assert.equal(log.by, 'boss'); assert.equal(log.done, true); assert.equal(log.files, 1); assert.equal(log.docs, 5);
});

test('a file that can’t be removed keeps its record so it can be retried', async () => {
  files.failing.add('chat/a.pdf');
  const r = await del('boss', 'chat-messages');
  assert.equal(r.body.failedFiles, 1); assert.equal(r.body.kept, 1);
  assert.ok(await exists('messages/m1'));
  assert.equal(await exists('messages/m2'), false);
});

test('threads, shared and board', async () => {
  await del('boss', 'chat-threads');
  assert.equal(await size('chatThreads'), 0);
  assert.equal((await db.collection('chatThreads/m1/replies').get()).size, 0);
  await del('boss', 'chat-shared');
  assert.deepEqual(files.deleted, ['chat/b.png']);
  await del('boss', 'chat-board');
  const m1 = (await db.doc('messages/m1').get()).data();
  assert.equal(m1.pinned, false); assert.equal(m1.pinnedBy, undefined);
  assert.equal(await exists('messages/sys'), false);
  assert.ok(await exists('messages/m2'));
});

test('notifications: all inboxes, or only the Class Chat ones', async () => {
  await del('boss', 'chat-notifications');
  assert.equal(await exists('notifications/ola/items/a'), false);
  assert.ok(await exists('notifications/ola/items/b'));
  assert.equal(await exists('notifications/coach/items/c'), false);
  assert.equal(await exists('notificationEvents/e1'), false);
  assert.ok(await exists('notificationEvents/e2'));
  await del('boss', 'notification-inbox');
  assert.equal((await db.collectionGroup('items').get()).size, 0);
});

test('remove all users: members’ accounts and data go; admins, the caller and their messages stay', async () => {
  const r = await del('boss', 'members');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.users, 2);
  const left = (await getAuth().listUsers()).users.map(u => u.uid).sort();
  assert.deepEqual(left, ['boss', 'coach']);
  for (const p of ['users/ola', 'users/mia', 'billing/ola', 'notificationPrefs/ola', 'notificationDevices/d1', 'users/ola/liveNotes/s1', 'billing/ola/ledger/l1', 'notifications/ola/items/b']) assert.equal(await exists(p), false, p);
  for (const p of ['users/boss', 'users/coach', 'notificationDevices/d2', 'messages/m1', 'payments/pay1']) assert.ok(await exists(p), p);
});

test('recordings and videos: files removed; a recording in progress and a live class are kept', async () => {
  await del('boss', 'videos');
  assert.deepEqual(files.deleted.sort(), ['media/1.mp4', 'thumbnails/1.jpg', 'thumbnails/r.jpg']);     // the recording's own file stays
  assert.equal((await db.doc('liveRecordings/rec1').get()).data().status, 'review');
  files.deleted = [];
  const r = await del('boss', 'recordings');
  assert.deepEqual(files.deleted, ['recordings/1.mp4']);
  assert.equal(r.body.kept, 1);
  assert.ok(await exists('liveRecordings/rec2'));
  await del('boss', 'live-classes');
  assert.equal(await exists('liveSessions/past'), false);
  assert.equal((await db.collection('liveSessions/past/attendees').get()).size, 0);
  assert.ok(await exists('liveSessions/now'));
});

test('delete everything: settings and admins stay', async () => {
  const r = await del('boss', 'everything');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const c of ['messages', 'chatThreads', 'chatShared', 'billingPlans', 'payments', 'billing', 'videos', 'notificationDevices', 'notificationEvents']) assert.equal(await size(c), 0, c);
  assert.deepEqual((await db.collection('users').get()).docs.map(d => d.id).sort(), ['boss', 'coach']);
  assert.ok(await exists('registrationSettings/public'));
  assert.ok(await exists('billingSettings/public'));
  assert.ok(await exists('liveSessions/now'));
});

test('out of time → stops part-way, and the next run carries on', async () => {
  const counts = { docs: 0, files: 0, failedFiles: 0, kept: 0 };
  const ctx = { db: serverDb, deadline: Date.now() - 1, callerId: 'boss', files: { main: fakeDelete }, counts };
  assert.equal(await runDataSet(ctx, 'chat-messages'), false);
  assert.equal(await size('messages'), 3);
  ctx.deadline = Date.now() + 10_000;
  assert.equal(await runDataSet(ctx, 'chat-messages'), true);
  assert.equal(await size('messages'), 0);
  assert.equal((await db.doc('messages/m1').get()).exists, false);
});

test('teacher chats and scheduled notifications: conversations, their files and alerts go; Class Chat stays', async () => {
  await db.doc('chatSettings/teacher').set({ teacherId: 'coach' });
  await db.doc('teacherChats/coach__ola').set({ teacherId: 'coach', studentId: 'ola' });
  await db.doc('teacherChats/coach__ola/messages/a').set({ text: 'private', attachments: [{ key: 'direct/coach__ola/ola/u/a.pdf' }] });
  await db.doc('teacherChats/coach__ola/reactions/a_coach').set({ emoji: '👍' });
  await db.doc('teacherChats/coach__mia/messages/b').set({ text: 'no summary doc' });
  await db.doc('notifications/ola/items/d').set({ category: 'direct', title: 'Teacher Chat' });
  await db.doc('scheduledNotifications/s1').set({ kind: 'send' });
  await db.doc('notificationTemplates/t1').set({ name: 'x' });
  assert.equal((await del('boss', 'teacher-chats')).status, 200);
  assert.equal((await db.collection('teacherChats').listDocuments()).length, 0);
  assert.equal(await size('teacherChats/coach__ola/reactions'), 0);
  assert.deepEqual(files.deleted, ['direct/coach__ola/ola/u/a.pdf']);
  assert.equal(await exists('notifications/ola/items/d'), false);
  assert.ok(await exists('messages/m1'));
  assert.ok(await exists('chatSettings/teacher'));
  await del('boss', 'scheduled-notifications');
  assert.equal(await size('scheduledNotifications'), 0);
  assert.equal(await size('notificationTemplates'), 0);
});
