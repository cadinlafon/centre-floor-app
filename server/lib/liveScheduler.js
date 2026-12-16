// What runs every minute for Élan Live. Every step is safe to repeat: finishing a
// class, raising an alert and starting a recording each check what already happened first.

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  configured, listParticipants, summarize, finalizeSession, logActivity, startRecording, syncRecordings,
  recordingConfig, pingStorage, egressClient,
} from './liveCore.js';
import { HOST_OFFLINE_GRACE_MS } from '../../src/features/live/shared/constants.js';

const ENDING_SOON_MS = 5 * 60_000;
const HEALTH_EVERY_MINUTES = 5;
const HOST_STALE_MS = 30 * 60_000;       // nobody broadcasting for this long → end the class
const MISSED_AFTER_MS = 6 * 60 * 60_000; // a scheduled class that never started

const ms = (v) => (v?.toMillis ? v.toMillis() : v ?? null);

/** `lean` skips the LiveKit and storage checks on quiet minutes (nobody on air), to spare requests. */
export async function runSchedulerTick(db, now = Date.now(), { lean = false } = {}) {
  const started = Date.now();
  const actions = [];
  const health = { livekit: { configured: configured() } };
  const liveSnap = await db.collection('liveSessions').where('status', '==', 'live').get();
  const checkHealth = !lean || !liveSnap.empty || Math.floor(now / 60_000) % HEALTH_EVERY_MINUTES === 0;

  // 1) Look at LiveKit once; every step below reuses it.
  let list = { ok: false, participants: [] };
  if (configured() && checkHealth) {
    list = await listParticipants();
    health.livekit = { configured: true, reachable: list.ok, latencyMs: list.latencyMs, error: list.error || null, ...(list.ok ? { participants: summarize(list).viewers } : {}) };
  }
  const status = list.ok ? summarize(list) : null;

  // 2) Classes that are on air.
  for (const d of liveSnap.docs) {
    const session = { id: d.id, ...d.data() };
    const endsAt = ms(session.endsAt);

    if (endsAt && now >= endsAt) {
      if (await finalizeSession(db, session.id, { reason: 'scheduled-end' })) actions.push(`ended:${session.id}`);
      continue;
    }
    if (endsAt && endsAt - now <= ENDING_SOON_MS && !session.endingSoon) {
      await d.ref.update({ endingSoon: true, endingSoonAt: Timestamp.fromMillis(now) });
      actions.push(`ending-soon:${session.id}`);
    }
    if (!status) continue; // can't judge the host without LiveKit

    // Host watchdog: alert once after a short grace period, end the class if they never come back.
    if (status.hostConnected) {
      if (session.hostOfflineSince) {
        await d.ref.update({ hostOfflineSince: null, hostOfflineAlerted: false });
        await logActivity(db, { type: 'host-back', message: `Broadcaster reconnected to “${session.title}”`, sessionId: session.id });
        actions.push(`host-back:${session.id}`);
      }
    } else {
      const since = ms(session.hostOfflineSince);
      if (!since) {
        await d.ref.update({ hostOfflineSince: Timestamp.fromMillis(now), hostOfflineAlerted: false });
        actions.push(`host-offline-start:${session.id}`);
      } else {
        if (now - since >= HOST_OFFLINE_GRACE_MS && !session.hostOfflineAlerted) {
          await d.ref.update({ hostOfflineAlerted: true });
          await logActivity(db, { type: 'host-offline', level: 'error', message: `The broadcast for “${session.title}” went offline`, sessionId: session.id });
          actions.push(`host-offline-alert:${session.id}`);
        }
        if (now - since >= HOST_STALE_MS && (await finalizeSession(db, session.id, { reason: 'host-offline-timeout' }))) {
          actions.push(`ended-stale:${session.id}`);
          continue;
        }
      }
    }

    // Automatic recording: start once, as soon as video is flowing.
    if (session.recordingMode === 'auto' && status.live && !session.autoRecordingTried && recordingConfig()) {
      await d.ref.update({ autoRecordingTried: true });
      try { await startRecording(db, session, null); actions.push(`recording-started:${session.id}`); }
      catch (err) { await logActivity(db, { type: 'recording-failed', level: 'error', message: `Automatic recording couldn't start: ${err.message}`, sessionId: session.id }); }
    }
  }

  // 3) Scheduled classes that never happened.
  const scheduledSnap = await db.collection('liveSessions').where('status', '==', 'scheduled').get();
  for (const d of scheduledSnap.docs) {
    const when = ms(d.data().scheduledFor);
    if (when && now - when > MISSED_AFTER_MS) {
      await d.ref.update({ status: 'ended', missed: true, endReason: 'missed', endedAt: FieldValue.serverTimestamp() });
      await logActivity(db, { type: 'session-missed', level: 'warn', message: `“${d.data().title}” was scheduled but never started`, sessionId: d.id });
      actions.push(`missed:${d.id}`);
    }
  }

  // 4) Recordings that finished (or failed) since the last tick.
  let recordingsUpdated = 0;
  if (configured()) { try { recordingsUpdated = await syncRecordings(db); } catch (err) { console.error('syncRecordings:', err.message); } }

  // 5) Health snapshot for the Infrastructure page.
  if (!checkHealth) return { actions, recordingsUpdated };
  let egress = { reachable: false };
  if (configured()) { try { egress = { reachable: true, active: (await egressClient().listEgress({ active: true })).length }; } catch { /* reported as unreachable */ } }
  health.egress = egress;
  health.storage = await pingStorage();
  await db.doc('liveHealth/latest').set({ at: FieldValue.serverTimestamp(), tickMs: Date.now() - started, ...health, actions: actions.length, recordingsUpdated });

  return { actions, recordingsUpdated };
}
