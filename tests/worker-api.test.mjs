// The parts that only exist on Cloudflare: B2 link signing, the /api routes and the daily limit.
// Run with:  npm run test:worker-api   (starts the Firestore emulator; uses the stand-ins)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, createHmac } from 'node:crypto';

class NodeSha256 {
  constructor(key) { this.hash = key ? createHmac('sha256', Buffer.from(key)) : createHash('sha256'); }
  update(data) { this.hash.update(Buffer.from(data)); }
  async digest() { return new Uint8Array(this.hash.digest()); }
}

const PROJECT = process.env.GCLOUD_PROJECT;
Object.assign(process.env, {
  FIREBASE_SERVICE_ACCOUNT: '{}',
  B2_KEY_ID: 'key-id', B2_APPLICATION_KEY: 'secret/key+x', B2_BUCKET_NAME: 'bucket', B2_S3_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
});

const worker = await import('../workers/notifications/src/worker.js');
const usage = await import('../workers/notifications/src/usage.js');
const { getFirestore } = await import('../workers/notifications/src/compat/firestore.js');
const s3 = await import('../workers/notifications/src/compat/s3.js');
const db = getFirestore();

const env = {
  FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  ALLOWED_ORIGINS: 'https://app.example', USAGE_SAMPLE: '1', DAILY_WARN_AT: '5', DAILY_PAUSE_AT: '10',
};
const request = async (path, { method = 'GET', body, origin = 'https://app.example' } = {}) => {
  const waiting = [];
  const res = await worker.handleRequest(new Request(`https://api.example${path}`, { method, headers: origin ? { origin } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil: (p) => waiting.push(p) });
  await Promise.all(waiting);
  return { status: res.status, headers: res.headers, body: res.status === 204 ? null : await res.json() };
};
const clearUsage = async () => { await db.recursiveDelete(db.doc(`usage/${usage.today()}`)); usage.resetUsageCache(); };
beforeEach(clearUsage);

// The AWS SDK's own presigner (the one Netlify used) is the reference.
test('B2 links are signed exactly as the AWS SDK signs them', async () => {
  const require = createRequire(import.meta.url);   // require() isn't redirected to the stand-ins
  const aws = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  const config = { region: 'us-west-004', endpoint: 'https://s3.us-west-004.backblazeb2.com', forcePathStyle: true, credentials: { accessKeyId: 'key-id', secretAccessKey: 'secret/key+x' }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' };
  const real = new aws.S3Client(config);
  const mine = new s3.S3Client(config);
  const date = new Date('2026-12-16T12:00:00Z');
  const { SignatureV4 } = require('@smithy/signature-v4');
  const signer = new SignatureV4({ credentials: config.credentials, region: config.region, service: 's3', sha256: NodeSha256, uriEscapePath: false, applyChecksum: false });
  const cases = [
    ['GetObjectCommand', { Bucket: 'bucket', Key: 'media/abc/My Class (1)!.mp4' }],
    ['GetObjectCommand', { Bucket: 'bucket', Key: "chat/class-chat/u/x/it's.pdf", ResponseContentDisposition: 'attachment; filename="it\'s.pdf"', ResponseContentType: 'application/pdf' }],
    ['PutObjectCommand', { Bucket: 'bucket', Key: 'thumbnails/abc/pic.png', ContentType: 'image/png' }],
  ];
  for (const [name, input] of cases) {
    const theirs = new URL(await getSignedUrl(real, new aws[name](input), { expiresIn: 3600, signingDate: date }));
    const ours = new URL(s3.presign(mine, new s3[name](input), { expiresIn: 3600, date }));
    assert.equal(ours.pathname, theirs.pathname);
    // Same query parameters as the SDK (which adds a harmless x-id of its own)…
    const names = (url) => [...url.searchParams.keys()].filter(k => k !== 'x-id').sort();
    assert.deepEqual(names(ours), names(theirs), name);
    // …and the very same signature as AWS's signer gives for that exact request.
    const query = Object.fromEntries([...ours.searchParams].filter(([k]) => !k.startsWith('X-Amz-')));
    const signed = await signer.presign({
      method: name === 'PutObjectCommand' ? 'PUT' : 'GET', protocol: 'https:', hostname: ours.hostname, path: ours.pathname, query,
      headers: { host: ours.host, 'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD', ...(input.ContentType ? { 'content-type': input.ContentType } : {}) },
    }, { expiresIn: 3600, signingDate: date });
    assert.equal(ours.searchParams.get('X-Amz-Signature'), signed.query['X-Amz-Signature'], name);
  }
});

test('api: only the app’s own sites, preflights answered, unknown names refused', async () => {
  assert.equal((await request('/api/status', { method: 'OPTIONS' })).status, 204);
  assert.equal((await request('/api/status', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await request('/api/nothing')).status, 404);
  assert.equal((await request('/api/constructor')).status, 404);
  const s = await request('/api/status');
  assert.deepEqual(s.body, { ok: true, registrationPaused: false });
  assert.equal(s.headers.get('access-control-allow-origin'), 'https://app.example');
  const media = await request('/api/media', { method: 'POST', body: { action: 'play-url', id: 'x' } });
  assert.equal(media.status, 401);
  assert.equal(media.headers.get('access-control-allow-origin'), 'https://app.example');
});

test('every request is counted, and near the limit registration pauses with the daily-limit message', async () => {
  const open = await request('/api/access', { method: 'POST', body: { action: 'check', token: 'x' } });
  assert.equal(open.status, 200);
  assert.equal(open.body.valid, false);
  await db.doc(`usage/${usage.today()}`).set({ count: 10 });
  usage.resetUsageCache();
  assert.equal((await request('/api/status')).body.registrationPaused, true);
  for (const action of ['check', 'redeem']) {
    const r = await request('/api/access', { method: 'POST', body: { action, token: 'x' } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'daily-limit');
    assert.match(r.body.error, /daily limit/);
  }
  // Members and admins carry on; only new sign-ups wait.
  assert.equal((await request('/api/access', { method: 'POST', body: { action: 'directory' } })).status, 403);
  assert.ok((await db.doc(`usage/${usage.today()}`).get()).data().count > 10);
});

test('the once-a-minute job warns admins once at each level', async () => {
  const alerts = async () => (await db.collection('notificationEvents').get()).docs.map(d => d.data().type).filter(t => t.startsWith('admin:usage')).sort();
  for (const d of (await db.collection('notificationEvents').get()).docs) await d.ref.delete();
  await db.doc(`usage/${usage.today()}`).set({ count: 4 });
  await worker.handleScheduled(env);
  assert.deepEqual(await alerts(), []);
  await db.doc(`usage/${usage.today()}`).set({ count: 6 });
  usage.resetUsageCache();
  await worker.handleScheduled(env);
  await worker.handleScheduled(env);
  assert.deepEqual(await alerts(), ['admin:usage-warning']);
  await db.doc(`usage/${usage.today()}`).set({ count: 11 });
  usage.resetUsageCache();
  await worker.handleScheduled(env);
  assert.deepEqual(await alerts(), ['admin:usage-paused', 'admin:usage-warning']);
});

// Cloudflare allows 50 outbound requests per run, so a big delete has to arrive in pieces.
test('“delete everything” finishes, never using more than 50 requests in one run', async () => {
  const { getAuth } = await import('../workers/notifications/src/compat/auth.js');
  const small = { ...env, FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST, DATA_REQUEST_BUDGET: '15', DATA_CHUNK: '8', DATA_RECURSIVE_CHUNK: '8', DATA_MEMBER_CHUNK: '4', USAGE_SAMPLE: '1000000000' };
  Object.assign(process.env, { DATA_REQUEST_BUDGET: '15', DATA_CHUNK: '8', DATA_RECURSIVE_CHUNK: '8', DATA_MEMBER_CHUNK: '4' });
  const put = (path, data) => db.doc(path).set(data);
  await put('users/boss', { name: 'Boss', role: 'superadmin', status: 'approved' });
  for (let i = 0; i < 30; i++) {
    await getAuth().createUser({ email: `m${i}-${Date.now()}@test.dev`, password: 'Strong1pass' });
    await put(`users/m${i}`, { name: `M${i}`, role: 'student', status: 'approved' });
    await put(`billing/m${i}`, { packCredits: 1 });
    await put(`billing/m${i}/ledger/a`, { delta: 1 });
    await put(`notifications/m${i}/items/a`, { category: 'mention' });
    await put(`notifications/m${i}/items/b`, { category: 'direct' });
    await put(`messages/x${i}`, { text: 'hi', attachments: [{ key: `chat/class-chat/${i}.pdf` }] });
    await put(`videos/v${i}`, { mediaKey: `media/${i}.mp4`, thumbnailKey: `thumbnails/${i}.jpg` });
    await put(`liveRecordings/r${i}`, { status: 'review', mediaKey: `recordings/${i}.mp4` });
    await put(`teacherChats/t__m${i}/messages/a`, { text: 'yo', attachments: [{ key: `direct/t__m${i}/a` }] });
  }
  const token = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: 'boss', exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000) })).toString('base64url')}.`;

  let used = 0;
  let most = 0;
  const fetcher = async (url, init) => { used++; return String(url).includes('backblazeb2.com') ? new Response(null, { status: 204 }) : fetch(url, init); };
  let runs = 0;
  for (let more = true; more; runs++) {
    assert.ok(runs < 300, 'it should finish');
    used = 0;
    const res = await worker.handleRequest(new Request('https://api.example/api/data', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ action: 'delete', dataset: 'everything', confirm: 'DELETE EVERYTHING', runId: 'budget-test-run' }) }), small, null, fetcher);
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    most = Math.max(most, used);
    more = body.more;
  }
  console.log(`  finished in ${runs} runs, at most ${most} requests in one`);
  assert.ok(most <= 50, `a run used ${most} requests`);
  for (const col of ['messages', 'videos', 'liveRecordings', 'billing']) assert.equal((await db.collection(col).count().get()).data().count, 0, col);
  assert.equal((await db.collection('users').count().get()).data().count, 1);
});
