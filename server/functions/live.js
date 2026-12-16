import { videoExtras } from '../../src/features/videos/shared.js';
import { getDb, getCallerUser, readJsonBody, json, respond } from '../lib/server.js';
import { queueNotification } from '../lib/notifyQueue.js';
import { canViewVideo } from '../../src/utils/videoVisibility.js';
import {
  FieldValue, configured, livekitConfig, mintToken, listParticipants, summarize, roomService, egressClient,
  canManage, isAdminProfile, logActivity, finalizeSession, startRecording, stopRecording, RecordingNotConfigured,
  recordingConfig, signRecordingUrl, deleteRecordingObject, pingStorage, storageConfigured,
} from '../lib/liveCore.js';
import { LIVE_ROOM } from '../../src/features/live/shared/constants.js';
import { chargeClass, getSettings as getBillingSettings } from '../lib/billingCore.js';

// Élan Live, on LiveKit Cloud. The instructor's camera is published to a LiveKit
// room; members subscribe to it. LiveKit never gives out access on its own — only
// THIS function mints tokens, and only after checking who is asking:
//   • live managers get a publish token (they can broadcast)
//   • approved members get a watch-only token, and only if the class's audience
//     includes them (same rules as the Videos page) and its countdown is over.
// The API secret stays on the server (a Cloudflare secret) and never reaches the browser.
const VIEWER_TTL = '2h';
const HOST_TTL = '8h';
const MAX_WATCH_MS = 12 * 60 * 60 * 1000;

const ts = (v) => (v?.toMillis ? v.toMillis() : v ?? null);

// Only these fields ever reach the browser from a join.
function publicSession(id, data) {
  return {
    id,
    title: data.title || 'Élan Live',
    instructor: data.instructor || '',
    description: data.description || '',
    category: data.category || '',
    status: data.status,
    scheduledFor: ts(data.scheduledFor),
    startedAt: ts(data.startedAt),
  };
}

async function handleRequest(event) {
  const db = getDb();
  if (!db) return json(500, { ok: false, error: 'Server is not configured.' });

  let body;
  try {
    body = await readJsonBody(event);
  } catch {
    return json(400, { ok: false, error: 'Invalid JSON body' });
  }

  const caller = await getCallerUser(db, event);
  if (!caller) return json(401, { ok: false, error: 'Unauthorized' });
  const admin = isAdminProfile(caller);
  if (!admin && caller.status !== 'approved') {
    return json(403, { ok: false, error: 'Your account is not approved yet.' });
  }
  const sessionRef = (id) => db.collection('liveSessions').doc(String(id || ''));
  const requireManager = async () => ((await canManage(db, caller)) ? null : json(403, { ok: false, error: 'You don’t have permission to manage live classes.' }));

  switch (body.action) {
    // ── members (and admins watching) ─────────────────────────────────────
    case 'join': {
      if (!configured()) return json(200, { ok: true, configured: false });

      const ref = sessionRef(body.sessionId);
      const snap = await ref.get();
      if (!snap.exists || snap.data().status === 'ended') return json(200, { ok: true, configured: true, ended: true });
      const session = { id: snap.id, ...snap.data() };
      if (session.status === 'cancelled') return json(200, { ok: true, configured: true, cancelled: true, reason: session.cancelReason || '' });

      if (!canViewVideo(session.visibleTo, caller)) {
        return json(200, { ok: true, configured: true, allowed: false, session: { id: session.id, title: session.title || 'Élan Live' } });
      }

      // The countdown is enforced here, not just greyed out in the app.
      if (session.status === 'scheduled') {
        const startsAt = ts(session.scheduledFor);
        if (startsAt && Date.now() < startsAt - 3000) {
          return json(200, { ok: true, configured: true, allowed: true, tooEarly: true, startsAt, session: publicSession(session.id, session) });
        }
      }

      // Record attendance. Firestore rules let only people with an attendance
      // record read or write the class chat, so this is also the door to it.
      const attendee = ref.collection('attendees').doc(caller.id);
      const existing = await attendee.get();
      if (!existing.exists) {
        await attendee.set({
          uid: caller.id, name: caller.name || 'Member', isAdmin: admin,
          joinedAt: FieldValue.serverTimestamp(), lastJoinedAt: FieldValue.serverTimestamp(), lastLeftAt: null, joins: 1, watchMs: 0,
        });
        await ref.collection('events').add({ type: 'join', uid: caller.id, name: caller.name || 'Member', at: FieldValue.serverTimestamp(), first: true });
      } else if (body.fresh) {
        await attendee.update({ name: caller.name || 'Member', lastJoinedAt: FieldValue.serverTimestamp(), lastLeftAt: null, joins: FieldValue.increment(1) });
        await ref.collection('events').add({ type: 'join', uid: caller.id, name: caller.name || 'Member', at: FieldValue.serverTimestamp(), first: false });
      }

      const base = { ok: true, configured: true, allowed: true, session: publicSession(session.id, session), live: false };
      if (session.status !== 'live') return json(200, base); // waiting room: class hasn't started

      // Is the instructor actually broadcasting yet? Checked here (not by joining
      // the room) so people waiting around don't use up connection minutes.
      const status = summarize(await listParticipants());
      if (!status.live) return json(200, base);

      // Paid online members pay per session: the first time they actually get the video
      // for this class, one session is used (rejoining the same class is free). Free members never pay.
      if (!admin && caller.class === 'online' && caller.membership !== 'free' && (await getBillingSettings(db)).chargeLiveClasses !== false) {
        const paid = await chargeClass(db, { uid: caller.id, sessionId: session.id, title: session.title });
        if (paid.needsCredits) return json(200, { ...base, needsCredits: true });
      }

      const token = await mintToken({
        identity: caller.id, name: caller.name || 'Member', ttl: VIEWER_TTL,
        grant: { canSubscribe: true, canPublish: false, canPublishData: false },
      });
      return json(200, { ...base, live: true, url: livekitConfig().url, token, cameras: status.cameras.map(c => c.id) });
    }

    case 'leave': {
      const ref = sessionRef(body.sessionId);
      const attendee = ref.collection('attendees').doc(caller.id);
      const existing = await attendee.get();
      if (existing.exists) {
        const data = existing.data();
        const joinedAt = ts(data.lastJoinedAt);
        const stillIn = data.lastLeftAt == null;
        const delta = stillIn && joinedAt ? Math.min(MAX_WATCH_MS, Math.max(0, Date.now() - joinedAt)) : 0;
        await attendee.update({ lastLeftAt: FieldValue.serverTimestamp(), watchMs: FieldValue.increment(delta) });
        if (stillIn) await ref.collection('events').add({ type: 'leave', uid: caller.id, name: data.name || 'Member', at: FieldValue.serverTimestamp(), watchedMs: delta });
      }
      return json(200, { ok: true });
    }

    // ── live managers only ────────────────────────────────────────────────
    case 'broadcast-token': {
      const denied = await requireManager(); if (denied) return denied;
      if (!configured()) return json(200, { ok: true, configured: false });
      const camera = Math.min(3, Math.max(1, Number(body.camera) || 1));
      const token = await mintToken({
        identity: camera > 1 ? `host-${caller.id}-cam${camera}` : `host-${caller.id}`,
        name: camera > 1 ? `${caller.name || 'Instructor'} (camera ${camera})` : (caller.name || 'Instructor'),
        ttl: HOST_TTL,
        grant: { canPublish: true, canSubscribe: false, canPublishData: false },
      });
      return json(200, { ok: true, configured: true, url: livekitConfig().url, token, camera, recordingConfigured: Boolean(recordingConfig()) });
    }

    case 'admin-status': {
      const denied = await requireManager(); if (denied) return denied;
      if (!configured()) return json(200, { ok: true, configured: false });
      const list = await listParticipants();
      return json(200, { ok: true, configured: true, reachable: list.ok, error: list.error || null, latencyMs: list.latencyMs, ...summarize(list), recordingConfigured: Boolean(recordingConfig()) });
    }

    case 'end-session': {
      const denied = await requireManager(); if (denied) return denied;
      const summary = await finalizeSession(db, body.sessionId, { reason: body.reason || 'manual', actor: caller });
      return json(200, { ok: true, ended: Boolean(summary), summary });
    }

    case 'cancel-session': {
      const denied = await requireManager(); if (denied) return denied;
      const ref = sessionRef(body.sessionId);
      const snap = await ref.get();
      if (!snap.exists) return json(404, { ok: false, error: 'Class not found' });
      if (snap.data().status !== 'scheduled') return json(400, { ok: false, error: 'Only a scheduled class can be cancelled. End a live class instead.' });
      const reason = String(body.reason || '').slice(0, 200);
      await ref.update({ status: 'cancelled', cancelReason: reason, cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      await queueNotification(db, 'live-cancelled', { sessionId: snap.id }, snap.id);
      await logActivity(db, { type: 'session-cancelled', message: `“${snap.data().title}” was cancelled${reason ? `: ${reason}` : ''}`, sessionId: snap.id, actor: caller });
      return json(200, { ok: true });
    }

    case 'kick-viewer': {
      const denied = await requireManager(); if (denied) return denied;
      try { await roomService().removeParticipant(LIVE_ROOM, String(body.uid)); } catch (err) { return json(400, { ok: false, error: `Couldn't remove them: ${err.message}` }); }
      await logActivity(db, { type: 'viewer-removed', level: 'warn', message: `${body.name || 'A viewer'} was removed from the class`, sessionId: body.sessionId || null, actor: caller });
      return json(200, { ok: true });
    }

    // ── recordings ────────────────────────────────────────────────────────
    case 'recording-start': {
      const denied = await requireManager(); if (denied) return denied;
      const snap = await sessionRef(body.sessionId).get();
      if (!snap.exists || snap.data().status !== 'live') return json(400, { ok: false, error: 'Start recording while the class is live.' });
      try {
        const rec = await startRecording(db, { id: snap.id, ...snap.data() }, caller);
        return json(200, { ok: true, recordingId: rec.id, alreadyRunning: Boolean(rec.alreadyRunning) });
      } catch (err) {
        if (err instanceof RecordingNotConfigured) return json(200, { ok: false, code: err.code, error: err.message });
        return json(400, { ok: false, error: `Couldn't start the recording: ${err.message}` });
      }
    }

    case 'recording-stop': {
      const denied = await requireManager(); if (denied) return denied;
      const rec = await stopRecording(db, body.recordingId, caller);
      return rec ? json(200, { ok: true }) : json(404, { ok: false, error: 'Recording not found' });
    }

    case 'recording-url': {
      const denied = await requireManager(); if (denied) return denied;
      const snap = await db.collection('liveRecordings').doc(String(body.recordingId || '')).get();
      if (!snap.exists) return json(404, { ok: false, error: 'Recording not found' });
      const rec = snap.data();
      if (!['review', 'published'].includes(rec.status)) return json(400, { ok: false, error: 'This recording isn’t ready yet.' });
      // A merged recording is several files played in order: one link per part.
      if (rec.merged) {
        const urls = await Promise.all(rec.parts.map((p, i) => signRecordingUrl(p.mediaKey, { download: Boolean(body.download), filename: `${rec.name || 'class'} - part ${i + 1}.mp4` })));
        return json(200, { ok: true, url: urls[0], urls, parts: rec.parts.map(p => ({ name: p.name, durationSec: p.durationSec || 0 })) });
      }
      return json(200, { ok: true, url: await signRecordingUrl(rec.mediaKey, { download: Boolean(body.download), filename: `${rec.name || 'class'}.mp4` }) });
    }

    case 'recording-publish': {
      const denied = await requireManager(); if (denied) return denied;
      const ref = db.collection('liveRecordings').doc(String(body.recordingId || ''));
      const snap = await ref.get();
      if (!snap.exists) return json(404, { ok: false, error: 'Recording not found' });
      const rec = snap.data();
      if (rec.status !== 'review') return json(400, { ok: false, error: rec.status === 'published' ? 'Already published.' : 'Only a reviewed recording can be published.' });

      // Published recordings join the normal class library (the Videos page), stored in the same Backblaze bucket.
      // Admin → Videos can pass its form (audience, date, tags, thumbnail…); otherwise the class's own details are used.
      const title = String(body.title || rec.name || 'Live class').slice(0, 120);
      const visibleTo = Array.isArray(body.visibleTo) && body.visibleTo.length ? body.visibleTo.filter(v => typeof v === 'string').slice(0, 50) : (rec.visibleTo || ['all']);
      const tags = Array.isArray(body.tags) ? body.tags.map(t => String(t).slice(0, 40)).slice(0, 20) : ['Live class'];
      const thumbnailKey = typeof body.thumbnailKey === 'string' && body.thumbnailKey.startsWith('thumbnails/') ? body.thumbnailKey : null;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? body.date : new Date().toISOString().slice(0, 10);
      const extras = videoExtras(body);
      const video = await db.collection('videos').add({
        title, description: String(body.description || '').slice(0, 1000), instructor: String(body.instructor || rec.instructor || '').slice(0, 80),
        date, visibleTo, tags, category: 'Recorded Classes', storage: 'b2',
        mediaKey: rec.merged ? rec.parts[0].mediaKey : rec.mediaKey,
        ...(rec.merged ? { parts: rec.parts.map(p => ({ mediaKey: p.mediaKey, durationSec: p.durationSec || 0 })) } : {}),
        mediaName: `${title}.mp4`, mediaSize: rec.sizeBytes || 0, durationSec: rec.durationSec || 0,
        mediaType: 'video', thumbnailKey, featured: false, ...extras, source: 'live', liveSessionId: rec.sessionId || null, recordingId: ref.id,
        createdBy: caller.id, createdAt: FieldValue.serverTimestamp(),
      });
      await ref.update({ status: 'published', videoId: video.id, name: title, publishedAt: FieldValue.serverTimestamp(), publishedBy: caller.id });
      await logActivity(db, { type: 'recording-published', message: `Recording “${title}” was published to the class library`, sessionId: rec.sessionId, actor: caller });
      return json(200, { ok: true, videoId: video.id });
    }

    // Join recordings into one video, in the order given. Nothing is re-encoded: the merged
    // recording lists its parts, and players run them back to back.
    case 'recording-merge': {
      const denied = await requireManager(); if (denied) return denied;
      const ids = Array.isArray(body.recordingIds) ? body.recordingIds.map(String) : [];
      if (ids.length < 2 || ids.length > 10 || new Set(ids).size !== ids.length) return json(400, { ok: false, error: 'Choose 2 to 10 different recordings to merge.' });
      const snaps = await Promise.all(ids.map(id => db.collection('liveRecordings').doc(id).get()));
      const missing = snaps.find(x => !x.exists);
      if (missing) return json(404, { ok: false, error: 'One of those recordings no longer exists.' });
      const recs = snaps.map(x => ({ id: x.id, ...x.data() }));
      const notReady = recs.find(r => !['review', 'published'].includes(r.status));
      if (notReady) return json(400, { ok: false, error: `“${notReady.name}” isn’t ready yet.` });
      // Merging a merged recording just takes its parts.
      const parts = recs.flatMap(r => (r.merged ? r.parts : [{ recordingId: r.id, mediaKey: r.mediaKey, durationSec: r.durationSec || 0, sizeBytes: r.sizeBytes || 0, name: r.name || 'Recording' }]));
      if (parts.length > 20) return json(400, { ok: false, error: 'A merged video can have at most 20 parts.' });
      const first = recs[0];
      const name = String(body.name || `${first.name || 'Class'} (merged)`).trim().slice(0, 120);
      const ref = await db.collection('liveRecordings').add({
        name, merged: true, parts, partIds: [...new Set(parts.map(p => p.recordingId))],
        status: 'review', durationSec: parts.reduce((t, p) => t + (p.durationSec || 0), 0), sizeBytes: parts.reduce((t, p) => t + (p.sizeBytes || 0), 0),
        sessionId: first.sessionId || null, sessionTitle: `Merged · ${parts.length} parts`, instructor: first.instructor || '', visibleTo: first.visibleTo || ['all'],
        startedAt: FieldValue.serverTimestamp(), createdBy: caller.id,
      });
      await logActivity(db, { type: 'recording-merged', message: `“${name}” was made by merging ${parts.length} recordings`, sessionId: first.sessionId || null, actor: caller });
      return json(200, { ok: true, recordingId: ref.id });
    }

    case 'recording-delete': {
      const denied = await requireManager(); if (denied) return denied;
      const ref = db.collection('liveRecordings').doc(String(body.recordingId || ''));
      const snap = await ref.get();
      if (!snap.exists) return json(404, { ok: false, error: 'Recording not found' });
      const rec = snap.data();
      if (rec.status === 'recording') return json(400, { ok: false, error: 'Stop the recording before deleting it.' });
      // A recording that's part of a merged one can't go first — the merged video plays its file.
      const usedBy = await db.collection('liveRecordings').where('partIds', 'array-contains', ref.id).limit(1).get();
      if (!usedBy.empty) return json(400, { ok: false, error: `This recording is part of “${usedBy.docs[0].data().name}”. Delete that merged recording first.` });
      // Merged recordings own no files of their own (their parts do), so only the record goes.
      if (!rec.merged && rec.mediaKey && storageConfigured()) {
        try { await deleteRecordingObject(rec.mediaKey); } catch (err) { return json(502, { ok: false, error: `Couldn't delete the file, so nothing was removed: ${err.message}` }); }
      }
      if (rec.videoId) await db.collection('videos').doc(rec.videoId).delete().catch(() => {}); // unpublish with it
      await ref.delete();
      await logActivity(db, { type: 'recording-deleted', level: 'warn', message: `Recording “${rec.name}” was deleted`, sessionId: rec.sessionId, actor: caller });
      return json(200, { ok: true });
    }

    // ── infrastructure and diagnostics ────────────────────────────────────
    // Used by the Stream Doctor to time a round trip and a small upload.
    case 'ping': {
      const denied = await requireManager(); if (denied) return denied;
      return json(200, { ok: true, bytes: String(body.payload || '').length, serverTime: Date.now() });
    }

    case 'admin-infra': {
      const denied = await requireManager(); if (denied) return denied;
      const out = { ok: true, livekit: { configured: configured(), host: livekitConfig().url.replace(/^wss?:\/\//, '') } };
      if (configured()) {
        const list = await listParticipants();
        Object.assign(out.livekit, { reachable: list.ok, error: list.error || null, latencyMs: list.latencyMs, ...summarize(list) });
        try { out.livekit.rooms = (await roomService().listRooms()).map(r => ({ name: r.name, participants: r.numParticipants, publishers: r.numPublishers })); } catch { out.livekit.rooms = []; }
        try { out.egress = { reachable: true, active: (await egressClient().listEgress({ active: true })).length }; } catch (err) { out.egress = { reachable: false, error: String(err.message).slice(0, 120) }; }
      }
      out.storage = { ...(await pingStorage()), recordingKeyConfigured: Boolean(recordingConfig()) };
      const fsStart = Date.now();
      const health = await db.doc('liveHealth/latest').get();
      out.firestore = { ok: true, latencyMs: Date.now() - fsStart };
      out.scheduler = health.exists ? { ...health.data(), at: ts(health.data().at) } : null;
      const recs = await db.collection('liveRecordings').get();
      out.recordingBytes = recs.docs.reduce((n, d) => n + (d.data().sizeBytes || 0), 0);
      out.recordingCount = recs.size;
      return json(200, out);
    }

    case 'admin-doctor': {
      const denied = await requireManager(); if (denied) return denied;
      const checks = [];
      const check = async (id, label, fn) => {
        const started = Date.now();
        try { const detail = await fn(); checks.push({ id, label, ok: detail?.ok !== false, detail: detail?.detail || '', ms: Date.now() - started, fix: detail?.fix || '' }); }
        catch (err) { checks.push({ id, label, ok: false, detail: String(err.message).slice(0, 160), ms: Date.now() - started, fix: '' }); }
      };
      await check('env', 'LiveKit settings are present', async () => (configured() ? { detail: 'URL, API key and secret are set' } : { ok: false, detail: 'LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET missing', fix: 'Add them as secrets on the Cloudflare Worker (npx wrangler secret put).' }));
      await check('token', 'Access tokens can be created', async () => { const t = await mintToken({ identity: 'doctor', name: 'Doctor', ttl: '1m', grant: { canSubscribe: true } }); return { detail: `${t.length}-character token` }; });
      await check('livekit', 'LiveKit service answers', async () => { const l = await listParticipants(); return l.ok ? { detail: `${l.latencyMs} ms` } : { ok: false, detail: l.error === 'bad-credentials' ? 'LiveKit rejected the API key/secret' : 'Could not reach LiveKit', fix: 'Check the three LiveKit secrets on the Cloudflare Worker.' }; });
      await check('egress', 'Recording service answers', async () => { await egressClient().listEgress({ active: true }); return { detail: 'Recording service is reachable' }; });
      await check('rec-config', 'Recording storage key is set', async () => (recordingConfig() ? { detail: 'Restricted Backblaze key configured' } : { ok: false, detail: 'LIVE_RECORDING_B2_KEY_ID / LIVE_RECORDING_B2_APP_KEY missing', fix: 'Create a Backblaze key limited to the recordings/ folder and add both as secrets on the Cloudflare Worker.' }));
      await check('storage', 'Backblaze storage answers', async () => { const s = await pingStorage(); return s.ok ? { detail: `${s.latencyMs} ms` } : { ok: false, detail: s.configured ? `Backblaze error: ${s.error}` : 'B2 settings missing', fix: 'Check the B2_* secrets on the Cloudflare Worker.' }; });
      await check('firestore', 'Database answers', async () => { await db.doc('liveSettings/public').get(); return { detail: 'Read OK' }; });
      await check('scheduler', 'Background scheduler is running', async () => {
        const h = await db.doc('liveHealth/latest').get();
        const age = h.exists && ts(h.data().at) ? Date.now() - ts(h.data().at) : null;
        return age != null && age < 7 * 60_000 ? { detail: `Last ran ${Math.round(age / 1000)} s ago` } : { ok: false, detail: age == null ? 'Has never run' : `Last ran ${Math.round(age / 60000)} min ago`, fix: 'The scheduler runs on the deployed Cloudflare Worker, once its LiveKit and storage secrets are set.' };
      });
      return json(200, { ok: true, checks, passed: checks.filter(c => c.ok).length, total: checks.length });
    }

    default:
      return json(400, { ok: false, error: 'Unknown action' });
  }
}

export default async function handler(event) {
  return respond('live', handleRequest, event);
}
