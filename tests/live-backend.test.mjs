// Run with:  npm run test:live-backend   (starts the Firestore emulator; LiveKit and Backblaze are faked)
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
Object.assign(process.env, {
  LIVEKIT_URL: 'wss://test.livekit.cloud', LIVEKIT_API_KEY: 'APItestkey', LIVEKIT_API_SECRET: 'test-secret-test-secret-test-secret-12345',
  B2_KEY_ID: 'MAINKEY_SHOULD_NEVER_REACH_LIVEKIT', B2_APPLICATION_KEY: 'MAIN_SECRET', B2_BUCKET_NAME: 'elan-data', B2_S3_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
  LIVE_RECORDING_B2_KEY_ID: 'RECKEY', LIVE_RECORDING_B2_APP_KEY: 'REC_SECRET',
});

if (!getApps().length) initializeApp({ projectId: 'demo-elan-backend' });
const db = getFirestore();

const people = {
  ann: { id: 'ann', name: 'Ann', status: 'approved', role: 'student', class: 'monwed' },
  bob: { id: 'bob', name: 'Bob', status: 'approved', role: 'student', class: 'tuethu' },
  pending: { id: 'pending', name: 'Pat', status: 'pending', role: 'student' },
  coach: { id: 'coach', name: 'Coach', status: 'approved', role: 'admin' },
  other: { id: 'other', name: 'Other Admin', status: 'approved', role: 'admin' },
  boss: { id: 'boss', name: 'Boss', status: 'approved', role: 'superadmin' },
  olive: { id: 'olive', name: 'Olive Online', status: 'approved', role: 'student', class: 'online' },
  fay: { id: 'fay', name: 'Fay Free', status: 'approved', role: 'student', class: 'online', membership: 'free' },
};
// The database the server code is given: the Admin SDK, or the Worker's stand-in (see worker-backend-loader.mjs).
const serverDb = process.env.WORKER_BACKEND ? (await import(`${ROOT}/workers/notifications/src/compat/firestore.js`)).getFirestore() : db;
const real = await import(`${ROOT}/server/lib/server.js`);
mock.module(`${ROOT}/server/lib/server.js`, { namedExports: { ...real, getDb: () => serverDb, getCallerUser: async (_d, ev) => people[ev.headers.get('x-test-user')] || null } });
const core = await import(`${ROOT}/server/lib/liveCore.js`);
const { default: handler } = await import(`${ROOT}/server/functions/live.js`);
const { runSchedulerTick } = await import(`${ROOT}/server/lib/liveScheduler.js`);

// ── fakes ─────────────────────────────────────────────────────────────────
const fake = { participants: [], deleted: 0, removed: [], egressStarted: [], egressStopped: [], egressInfo: {}, s3Sent: [] };
const host = (tracks = 2, identity = 'host-coach') => ({ identity, name: 'Coach', tracks: Array.from({ length: tracks }, () => ({})), joinedAt: 1 });
const viewer = (id, joinedAt = 100) => ({ identity: id, name: id.toUpperCase(), tracks: [], joinedAt });
core.__setClientsForTests({
  room: {
    listParticipants: async () => fake.participants,
    listRooms: async () => [{ name: 'elan-live', numParticipants: fake.participants.length, numPublishers: fake.participants.filter(p => p.tracks.length).length }],
    deleteRoom: async () => { fake.deleted++; },
    removeParticipant: async (room, id) => { fake.removed.push([room, id]); },
  },
  egress: {
    startRoomCompositeEgress: async (room, out, opts) => { fake.egressStarted.push({ room, out, opts }); return { egressId: `EG_${fake.egressStarted.length}`, status: 0 }; },
    stopEgress: async (id) => { fake.egressStopped.push(id); },
    listEgress: async ({ egressId, active } = {}) => (active ? [] : [fake.egressInfo[egressId]].filter(Boolean)),
  },
  s3Send: async (cmd) => { fake.s3Sent.push(cmd.constructor.name + ':' + (cmd.input?.Key || '')); return {}; },
});

const call = async (user, body) => {
  const res = await handler(new Request('http://t/live', { method: 'POST', headers: user ? { 'x-test-user': user } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const put = (id, data) => db.collection('liveSessions').doc(id).set(data);
const get = async (path) => (await db.doc(path).get());
const inMs = (n) => Timestamp.fromMillis(Date.now() + n);

async function wipe() {
  for (const col of ['liveSessions', 'liveRecordings', 'liveActivity', 'liveSettings', 'liveHealth', 'videos', 'billing', 'billingSettings']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) { await db.recursiveDelete(d.ref); }
  }
  Object.assign(fake, { participants: [], deleted: 0, removed: [], egressStarted: [], egressStopped: [], egressInfo: {}, s3Sent: [] });
}
beforeEach(wipe);

// ── members ─────────────────────────────────────────────────────────────────
test('401 without a login, 403 for an unapproved account', async () => {
  assert.equal((await call(null, { action: 'join', sessionId: 'x' })).status, 401);
  assert.equal((await call('pending', { action: 'join', sessionId: 'x' })).status, 403);
});

test('COUNTDOWN is enforced by the server: early joins are refused and leave no record', async () => {
  await put('soon', { title: 'Soon', status: 'scheduled', visibleTo: ['all'], scheduledFor: inMs(3_600_000) });
  const r = await call('ann', { action: 'join', sessionId: 'soon', fresh: true });
  assert.equal(r.body.tooEarly, true); assert.equal(r.body.token, undefined);
  assert.equal((await get('liveSessions/soon/attendees/ann')).exists, false);
});

test('join after the countdown: waiting room, attendance + join event recorded, visits counted correctly', async () => {
  await put('now', { title: 'Now', status: 'scheduled', visibleTo: ['all'], scheduledFor: inMs(-60_000) });
  const r = await call('ann', { action: 'join', sessionId: 'now', fresh: true });
  assert.equal(r.body.allowed, true); assert.equal(r.body.live, false); assert.equal(r.body.token, undefined);
  let a = (await get('liveSessions/now/attendees/ann')).data();
  assert.equal(a.name, 'Ann'); assert.equal(a.joins, 1); assert.equal(a.watchMs, 0);
  await call('ann', { action: 'join', sessionId: 'now', fresh: false });          // polling: no new visit
  assert.equal((await get('liveSessions/now/attendees/ann')).data().joins, 1);
  await call('ann', { action: 'join', sessionId: 'now', fresh: true });           // pressed again: new visit
  assert.equal((await get('liveSessions/now/attendees/ann')).data().joins, 2);
  const events = await db.collection('liveSessions/now/events').get();
  assert.equal(events.size, 2); assert.ok(events.docs.every(d => d.data().type === 'join'));
});

test('AUDIENCE is enforced and leaves no record', async () => {
  await put('mw', { title: 'MonWed', status: 'live', visibleTo: ['class:monwed'], startedAt: Timestamp.now() });
  const no = await call('bob', { action: 'join', sessionId: 'mw', fresh: true });
  assert.equal(no.body.allowed, false); assert.equal(no.body.token, undefined);
  assert.equal((await get('liveSessions/mw/attendees/bob')).exists, false);
  assert.equal((await call('ann', { action: 'join', sessionId: 'mw', fresh: true })).body.allowed, true);
});

test('a live class with the instructor on air returns a WATCH-ONLY token and the camera list', async () => {
  await put('on', { title: 'On', status: 'live', visibleTo: ['all'], startedAt: Timestamp.now() });
  fake.participants = [host(2), host(1, 'host-coach-cam2'), viewer('bob'), { identity: 'EG_rec1', name: 'recorder', tracks: [], joinedAt: 1 }];
  const r = await call('ann', { action: 'join', sessionId: 'on', fresh: true });
  assert.equal(r.body.live, true); assert.equal(r.body.url, 'wss://test.livekit.cloud');
  const g = decode(r.body.token).video;
  assert.equal(g.canSubscribe, true); assert.equal(g.canPublish, false); assert.equal(g.canPublishData, false); assert.equal(g.room, 'elan-live');
  assert.equal(decode(r.body.token).sub, 'ann');
  assert.deepEqual(r.body.cameras.sort(), ['host-coach', 'host-coach-cam2']);
});

test('ONLINE members pay one session per class, only once the video is actually theirs', async () => {
  await put('on', { title: 'On', status: 'live', visibleTo: ['all'], startedAt: Timestamp.now() });
  fake.participants = [];                                                              // instructor not on air: waiting room costs nothing
  await db.doc('billing/olive').set({ packCredits: 1 });
  assert.equal((await call('olive', { action: 'join', sessionId: 'on', fresh: true })).body.live, false);
  assert.equal((await get('billing/olive')).data().packCredits, 1);
  fake.participants = [host(2)];
  let r = await call('olive', { action: 'join', sessionId: 'on', fresh: true });
  assert.ok(r.body.token); assert.equal((await get('billing/olive')).data().packCredits, 0);
  r = await call('olive', { action: 'join', sessionId: 'on', fresh: true });            // rejoin the same class: free
  assert.ok(r.body.token);
  await put('next', { title: 'Next', status: 'live', visibleTo: ['all'], startedAt: Timestamp.now() });
  r = await call('olive', { action: 'join', sessionId: 'next', fresh: true });           // out of sessions
  assert.equal(r.body.needsCredits, true); assert.equal(r.body.token, undefined);
  assert.ok((await call('ann', { action: 'join', sessionId: 'next', fresh: true })).body.token); // studio members are never charged
  assert.ok((await call('fay', { action: 'join', sessionId: 'next', fresh: true })).body.token); // nor are free members (no credits at all)
  await db.doc('billingSettings/public').set({ chargeLiveClasses: false });
  assert.ok((await call('olive', { action: 'join', sessionId: 'next', fresh: true })).body.token); // admin turned charging off
});

test('instructor not on air yet → no token; ended, cancelled and unknown classes', async () => {
  await put('on', { title: 'On', status: 'live', visibleTo: ['all'] });
  fake.participants = [viewer('bob')];
  const r = await call('ann', { action: 'join', sessionId: 'on', fresh: true });
  assert.equal(r.body.allowed, true); assert.equal(r.body.live, false); assert.equal(r.body.token, undefined);
  await put('done', { title: 'Done', status: 'ended', visibleTo: ['all'] });
  await put('cx', { title: 'Cx', status: 'cancelled', visibleTo: ['all'], cancelReason: 'Instructor is ill' });
  assert.equal((await call('ann', { action: 'join', sessionId: 'done' })).body.ended, true);
  assert.equal((await call('ann', { action: 'join', sessionId: 'nope' })).body.ended, true);
  const cx = await call('ann', { action: 'join', sessionId: 'cx' });
  assert.equal(cx.body.cancelled, true); assert.equal(cx.body.reason, 'Instructor is ill');
  assert.equal((await get('liveSessions/cx/attendees/ann')).exists, false);
});

test('leave: counts the visit time once, logs a leave event, ignores repeats and strangers', async () => {
  await put('now', { title: 'Now', status: 'live', visibleTo: ['all'] });
  await call('ann', { action: 'join', sessionId: 'now', fresh: true });
  await db.doc('liveSessions/now/attendees/ann').update({ lastJoinedAt: Timestamp.fromMillis(Date.now() - 600_000) }); // pretend 10 min ago
  await call('ann', { action: 'leave', sessionId: 'now' });
  let a = (await get('liveSessions/now/attendees/ann')).data();
  assert.ok(a.lastLeftAt); assert.ok(a.watchMs >= 599_000 && a.watchMs < 700_000);
  const first = a.watchMs;
  await call('ann', { action: 'leave', sessionId: 'now' });                       // double leave
  assert.equal((await get('liveSessions/now/attendees/ann')).data().watchMs, first);
  assert.equal((await call('bob', { action: 'leave', sessionId: 'now' })).status, 200);
  assert.equal((await get('liveSessions/now/attendees/bob')).exists, false);
  const leaves = (await db.collection('liveSessions/now/events').get()).docs.filter(d => d.data().type === 'leave');
  assert.equal(leaves.length, 1);
});

// ── managers ────────────────────────────────────────────────────────────────
test('only managers may broadcast; members and (when restricted) other admins are refused', async () => {
  assert.equal((await call('ann', { action: 'broadcast-token' })).status, 403);
  assert.equal((await call('other', { action: 'broadcast-token' })).status, 200);       // no managers list → any admin
  await db.doc('liveSettings/admin').set({ managers: ['coach'] });
  assert.equal((await call('other', { action: 'broadcast-token' })).status, 403);
  assert.equal((await call('coach', { action: 'broadcast-token' })).status, 200);
  assert.equal((await call('boss', { action: 'broadcast-token' })).status, 200);        // superadmin always
});

test('broadcast-token: publish-only; camera 2 gets its own identity', async () => {
  const one = await call('coach', { action: 'broadcast-token' });
  const g = decode(one.body.token);
  assert.equal(g.sub, 'host-coach'); assert.equal(g.video.canPublish, true); assert.equal(g.video.canSubscribe, false);
  assert.equal(one.body.recordingConfigured, true);
  const two = await call('coach', { action: 'broadcast-token', camera: 2 });
  assert.equal(decode(two.body.token).sub, 'host-coach-cam2');
  assert.equal((await call('coach', { action: 'broadcast-token', camera: 99 })).body.camera, 3); // clamped
});

test('admin-status: viewers exclude hosts and the recording bot; list is sorted and cameras are reported', async () => {
  fake.participants = [viewer('zed', 300), host(2), viewer('amy', 100), { identity: 'EG_x', tracks: [], joinedAt: 1 }, host(1, 'host-coach-cam2')];
  const r = await call('coach', { action: 'admin-status' });
  assert.equal(r.body.live, true); assert.equal(r.body.viewers, 2); assert.equal(r.body.recording, true);
  assert.deepEqual(r.body.participants.map(p => p.id), ['amy', 'zed']);
  assert.equal(r.body.cameras.length, 2);
  assert.equal((await call('ann', { action: 'admin-status' })).status, 403);
});

test('end-session: ends once, computes analytics from what was recorded, disconnects everyone', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'], startedAt: Timestamp.fromMillis(Date.now() - 3_600_000), counters: { reconnects: 2, audioFailures: 1 } });
  const ref = db.doc('liveSessions/c1');
  for (const [i, v] of [3, 9, 6].entries()) await ref.collection('stats').add({ at: Date.now() - 600_000 + i * 10_000, viewers: v, bitrateKbps: 2000 + i * 100, droppedFrames: i * 10 });
  await ref.collection('attendees').doc('ann').set({ uid: 'ann', name: 'Ann', watchMs: 1_200_000 });
  await ref.collection('attendees').doc('bob').set({ uid: 'bob', name: 'Bob', watchMs: 600_000 });
  await ref.collection('viewers').doc('ann').set({ uid: 'ann', watchedMs: 1_500_000, errorCount: 1, bufferCount: 2 });
  const r = await call('coach', { action: 'end-session', sessionId: 'c1' });
  assert.equal(r.body.ended, true);
  const s = r.body.summary;
  assert.equal(s.peakViewers, 9); assert.equal(s.totalViewers, 2); assert.equal(s.avgWatchSec, 1050); // (1500+600)/2
  assert.equal(s.reconnects, 2); assert.equal(s.audioFailures, 1); assert.equal(s.playbackFailures, 1); assert.equal(s.droppedFrames, 20);
  const stored = (await ref.get()).data();
  assert.equal(stored.status, 'ended'); assert.equal(stored.endReason, 'manual'); assert.deepEqual(stored.summary, s);
  assert.equal(fake.deleted, 1);
  assert.equal((await call('coach', { action: 'end-session', sessionId: 'c1' })).body.ended, false);  // second call is a no-op
  assert.equal(fake.deleted, 1);
  assert.equal((await call('ann', { action: 'end-session', sessionId: 'c1' })).status, 403);
  const log = (await db.collection('liveActivity').get()).docs.map(d => d.data());
  assert.ok(log.some(l => l.type === 'session-ended' && l.actorId === 'coach'));
});

test('cancel-session: scheduled only, records the reason, and members then see it as cancelled', async () => {
  await put('s', { title: 'Friday', status: 'scheduled', visibleTo: ['all'], scheduledFor: inMs(3_600_000) });
  await put('l', { title: 'Live', status: 'live', visibleTo: ['all'] });
  assert.equal((await call('coach', { action: 'cancel-session', sessionId: 'l' })).status, 400);
  assert.equal((await call('ann', { action: 'cancel-session', sessionId: 's' })).status, 403);
  assert.equal((await call('coach', { action: 'cancel-session', sessionId: 's', reason: 'Instructor ill' })).status, 200);
  const d = (await get('liveSessions/s')).data();
  assert.equal(d.status, 'cancelled'); assert.equal(d.cancelReason, 'Instructor ill');
  assert.equal((await call('ann', { action: 'join', sessionId: 's' })).body.cancelled, true);
});

test('kick-viewer removes them from the room and is logged', async () => {
  const r = await call('coach', { action: 'kick-viewer', uid: 'bob', name: 'Bob' });
  assert.equal(r.status, 200); assert.deepEqual(fake.removed, [['elan-live', 'bob']]);
  assert.equal((await call('ann', { action: 'kick-viewer', uid: 'bob' })).status, 403);
});

// ── recordings ──────────────────────────────────────────────────────────────
test('recording-start: must be live; uses the RESTRICTED Backblaze key (never the main one); not started twice', async () => {
  await put('sch', { title: 'Later', status: 'scheduled', visibleTo: ['all'] });
  assert.equal((await call('coach', { action: 'recording-start', sessionId: 'sch' })).status, 400);
  await put('c1', { title: 'Barre', instructor: 'Jordyn', status: 'live', visibleTo: ['class:monwed'] });
  const r = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  assert.equal(r.body.ok, true);
  assert.equal(fake.egressStarted.length, 1);
  const out = fake.egressStarted[0].out.file;
  assert.equal(out.output.case, 's3');
  assert.equal(out.output.value.accessKey, 'RECKEY'); assert.equal(out.output.value.secret, 'REC_SECRET');
  assert.ok(!JSON.stringify(fake.egressStarted).includes('MAINKEY_SHOULD_NEVER_REACH_LIVEKIT'));
  assert.equal(out.output.value.bucket, 'elan-data'); assert.equal(out.output.value.forcePathStyle, true);
  assert.match(out.filepath, new RegExp(`^recordings/c1/${r.body.recordingId}\\.mp4$`));
  const rec = (await get(`liveRecordings/${r.body.recordingId}`)).data();
  assert.equal(rec.status, 'recording'); assert.equal(rec.sessionId, 'c1'); assert.deepEqual(rec.visibleTo, ['class:monwed']);
  const again = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  assert.equal(again.body.alreadyRunning, true); assert.equal(fake.egressStarted.length, 1);
});

test('recording-start without the restricted key explains what to set up (and starts nothing)', async () => {
  const saved = process.env.LIVE_RECORDING_B2_APP_KEY; delete process.env.LIVE_RECORDING_B2_APP_KEY;
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'] });
  const r = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  process.env.LIVE_RECORDING_B2_APP_KEY = saved;
  assert.equal(r.body.ok, false); assert.equal(r.body.code, 'recording-not-configured'); assert.match(r.body.error, /LIVE_RECORDING_B2/);
  assert.equal(fake.egressStarted.length, 0);
});

test('recording lifecycle: stop → processing → (scheduler) review with size and length → preview/download links', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'] });
  const { body: { recordingId } } = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  assert.equal((await call('coach', { action: 'recording-url', recordingId })).status, 400);       // not ready yet
  await call('coach', { action: 'recording-stop', recordingId });
  assert.deepEqual(fake.egressStopped, ['EG_1']);
  assert.equal((await get(`liveRecordings/${recordingId}`)).data().status, 'processing');

  fake.egressInfo.EG_1 = { egressId: 'EG_1', status: 3 /* EGRESS_COMPLETE */, fileResults: [{ size: 734_003_200n, duration: 3_600_000_000_000n }] };
  await runSchedulerTick(serverDb);
  const rec = (await get(`liveRecordings/${recordingId}`)).data();
  assert.equal(rec.status, 'review'); assert.equal(rec.sizeBytes, 734_003_200); assert.equal(rec.durationSec, 3600);

  const view = await call('coach', { action: 'recording-url', recordingId });
  assert.match(view.body.url, /recordings\/c1\//); assert.doesNotMatch(view.body.url, /attachment/);
  const dl = await call('coach', { action: 'recording-url', recordingId, download: true });
  assert.match(dl.body.url, /attachment/);
  assert.equal((await call('ann', { action: 'recording-url', recordingId })).status, 403);
});

test('a failed recording is marked failed and logged as an error', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'] });
  const { body: { recordingId } } = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  fake.egressInfo.EG_1 = { egressId: 'EG_1', status: 4 /* EGRESS_FAILED */, error: 'upload failed' };
  await runSchedulerTick(serverDb);
  const rec = (await get(`liveRecordings/${recordingId}`)).data();
  assert.equal(rec.status, 'failed'); assert.equal(rec.error, 'upload failed');
  assert.ok((await db.collection('liveActivity').get()).docs.some(d => d.data().level === 'error' && d.data().type === 'recording-failed'));
});

test('publish → appears in the video library with the class audience; deleting unpublishes and removes the file', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['class:tuethu'] });
  const { body: { recordingId } } = await call('coach', { action: 'recording-start', sessionId: 'c1' });
  assert.equal((await call('coach', { action: 'recording-publish', recordingId })).status, 400);   // still recording
  await db.doc(`liveRecordings/${recordingId}`).update({ status: 'review', sizeBytes: 500, mediaKey: 'recordings/c1/x.mp4' });
  const pub = await call('coach', { action: 'recording-publish', recordingId, title: 'Barre — Saturday' });
  assert.equal(pub.body.ok, true);
  const v = (await get(`videos/${pub.body.videoId}`)).data();
  assert.equal(v.title, 'Barre — Saturday'); assert.equal(v.storage, 'b2'); assert.equal(v.mediaKey, 'recordings/c1/x.mp4');
  assert.deepEqual(v.visibleTo, ['class:tuethu']); assert.equal(v.mediaType, 'video'); assert.equal(v.source, 'live');
  assert.equal((await get(`liveRecordings/${recordingId}`)).data().status, 'published');
  assert.equal((await call('coach', { action: 'recording-publish', recordingId })).status, 400);   // already published

  const del = await call('coach', { action: 'recording-delete', recordingId });
  assert.equal(del.body.ok, true);
  assert.ok(fake.s3Sent.includes('DeleteObjectCommand:recordings/c1/x.mp4'));
  assert.equal((await get(`videos/${pub.body.videoId}`)).exists, false);
  assert.equal((await get(`liveRecordings/${recordingId}`)).exists, false);
  assert.equal((await call('ann', { action: 'recording-delete', recordingId })).status, 403);
});

test('merge: 2–10 ready recordings, in the chosen order → one recording with parts; publish keeps the parts; parts are protected', async () => {
  const mk = (id, name, dur) => db.doc(`liveRecordings/${id}`).set({ name, status: 'review', mediaKey: `recordings/c1/${id}.mp4`, durationSec: dur, sizeBytes: 100, sessionId: 'c1', visibleTo: ['class:monwed'] });
  await mk('a', 'Warm-up', 300); await mk('b', 'Main set', 1200); await mk('c', 'Cool-down', 240);
  await db.doc('liveRecordings/busy').set({ name: 'Still going', status: 'recording' });
  assert.equal((await call('coach', { action: 'recording-merge', recordingIds: ['a'] })).status, 400);            // need two
  assert.equal((await call('coach', { action: 'recording-merge', recordingIds: ['a', 'a'] })).status, 400);       // no repeats
  assert.equal((await call('coach', { action: 'recording-merge', recordingIds: ['a', 'busy'] })).status, 400);    // not ready
  assert.equal((await call('coach', { action: 'recording-merge', recordingIds: ['a', 'nope'] })).status, 404);
  assert.equal((await call('ann', { action: 'recording-merge', recordingIds: ['a', 'b'] })).status, 403);

  // Row order is the order given: cool-down first here.
  const m = await call('coach', { action: 'recording-merge', recordingIds: ['c', 'a', 'b'], name: 'Full class' });
  assert.equal(m.body.ok, true);
  const rec = (await get(`liveRecordings/${m.body.recordingId}`)).data();
  assert.equal(rec.merged, true); assert.equal(rec.status, 'review'); assert.equal(rec.name, 'Full class');
  assert.deepEqual(rec.parts.map(p => p.recordingId), ['c', 'a', 'b']); assert.equal(rec.durationSec, 1740); assert.equal(rec.sizeBytes, 300);
  assert.deepEqual(rec.visibleTo, ['class:monwed']);

  // One signed link per part, in order.
  const urls = await call('coach', { action: 'recording-url', recordingId: m.body.recordingId });
  assert.equal(urls.body.urls.length, 3); assert.match(urls.body.urls[0], /c\.mp4/); assert.match(urls.body.urls[2], /b\.mp4/);

  // Merging a merged recording flattens it.
  const again = await call('coach', { action: 'recording-merge', recordingIds: [m.body.recordingId, 'a'] });
  assert.equal((await get(`liveRecordings/${again.body.recordingId}`)).data().parts.length, 4);

  // A part can't be deleted while a merged recording uses it; the merged one deletes without touching files.
  assert.equal((await call('coach', { action: 'recording-delete', recordingId: 'a' })).status, 400);
  const before = fake.s3Sent.length;
  assert.equal((await call('coach', { action: 'recording-delete', recordingId: again.body.recordingId })).body.ok, true);
  assert.equal(fake.s3Sent.length, before);

  // Publishing (as Admin → Videos does) carries the parts and the form fields into the library.
  const pub = await call('coach', { action: 'recording-publish', recordingId: m.body.recordingId, title: 'Full class', date: '2026-11-30', visibleTo: ['all'], tags: ['barre'], instructor: 'Élan', thumbnailKey: 'evil/key.png' });
  const v = (await get(`videos/${pub.body.videoId}`)).data();
  assert.deepEqual(v.parts.map(p => p.mediaKey), ['recordings/c1/c.mp4', 'recordings/c1/a.mp4', 'recordings/c1/b.mp4']);
  assert.equal(v.mediaKey, 'recordings/c1/c.mp4'); assert.equal(v.durationSec, 1740); assert.equal(v.date, '2026-11-30');
  assert.deepEqual(v.visibleTo, ['all']); assert.deepEqual(v.tags, ['barre']); assert.equal(v.thumbnailKey, null);   // only thumbnails/ keys
  assert.equal(v.recordingId, m.body.recordingId);
});

test('admin-infra and admin-doctor report the stack honestly', async () => {
  await db.collection('liveRecordings').add({ status: 'review', sizeBytes: 1000 });
  const infra = await call('coach', { action: 'admin-infra' });
  assert.equal(infra.body.livekit.configured, true); assert.equal(infra.body.livekit.reachable, true);
  assert.equal(infra.body.livekit.host, 'test.livekit.cloud');
  assert.equal(infra.body.egress.reachable, true); assert.equal(infra.body.recordingBytes, 1000); assert.equal(infra.body.storage.recordingKeyConfigured, true);
  const doc = await call('coach', { action: 'admin-doctor' });
  const byId = Object.fromEntries(doc.body.checks.map(c => [c.id, c]));
  assert.equal(byId.env.ok, true); assert.equal(byId.token.ok, true); assert.equal(byId.livekit.ok, true); assert.equal(byId.firestore.ok, true);
  assert.equal(byId.scheduler.ok, false); assert.match(byId.scheduler.fix, /Cloudflare/);   // never ran in this test
  await runSchedulerTick(serverDb);
  const again = await call('coach', { action: 'admin-doctor' });
  assert.equal(again.body.checks.find(c => c.id === 'scheduler').ok, true);
  assert.equal((await call('ann', { action: 'admin-infra' })).status, 403);
});

test('ping (Stream Doctor): managers only, echoes the payload size', async () => {
  const r = await call('coach', { action: 'ping', payload: 'x'.repeat(5000) });
  assert.equal(r.body.bytes, 5000); assert.ok(r.body.serverTime > 0);
  assert.equal((await call('ann', { action: 'ping' })).status, 403);
});

// ── the scheduler ───────────────────────────────────────────────────────────
test('scheduler: auto-ends a class at its end time and writes a health snapshot', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'], endsAt: inMs(-5000), startedAt: Timestamp.fromMillis(Date.now() - 3_600_000) });
  const r = await runSchedulerTick(serverDb);
  assert.ok(r.actions.includes('ended:c1'));
  const d = (await get('liveSessions/c1')).data();
  assert.equal(d.status, 'ended'); assert.equal(d.endReason, 'scheduled-end'); assert.ok(d.summary);
  const h = (await get('liveHealth/latest')).data();
  assert.equal(h.livekit.reachable, true); assert.equal(h.egress.reachable, true); assert.ok(h.at);
});

test('scheduler: flags "ending soon" once', async () => {
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'], endsAt: inMs(3 * 60_000) });
  fake.participants = [host()];
  assert.ok((await runSchedulerTick(serverDb)).actions.includes('ending-soon:c1'));
  assert.equal((await get('liveSessions/c1')).data().endingSoon, true);
  assert.ok(!(await runSchedulerTick(serverDb)).actions.includes('ending-soon:c1'));
});

test('scheduler: host drops → alert after the grace period (once) → class ends after 30 min; host returning clears it', async () => {
  const t0 = Date.now();
  await put('c1', { title: 'Barre', status: 'live', visibleTo: ['all'] });
  fake.participants = [viewer('ann')];                                      // no host
  assert.ok((await runSchedulerTick(serverDb, t0)).actions.includes('host-offline-start:c1'));
  assert.ok(!(await runSchedulerTick(serverDb, t0 + 30_000)).actions.some(a => a.startsWith('host-offline-alert')));
  assert.ok((await runSchedulerTick(serverDb, t0 + 120_000)).actions.includes('host-offline-alert:c1'));
  assert.ok(!(await runSchedulerTick(serverDb, t0 + 180_000)).actions.some(a => a.startsWith('host-offline-alert')));   // only once
  assert.ok((await db.collection('liveActivity').get()).docs.some(d => d.data().type === 'host-offline' && d.data().level === 'error'));

  fake.participants = [host()];                                              // host comes back
  assert.ok((await runSchedulerTick(serverDb, t0 + 240_000)).actions.includes('host-back:c1'));
  assert.equal((await get('liveSessions/c1')).data().hostOfflineSince, null);

  fake.participants = [];                                                    // gone again, for good
  await runSchedulerTick(serverDb, t0 + 300_000);
  const r = await runSchedulerTick(serverDb, t0 + 300_000 + 31 * 60_000);
  assert.ok(r.actions.includes('ended-stale:c1'));
  assert.equal((await get('liveSessions/c1')).data().endReason, 'host-offline-timeout');
});

test('scheduler: marks never-started scheduled classes as missed after 6 hours', async () => {
  await put('old', { title: 'Old', status: 'scheduled', visibleTo: ['all'], scheduledFor: Timestamp.fromMillis(Date.now() - 7 * 3_600_000) });
  await put('new', { title: 'New', status: 'scheduled', visibleTo: ['all'], scheduledFor: Timestamp.fromMillis(Date.now() - 1_000_000) });
  await runSchedulerTick(serverDb);
  assert.equal((await get('liveSessions/old')).data().missed, true);
  assert.equal((await get('liveSessions/new')).data().status, 'scheduled');
});

test('scheduler: automatic recording starts once when video is flowing, and only in auto mode', async () => {
  await put('auto', { title: 'Auto', status: 'live', visibleTo: ['all'], recordingMode: 'auto' });
  await put('manual', { title: 'Manual', status: 'live', visibleTo: ['all'], recordingMode: 'manual' });
  fake.participants = [host()];
  await runSchedulerTick(serverDb); await runSchedulerTick(serverDb);
  assert.equal(fake.egressStarted.length, 1);
  const recs = (await db.collection('liveRecordings').get()).docs.map(d => d.data());
  assert.equal(recs.length, 1); assert.equal(recs[0].sessionId, 'auto'); assert.equal(recs[0].auto, true);
});
