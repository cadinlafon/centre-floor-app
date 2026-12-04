// Run with:  npm run test:billing-rules     (starts the Firestore emulator for you)
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = await initializeTestEnvironment({
  projectId: 'demo-elan-billing-rules',
  firestore: { rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8085 },
});
let pass = 0; let fail = 0; const failures = [];
const t = async (name, fn) => {
  try { await fn(); console.log('  ✅', name); pass++; } catch (e) { console.log('  ❌', name, '→', String(e.message).split('\n')[0]); fail++; failures.push(name); }
};

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/admin1'), { name: 'Coach', role: 'admin', status: 'approved' });
  await setDoc(doc(db, 'users/mia'), { name: 'Mia', role: 'student', class: 'online', status: 'approved' });
  await setDoc(doc(db, 'users/noa'), { name: 'Noa', role: 'student', class: 'online', status: 'approved' });
  await setDoc(doc(db, 'billingPlans/p1'), { name: 'Drop-in', type: 'pack', sessions: 1, priceCents: 2000, kind: 'online', active: true });
  await setDoc(doc(db, 'billingSettings/public'), { paymentsMode: 'test' });
  await setDoc(doc(db, 'billing/mia'), { packCredits: 3 });
  await setDoc(doc(db, 'billing/mia/ledger/l1'), { type: 'purchase', delta: 3 });
  await setDoc(doc(db, 'payments/pay-mia'), { uid: 'mia', amountCents: 2000 });
  await setDoc(doc(db, 'payments/pay-noa'), { uid: 'noa', amountCents: 2000 });
  await setDoc(doc(db, 'contactMessages/m1'), { name: 'A', email: 'a@b.co', message: 'hi', status: 'new' });
});
const anon = env.unauthenticatedContext().firestore();
const mia = env.authenticatedContext('mia').firestore();
const admin = env.authenticatedContext('admin1').firestore();

console.log('\nprices & settings');
await t('anyone (even signed out) can read plans and public settings', async () => {
  await assertSucceeds(getDocs(collection(anon, 'billingPlans')));
  await assertSucceeds(getDoc(doc(anon, 'billingSettings/public')));
});
await t('only admins change plans and settings', async () => {
  await assertFails(setDoc(doc(mia, 'billingPlans/p1'), { priceCents: 1 }));
  await assertFails(setDoc(doc(mia, 'billingSettings/public'), { paymentsMode: 'test' }));
  await assertFails(setDoc(doc(anon, 'billingPlans/p2'), { priceCents: 1 }));
  await assertSucceeds(setDoc(doc(admin, 'billingPlans/p2'), { name: 'Pack', priceCents: 9000 }));
  await assertSucceeds(updateDoc(doc(admin, 'billingSettings/public'), { contactEmail: 'hi@studio.com' }));
});

console.log('\nmember billing is read-only to members');
await t('a member reads only their own billing and ledger', async () => {
  await assertSucceeds(getDoc(doc(mia, 'billing/mia')));
  await assertSucceeds(getDocs(collection(mia, 'billing/mia/ledger')));
  await assertFails(getDoc(doc(env.authenticatedContext('noa').firestore(), 'billing/mia')));
  await assertFails(getDocs(collection(mia, 'billing')));
});
await t('nobody can grant themselves sessions from the browser (not even admins)', async () => {
  await assertFails(setDoc(doc(mia, 'billing/mia'), { packCredits: 999 }));
  await assertFails(updateDoc(doc(mia, 'billing/mia'), { packCredits: 999 }));
  await assertFails(addDoc(collection(mia, 'billing/mia/ledger'), { delta: 5 }));
  await assertFails(setDoc(doc(admin, 'billing/mia'), { packCredits: 999 }));
});
await t('payments: members list only their own; nobody writes', async () => {
  await assertSucceeds(getDocs(query(collection(mia, 'payments'), where('uid', '==', 'mia'))));
  await assertFails(getDocs(collection(mia, 'payments')));
  await assertFails(getDoc(doc(mia, 'payments/pay-noa')));
  await assertSucceeds(getDocs(collection(admin, 'payments')));
  await assertFails(addDoc(collection(mia, 'payments'), { uid: 'mia', amountCents: 0 }));
});
await t('per-class charge markers are server-only', async () => {
  await assertFails(setDoc(doc(mia, 'liveSessions/s1/charges/mia'), { source: 'pack' }));
  await assertFails(getDoc(doc(mia, 'liveSessions/s1/charges/mia')));
});

console.log('\ncontact messages');
await t('anyone can send a well-formed message; only admins read', async () => {
  await assertSucceeds(addDoc(collection(anon, 'contactMessages'), { name: 'Sam', email: 'sam@x.co', message: 'Hello', status: 'new', createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(anon, 'contactMessages'), { name: 'Sam', email: 'sam@x.co', message: 'Hello', status: 'read', createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(anon, 'contactMessages'), { name: 'Sam', email: 'x', message: 'x'.repeat(2001), status: 'new', createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(anon, 'contactMessages'), { name: 'Sam', email: 'x', message: 'hi', status: 'new', createdAt: serverTimestamp(), extra: 1 }));
  await assertFails(getDocs(collection(anon, 'contactMessages')));
  await assertFails(getDocs(collection(mia, 'contactMessages')));
  await assertSucceeds(getDocs(collection(admin, 'contactMessages')));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log('FAILED:', failures.join(' | '));
await env.cleanup();
process.exit(fail ? 1 : 0);
