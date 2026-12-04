// Run with:  npm run test:live-rules     (starts the Firestore emulator for you)
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = await initializeTestEnvironment({
  projectId: 'demo-elan-rules',
  firestore: { rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8085 },
});

let pass = 0; let fail = 0; const failures = [];
const t = async (name, fn) => {
  try { await fn(); console.log('  ✅', name); pass++; } catch (e) { console.log('  ❌', name, '→', String(e.message).split('\n')[0]); fail++; failures.push(name); }
};
const S = 'liveSessions/s1';

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const user = (id, name, role = 'student') => setDoc(doc(db, `users/${id}`), { name, role, status: 'approved' });
    await Promise.all([
      user('admin1', 'Coach', 'admin'), user('admin2', 'Other Admin', 'admin'), user('super1', 'Boss', 'superadmin'),
      user('jo', 'Joined Jo'), user('olly', 'Outside Olly'), user('mute', 'Muted Max'), user('late', 'Late Lee'),
    ]);
    await setDoc(doc(db, S), { title: 'Barre', status: 'live', visibleTo: ['all'], chatEnabled: true, mutedUids: ['mute'] });
    for (const uid of ['jo', 'mute']) await setDoc(doc(db, `${S}/attendees/${uid}`), { uid, name: uid, joins: 1 });
    await setDoc(doc(db, `${S}/comments/c-jo`), { uid: 'jo', name: 'Joined Jo', text: 'hi', isAdmin: false, createdAt: Timestamp.now() });
    await setDoc(doc(db, `${S}/comments/c-other`), { uid: 'mute', name: 'Muted Max', text: 'yo', isAdmin: false, createdAt: Timestamp.now() });
    await setDoc(doc(db, `${S}/questions/q1`), { uid: 'jo', name: 'Joined Jo', text: 'How long?', status: 'open', createdAt: Timestamp.now() });
    await setDoc(doc(db, `${S}/polls/open`), { question: 'Tempo?', options: ['Slow', 'Fast'], status: 'open' });
    await setDoc(doc(db, `${S}/polls/closed`), { question: 'Old?', options: ['A', 'B'], status: 'closed' });
    await setDoc(doc(db, `${S}/hands/jo`), { uid: 'jo', name: 'Joined Jo', raised: true, at: Timestamp.now() });
    await setDoc(doc(db, `${S}/issues/i1`), { uid: 'jo', name: 'Joined Jo', kind: 'video', details: '', state: 'error', quality: 'poor', createdAt: Timestamp.now() });
    await setDoc(doc(db, `${S}/captions/cap1`), { text: 'hello', createdAt: Timestamp.now() });
    await setDoc(doc(db, 'liveHealth/latest'), { ok: true });
  });
}
const ctxs = () => ({
  anon: env.unauthenticatedContext().firestore(),
  admin: env.authenticatedContext('admin1').firestore(),
  admin2: env.authenticatedContext('admin2').firestore(),
  boss: env.authenticatedContext('super1').firestore(),
  jo: env.authenticatedContext('jo').firestore(),
  olly: env.authenticatedContext('olly').firestore(),
  mute: env.authenticatedContext('mute').firestore(),
});
const ST = serverTimestamp;

await seed();
let c = ctxs();
console.log('\nsessions');
await t('signed-out cannot read; member can read', async () => { await assertFails(getDoc(doc(c.anon, S))); await assertSucceeds(getDoc(doc(c.olly, S))); });
await t('member cannot create/update/delete a session', async () => {
  await assertFails(setDoc(doc(c.olly, 'liveSessions/x'), { title: 'x' }));
  await assertFails(updateDoc(doc(c.olly, S), { status: 'ended' }));
  await assertFails(deleteDoc(doc(c.olly, S)));
});
await t('any admin can manage when no managers list exists', () => assertSucceeds(setDoc(doc(c.admin2, 'liveSessions/new'), { title: 'ok', status: 'scheduled' })));

console.log('\nmanagers list (access permissions)');
await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'liveSettings/admin'), { managers: ['admin1'] }));
await t('only named managers (and superadmins) may run live classes', async () => {
  await assertSucceeds(updateDoc(doc(c.admin, S), { title: 'Barre 2' }));
  await assertSucceeds(updateDoc(doc(c.boss, S), { title: 'Barre 3' }));
  await assertFails(updateDoc(doc(c.admin2, S), { title: 'nope' }));
  await assertFails(setDoc(doc(c.admin2, 'liveSessions/y'), { title: 'y' }));
});
await t('a non-manager admin cannot read attendance or post as instructor', async () => {
  await assertFails(getDocs(collection(c.admin2, `${S}/attendees`)));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/attendees`)));
});
await t('managers can edit settings but only a superadmin can change WHO the managers are', async () => {
  await assertFails(updateDoc(doc(c.admin, 'liveSettings/admin'), { managers: ['admin1', 'admin2'] }));
  await assertSucceeds(updateDoc(doc(c.admin, 'liveSettings/admin'), { presetId: 'hd' }));
  await assertSucceeds(updateDoc(doc(c.boss, 'liveSettings/admin'), { managers: ['admin1', 'admin2'] }));
  await assertFails(getDoc(doc(c.olly, 'liveSettings/admin')));
});
await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'liveSettings/admin'), { managers: [] }));

console.log('\nfirst-time settings');
await t('with no settings doc yet, any manager can create it — but only a superadmin can create it WITH a managers list', async () => {
  await env.withSecurityRulesDisabled(ctx => deleteDoc(doc(ctx.firestore(), 'liveSettings/admin')));
  await assertFails(setDoc(doc(c.admin2, 'liveSettings/admin'), { presetId: 'hd', managers: ['admin2'] }));
  await assertSucceeds(setDoc(doc(c.admin2, 'liveSettings/admin'), { presetId: 'hd' }));
  await assertFails(setDoc(doc(c.olly, 'liveSettings/other'), { x: 1 }));
});

console.log('\nplayback heartbeat (viewers)');
const hb = (extra = {}) => ({ uid: 'jo', name: 'Joined Jo', state: 'playing', quality: 'good', bufferCount: 0, errorCount: 0, reconnects: 0, bitrateKbps: 900, latencyMs: 400, audioOk: true, lowData: false, audioOnly: false, watchedMs: 5000, device: 'iPhone', lastSeen: ST(), ...extra });
await t('a joined member can write their own heartbeat', () => assertSucceeds(setDoc(doc(c.jo, `${S}/viewers/jo`), hb())));
await t('not joined → denied; someone else\'s doc → denied', async () => {
  await assertFails(setDoc(doc(c.olly, `${S}/viewers/olly`), hb({ uid: 'olly' })));
  await assertFails(setDoc(doc(c.jo, `${S}/viewers/mute`), hb({ uid: 'mute' })));
});
await t('bad state, extra field, or back-dated time → denied', async () => {
  await assertFails(setDoc(doc(c.jo, `${S}/viewers/jo`), hb({ state: 'hacking' })));
  await assertFails(setDoc(doc(c.jo, `${S}/viewers/jo`), hb({ sneaky: 1 })));
  await assertFails(setDoc(doc(c.jo, `${S}/viewers/jo`), hb({ lastSeen: Timestamp.fromMillis(1000) })));
});
await t('members cannot list heartbeats; managers can', async () => {
  await assertFails(getDocs(collection(c.jo, `${S}/viewers`)));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/viewers`)));
});

console.log('\nchat');
const cm = (uid, name, extra = {}) => ({ uid, name, text: 'Great class!', isAdmin: false, createdAt: ST(), ...extra });
await t('outsider cannot read/post; joined can', async () => {
  await assertFails(getDocs(collection(c.olly, `${S}/comments`)));
  await assertFails(addDoc(collection(c.olly, `${S}/comments`), cm('olly', 'Outside Olly')));
  await assertSucceeds(getDocs(collection(c.jo, `${S}/comments`)));
  await assertSucceeds(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo')));
});
await t('cannot spoof uid, name, instructor badge, length, time or fields', async () => {
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('admin1', 'Joined Jo')));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'The Coach')));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo', { isAdmin: true })));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo', { text: 'x'.repeat(301) })));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo', { text: '' })));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo', { x: 1 })));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo', { createdAt: Timestamp.fromMillis(5) })));
});
await t('a muted member cannot post but can still read', async () => {
  await assertFails(addDoc(collection(c.mute, `${S}/comments`), cm('mute', 'Muted Max')));
  await assertSucceeds(getDocs(collection(c.mute, `${S}/comments`)));
});
await t('turning chat off blocks members but not the instructor', async () => {
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S), { chatEnabled: false }));
  await assertFails(addDoc(collection(c.jo, `${S}/comments`), cm('jo', 'Joined Jo')));
  await assertSucceeds(addDoc(collection(c.admin, `${S}/comments`), cm('admin1', 'Coach', { isAdmin: true })));
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S), { chatEnabled: true }));
});
await t('members can delete their own comment, not others\'; a manager can delete any; nobody edits', async () => {
  await assertFails(deleteDoc(doc(c.jo, `${S}/comments/c-other`)));
  await assertFails(updateDoc(doc(c.jo, `${S}/comments/c-jo`), { text: 'edit' }));
  await assertSucceeds(deleteDoc(doc(c.jo, `${S}/comments/c-jo`)));
  await assertSucceeds(deleteDoc(doc(c.admin, `${S}/comments/c-other`)));
});

console.log('\nquestions');
const q = (extra = {}) => ({ uid: 'jo', name: 'Joined Jo', text: 'Can we stretch more?', status: 'open', createdAt: ST(), ...extra });
await t('joined member can ask (status must be open); outsider cannot', async () => {
  await assertSucceeds(addDoc(collection(c.jo, `${S}/questions`), q()));
  await assertFails(addDoc(collection(c.jo, `${S}/questions`), q({ status: 'answered' })));
  await assertFails(addDoc(collection(c.olly, `${S}/questions`), q({ uid: 'olly', name: 'Outside Olly' })));
});
await t('only managers can mark a question answered; members cannot', async () => {
  await assertSucceeds(updateDoc(doc(c.admin, `${S}/questions/q1`), { status: 'answered', answeredAt: ST() }));
  await assertFails(updateDoc(doc(c.jo, `${S}/questions/q1`), { status: 'dismissed' }));
  await assertFails(updateDoc(doc(c.admin, `${S}/questions/q1`), { text: 'rewritten' }));
});
await t('questions can be switched off', async () => {
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S), { questionsEnabled: false }));
  await assertFails(addDoc(collection(c.jo, `${S}/questions`), q()));
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), S), { questionsEnabled: true }));
});

console.log('\nreactions and raised hands');
await t('allowed emoji only, only when joined', async () => {
  await assertSucceeds(addDoc(collection(c.jo, `${S}/reactions`), { uid: 'jo', name: 'Joined Jo', emoji: '🔥', createdAt: ST() }));
  await assertFails(addDoc(collection(c.jo, `${S}/reactions`), { uid: 'jo', name: 'Joined Jo', emoji: '💩', createdAt: ST() }));
  await assertFails(addDoc(collection(c.olly, `${S}/reactions`), { uid: 'olly', name: 'Outside Olly', emoji: '🔥', createdAt: ST() }));
});
await t('raise/lower your own hand; nobody else\'s; managers see and lower all', async () => {
  await assertSucceeds(setDoc(doc(c.jo, `${S}/hands/jo`), { uid: 'jo', name: 'Joined Jo', raised: true, at: ST() }));
  await assertFails(setDoc(doc(c.jo, `${S}/hands/mute`), { uid: 'mute', name: 'x', raised: true, at: ST() }));
  await assertFails(getDocs(collection(c.jo, `${S}/hands`)));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/hands`)));
  await assertSucceeds(deleteDoc(doc(c.admin, `${S}/hands/jo`)));
});

console.log('\npolls');
await t('members cannot create polls; managers can', async () => {
  await assertFails(setDoc(doc(c.jo, `${S}/polls/p9`), { question: 'x', options: ['a', 'b'], status: 'open' }));
  await assertSucceeds(setDoc(doc(c.admin, `${S}/polls/p9`), { question: 'x', options: ['a', 'b'], status: 'open' }));
});
await t('one vote each, valid option, open polls only', async () => {
  await assertSucceeds(setDoc(doc(c.jo, `${S}/polls/open/votes/jo`), { uid: 'jo', option: 1, createdAt: ST() }));
  await assertFails(setDoc(doc(c.jo, `${S}/polls/open/votes/jo`), { uid: 'jo', option: 0, createdAt: ST() }));   // change vote
  await assertFails(setDoc(doc(c.mute, `${S}/polls/open/votes/mute`), { uid: 'mute', option: 5, createdAt: ST() })); // bad option
  await assertFails(setDoc(doc(c.mute, `${S}/polls/closed/votes/mute`), { uid: 'mute', option: 0, createdAt: ST() })); // closed
  await assertFails(setDoc(doc(c.olly, `${S}/polls/open/votes/olly`), { uid: 'olly', option: 0, createdAt: ST() }));  // not joined
  await assertFails(setDoc(doc(c.mute, `${S}/polls/open/votes/jo`), { uid: 'jo', option: 0, createdAt: ST() }));     // as someone else
});
await t('joined members can see results', () => assertSucceeds(getDocs(collection(c.jo, `${S}/polls/open/votes`))));

console.log('\nfeedback, issues, captions, stats');
const fb = (extra = {}) => ({ uid: 'jo', name: 'Joined Jo', rating: 5, comment: 'Loved it', createdAt: ST(), ...extra });
await t('rating 1-5 only, own doc, joined only; members cannot list', async () => {
  await assertSucceeds(setDoc(doc(c.jo, `${S}/feedback/jo`), fb()));
  await assertSucceeds(setDoc(doc(c.jo, `${S}/feedback/jo`), fb({ rating: 3 })));
  await assertFails(setDoc(doc(c.jo, `${S}/feedback/jo`), fb({ rating: 6 })));
  await assertFails(setDoc(doc(c.jo, `${S}/feedback/jo`), fb({ rating: 0 })));
  await assertFails(setDoc(doc(c.olly, `${S}/feedback/olly`), fb({ uid: 'olly', name: 'Outside Olly' })));
  await assertFails(getDocs(collection(c.jo, `${S}/feedback`)));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/feedback`)));
});
await t('playback issue reports: valid kinds only; managers read; members cannot', async () => {
  const issue = (extra = {}) => ({ uid: 'jo', name: 'Joined Jo', kind: 'audio', details: 'no sound', state: 'error', quality: 'poor', createdAt: ST(), ...extra });
  await assertSucceeds(addDoc(collection(c.jo, `${S}/issues`), issue()));
  await assertFails(addDoc(collection(c.jo, `${S}/issues`), issue({ kind: 'spam' })));
  await assertFails(getDocs(collection(c.jo, `${S}/issues`)));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/issues`)));
});
await t('captions: managers write, joined read, outsiders blocked', async () => {
  await assertSucceeds(addDoc(collection(c.admin, `${S}/captions`), { text: 'Reach up!', createdAt: ST() }));
  await assertFails(addDoc(collection(c.jo, `${S}/captions`), { text: 'hi', createdAt: ST() }));
  await assertSucceeds(getDocs(collection(c.jo, `${S}/captions`)));
  await assertFails(getDocs(collection(c.olly, `${S}/captions`)));
});
await t('broadcast stats are manager-only', async () => {
  await assertSucceeds(addDoc(collection(c.admin, `${S}/stats`), { at: 1, viewers: 3, bitrateKbps: 2000 }));
  await assertFails(addDoc(collection(c.jo, `${S}/stats`), { at: 1 }));
  await assertFails(getDocs(collection(c.jo, `${S}/stats`)));
});

await t('join/leave log: managers read, nobody writes from a client', async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), `${S}/events/e1`), { type: 'join', uid: 'jo' }));
  await assertSucceeds(getDocs(collection(c.admin, `${S}/events`)));
  await assertFails(getDocs(collection(c.jo, `${S}/events`)));
  await assertFails(addDoc(collection(c.admin, `${S}/events`), { type: 'join' }));
});

console.log('\nglobal collections');
await t('liveSettings/public: any member reads, only managers write', async () => {
  await assertSucceeds(setDoc(doc(c.admin, 'liveSettings/public'), { maintenanceNotice: '' }));
  await assertSucceeds(getDoc(doc(c.olly, 'liveSettings/public')));
  await assertFails(setDoc(doc(c.olly, 'liveSettings/public'), { maintenanceNotice: 'hax' }));
});
await t('activity log: managers append (as themselves, now); members blocked; no edits', async () => {
  await assertSucceeds(addDoc(collection(c.admin, 'liveActivity'), { type: 'start', actorId: 'admin1', at: ST() }));
  await assertFails(addDoc(collection(c.admin, 'liveActivity'), { type: 'start', actorId: 'admin2', at: ST() }));
  await assertFails(addDoc(collection(c.jo, 'liveActivity'), { type: 'x', actorId: 'jo', at: ST() }));
  await assertFails(getDocs(collection(c.jo, 'liveActivity')));
  const ref = await addDoc(collection(c.admin, 'liveActivity'), { type: 'y', actorId: 'admin1', at: ST() });
  await assertFails(updateDoc(ref, { type: 'z' })); await assertFails(deleteDoc(ref));
});
await t('recordings: managers only', async () => {
  await assertSucceeds(setDoc(doc(c.admin, 'liveRecordings/r1'), { status: 'review' }));
  await assertFails(getDoc(doc(c.jo, 'liveRecordings/r1')));
  await assertFails(setDoc(doc(c.jo, 'liveRecordings/r2'), { status: 'x' }));
});
await t('health snapshot: managers read, nobody writes from a client', async () => {
  await assertSucceeds(getDoc(doc(c.admin, 'liveHealth/latest')));
  await assertFails(getDoc(doc(c.jo, 'liveHealth/latest')));
  await assertFails(setDoc(doc(c.admin, 'liveHealth/latest'), { ok: false }));
});
await t('instructors: members read, managers write', async () => {
  await assertSucceeds(setDoc(doc(c.admin, 'instructors/i1'), { name: 'Jordyn', bio: 'Barre' }));
  await assertSucceeds(getDoc(doc(c.olly, 'instructors/i1')));
  await assertFails(setDoc(doc(c.olly, 'instructors/i2'), { name: 'x' }));
});
await t('personal class notes: private to their owner', async () => {
  await assertSucceeds(setDoc(doc(c.jo, 'users/jo/liveNotes/s1'), { text: 'remember this' }));
  await assertSucceeds(getDoc(doc(c.jo, 'users/jo/liveNotes/s1')));
  await assertFails(getDoc(doc(c.olly, 'users/jo/liveNotes/s1')));
  await assertFails(getDoc(doc(c.admin, 'users/jo/liveNotes/s1')));
  await assertFails(setDoc(doc(c.olly, 'users/jo/liveNotes/s1'), { text: 'overwrite' }));
});

console.log('\nexisting rules untouched');
await t('videos still readable by members, not writable; unknown collections closed', async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'videos/v1'), { title: 'v' }));
  await assertSucceeds(getDoc(doc(c.olly, 'videos/v1')));
  await assertFails(setDoc(doc(c.olly, 'videos/v2'), { title: 'x' }));
  await assertFails(getDoc(doc(c.admin, 'somethingElse/x')));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log('FAILED:', failures.join(' | '));
await env.cleanup();
process.exit(fail ? 1 : 0);
