// Shared server-side logic for Élan Live: used by the `live` function (member and
// admin actions) and by the scheduled `live-scheduler` function.

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  AccessToken, RoomServiceClient, EgressClient, EncodedFileOutput, EncodedFileType, S3Upload, EgressStatus,
} from 'livekit-server-sdk';
import { S3Client, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { LIVE_ROOM, isHostIdentity } from '../../src/features/live/shared/constants.js';
import { summarizeSession } from '../../src/features/live/shared/summary.js';

// ── configuration (read lazily so tests can set the environment first) ───────
const env = () => process.env;
export function livekitConfig() {
  const e = env();
  return {
    url: (e.LIVEKIT_URL || '').trim().replace(/\/$/, ''),
    key: (e.LIVEKIT_API_KEY || '').trim(),
    secret: (e.LIVEKIT_API_SECRET || '').trim(),
  };
}
export const configured = () => { const c = livekitConfig(); return Boolean(c.url && c.key && c.secret); };
const httpUrl = () => livekitConfig().url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');

let injected = {};
/** Tests swap in fakes for the network clients. */
export function __setClientsForTests(clients = {}) { injected = clients; }

export function roomService() {
  if (injected.room) return injected.room;
  const c = livekitConfig();
  return new RoomServiceClient(httpUrl(), c.key, c.secret);
}
export function egressClient() {
  if (injected.egress) return injected.egress;
  const c = livekitConfig();
  return new EgressClient(httpUrl(), c.key, c.secret);
}

export async function mintToken({ identity, name, ttl, grant }) {
  const c = livekitConfig();
  const token = new AccessToken(c.key, c.secret, { identity, name, ttl });
  token.addGrant({ roomJoin: true, room: LIVE_ROOM, ...grant });
  return token.toJwt();
}

// ── who is in the room ───────────────────────────────────────────────────────
const joinedAtMs = (p) => (p.joinedAtMs ? Number(p.joinedAtMs) : Number(p.joinedAt || 0) * 1000);
const isRecorder = (p) => String(p.identity).startsWith('EG_');   // LiveKit's recording bot isn't a viewer

/** Never throws. A room that doesn't exist yet is simply empty. */
export async function listParticipants() {
  const started = Date.now();
  try {
    const participants = await roomService().listParticipants(LIVE_ROOM);
    return { ok: true, participants, latencyMs: Date.now() - started };
  } catch (err) {
    const message = String(err?.message || err);
    if (/not found|does not exist/i.test(message)) return { ok: true, participants: [], latencyMs: Date.now() - started };
    console.error('LiveKit listParticipants failed:', message);
    return {
      ok: false, participants: [], latencyMs: Date.now() - started,
      error: /unauthor|invalid|forbidden|401|403/i.test(message) ? 'bad-credentials' : 'unreachable',
    };
  }
}

export function summarize(list) {
  const all = list.participants.filter(p => !isRecorder(p));
  const hosts = all.filter(p => isHostIdentity(p.identity));
  const viewers = all.filter(p => !isHostIdentity(p.identity));
  const publishing = hosts.filter(p => (p.tracks?.length ?? 0) > 0);
  return {
    live: publishing.length > 0,
    hostConnected: hosts.length > 0,
    viewers: viewers.length,
    // Everyone connected right now (the identity is the member's account id).
    participants: viewers.map(p => ({ id: p.identity, name: p.name || 'Member', joinedAt: joinedAtMs(p) })).sort((a, b) => a.joinedAt - b.joinedAt),
    cameras: hosts.map(p => ({ id: p.identity, name: p.name || 'Camera', tracks: (p.tracks || []).length })),
    recording: list.participants.some(isRecorder),
  };
}

// ── permissions and logging ──────────────────────────────────────────────────
export const isAdminProfile = (profile) => ['admin', 'superadmin'].includes(profile?.role);

export async function loadAdminSettings(db) {
  const snap = await db.doc('liveSettings/admin').get();
  return snap.exists ? snap.data() : {};
}

/** Mirrors the Firestore rule `canManageLive()`. */
export async function canManage(db, caller) {
  if (!isAdminProfile(caller)) return false;
  if (caller.role === 'superadmin') return true;
  const { managers = [] } = await loadAdminSettings(db);
  return managers.length === 0 || managers.includes(caller.id);
}

export async function logActivity(db, { type, level = 'info', message, sessionId = null, actor = null }) {
  try {
    await db.collection('liveActivity').add({
      type, level, message, sessionId,
      actorId: actor?.id || null, actorName: actor?.name || 'System', system: !actor,
      at: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('Could not write the live activity log:', err.message); // logging must never break the action itself
  }
}

// ── recordings (LiveKit Egress → Backblaze B2) ──────────────────────────────
/** Recording writes to Backblaze with its OWN restricted key, handed to LiveKit. Never the app's main key. */
export function recordingConfig() {
  const e = env();
  const cfg = {
    keyId: (e.LIVE_RECORDING_B2_KEY_ID || '').trim(),
    appKey: (e.LIVE_RECORDING_B2_APP_KEY || '').trim(),
    bucket: (e.B2_BUCKET_NAME || '').trim(),
    endpoint: (e.B2_S3_ENDPOINT || '').trim(),
  };
  cfg.region = cfg.endpoint.match(/s3\.([^.]+)\.backblazeb2\.com/)?.[1] || 'us-west-004';
  return cfg.keyId && cfg.appKey && cfg.bucket && cfg.endpoint ? cfg : null;
}

export class RecordingNotConfigured extends Error {
  constructor() {
    super('Recording isn’t set up yet. Add LIVE_RECORDING_B2_KEY_ID and LIVE_RECORDING_B2_APP_KEY (a Backblaze key limited to the recordings/ folder) as secrets on the Cloudflare Worker.');
    this.code = 'recording-not-configured';
  }
}

export async function startRecording(db, session, actor) {
  const rc = recordingConfig();
  if (!rc) throw new RecordingNotConfigured();

  const running = await db.collection('liveRecordings').where('sessionId', '==', session.id).where('status', '==', 'recording').get();
  if (!running.empty) return { id: running.docs[0].id, ...running.docs[0].data(), alreadyRunning: true };

  const ref = db.collection('liveRecordings').doc();
  const filepath = `recordings/${session.id}/${ref.id}.mp4`;
  const output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath,
    output: { case: 's3', value: new S3Upload({ accessKey: rc.keyId, secret: rc.appKey, region: rc.region, endpoint: rc.endpoint, bucket: rc.bucket, forcePathStyle: true }) },
  });
  const info = await egressClient().startRoomCompositeEgress(LIVE_ROOM, { file: output }, { layout: 'speaker' });

  const doc = {
    sessionId: session.id, name: session.title || 'Live class', sessionTitle: session.title || '', instructor: session.instructor || '',
    visibleTo: session.visibleTo || ['all'], status: 'recording', egressId: info.egressId, mediaKey: filepath,
    startedAt: FieldValue.serverTimestamp(), sizeBytes: 0, durationSec: 0, createdBy: actor?.id || null, auto: !actor,
  };
  await ref.set(doc);
  await logActivity(db, { type: 'recording-start', message: `Recording started for “${session.title}”`, sessionId: session.id, actor });
  return { id: ref.id, ...doc, startedAt: null };
}

export async function stopRecording(db, recordingId, actor) {
  const ref = db.collection('liveRecordings').doc(String(recordingId));
  const snap = await ref.get();
  if (!snap.exists) return null;
  const rec = snap.data();
  if (rec.status === 'recording' && rec.egressId) {
    try { await egressClient().stopEgress(rec.egressId); } catch (err) { console.error('stopEgress:', err.message); }
    await ref.update({ status: 'processing', stoppedAt: FieldValue.serverTimestamp() });
    await logActivity(db, { type: 'recording-stop', message: `Recording stopped for “${rec.sessionTitle || rec.name}”`, sessionId: rec.sessionId, actor });
  }
  return { id: ref.id, ...rec };
}

/** Polls LiveKit for the outcome of recordings that are still running or being finalized. */
export async function syncRecordings(db) {
  const snap = await db.collection('liveRecordings').where('status', 'in', ['recording', 'processing']).get();
  let updated = 0;
  for (const d of snap.docs) {
    const rec = d.data();
    if (!rec.egressId) continue;
    let info;
    try { [info] = await egressClient().listEgress({ egressId: rec.egressId }); } catch (err) { console.error('listEgress:', err.message); continue; }
    if (!info) continue;
    const status = EgressStatus[info.status];
    if (status === 'EGRESS_COMPLETE') {
      const file = info.fileResults?.[0] || info.file;
      await d.ref.update({
        status: 'review', endedAt: FieldValue.serverTimestamp(),
        sizeBytes: Number(file?.size || 0), durationSec: Math.round(Number(file?.duration || 0) / 1e9),
      });
      await logActivity(db, { type: 'recording-ready', message: `Recording of “${rec.sessionTitle || rec.name}” is ready to review`, sessionId: rec.sessionId });
      updated++;
    } else if (status === 'EGRESS_FAILED' || status === 'EGRESS_ABORTED' || status === 'EGRESS_LIMIT_REACHED') {
      await d.ref.update({ status: 'failed', error: info.error || status, endedAt: FieldValue.serverTimestamp() });
      await logActivity(db, { type: 'recording-failed', level: 'error', message: `Recording of “${rec.sessionTitle || rec.name}” failed: ${info.error || status}`, sessionId: rec.sessionId });
      updated++;
    }
  }
  return updated;
}

// ── Backblaze (previews, downloads, deletes) — uses the app's main key ──────
let s3Client = null;
function b2() {
  const e = env();
  const keyId = (e.B2_KEY_ID || '').trim(); const appKey = (e.B2_APPLICATION_KEY || '').trim();
  const bucket = (e.B2_BUCKET_NAME || '').trim(); const endpoint = (e.B2_S3_ENDPOINT || '').trim();
  if (!keyId || !appKey || !bucket || !endpoint) return null;
  if (!s3Client) {
    s3Client = new S3Client({
      region: endpoint.match(/s3\.([^.]+)\.backblazeb2\.com/)?.[1] || 'us-west-004', endpoint, forcePathStyle: true,
      credentials: { accessKeyId: keyId, secretAccessKey: appKey },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  if (injected.s3Send) s3Client.send = injected.s3Send; // tests: signing stays real (it's offline), only the network call is faked
  return { s3: s3Client, bucket };
}
export const storageConfigured = () => Boolean(b2());

export async function signRecordingUrl(key, { download = false, filename = 'class.mp4' } = {}) {
  const c = b2(); if (!c) throw new Error('Storage isn’t configured.');
  return getSignedUrl(c.s3, new GetObjectCommand({
    Bucket: c.bucket, Key: key,
    ...(download ? { ResponseContentDisposition: `attachment; filename="${String(filename).replace(/[^a-zA-Z0-9._ -]/g, '_')}"` } : {}),
  }), { expiresIn: 6 * 3600 });
}

export async function deleteRecordingObject(key) {
  const c = b2(); if (!c) throw new Error('Storage isn’t configured.');
  await c.s3.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
}

export async function pingStorage() {
  const c = b2(); if (!c) return { ok: false, configured: false };
  const started = Date.now();
  try { await c.s3.send(new HeadBucketCommand({ Bucket: c.bucket })); return { ok: true, configured: true, latencyMs: Date.now() - started }; }
  catch (err) { return { ok: false, configured: true, error: String(err.name || err.message), latencyMs: Date.now() - started }; }
}

// ── finishing a class ────────────────────────────────────────────────────────
const toMs = (v) => (v?.toMillis ? v.toMillis() : v ?? null);

/** Ends a live class exactly once: marks it ended, computes its analytics, stops any recording, disconnects everyone. */
export async function finalizeSession(db, sessionId, { reason = 'manual', actor = null } = {}) {
  const ref = db.collection('liveSessions').doc(String(sessionId));

  // Flip live → ended inside a transaction so two callers (admin button + scheduler) can't both finish it.
  let session;
  try {
    session = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().status !== 'live') throw new Error('not-live');
      tx.update(ref, { status: 'ended', endedAt: FieldValue.serverTimestamp(), endReason: reason, updatedAt: FieldValue.serverTimestamp() });
      return { id: snap.id, ...snap.data() };
    });
  } catch (err) {
    if (err.message === 'not-live') return null;
    throw err;
  }

  const endedAt = Date.now();
  const [attendeesSnap, viewersSnap, statsSnap] = await Promise.all([
    ref.collection('attendees').get(), ref.collection('viewers').get(), ref.collection('stats').orderBy('at', 'asc').get(),
  ]);
  const summary = summarizeSession({
    samples: statsSnap.docs.map(d => d.data()),
    viewers: viewersSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    attendees: attendeesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    counters: session.counters || {},
    startedAt: toMs(session.startedAt), endedAt,
  });
  await ref.update({ summary });

  // Recording stops with the class and goes to review.
  const recs = await db.collection('liveRecordings').where('sessionId', '==', session.id).where('status', '==', 'recording').get();
  for (const r of recs.docs) await stopRecording(db, r.id, actor);

  // Everyone is disconnected, so no one is left staring at a dead stream.
  try { await roomService().deleteRoom(LIVE_ROOM); } catch (err) { if (!/not found|does not exist/i.test(String(err.message))) console.error('deleteRoom:', err.message); }

  await logActivity(db, {
    type: 'session-ended', message: `“${session.title}” ended (${reason}) — ${summary.totalViewers} joined, peak ${summary.peakViewers}`,
    sessionId: session.id, actor,
  });
  return summary;
}

export { FieldValue, Timestamp };
