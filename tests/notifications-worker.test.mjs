// The notifications Worker, end to end, against the Firestore emulator.
// Real Worker code; only Google's signing keys and FCM are faked (no pushes leave the machine).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const PROJECT = 'demo-elan-notify';
if (!getApps().length) initializeApp({ projectId: PROJECT });
const db = getFirestore();
const { handleFetch, handleCron, resetRateLimits } = await import('../workers/notifications/src/index.js');
const { resetGoogleCaches } = await import('../workers/notifications/src/google.js');
const { resetMemoryCache } = await import('../workers/notifications/src/cache.js');

// ── fake Google keys + ID tokens ─────────────────────────────────────────────
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', publicKey);
const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function idToken(uid, over = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, iat: now, exp: now + 3600, auth_time: now, ...over }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(sig)}`;
}

// ── fake FCM ─────────────────────────────────────────────────────────────────
const fcm = { sent: [], behaviour: {} };   // behaviour[token] = 'dead' | 'flaky'
async function fetcher(url, init) {
  const u = String(url);
  if (u.includes('service_accounts/v1/jwk/securetoken')) return Response.json({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256' }] }, { headers: { 'cache-control': 'max-age=3600' } });
  if (u.startsWith('https://fcm.googleapis.com/')) {
    const { message } = JSON.parse(init.body);
    const b = fcm.behaviour[message.token];
    if (b === 'dead') return Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 });
    if (b === 'flaky') return Response.json({ error: { status: 'UNAVAILABLE' } }, { status: 503 });
    fcm.sent.push({ token: message.token, ...message.data });
    return Response.json({ name: 'projects/x/messages/1' });
  }
  // Pages for link previews.
  if (/^https:\/\/(www\.)?news\.example\//.test(u)) {
    pages.push(u);
    return new Response(`<html><head><title>Fallback</title><meta property="og:title" content="Barre &amp; Stretch Tips">
      <meta name="description" content="Five easy moves"><meta property="og:image" content="/img/cover.jpg"><meta property="og:site_name" content="News Example"></head><body>…</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (u.startsWith('https://plain.example/')) { pages.push(u); return new Response('just text', { headers: { 'content-type': 'text/plain' } }); }
  return fetch(url, init);
}
const pages = [];

const env = (over = {}) => ({
  FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  ALLOWED_ORIGINS: 'https://app.test', APP_URL: 'https://app.test', ADMIN_URL: 'https://admin.test', SUBREQUEST_LIMIT: '50', ...over,
});
async function call(uid, path, body, { method = 'POST', origin = 'https://app.test', token, envOver } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  if (uid || token) headers.authorization = `Bearer ${token || await idToken(uid)}`;
  const res = await handleFetch(new Request(`https://w.test${path}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), env(envOver), fetcher);
  return { status: res.status, body: await res.json() };
}
const cron = (now, envOver) => handleCron(env(envOver), fetcher, now);
const pushedTo = () => fcm.sent.map(s => s.token).sort();
const docs = async (col) => (await db.collection(col).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const inbox = async (uid) => (await db.collection(`notifications/${uid}/items`).get()).docs.map(d => d.data());

const PEOPLE = {
  cadin: { name: 'Cadin LaFon', role: 'student', status: 'approved', class: 'monwed' },
  ann: { name: 'Ann', role: 'student', status: 'approved', class: 'monwed' },
  bo: { name: 'Bo', role: 'student', status: 'approved', class: 'tuethu' },
  quiet: { name: 'Quinn', role: 'student', status: 'approved', class: 'monwed' },
  pending: { name: 'Pat', role: 'student', status: 'pending' },
  denied: { name: 'Dee', role: 'student', status: 'denied' },
  coach: { name: 'Coach', role: 'admin', status: 'approved' },
};
async function wipe() {
  resetRateLimits();
  for (const col of ['users', 'notificationDevices', 'notificationPrefs', 'notificationEvents', 'notificationOutbox', 'notificationQueue', 'notificationSettings', 'notifications', 'messages', 'chatThreads', 'notices', 'liveSessions', 'accessRequests', 'contactMessages', 'bugReports', 'absences', 'teacherChats', 'scheduledNotifications', 'videos']) {
    for (const d of (await db.collection(col).listDocuments())) await db.recursiveDelete(d);
  }
  for (const [id, u] of Object.entries(PEOPLE)) await db.doc(`users/${id}`).set(u);
  // Devices are registered by the Worker itself, the way the app does it.
  for (const id of ['cadin', 'ann', 'bo', 'quiet', 'coach']) {
    const r = await call(id, '/register-device', { token: `tok-${id}-aaaaaaaaaaaaaaaaaaaa`, deviceId: `dev-${id}-1`, platform: 'ios', standalone: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await db.doc('notificationPrefs/quiet').set({ categories: { chat: false, notice: false } });
  fcm.sent = []; fcm.behaviour = {};
  resetGoogleCaches(); resetRateLimits(); resetMemoryCache();
}
beforeEach(wipe);
const tok = (id) => `tok-${id}-aaaaaaaaaaaaaaaaaaaa`;

// ── auth & devices ───────────────────────────────────────────────────────────
test('auth: no token, forged token, wrong project, unapproved account, foreign origin are all refused', async () => {
  assert.equal((await call(null, '/test', {})).status, 401);
  const forged = (await idToken('ann')).replace(/\.[^.]+$/, '.AAAA');
  assert.equal((await call(null, '/test', {}, { token: forged })).status, 401);
  assert.equal((await call(null, '/test', {}, { token: await idToken('ann', { aud: 'someone-else' }) })).status, 401);
  assert.equal((await call(null, '/test', {}, { token: await idToken('ann', { exp: 1 }) })).status, 401);
  assert.equal((await call('pending', '/test', {})).status, 403);
  assert.equal((await call('denied', '/test', {})).status, 403);
  assert.equal((await call('ann', '/test', {}, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('ann', '/test', {})).status, 200);
  assert.deepEqual(pushedTo(), [tok('ann')]);
});

test('devices: several per person; a browser belongs to whoever registered last; nobody removes another person’s device', async () => {
  await call('ann', '/register-device', { token: 'tok-ann-laptop-aaaaaaaaaaaa', deviceId: 'dev-ann-2', platform: 'desktop' });
  let mine = (await docs('notificationDevices')).filter(d => d.uid === 'ann');
  assert.equal(mine.length, 2);
  // Bo signs in on Ann's laptop (same browser, same token) → it's Bo's now.
  await call('bo', '/register-device', { token: 'tok-ann-laptop-aaaaaaaaaaaa', deviceId: 'dev-ann-2', platform: 'desktop' });
  mine = (await docs('notificationDevices')).filter(d => d.uid === 'ann');
  assert.equal(mine.length, 1);
  // Token rotated on Ann's phone → the old one is replaced, not duplicated.
  await call('ann', '/register-device', { token: 'tok-ann-rotated-aaaaaaaaaaa', deviceId: 'dev-ann-1', previousToken: tok('ann') });
  mine = (await docs('notificationDevices')).filter(d => d.uid === 'ann');
  assert.deepEqual(mine.map(d => d.token), ['tok-ann-rotated-aaaaaaaaaaa']);
  // Ann can't unregister Bo's device; Bo can (sign-out).
  assert.equal((await call('ann', '/unregister-device', { token: 'tok-ann-laptop-aaaaaaaaaaaa' })).status, 403);
  assert.equal((await call('bo', '/unregister-device', { token: 'tok-ann-laptop-aaaaaaaaaaaa' })).status, 200);
  assert.equal((await docs('notificationDevices')).filter(d => d.uid === 'bo').length, 1);
  // Admin eligibility is derived from the role, not from the request.
  await call('ann', '/register-device', { token: 'tok-ann-x-aaaaaaaaaaaaaaaaa', deviceId: 'dev-ann-3', isAdmin: true });
  assert.ok((await docs('notificationDevices')).filter(d => d.uid === 'ann').every(d => d.isAdmin === false));
  assert.equal((await call('ann', '/register-device', { token: 'bad token!', deviceId: 'dev-ann-4' })).status, 400);
});

test('preferences: whitelisted and normalized; members can’t switch off admin alerts for themselves', async () => {
  const r = await call('ann', '/preferences', { prefs: { enabled: true, categories: { chat: false, admin: false, hacker: true }, previews: false, quietHours: { enabled: true, start: '25:00', end: '06:30' }, timeZone: 'Not/AZone', role: 'admin' } }, { method: 'PUT' });
  assert.equal(r.status, 200);
  const p = (await db.doc('notificationPrefs/ann').get()).data();
  assert.equal(p.categories.chat, false); assert.equal(p.categories.admin, true); assert.equal(p.categories.hacker, undefined);
  assert.equal(p.quietHours.start, '22:00'); assert.equal(p.quietHours.end, '06:30'); assert.equal(p.timeZone, 'America/Phoenix'); assert.equal(p.role, undefined);
  assert.equal((await call('ann', '/preferences', null, { method: 'GET' })).body.prefs.previews, false);
});

// ── chat ─────────────────────────────────────────────────────────────────────
test('chat: everyone eligible except the sender; opted-out and unapproved get nothing; once per message', async () => {
  const ref = await db.collection('messages').add({ room: 'class-chat', text: 'See you at 6!', senderId: 'cadin', senderName: 'Cadin LaFon', createdAt: Timestamp.now() });
  await db.doc('notificationDevices/dummy-denied').set({ uid: 'denied', token: 'tok-denied-aaaaaaaaaaaaaaaa', active: true, enabled: true });
  const r = await call('cadin', '/chat-message', { messageId: ref.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(pushedTo(), [tok('ann'), tok('bo'), tok('coach')]);         // not Cadin, not Quinn (chat off), not Dee
  const one = fcm.sent[0];
  assert.equal(one.title, 'Class Chat'); assert.equal(one.body, 'New message'); assert.equal(one.link, 'https://app.test/class-chat');
  assert.ok(fcm.sent.every(m => !JSON.stringify(m).includes('See you at 6')));      // the message itself is never sent
  assert.equal(one.tag, 'chat-class-chat');
  // Retried / repeated → nothing new.
  assert.equal((await call('cadin', '/chat-message', { messageId: ref.id })).body.duplicate, true);
  assert.equal(fcm.sent.length, 3);
  // Only the sender can trigger it.
  assert.equal((await call('ann', '/chat-message', { messageId: ref.id })).status, 403);
  // The delivery history doesn't keep message text.
  const ev = (await docs('notificationEvents'))[0];
  assert.equal(ev.sent, 3); assert.equal(JSON.stringify(ev).includes('See you at 6'), false);
});

test('chat: old messages are refused', async () => {
  const old = await db.collection('messages').add({ room: 'class-chat', text: 'x', senderId: 'cadin', createdAt: Timestamp.fromMillis(Date.now() - 3_600_000) });
  assert.equal((await call('cadin', '/chat-message', { messageId: old.id })).status, 400);
});

test('thread replies reach followers only; hidden threads only reach admins', async () => {
  await db.doc('chatThreads/m1').set({ room: 'class-chat', rootMessageId: 'm1', rootSenderId: 'bo', createdBy: 'ann', hidden: false });
  await db.doc('chatThreads/m1/replies/r1').set({ text: 'me too', senderId: 'coach', senderName: 'Coach', createdAt: Timestamp.now() });
  const r2 = db.doc('chatThreads/m1/replies/r2');
  await r2.set({ text: 'same here', senderId: 'cadin', senderName: 'Cadin', createdAt: Timestamp.now() });
  await call('cadin', '/thread-reply', { threadId: 'm1', replyId: 'r2' });
  assert.deepEqual(pushedTo(), [tok('ann'), tok('bo'), tok('coach')]);         // starter, original author, earlier replier
  assert.equal(fcm.sent[0].title, 'Class Chat'); assert.equal(fcm.sent[0].body, 'New reply');
  assert.match(fcm.sent[0].link, /class-chat\?thread=m1$/);
  assert.equal((await inbox('ann')).length, 1);

  fcm.sent = [];
  await db.doc('chatThreads/m1').update({ hidden: true });
  await db.doc('chatThreads/m1/replies/r3').set({ text: 'x', senderId: 'ann', senderName: 'Ann', createdAt: Timestamp.now() });
  await call('ann', '/thread-reply', { threadId: 'm1', replyId: 'r3' });
  assert.deepEqual(pushedTo(), [tok('coach')]);
});

// ── notices ──────────────────────────────────────────────────────────────────
test('notices: admins only, active only, once per notice (editing never re-sends); everyone gets it in-app', async () => {
  await db.doc('notices/n1').set({ title: 'Studio closed Monday', active: false, audience: 'all', kind: 'studio' });
  assert.equal((await call('ann', '/notice-published', { noticeId: 'n1' })).status, 403);
  assert.equal((await call('coach', '/notice-published', { noticeId: 'n1' })).status, 400);       // not active
  await db.doc('notices/n1').update({ active: true });
  const r = await call('coach', '/notice-published', { noticeId: 'n1' });
  assert.equal(r.status, 200);
  assert.deepEqual(pushedTo(), [tok('ann'), tok('bo'), tok('cadin'), tok('coach')]);          // Quinn turned announcements off
  assert.equal(fcm.sent[0].title, 'New Studio Announcement');
  assert.equal((await inbox('quiet')).length, 1);                                              // …but still sees it in the app
  await db.doc('notices/n1').update({ title: 'Studio closed Monday (updated)' });
  assert.equal((await call('coach', '/notice-published', { noticeId: 'n1' })).body.duplicate, true);
  assert.equal(fcm.sent.length, 4);
  // Admin-audience notices stay with admins.
  fcm.sent = [];
  await db.doc('notices/n2').set({ title: 'Staff meeting', active: true, audience: 'admins' });
  await call('coach', '/notice-published', { noticeId: 'n2' });
  assert.deepEqual(pushedTo(), [tok('coach')]);
});

// ── admin alerts ─────────────────────────────────────────────────────────────
test('admin alerts reach admins only — and stop the moment someone loses the role', async () => {
  await db.doc('notificationQueue/a').set({ type: 'invite-approved', data: { id: 'req1', name: 'Olivia', by: 'Coach' }, createdAt: Timestamp.now() });
  await db.doc('notificationSettings/config').set({ queuePending: true });
  await cron(Date.now());
  assert.deepEqual(pushedTo(), [tok('coach')]);
  assert.equal(fcm.sent[0].title, 'Invitation Approved'); assert.equal(fcm.sent[0].link, 'https://admin.test/access');
  assert.equal(fcm.sent[0].icon, '/icons/icon-admin-192.png');
  assert.equal((await docs('notificationQueue')).length, 0);
  assert.equal((await inbox('ann')).length, 0);

  // Ann is promoted, Coach demoted: devices registered earlier follow the CURRENT role.
  await db.doc('users/ann').update({ role: 'admin' });
  await db.doc('users/coach').update({ role: 'student' });
  fcm.sent = [];
  await db.doc('notificationQueue/b').set({ type: 'invite-accepted', data: { id: 'u9', name: 'Olivia' }, createdAt: Timestamp.now() });
  await db.doc('notificationSettings/config').set({ queuePending: true }, { merge: true });
  await cron(Date.now());
  assert.deepEqual(pushedTo(), [tok('ann')]);
});

test('new access requests and contact messages are picked up by the cron (from the first run onward)', async () => {
  const t0 = Math.ceil(Date.now() / 300_000) * 300_000;                     // a "every 5 minutes" tick
  await db.collection('accessRequests').add({ name: 'Old Request', status: 'pending', requestedAt: Timestamp.fromMillis(Date.now() - 86400_000) });
  await cron(t0);                                                            // first run: sets the cursor, sends nothing
  assert.equal(fcm.sent.length, 0);
  await db.collection('accessRequests').add({ name: 'Olivia Test', type: 'online', status: 'pending', requestedAt: Timestamp.now() });
  await db.collection('contactMessages').add({ name: 'Sam', message: 'Hi', status: 'new', createdAt: Timestamp.now() });
  await cron(t0 + 300_000);
  assert.deepEqual(fcm.sent.map(s => s.title).sort(), ['New Support Request', 'New User Access Request']);
  assert.ok(fcm.sent.every(s => s.token === tok('coach')));
  await cron(t0 + 600_000);
  assert.equal(fcm.sent.length, 2);                                          // not again
});

test('bug reports: only the author can raise the alert, once', async () => {
  const ref = await db.collection('bugReports').add({ title: 'Video freezes', authorId: 'ann', authorName: 'Ann', createdAt: Timestamp.now() });
  assert.equal((await call('bo', '/admin-event', { type: 'bug-report', id: ref.id })).status, 403);
  await call('ann', '/admin-event', { type: 'bug-report', id: ref.id });
  await call('ann', '/admin-event', { type: 'bug-report', id: ref.id });
  assert.deepEqual(pushedTo(), [tok('coach')]);
});

test('@mentions: the people mentioned get “You were mentioned” (and an inbox entry) instead of “New message”', async () => {
  await db.doc('notificationPrefs/bo').set({ categories: { chat: false } });                 // chat pushes off, mentions still on
  const ref = await db.collection('messages').add({ room: 'class-chat', text: 'Thanks @ann and @bo!', senderId: 'cadin', senderName: 'Cadin LaFon', createdAt: Timestamp.now(), mentions: ['ann', 'bo', 'cadin', 'ghost'] });
  const r = await call('cadin', '/chat-message', { messageId: ref.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const byTok = Object.fromEntries(fcm.sent.map(m => [m.token, m]));
  assert.equal(byTok[tok('ann')].body, 'You were mentioned in a message');
  assert.equal(byTok[tok('bo')].body, 'You were mentioned in a message');
  assert.equal(byTok[tok('ann')].link, `https://app.test/class-chat?m=${ref.id}`);
  assert.equal(byTok[tok('coach')].body, 'New message');
  assert.equal(byTok[tok('cadin')], undefined);                                               // never yourself
  assert.equal(fcm.sent.length, 3);                                                           // one push each, not two
  assert.equal((await inbox('ann')).length, 1);
  assert.equal((await inbox('coach')).length, 0);                                             // plain chat has no inbox entry
  assert.ok(fcm.sent.every(m => !JSON.stringify(m).includes('Thanks')));
});

test('link previews: sender only, saved on the message, cached; non-pages and private addresses get no card', async () => {
  pages.length = 0;
  const ref = await db.collection('messages').add({ room: 'class-chat', text: 'Read this www.news.example/post?id=1.', senderId: 'ann', senderName: 'Ann', createdAt: Timestamp.now() });
  assert.equal((await call('bo', '/link-preview', { messageId: ref.id })).status, 403);
  const r = await call('ann', '/link-preview', { messageId: ref.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const saved = (await ref.get()).data().linkPreview;
  assert.deepEqual(saved, { url: 'https://www.news.example/post?id=1', title: 'Barre & Stretch Tips', description: 'Five easy moves', image: 'https://www.news.example/img/cover.jpg', site: 'News Example' });
  await call('ann', '/link-preview', { messageId: ref.id });
  assert.equal(pages.length, 1);                                                              // second time from the cache
  // Edited to a non-page link → the card goes away.
  await ref.update({ text: 'never mind https://plain.example/file.txt' });
  await call('ann', '/link-preview', { messageId: ref.id });
  assert.equal((await ref.get()).data().linkPreview, null);
  // Private / local addresses are never fetched.
  pages.length = 0;
  const local = await db.collection('messages').add({ room: 'class-chat', text: 'http://192.168.1.1/admin http://localhost:8080', senderId: 'ann', senderName: 'Ann', createdAt: Timestamp.now() });
  assert.equal((await call('ann', '/link-preview', { messageId: local.id })).body.preview, null);
  assert.equal(pages.length, 0);
});

test('can’t make it: the member raises it, admins get one push with the class and reason', async () => {
  const start = Timestamp.fromMillis(Date.parse('2026-12-08T17:30:00Z'));
  await db.doc('absences/ev9_ann').set({ authorId: 'ann', authorName: 'Ann', eventId: 'ev9', eventTitle: 'Barre Basics', classStart: start, reason: 'sick', note: 'Feel better soon', createdAt: Timestamp.now() });
  assert.equal((await call('bo', '/admin-event', { type: 'absence', id: 'ev9_ann' })).status, 403);
  await call('ann', '/admin-event', { type: 'absence', id: 'ev9_ann' });
  await call('ann', '/admin-event', { type: 'absence', id: 'ev9_ann' });
  assert.deepEqual(pushedTo(), [tok('coach')]);
  assert.equal(fcm.sent[0].title, 'Can’t Make It');
  assert.match(fcm.sent[0].body, /^Ann can’t make Barre Basics \(Tue, Dec 8, 10:30 AM\) — sick\.$/);
  assert.equal(fcm.sent[0].link, 'https://admin.test/absences');
});

// ── live ─────────────────────────────────────────────────────────────────────
test('live reminders: 30 and 10 minutes before, once each; cancelled and far-off classes get none', async () => {
  const now = Date.now();
  const at = now + 25 * 60_000;
  await db.doc('liveSessions/s1').set({ title: 'Barre', status: 'scheduled', scheduledFor: Timestamp.fromMillis(at), visibleTo: ['class:monwed'] });
  await db.doc('liveSessions/s2').set({ title: 'Cancelled', status: 'cancelled', scheduledFor: Timestamp.fromMillis(at), visibleTo: ['all'] });
  await db.doc('liveSessions/s3').set({ title: 'Tomorrow', status: 'scheduled', scheduledFor: Timestamp.fromMillis(now + 86400_000), visibleTo: ['all'] });
  await cron(now);
  assert.deepEqual(pushedTo(), [tok('ann'), tok('cadin'), tok('quiet')]);    // Mon/Wed class only (Bo is Tue/Thu; Coach isn't in the audience)
  assert.equal(fcm.sent[0].title, 'Live Session Starting Soon!'); assert.match(fcm.sent[0].body, /starts in 25 minutes/);
  await cron(now + 60_000);
  assert.equal(fcm.sent.length, 3);                                          // not twice
  await cron(at - 9 * 60_000);
  assert.equal(fcm.sent.length, 6); assert.match(fcm.sent[5].body, /starts in 9 minutes/);
  await cron(at - 5 * 60_000);
  assert.equal(fcm.sent.length, 6);
});

test('live reminders: a late cron sends only the nearer reminder; rescheduling resets them', async () => {
  const now = Date.now();
  await db.doc('liveSessions/s1').set({ title: 'Core', status: 'scheduled', scheduledFor: Timestamp.fromMillis(now + 8 * 60_000), visibleTo: ['all'] });
  await cron(now);
  assert.equal(fcm.sent.length, 5); assert.ok(fcm.sent.every(s => /starts in 8 minutes/.test(s.body)));   // never a stale "30 minutes"
  fcm.sent = [];
  await db.doc('liveSessions/s1').update({ scheduledFor: Timestamp.fromMillis(now + 28 * 60_000) });   // pushed back
  await cron(now + 60_000);
  assert.equal(fcm.sent.length, 5); assert.match(fcm.sent[0].body, /starts in 27 minutes/);
});

test('we’re live: admins only, once per start, to the class audience; the cron backstop doesn’t repeat it', async () => {
  await db.doc('liveSessions/L').set({ title: 'Barre', status: 'scheduled', visibleTo: ['class:tuethu', 'admins'], scheduledFor: Timestamp.fromMillis(Date.now()) });
  assert.equal((await call('coach', '/live-started', { sessionId: 'L' })).status, 400);       // not live yet
  await db.doc('liveSessions/L').update({ status: 'live', startedAt: Timestamp.now() });
  assert.equal((await call('ann', '/live-started', { sessionId: 'L' })).status, 403);
  await call('coach', '/live-started', { sessionId: 'L' });
  assert.deepEqual(pushedTo(), [tok('bo'), tok('coach')]);
  assert.equal(fcm.sent[0].title, 'We’re Live!'); assert.match(fcm.sent[0].link, /\/live\?session=L$/);
  await call('coach', '/live-started', { sessionId: 'L' });
  await cron(Date.now());
  assert.equal(fcm.sent.length, 2);
  // If the admin app's call never arrived, the cron sends it.
  fcm.sent = [];
  await db.doc('liveSessions/M').set({ title: 'Core', status: 'live', startedAt: Timestamp.now(), visibleTo: ['class:tuethu'] });
  await cron(Date.now());
  assert.deepEqual(pushedTo(), [tok('bo')]);
});

test('class cancellations queued by the live function notify the class', async () => {
  await db.doc('liveSessions/C').set({ title: 'Pilates', status: 'cancelled', cancelReason: 'Instructor sick', scheduledFor: Timestamp.fromMillis(Date.now() + 3_600_000), visibleTo: ['class:tuethu'] });
  await db.doc('notificationQueue/live-cancelled_C').set({ type: 'live-cancelled', data: { id: 'C', sessionId: 'C' }, createdAt: Timestamp.now() });
  await db.doc('notificationSettings/config').set({ queuePending: true });
  await cron(Date.now());
  assert.deepEqual(pushedTo(), [tok('bo')]);
  assert.equal(fcm.sent[0].title, 'Class Cancelled'); assert.match(fcm.sent[0].body, /Instructor sick/);
});

// ── delivery mechanics ───────────────────────────────────────────────────────
test('dead tokens are removed; failures retry from the outbox; over-budget pushes are queued and sent by the cron', async () => {
  fcm.behaviour[tok('ann')] = 'dead';
  fcm.behaviour[tok('bo')] = 'flaky';
  await db.doc('notices/n').set({ title: 'Hello', active: true, audience: 'all' });
  // A tiny budget: only a couple of pushes fit in this request.
  const r = await call('coach', '/notice-published', { noticeId: 'n' }, { envOver: { SUBREQUEST_LIMIT: '14' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.queued >= 1, JSON.stringify(r.body));
  assert.equal((await docs('notificationDevices')).some(d => d.uid === 'ann'), r.body.removed === 0);
  delete fcm.behaviour[tok('bo')];
  for (let i = 0; i < 3; i++) await cron(Date.now() + (i + 2) * 120_000);
  assert.deepEqual([...new Set(pushedTo())], [tok('bo'), tok('cadin'), tok('coach')]);
  assert.equal((await docs('notificationDevices')).some(d => d.uid === 'ann'), false);       // removed
  assert.equal((await docs('notificationOutbox')).length, 0);
  const ev = (await docs('notificationEvents'))[0];
  assert.equal(ev.sent, 3); assert.equal(ev.queued, 0);
});

test('quiet hours: no push, but the notification is still in the app', async () => {
  await db.doc('notificationPrefs/ann').set({ quietHours: { enabled: true, start: '00:00', end: '23:59' }, timeZone: 'UTC' });
  await db.doc('notices/q').set({ title: 'Hi', active: true, audience: 'all' });
  await call('coach', '/notice-published', { noticeId: 'q' });
  assert.ok(!pushedTo().includes(tok('ann')));
  assert.equal((await inbox('ann')).length, 1);
});

test('admin send: admins only; preview first; audience respected; the same request id sends once', async () => {
  assert.equal((await call('ann', '/send', { title: 'x', body: 'y', preview: true })).status, 403);
  const p = await call('coach', '/send', { title: 'Mon/Wed news', body: 'Bring a mat', audience: ['class:monwed'], preview: true });
  assert.equal(p.body.recipients, 3); assert.equal(fcm.sent.length, 0);
  await call('coach', '/send', { title: 'Mon/Wed news', body: 'Bring a mat', audience: ['class:monwed'], requestId: 'req-abc-123' });
  await call('coach', '/send', { title: 'Mon/Wed news', body: 'Bring a mat', audience: ['class:monwed'], requestId: 'req-abc-123' });
  assert.deepEqual(pushedTo(), [tok('ann'), tok('cadin'), tok('quiet')]);
  fcm.sent = [];
  await call('coach', '/send', { title: 'Admins', body: 'Check access', category: 'admin', audience: ['all'], requestId: 'req-admin-1' });
  assert.deepEqual(pushedTo(), [tok('coach')]);
  assert.equal((await call('coach', '/send', { title: 'x', body: 'y', link: 'https://evil.test', requestId: 'req-link-1' })).status, 200);
  assert.equal(fcm.sent.at(-1).link, 'https://app.test/home');                               // only in-app paths
});

test('cached member list: a settings change applies immediately; names and emails are never cached', async () => {
  await db.doc('notices/c1').set({ title: 'One', active: true, audience: 'all' });
  await call('coach', '/notice-published', { noticeId: 'c1' });                 // fills the cache
  assert.ok(pushedTo().includes(tok('bo')));
  await call('bo', '/preferences', { prefs: { categories: { notice: false } } }, { method: 'PUT' });
  fcm.sent = [];
  await db.doc('notices/c2').set({ title: 'Two', active: true, audience: 'all' });
  await call('coach', '/notice-published', { noticeId: 'c2' });
  assert.ok(!pushedTo().includes(tok('bo')));                                    // not stale
  const { cache } = await import('../workers/notifications/src/cache.js');
  const roster = await cache({ env: {} }).get('roster:v1');
  assert.ok(Array.isArray(roster) && roster.length >= 5);
  assert.equal(JSON.stringify(roster).includes('Cadin'), false);                 // no names
});

// ── teacher chat ─────────────────────────────────────────────────────────────
test('teacher chat: only the other person hears about it, never the words, and outsiders are refused', async () => {
  await db.doc('teacherChats/coach__ann/messages/m1').set({ senderId: 'ann', text: 'private words', createdAt: Timestamp.now() });
  assert.equal((await call('bo', '/teacher-chat', { threadId: 'coach__ann', messageId: 'm1' })).status, 403);
  assert.equal((await call('coach', '/teacher-chat', { threadId: 'coach__ann', messageId: 'm1' })).status, 403);   // not the sender
  assert.equal((await call('ann', '/teacher-chat', { threadId: 'coach__ann', messageId: 'm1' })).status, 200);
  assert.deepEqual(pushedTo(), [tok('coach')]);
  assert.equal(JSON.stringify(fcm.sent).includes('private words'), false);
  assert.equal((await inbox('coach'))[0].category, 'direct');
  fcm.sent = [];
  await call('ann', '/teacher-chat', { threadId: 'coach__ann', messageId: 'm1' });     // once per message
  assert.equal(fcm.sent.length, 0);
});

// ── scheduled ────────────────────────────────────────────────────────────────
test('scheduled: sends when due, once; repeats move on a week; a removed admin’s items don’t go out', async () => {
  const now = Date.now();
  const item = (over) => ({ kind: 'send', status: 'pending', title: 'Later', body: 'Hello', category: 'general', audience: ['all'], link: '/home', createdBy: 'coach', ...over });
  await db.doc('scheduledNotifications/future').set(item({ dueAt: now + 3600_000, sendAt: now + 3600_000 }));
  await db.doc('scheduledNotifications/once').set(item({ dueAt: now - 1000, sendAt: now - 1000 }));
  await db.doc('scheduledNotifications/weekly').set(item({ dueAt: now - 1000, sendAt: now - 1000, repeat: 'weekly' }));
  await db.doc('scheduledNotifications/stranger').set(item({ dueAt: now - 500, sendAt: now - 500, createdBy: 'ann' }));
  await cron(now);
  const get = async (id) => (await db.doc(`scheduledNotifications/${id}`).get()).data();
  assert.equal((await get('once')).status, 'sent');
  assert.equal((await get('once')).dueAt, null);
  assert.equal((await get('weekly')).status, 'pending');
  assert.equal((await get('weekly')).dueAt, now - 1000 + 7 * 86400_000);
  assert.equal((await get('future')).status, 'pending');
  assert.match((await get('stranger')).error, /no longer an admin/);
  assert.equal((await inbox('bo')).length, 2);                                    // once + weekly
  await cron(now + 60_000);
  assert.equal((await inbox('bo')).length, 2);
});

test('scheduled video: drafts are never announced; published ones reach only their audience', async () => {
  const now = Date.now();
  await db.doc('videos/v1').set({ title: 'Core', draft: false, publishAt: null, visibleTo: ['class:monwed'] });
  await db.doc('videos/v2').set({ title: 'Secret', draft: true, visibleTo: ['all'] });
  for (const id of ['v1', 'v2']) await db.doc(`scheduledNotifications/${id}`).set({ kind: 'video', videoId: id, status: 'pending', dueAt: now - 1000, sendAt: now - 1000, createdBy: 'coach' });
  await cron(now);
  assert.equal((await inbox('bo')).length, 0);
  assert.deepEqual((await inbox('ann')).map(n => n.body), ['Core']);
});
