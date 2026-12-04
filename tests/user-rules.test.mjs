// Run with:  npm run test:user-rules     (starts the Firestore emulator for you)
// The "user holes": nobody may grant themselves access, and a bare login is not membership.
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = await initializeTestEnvironment({
  projectId: 'demo-elan-user-rules',
  firestore: { rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8085 },
});
let pass = 0; let fail = 0; const failures = [];
const t = async (name, fn) => {
  try { await fn(); console.log('  ✅', name); pass++; } catch (e) { console.log('  ❌', name, '→', String(e.message).split('\n')[0]); fail++; failures.push(name); }
};
const inDays = (n) => Timestamp.fromMillis(Date.now() + n * 86400000);

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/admin1'), { name: 'Coach', email: 'coach@x.co', role: 'admin', status: 'approved' });
  await setDoc(doc(db, 'users/mia'), { name: 'Mia', email: 'mia@x.co', role: 'student', status: 'approved', class: 'online', membership: 'online' });
  await setDoc(doc(db, 'users/pat'), { name: 'Pat', email: 'pat@x.co', role: 'student', status: 'pending' });
  await setDoc(doc(db, 'invites/tok-good'), { email: 'New.Person@x.co', name: 'New Person', class: 'monwed', token: 'tok-good', status: 'pending', expiresAt: inDays(7) });
  await setDoc(doc(db, 'invites/tok-old'), { email: 'late@x.co', name: 'Late', class: 'monwed', status: 'pending', expiresAt: inDays(-1) });
  await setDoc(doc(db, 'invites/tok-used'), { email: 'used@x.co', name: 'Used', class: 'monwed', status: 'used', expiresAt: inDays(7) });
  await setDoc(doc(db, 'announcements/a1'), { title: 'Hi' });
  await setDoc(doc(db, 'videos/v1'), { title: 'v' });
  await setDoc(doc(db, 'messages/m1'), { senderId: 'mia', text: 'hi' });
  await setDoc(doc(db, 'liveSessions/s1'), { title: 'Live', status: 'live' });
  await setDoc(doc(db, 'workouts/w1'), { title: 'w' });
});
const as = (uid, email) => env.authenticatedContext(uid, email ? { email } : {}).firestore();
const anon = env.unauthenticatedContext().firestore();
const mia = as('mia', 'mia@x.co');
const pat = as('pat', 'pat@x.co');
const stranger = as('stranger', 'stranger@evil.co');     // made an Auth account, no profile
const admin = as('admin1', 'coach@x.co');

console.log('\nnobody grants themselves access');
await t('a stranger cannot create an approved or admin profile for themselves', async () => {
  await assertFails(setDoc(doc(stranger, 'users/stranger'), { name: 'X', email: 'stranger@evil.co', role: 'student', status: 'approved', class: 'monwed' }));
  await assertFails(setDoc(doc(stranger, 'users/stranger'), { name: 'X', role: 'superadmin', status: 'approved' }));
});
await t('a member cannot change their role, status, class or membership', async () => {
  for (const patch of [{ role: 'admin' }, { role: 'superadmin' }, { status: 'denied' }, { class: 'monwed' }, { membership: 'studio' }, { registeredVia: 'x' }]) {
    await assertFails(updateDoc(doc(mia, 'users/mia'), patch));
  }
  await assertFails(updateDoc(doc(pat, 'users/pat'), { status: 'approved' }));
  await assertFails(setDoc(doc(mia, 'users/mia'), { name: 'Mia', email: 'mia@x.co', role: 'admin', status: 'approved', class: 'online', membership: 'online' }));
});
await t('a member can still edit their own name, photo and email', async () => {
  await assertSucceeds(updateDoc(doc(mia, 'users/mia'), { name: 'Mia R.' }));
  await assertSucceeds(updateDoc(doc(mia, 'users/mia'), { photoURL: 'https://x/p.jpg' }));
  await assertSucceeds(updateDoc(doc(mia, 'users/mia'), { email: 'mia.new@x.co' }));
  await assertFails(updateDoc(doc(mia, 'users/pat'), { name: 'hacked' }));
});
await t('admins can still change roles, status and classes', async () => {
  await assertSucceeds(updateDoc(doc(admin, 'users/pat'), { status: 'approved', class: 'tuethu' }));
  await assertSucceeds(updateDoc(doc(admin, 'users/pat'), { status: 'pending' }));
});

console.log('\ninvite signup (SetPassword)');
const newbie = as('newbie', 'new.person@x.co');
const signup = (db, token, extra = {}) => setDoc(doc(db, `users/${db === newbie ? 'newbie' : 'other'}`), { name: 'New Person', email: 'New.Person@x.co', role: 'student', class: 'monwed', status: 'approved', passwordSetAt: serverTimestamp(), inviteToken: token, ...extra });
await t('the invited person can create exactly the profile their invite grants', async () => {
  await assertFails(signup(newbie, 'tok-good', { role: 'admin' }));
  await assertFails(signup(newbie, 'tok-good', { class: 'both' }));
  await assertFails(signup(newbie, 'tok-good', { extra: true }));
  await assertFails(signup(newbie, 'tok-missing'));
  await assertSucceeds(signup(newbie, 'tok-good'));
});
await t('someone else cannot use that invite; expired and used invites do nothing', async () => {
  await assertFails(signup(as('other', 'someone@else.co'), 'tok-good'));
  await assertFails(setDoc(doc(as('late', 'late@x.co'), 'users/late'), { name: 'Late', email: 'late@x.co', role: 'student', class: 'monwed', status: 'approved', inviteToken: 'tok-old' }));
  await assertFails(setDoc(doc(as('used', 'used@x.co'), 'users/used'), { name: 'Used', email: 'used@x.co', role: 'student', class: 'monwed', status: 'approved', inviteToken: 'tok-used' }));
});
await t('only the invited email can mark the invite used', async () => {
  await assertFails(updateDoc(doc(stranger, 'invites/tok-good'), { status: 'used' }));
  await assertSucceeds(updateDoc(doc(newbie, 'invites/tok-good'), { status: 'used' }));
  await assertSucceeds(getDoc(doc(anon, 'invites/tok-good')));      // the set-password link still opens before sign-in
});

console.log('\na login is not membership');
await t('signed-out visitors cannot read anyone’s profile', async () => {
  await assertFails(getDoc(doc(anon, 'users/mia')));
});
await t('a stranger or pending account cannot read members, chat, announcements, videos, workouts or live classes', async () => {
  for (const db of [stranger, pat]) {
    await assertFails(getDoc(doc(db, 'users/mia')));
    await assertFails(getDocs(collection(db, 'announcements')));
    await assertFails(getDocs(collection(db, 'videos')));
    await assertFails(getDocs(collection(db, 'messages')));
    await assertFails(getDocs(collection(db, 'workouts')));
    await assertFails(getDocs(collection(db, 'liveSessions')));
    await assertFails(addDoc(collection(db, 'messages'), { senderId: db === pat ? 'pat' : 'stranger', text: 'spam' }));
  }
});
await t('a pending person can read their own profile and still ask to be removed', async () => {
  await assertSucceeds(getDoc(doc(pat, 'users/pat')));
  await assertSucceeds(addDoc(collection(pat, 'accountRemovalRequests'), { uid: 'pat' }));
});
await t('approved members keep their access', async () => {
  await assertSucceeds(getDoc(doc(mia, 'users/admin1')));
  await assertSucceeds(getDocs(collection(mia, 'announcements')));
  await assertSucceeds(getDocs(collection(mia, 'videos')));
  await assertSucceeds(getDocs(collection(mia, 'messages')));
  await assertSucceeds(getDocs(collection(mia, 'liveSessions')));
  await assertSucceeds(addDoc(collection(mia, 'messages'), { senderId: 'mia', text: 'hello' }));
  await assertSucceeds(getDocs(collection(admin, 'videos')));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log('FAILED:', failures.join(' | '));
await env.cleanup();
process.exit(fail ? 1 : 0);
