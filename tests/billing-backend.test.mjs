// Run with:  npm run test:billing-backend   (starts the Firestore + Auth emulators)
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
if (!getApps().length) initializeApp({ projectId: 'demo-elan-billing' });
const db = getFirestore();

const people = {
  mia: { id: 'mia', name: 'Mia', email: 'mia@test.dev', status: 'approved', role: 'student', class: 'online' },
  coach: { id: 'coach', name: 'Coach', status: 'approved', role: 'admin' },
  pending: { id: 'pending', name: 'Pat', status: 'pending', role: 'student' },
};
// The database the server code is given: the Admin SDK, or the Worker's stand-in (see worker-backend-loader.mjs).
const serverDb = process.env.WORKER_BACKEND ? (await import(`${ROOT}/workers/notifications/src/compat/firestore.js`)).getFirestore() : db;
const real = await import(`${ROOT}/server/lib/server.js`);
mock.module(`${ROOT}/server/lib/server.js`, { namedExports: { ...real, getDb: () => serverDb, getCallerUser: async (_d, ev) => people[ev.headers.get('x-test-user')] || null } });
const { default: handler } = await import(`${ROOT}/server/functions/billing.js`);
const { chargeClass } = await import(`${ROOT}/server/lib/billingCore.js`);

const call = async (user, body) => {
  const res = await handler(new Request('http://t/billing', { method: 'POST', headers: user ? { 'x-test-user': user } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const token = (last4 = '4242', outcome = { ok: true }) => ({ id: 'tok_test_abcdef123456', brand: 'Visa', last4, expMonth: 12, expYear: 2030, outcome });
const get = async (path) => (await db.doc(path).get()).data();
const payments = async (uid) => (await db.collection('payments').where('uid', '==', uid).get()).docs.map(d => d.data());

async function wipe() {
  for (const col of ['billing', 'billingPlans', 'billingSettings', 'payments', 'users', 'liveSessions']) {
    for (const d of (await db.collection(col).get()).docs) await db.recursiveDelete(d.ref);
  }
  const { users } = await getAuth().listUsers();
  if (users.length) await getAuth().deleteUsers(users.map(u => u.uid));
  await db.doc('billingPlans/pack5').set({ name: '5-class pack', type: 'pack', sessions: 5, priceCents: 7500, kind: 'online', active: true });
  await db.doc('billingPlans/monthly').set({ name: 'Monthly 8', type: 'subscription', sessions: 8, priceCents: 9900, kind: 'online', active: true });
  await db.doc('billingPlans/studio').set({ name: 'Studio', type: 'subscription', sessions: 0, priceCents: 15000, kind: 'studio', active: true });
  await db.doc('billingPlans/old').set({ name: 'Retired', type: 'pack', sessions: 1, priceCents: 100, kind: 'online', active: false });
}
beforeEach(wipe);

test('members: 401 signed out, 403 unapproved', async () => {
  assert.equal((await call(null, { action: 'summary' })).status, 401);
  assert.equal((await call('pending', { action: 'summary' })).status, 403);
});

test('purchase a pack with the card on file, then start, cancel and resume a subscription', async () => {
  assert.equal((await call('mia', { action: 'purchase', planId: 'pack5', useCardOnFile: true })).status, 400); // no card yet
  let r = await call('mia', { action: 'purchase', planId: 'pack5', token: token('1111') });
  assert.equal(r.body.billing.packCredits, 5); assert.equal(r.body.billing.card.last4, '1111');
  r = await call('mia', { action: 'purchase', planId: 'pack5', useCardOnFile: true });
  assert.equal(r.body.available.packs, 10);
  const skipped = await call('mia', { action: 'purchase', planId: 'pack5', skipPayment: true });
  assert.equal(skipped.body.billing.card.last4, '1111');                          // the saved card is kept…
  assert.equal((await payments('mia')).find(p => p.status === 'skipped').card, null); // …but a skipped payment names no card
  r = await call('mia', { action: 'purchase', planId: 'monthly', useCardOnFile: true });
  assert.equal(r.body.billing.subscription.status, 'active'); assert.equal(r.body.available.subLeft, 8); assert.equal(r.body.available.total, 23);
  r = await call('mia', { action: 'cancel-subscription' });
  assert.equal(r.body.billing.subscription.cancelAtPeriodEnd, true);
  r = await call('mia', { action: 'resume-subscription' });
  assert.equal(r.body.billing.subscription.cancelAtPeriodEnd, false);
  const ps = await payments('mia');
  assert.deepEqual(ps.map(p => p.amountCents).sort(), [7500, 7500, 7500, 9900]);
});

test('subscriptions renew lazily (charging the card on file) and canceled ones end', async () => {
  const past = Date.now() - 40 * 86400000;
  await db.doc('billing/mia').set({ card: { brand: 'Visa', last4: '4242' }, packCredits: 0, subscription: { planId: 'monthly', name: 'Monthly 8', priceCents: 9900, sessions: 8, status: 'active', cancelAtPeriodEnd: false, periodStart: past, periodEnd: past + 30 * 86400000, used: 8 } });
  const r = await call('mia', { action: 'summary' });
  assert.equal(r.body.billing.subscription.used, 0); assert.ok(r.body.billing.subscription.periodEnd > Date.now());
  const ps = await payments('mia');
  assert.equal(ps.length, 1); assert.equal(ps[0].kind, 'renewal'); assert.equal(ps[0].card.last4, '4242');
  await db.doc('billing/mia').update({ 'subscription.cancelAtPeriodEnd': true, 'subscription.periodEnd': Date.now() - 1000 });
  assert.equal((await call('mia', { action: 'summary' })).body.billing.subscription.status, 'ended');
});

test('an expired card on file is refused for purchases, and a renewal on it goes past due', async () => {
  const old = { brand: 'Visa', last4: '0001', expMonth: 1, expYear: 2020 };
  await db.doc('billing/mia').set({ card: old, packCredits: 0 });
  const r = await call('mia', { action: 'purchase', planId: 'pack5', useCardOnFile: true });
  assert.equal(r.status, 402); assert.match(r.body.error, /expired/);
  assert.equal((await payments('mia')).length, 0);
  const past = Date.now() - 40 * 86400000;
  await db.doc('billing/mia').set({ card: old, packCredits: 0, subscription: { planId: 'monthly', name: 'Monthly 8', priceCents: 9900, sessions: 8, status: 'active', cancelAtPeriodEnd: false, periodStart: past, periodEnd: past + 30 * 86400000, used: 0 } });
  assert.equal((await call('mia', { action: 'summary' })).body.billing.subscription.status, 'past_due');
  assert.equal((await payments('mia')).length, 0);
  // A new card works again.
  assert.equal((await call('mia', { action: 'purchase', planId: 'pack5', token: token('4242') })).status, 200);
});

test('admin-adjust: admins only; never below zero; written to the ledger', async () => {
  assert.equal((await call('mia', { action: 'admin-adjust', uid: 'mia', delta: 5 })).status, 403);
  let r = await call('coach', { action: 'admin-adjust', uid: 'mia', delta: 3, note: 'Comp for missed class' });
  assert.equal(r.body.billing.packCredits, 3);
  r = await call('coach', { action: 'admin-adjust', uid: 'mia', delta: -10 });
  assert.equal(r.body.billing.packCredits, 0);
  const led = (await db.collection('billing/mia/ledger').get()).docs.map(d => d.data());
  assert.equal(led.length, 2); assert.ok(led.some(l => l.note === 'Comp for missed class'));
});

test('chargeClass: one session per class, rejoining is free, out of credits is refused', async () => {
  await db.doc('billing/mia').set({ packCredits: 1 });
  assert.deepEqual(await chargeClass(serverDb, { uid: 'mia', sessionId: 's1', title: 'Barre' }), { charged: true, source: 'pack' });
  assert.equal((await chargeClass(serverDb, { uid: 'mia', sessionId: 's1' })).already, true);
  assert.equal((await get('billing/mia')).packCredits, 0);
  assert.equal((await chargeClass(serverDb, { uid: 'mia', sessionId: 's2' })).needsCredits, true);
  const [both] = await Promise.all([chargeClass(serverDb, { uid: 'mia', sessionId: 's3' }), chargeClass(serverDb, { uid: 'mia', sessionId: 's3' })]);
  assert.equal(both.needsCredits, true);
});

test('chargeClass races: two simultaneous joins to the same class charge once', async () => {
  await db.doc('billing/mia').set({ packCredits: 5 });
  const results = await Promise.all([1, 2, 3].map(() => chargeClass(serverDb, { uid: 'mia', sessionId: 'race' })));
  assert.equal(results.filter(r => r.charged).length, 1);
  assert.equal((await get('billing/mia')).packCredits, 4);
});
