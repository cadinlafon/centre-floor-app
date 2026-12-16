// Run with:  npm run test:access-backend   (starts the Firestore + Auth emulators)
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
if (!getApps().length) initializeApp({ projectId: 'demo-elan-access' });
const db = getFirestore();
const people = {
  coach: { id: 'coach', name: 'Coach', status: 'approved', role: 'admin' },
  mia: { id: 'mia', name: 'Mia', status: 'approved', role: 'student' },
};
// The database the server code is given: the Admin SDK, or the Worker's stand-in (see worker-backend-loader.mjs).
const serverDb = process.env.WORKER_BACKEND ? (await import(`${ROOT}/workers/notifications/src/compat/firestore.js`)).getFirestore() : db;
const real = await import(`${ROOT}/server/lib/server.js`);
mock.module(`${ROOT}/server/lib/server.js`, { namedExports: { ...real, getDb: () => serverDb, getCallerUser: async (_d, ev) => people[ev.headers.get('x-test-user')] || null } });
const { default: handler } = await import(`${ROOT}/server/functions/access.js`);

const call = async (user, body) => {
  const res = await handler(new Request('http://t/access', { method: 'POST', headers: user ? { 'x-test-user': user } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const card = (last4 = '4242', ok = true) => ({ id: 'tok_test_abcdef123456', brand: 'Visa', last4, expMonth: 12, expYear: 2030, outcome: ok ? { ok: true } : { ok: false, reason: 'Your card was declined.' } });
const data = async (path) => (await db.doc(path).get()).data();

beforeEach(async () => {
  for (const col of ['accessRequests', 'signupInvites', 'users', 'billing', 'payments', 'billingPlans', 'billingSettings', 'notificationQueue', 'registrationSettings']) {
    for (const d of (await db.collection(col).get()).docs) await db.recursiveDelete(d.ref);
  }
  const { users } = await getAuth().listUsers();
  if (users.length) await getAuth().deleteUsers(users.map(u => u.uid));
  await db.doc('accessRequests/r-studio').set({ name: 'Sam Studio', email: 'Sam@Test.dev', status: 'pending', type: 'studio', class: 'tuethu' });
  await db.doc('accessRequests/r-online').set({ name: 'Ola Online', email: 'ola@test.dev', status: 'pending', type: 'online', class: 'online', preferredPlanId: 'pack5' });
  await db.doc('accessRequests/r-free').set({ name: 'Fay Free', email: 'fay@test.dev', status: 'pending', type: 'free', class: 'online', optionId: 'free', optionName: 'Free access' });
  await db.doc('billingPlans/pack5').set({ name: '5-class pack', type: 'pack', sessions: 5, priceCents: 9000, kind: 'online', active: true });
});

test('only admins approve or deny', async () => {
  assert.equal((await call(null, { action: 'approve', requestId: 'r-studio' })).status, 403);
  assert.equal((await call('mia', { action: 'approve', requestId: 'r-studio' })).status, 403);
  assert.equal((await call('mia', { action: 'deny', requestId: 'r-studio' })).status, 403);
});

test('approving makes a 256-bit one-time link; only its hash is stored; a new link replaces the old', async () => {
  const a = await call('coach', { action: 'approve', requestId: 'r-studio', class: 'both' });
  assert.equal(a.status, 200);
  assert.ok(a.body.token.length >= 43);                                   // 32 bytes, base64url
  assert.equal((await db.collection('signupInvites').doc(a.body.token).get()).exists, false); // never stored in the clear
  const inv = await data(`signupInvites/${createHash('sha256').update(a.body.token).digest('hex')}`);
  assert.equal(inv.email, 'sam@test.dev'); assert.equal(inv.class, 'both'); assert.equal(inv.status, 'pending');
  // Admins get an "Invitation approved" push (queued for the notifications Worker).
  const queued = (await db.collection('notificationQueue').get()).docs.map(d => d.data());
  assert.equal(queued.length, 1); assert.equal(queued[0].type, 'invite-approved');
  assert.ok(inv.expiresAt > Date.now() + 71 * 3600e3 && inv.expiresAt < Date.now() + 73 * 3600e3);
  assert.equal((await data('accessRequests/r-studio')).status, 'approved');
  const b = await call('coach', { action: 'approve', requestId: 'r-studio' });
  assert.equal((await call(null, { action: 'check', token: a.body.token })).body.valid, false);
  assert.equal((await call(null, { action: 'check', token: b.body.token })).body.valid, true);
});

test('check: garbage, unknown, expired and used links are refused without detail', async () => {
  assert.equal((await call(null, { action: 'check', token: 'x' })).body.valid, false);
  assert.equal((await call(null, { action: 'check', token: 'A'.repeat(43) })).body.valid, false);
  const a = await call('coach', { action: 'approve', requestId: 'r-studio' });
  await db.doc(`signupInvites/${createHash('sha256').update(a.body.token).digest('hex')}`).update({ expiresAt: Date.now() - 1 });
  assert.equal((await call(null, { action: 'check', token: a.body.token })).body.reason, 'expired');
});

test('studio member joins with just a password; the link then stops working', async () => {
  const { body: { token } } = await call('coach', { action: 'approve', requestId: 'r-studio' });
  const c = await call(null, { action: 'check', token });
  assert.deepEqual([c.body.name, c.body.email, c.body.type, c.body.class], ['Sam Studio', 'sam@test.dev', 'studio', 'tuethu']);
  assert.equal((await call(null, { action: 'redeem', token, password: 'weak' })).status, 400);
  const r = await call(null, { action: 'redeem', token, password: 'Strong1pass' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const user = await getAuth().getUserByEmail('sam@test.dev');
  assert.equal(user.emailVerified, true);
  const profile = await data(`users/${user.uid}`);
  assert.deepEqual([profile.status, profile.role, profile.class, profile.membership], ['approved', 'student', 'tuethu', 'studio']);
  assert.equal((await data('accessRequests/r-studio')).status, 'joined');
  assert.equal((await call(null, { action: 'redeem', token, password: 'Strong1pass' })).status, 400);
  assert.equal((await call(null, { action: 'check', token })).body.reason, 'used');
});

test('online member must choose a plan and pay; a declined card leaves the link usable and no account', async () => {
  const { body: { token } } = await call('coach', { action: 'approve', requestId: 'r-online' });
  assert.equal((await call(null, { action: 'check', token })).body.preferredPlanId, 'pack5');
  assert.equal((await call(null, { action: 'redeem', token, password: 'Strong1pass' })).status, 400);       // no plan
  const declined = await call(null, { action: 'redeem', token, password: 'Strong1pass', planId: 'pack5', paymentToken: card('0002', false) });
  assert.equal(declined.status, 402);
  assert.equal((await getAuth().listUsers()).users.length, 0);
  assert.equal((await call(null, { action: 'check', token })).body.valid, true);
  const ok = await call(null, { action: 'redeem', token, password: 'Strong1pass', planId: 'pack5', paymentToken: card() });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const user = await getAuth().getUserByEmail('ola@test.dev');
  assert.equal((await data(`users/${user.uid}`)).class, 'online');
  assert.equal((await data(`billing/${user.uid}`)).packCredits, 5);
  const pays = (await db.collection('payments').where('uid', '==', user.uid).get()).docs.map(d => d.data());
  assert.equal(pays[0].amountCents, 9000);
});

test('two tabs redeeming the same link at once create one account', async () => {
  const { body: { token } } = await call('coach', { action: 'approve', requestId: 'r-studio' });
  const rs = await Promise.all([1, 2, 3].map(() => call(null, { action: 'redeem', token, password: 'Strong1pass' })));
  assert.equal(rs.filter(r => r.status === 200).length, 1);
  assert.equal((await getAuth().listUsers()).users.length, 1);
});

test('denying revokes any outstanding link; existing accounts can’t be approved again', async () => {
  const { body: { token } } = await call('coach', { action: 'approve', requestId: 'r-studio' });
  await call('coach', { action: 'deny', requestId: 'r-studio' });
  assert.equal((await call(null, { action: 'check', token })).body.valid, false);
  await getAuth().createUser({ email: 'ola@test.dev', password: 'Whatever1x' });
  assert.equal((await call('coach', { action: 'approve', requestId: 'r-online' })).status, 409);
});

test('free member joins with just a password — no plan, no payment, never charged for live classes', async () => {
  const { body: { token } } = await call('coach', { action: 'approve', requestId: 'r-free' });
  const c = await call(null, { action: 'check', token });
  assert.deepEqual([c.body.type, c.body.class, c.body.optionName], ['free', 'online', 'Free access']);
  const r = await call(null, { action: 'redeem', token, password: 'Strong1pass' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const user = await getAuth().getUserByEmail('fay@test.dev');
  const profile = await data(`users/${user.uid}`);
  assert.deepEqual([profile.status, profile.class, profile.membership], ['approved', 'online', 'free']);
  assert.equal((await db.doc(`billing/${user.uid}`).get()).exists, false);
  assert.equal((await db.collection('payments').get()).size, 0);
});

test('the admin can change what a request is approved as, and the link time comes from Registration settings', async () => {
  await db.doc('registrationSettings/public').set({ linkHours: 24 });
  const a = await call('coach', { action: 'approve', requestId: 'r-studio', type: 'free', class: 'both' });
  const inv = await data(`signupInvites/${createHash('sha256').update(a.body.token).digest('hex')}`);
  assert.deepEqual([inv.type, inv.class], ['free', 'both']);
  assert.ok(inv.expiresAt > Date.now() + 23 * 3600e3 && inv.expiresAt < Date.now() + 25 * 3600e3);
  const b = await call('coach', { action: 'approve', requestId: 'r-free', type: 'online' });
  assert.equal((await data(`signupInvites/${createHash('sha256').update(b.body.token).digest('hex')}`)).class, 'online');
  const bad = await call('coach', { action: 'approve', requestId: 'r-online', type: 'vip' });     // unknown → keeps the request's type
  assert.equal((await data(`signupInvites/${createHash('sha256').update(bad.body.token).digest('hex')}`)).type, 'online');
});

test('member directory: members only; names and unique @handles, never emails; handles are kept', async () => {
  await db.doc('users/coach').set({ name: 'Coach', email: 'coach@test.dev', role: 'admin', status: 'approved', createdAt: 1 });
  await db.doc('users/mia').set({ name: 'Mia Lee', email: 'mia@test.dev', role: 'student', status: 'approved', createdAt: 2 });
  await db.doc('users/mia2').set({ name: 'Mia Lee', email: 'mia2@test.dev', role: 'student', status: 'approved', createdAt: 3 });
  await db.doc('users/pend').set({ name: 'Pending', email: 'p@test.dev', role: 'student', status: 'pending', createdAt: 4 });
  assert.equal((await call(null, { action: 'directory' })).status, 403);
  const r = await call('mia', { action: 'directory' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.members.map(m => [m.uid, m.handle]), [['coach', 'coach'], ['mia', 'mialee'], ['mia2', 'mialee2']]);
  assert.equal(JSON.stringify(r.body).includes('@test.dev'), false);
  assert.equal((await data('users/mia2')).handle, 'mialee2');                               // saved, so it never changes
  await db.doc('users/mia').update({ handle: 'mia' });                                      // an admin renamed it
  const again = await call('mia', { action: 'directory' });
  assert.deepEqual(again.body.members.map(m => m.handle), ['coach', 'mia', 'mialee2']);
});
