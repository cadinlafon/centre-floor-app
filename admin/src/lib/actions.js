// Every write the Control Center makes to Firestore. The security rules decide who may
// do each one (live managers only); this file just keeps the shapes in one place.

import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, increment, serverTimestamp, setDoc, Timestamp, updateDoc,
} from 'firebase/firestore';
import { auth, db } from '@shared/lib/firebase';
import { announce } from '@shared/lib/notify';

const session = (id) => doc(db, 'liveSessions', id);
const now = () => serverTimestamp();

export function logActivity(type, message, { level = 'info', sessionId = null, actorName = null } = {}) {
  const uid = auth.currentUser?.uid;
  if (!uid) return Promise.resolve();
  return addDoc(collection(db, 'liveActivity'), { type, level, message: String(message).slice(0, 300), sessionId, actorId: uid, actorName: actorName || 'Admin', system: false, at: now() }).catch(() => {});
}

// ── classes ─────────────────────────────────────────────────────────────────
export function normalizeSessionInput(input) {
  const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : null;
  const durationMin = Number(input.durationMin) > 0 ? Math.round(Number(input.durationMin)) : null;
  return {
    title: String(input.title || '').trim().slice(0, 120),
    instructor: input.instructor || '',
    instructorId: input.instructorId || null,
    category: input.category || '',
    description: String(input.description || '').trim().slice(0, 1000),
    visibleTo: input.visibleTo?.includes('all') ? ['all'] : (input.visibleTo?.length ? input.visibleTo : ['all']),
    durationMin,
    autoEnd: Boolean(input.autoEnd && durationMin),
    recordingMode: input.recordingMode || 'auto',          // classes record automatically unless turned off
    chatEnabled: input.chatEnabled !== false,
    questionsEnabled: input.questionsEnabled !== false,
    slowModeSec: Number(input.slowModeSec) || 0,
    scheduledFor: scheduledFor && !Number.isNaN(scheduledFor.getTime()) ? Timestamp.fromDate(scheduledFor) : null,
  };
}

export async function createSession(input, { goLive = false, actorName } = {}) {
  const data = normalizeSessionInput(input);
  const ref = await addDoc(collection(db, 'liveSessions'), {
    ...data,
    status: goLive ? 'live' : 'scheduled',
    startedAt: goLive ? now() : null,
    endsAt: goLive && data.autoEnd ? Timestamp.fromMillis(Date.now() + data.durationMin * 60_000) : null,
    endedAt: null, mutedUids: [], counters: { reconnects: 0, freezes: 0, audioFailures: 0 },
    createdBy: auth.currentUser?.uid || null, createdAt: now(),
  });
  logActivity(goLive ? 'session-started' : 'session-scheduled', `${goLive ? 'Started' : 'Scheduled'} “${data.title}”`, { sessionId: ref.id, actorName });
  if (goLive) announce('/live-started', { sessionId: ref.id });   // "We're live!" push (once per start)
  return ref.id;
}

/** Save the class form: only the known fields are written, so nothing else on the class can be clobbered. */
export function saveClassDetails(id, values) {
  return updateDoc(session(id), { ...normalizeSessionInput(values), updatedAt: now() });
}

/** Change a few named fields (title, chat on/off, slow mode…). */
export const patchSession = (id, partial) => updateDoc(session(id), { ...partial, updatedAt: now() });

/** Scheduled → live. If the class has a length, its end time is set from NOW. */
export async function startScheduledSession(s, { actorName } = {}) {
  await updateDoc(session(s.id), {
    status: 'live', startedAt: now(), endedAt: null, updatedAt: now(),
    endsAt: s.autoEnd && s.durationMin ? Timestamp.fromMillis(Date.now() + s.durationMin * 60_000) : null,
    endingSoon: false, hostOfflineSince: null, hostOfflineAlerted: false, autoRecordingTried: false,
  });
  logActivity('session-started', `Started “${s.title}”`, { sessionId: s.id, actorName });
  announce('/live-started', { sessionId: s.id });
}

export const deleteSession = (id) => deleteDoc(session(id));

/** Extend (or shorten) the end time of a live class. */
export const setEndsAt = (id, ms) => updateDoc(session(id), { endsAt: ms ? Timestamp.fromMillis(ms) : null, endingSoon: false, updatedAt: now() });

// ── messages to viewers ─────────────────────────────────────────────────────
export const postAnnouncement = (id, { text, kind = 'info' }, name) => updateDoc(session(id), { announcement: { text: String(text).slice(0, 240), kind, at: Timestamp.now(), by: name || 'Admin' } });
export const clearAnnouncement = (id) => updateDoc(session(id), { announcement: null });
export const pinMessage = (id, text, name) => updateDoc(session(id), { pinned: text ? { text: String(text).slice(0, 300), by: name || 'Instructor', at: Timestamp.now() } : null });
export const setSegment = (id, label) => updateDoc(session(id), { segment: label ? { label: String(label).slice(0, 80), at: Timestamp.now() } : null });
export const startTimer = (id, { label, durationSec }) => updateDoc(session(id), { timer: { label: String(label || 'Timer').slice(0, 60), durationSec: Math.max(5, Math.round(durationSec)), startedAt: Timestamp.now() } });
export const clearTimer = (id) => updateDoc(session(id), { timer: null });
export const setCaptionsLive = (id, on) => updateDoc(session(id), { captionsOn: Boolean(on) });
export const addCaption = (id, text) => addDoc(collection(db, 'liveSessions', id, 'captions'), { text: String(text).slice(0, 240), createdAt: now() });
export const writeHealth = (id, health) => updateDoc(session(id), { health: { ...health, at: Timestamp.now() }, hostBeatAt: Timestamp.now() });
export const bumpCounter = (id, key) => updateDoc(session(id), { [`counters.${key}`]: increment(1) });

// ── moderation ──────────────────────────────────────────────────────────────
export const muteMember = (id, uid) => updateDoc(session(id), { mutedUids: arrayUnion(uid) });
export const unmuteMember = (id, uid) => updateDoc(session(id), { mutedUids: arrayRemove(uid) });
export const deleteComment = (id, commentId) => deleteDoc(doc(db, 'liveSessions', id, 'comments', commentId));
export const answerQuestion = (id, qid, status, answer = '') => updateDoc(doc(db, 'liveSessions', id, 'questions', qid), { status, answer, answeredAt: now() });
export const lowerHand = (id, uid) => deleteDoc(doc(db, 'liveSessions', id, 'hands', uid));
export const sendInstructorMessage = (id, text, profile) => addDoc(collection(db, 'liveSessions', id, 'comments'), { uid: auth.currentUser.uid, name: profile.name, text: String(text).slice(0, 300), isAdmin: true, createdAt: now() });

// ── polls ───────────────────────────────────────────────────────────────────
export const createPoll = (id, { question, options }) => addDoc(collection(db, 'liveSessions', id, 'polls'), {
  question: String(question).slice(0, 140), options: options.map(o => String(o).slice(0, 60)), status: 'open', createdAt: now(),
});
export const setPollStatus = (id, pid, status) => updateDoc(doc(db, 'liveSessions', id, 'polls', pid), { status });
export const deletePoll = (id, pid) => deleteDoc(doc(db, 'liveSessions', id, 'polls', pid));

// ── settings and instructors ────────────────────────────────────────────────
export const saveSettings = (which, patch) => setDoc(doc(db, 'liveSettings', which), patch, { merge: true });
export const saveInstructor = (id, data) => (id ? setDoc(doc(db, 'instructors', id), data, { merge: true }) : addDoc(collection(db, 'instructors'), data));
export const deleteInstructor = (id) => deleteDoc(doc(db, 'instructors', id));
