// Every kind of notification, one function each. Each one re-reads the real record
// (message, notice, class…) and checks it, so a caller can only trigger a notification
// for something that genuinely happened — and only once (see claimEvent).
import { claimEvent, deliver, devicesFor } from './deliver.js';
import { firestore, ms } from './firestore.js';
import { admins, byVisibility, except, isMember, loadAdmins, loadMembers, loadPeople, noticeAudience } from './recipients.js';
import { noticeKind, normalizeReminderMinutes } from '../../../src/features/notifications/shared.js';
import { isAdminProfile } from '../../../src/utils/videoVisibility.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const CHAT_ROOMS = { 'class-chat': { name: 'Class Chat', path: '/class-chat' } };
const RECENT_MS = 10 * 60_000;      // events must be about something that just happened
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const appUrl = (ctx, path) => `${(ctx.env.APP_URL || 'https://centerfloorfitness.web.app').replace(/\/$/, '')}${path}`;
const adminUrl = (ctx, path) => `${(ctx.env.ADMIN_URL || 'https://admin-elanfitness.web.app').replace(/\/$/, '')}${path}`;

async function settings(ctx) {
  const s = (await firestore(ctx).get('notificationSettings/config')) || {};
  return { ...s, liveReminderMinutes: normalizeReminderMinutes(s.liveReminderMinutes), studioTimeZone: s.studioTimeZone || ctx.env.STUDIO_TIME_ZONE || 'America/Phoenix' };
}
const fmtTime = (when, timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(when));

// ── chat ─────────────────────────────────────────────────────────────────────
export async function chatMessage(ctx, caller, { messageId }) {
  const fs = firestore(ctx);
  const msg = await fs.get(`messages/${String(messageId || '').slice(0, 128)}`);
  if (!msg) throw new HttpError(404, 'Message not found.');
  if (msg.senderId !== caller.uid) throw new HttpError(403, 'You can only notify about your own messages.');
  if (msg.type === 'system') return { skipped: 'system' };
  const room = CHAT_ROOMS[msg.room];
  if (!room) throw new HttpError(400, 'Unknown chat.');
  if (Date.now() - ms(msg.createdAt) > RECENT_MS) throw new HttpError(400, 'That message is too old to notify about.');

  const eventId = `chat:${msg.id}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'chat-message', by: caller.uid, room: msg.room, title: room.name });
  if (!eventDocId) return { duplicate: true };
  // Everyone who can read this chat (approved members + admins), except the sender — but chat is
  // frequent, so only people with a push device are looked up, and there's no in-app entry
  // (the chat's own unread badges cover that). Keeps Firestore reads/writes per message small.
  const devices = await devicesFor(ctx);
  const owners = new Set(devices.map(d => d.uid));
  const recipients = except((await loadMembers(ctx)).filter(p => owners.has(p.uid)), caller.uid);
  // Kept simple and private: the chat's name and "New message" — never who wrote it or what it says.
  return deliver(ctx, {
    eventDocId, eventId, category: 'chat', title: room.name, body: 'New message',
    link: appUrl(ctx, room.path), tag: `chat-${msg.room}`,
    data: { chatId: msg.room, messageId: msg.id },
    recipients, devices, inApp: 'none',
  });
}

export async function threadReply(ctx, caller, { threadId, replyId }) {
  const fs = firestore(ctx);
  const tid = String(threadId || '').slice(0, 128);
  const [thread, reply] = await Promise.all([fs.get(`chatThreads/${tid}`), fs.get(`chatThreads/${tid}/replies/${String(replyId || '').slice(0, 128)}`)]);
  if (!thread || !reply) throw new HttpError(404, 'Thread reply not found.');
  if (reply.senderId !== caller.uid) throw new HttpError(403, 'You can only notify about your own replies.');
  const room = CHAT_ROOMS[thread.room];
  if (!room) throw new HttpError(400, 'Unknown chat.');
  if (Date.now() - ms(reply.createdAt) > RECENT_MS) throw new HttpError(400, 'That reply is too old to notify about.');

  const eventId = `thread:${tid}:${reply.id}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'thread-reply', by: caller.uid, room: thread.room, title: room.name });
  if (!eventDocId) return { duplicate: true };
  // Followers: who started the thread, who wrote the original message, and everyone who replied.
  const replies = await fs.query('replies', { parent: `chatThreads/${tid}`, limit: 300 });
  const followers = [thread.createdBy, thread.rootSenderId, ...replies.map(r => r.senderId)];
  let recipients = except(await loadPeople(ctx, followers), caller.uid);
  if (thread.hidden) recipients = admins(recipients);          // hidden threads are admin-only
  return deliver(ctx, {
    eventDocId, eventId, category: 'thread', title: room.name, body: 'New reply',
    link: appUrl(ctx, `${room.path}?thread=${encodeURIComponent(tid)}`), tag: `thread-${tid}`,
    data: { chatId: thread.room, threadId: tid, messageId: thread.rootMessageId || tid, replyId: reply.id },
    recipients,
  });
}

// ── notices ──────────────────────────────────────────────────────────────────
export async function noticePublished(ctx, caller, { noticeId }) {
  if (!caller.isAdmin) throw new HttpError(403, 'Admins only.');
  const notice = await firestore(ctx).get(`notices/${String(noticeId || '').slice(0, 128)}`);
  if (!notice) throw new HttpError(404, 'Notice not found.');
  if (notice.active === false) throw new HttpError(400, 'This notice isn’t active.');
  if (notice.expiresAt && ms(notice.expiresAt) < Date.now()) throw new HttpError(400, 'This notice has expired.');
  if (notice.notify === false) return { skipped: 'notify-off' };
  return sendNotice(ctx, notice, caller.uid);
}

async function sendNotice(ctx, notice, by) {
  // One notification per notice, ever: editing, re-saving or re-enabling it never sends again.
  const eventId = `notice:${notice.id}`;
  const kind = noticeKind(notice.kind);
  const eventDocId = await claimEvent(ctx, eventId, { type: 'notice-published', by, title: kind.title });
  if (!eventDocId) return { duplicate: true };
  const recipients = noticeAudience(await loadMembers(ctx), notice.audience || 'all');
  return deliver(ctx, {
    eventDocId, eventId, category: notice.kind === 'cancellation' || notice.kind === 'schedule' ? 'class' : 'notice',
    title: kind.title, body: clip(notice.title, 90) ? `${clip(notice.title, 90)} — tap to read more.` : 'A new announcement has been published. Tap to read more.',
    link: appUrl(ctx, `/home?notice=${encodeURIComponent(notice.id)}`), tag: `notice-${notice.id}`,
    data: { noticeId: notice.id, noticeTitle: clip(notice.title, 120), noticeCategory: kind.id }, recipients, urgent: notice.kind === 'important',
  });
}

// ── live classes ─────────────────────────────────────────────────────────────
const liveEligible = (people, s) => byVisibility(people, s.visibleTo || ['all']);

export async function liveStarted(ctx, caller, { sessionId }) {
  if (caller && !caller.isAdmin) throw new HttpError(403, 'Only admins start live classes.');
  const s = await firestore(ctx).get(`liveSessions/${String(sessionId || '').slice(0, 128)}`);
  if (!s) throw new HttpError(404, 'Class not found.');
  if (s.status !== 'live') throw new HttpError(400, 'That class isn’t live.');
  return sendLiveStarted(ctx, s, caller?.uid || 'cron');
}

async function sendLiveStarted(ctx, s, by) {
  const startedMs = ms(s.startedAt);
  if (!startedMs || Date.now() - startedMs > 30 * 60_000) return { skipped: 'stale' };
  const eventId = `live-started:${s.id}:${startedMs}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'live-started', by, title: 'We’re Live!' });
  await firestore(ctx).commit([{ merge: `liveSessions/${s.id}`, data: { pushStartedFor: startedMs }, fields: ['pushStartedFor'] }]);
  if (!eventDocId) return { duplicate: true };
  return deliver(ctx, {
    eventDocId, eventId, category: 'liveStarted', title: 'We’re Live!',
    body: `${clip(s.title, 60) || 'Your fitness session'} has started. Join now!`, link: appUrl(ctx, `/live?session=${encodeURIComponent(s.id)}`), tag: `live-${s.id}`,
    data: { sessionId: s.id, sessionTitle: clip(s.title, 120), scheduledFor: s.scheduledFor ? new Date(ms(s.scheduledFor)).toISOString() : '', startedAt: new Date(startedMs).toISOString() },
    recipients: liveEligible(await loadMembers(ctx), s), urgent: true, inApp: 'item', ttl: 30 * 60,
  });
}

/** Cron: "starting soon" reminders, and a backstop for "we're live" if the admin app's call was lost. */
export async function liveCron(ctx, cfg, now = Date.now()) {
  const fs = firestore(ctx);
  const minutes = cfg.liveReminderMinutes;
  const horizon = new Date(now + (Math.max(...minutes) + 2) * 60_000);
  const [soon, live] = await Promise.all([
    fs.query('liveSessions', { where: [['status', '==', 'scheduled'], ['scheduledFor', '>', new Date(now)], ['scheduledFor', '<=', horizon]], limit: 10 }),
    fs.query('liveSessions', { where: [['status', '==', 'live']], limit: 5 }),
  ]);
  const out = [];
  let members = null;
  const people = async () => (members ||= await loadMembers(ctx));
  for (const s of soon) {
    if (s.draft === true || s.published === false) continue;
    const at = ms(s.scheduledFor);
    // The reminder that's due now is the smallest interval already reached. If the cron was late
    // and two are due, only the nearer one goes out — never a stale "starts in 30 minutes".
    const due = minutes.filter(m => now >= at - m * 60_000).sort((a, b) => a - b)[0];
    if (!due) continue;
    const key = `${due}@${at}`;                                  // rescheduling changes `at` → fresh reminders
    if (s.pushReminders?.[key]) continue;
    const eventId = `live-reminder:${s.id}:${due}:${at}`;
    const eventDocId = await claimEvent(ctx, eventId, { type: 'live-reminder', by: 'cron', title: 'Live Session Starting Soon!' });
    const mark = Object.fromEntries(minutes.filter(m => m >= due).map(m => [`${m}@${at}`, true]));
    await fs.commit([{ merge: `liveSessions/${s.id}`, data: { pushReminders: mark }, fields: Object.keys(mark).map(k => `pushReminders.${k}`) }]);
    if (!eventDocId) continue;
    const left = Math.max(1, Math.round((at - now) / 60_000));
    out.push(await deliver(ctx, {
      eventDocId, eventId, category: 'liveSoon', title: 'Live Session Starting Soon!',
      body: `${clip(s.title, 60) || 'Your Élan Fitness live session'} starts in ${left} minute${left === 1 ? '' : 's'} (${fmtTime(at, cfg.studioTimeZone)}).`,
      link: appUrl(ctx, `/live?session=${encodeURIComponent(s.id)}`), tag: `live-${s.id}`, urgent: true,
      ttl: Math.max(60, Math.round((at - now) / 1000)),          // useless once the class has started
      data: { sessionId: s.id, sessionTitle: clip(s.title, 120), scheduledFor: new Date(at).toISOString(), minutesBefore: String(due) },
      recipients: liveEligible(await people(), s),
    }));
  }
  for (const s of live) {
    if (s.pushStartedFor && s.pushStartedFor === ms(s.startedAt)) continue;
    out.push(await sendLiveStarted(ctx, s, 'cron'));
  }
  return out;
}

async function liveCancelled(ctx, { sessionId }) {
  const s = await firestore(ctx).get(`liveSessions/${String(sessionId || '').slice(0, 128)}`);
  if (!s || s.status !== 'cancelled') return { skipped: 'not-cancelled' };
  const at = ms(s.scheduledFor);
  // Only worth a push if the class hasn't happened yet and is within the next week.
  if (!at || at < Date.now() - 15 * 60_000 || at > Date.now() + 7 * 86400_000) return { skipped: 'not-soon' };
  const cfg = await settings(ctx);
  const eventId = `live-cancelled:${s.id}:${at}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'live-cancelled', by: 'server', title: 'Class Cancelled' });
  if (!eventDocId) return { duplicate: true };
  const day = new Intl.DateTimeFormat('en-US', { timeZone: cfg.studioTimeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at));
  return deliver(ctx, {
    eventDocId, eventId, category: 'class', title: 'Class Cancelled',
    body: `${clip(s.title, 60) || 'A live class'} (${day}) has been cancelled.${s.cancelReason ? ` ${clip(s.cancelReason, 80)}` : ''}`,
    link: appUrl(ctx, '/schedule'), tag: `live-${s.id}`, data: { sessionId: s.id, scheduledFor: new Date(at).toISOString() },
    recipients: liveEligible(await loadMembers(ctx), s),
  });
}

// ── admin alerts ─────────────────────────────────────────────────────────────
const ADMIN_EVENTS = {
  'access-request': (d, ctx) => ({ title: 'New User Access Request', body: `${clip(d.name, 40) || 'Someone'} requested ${d.type === 'online' ? 'online' : 'studio'} access.`, link: adminUrl(ctx, '/access') }),
  'invite-approved': (d, ctx) => ({ title: 'Invitation Approved', body: `${clip(d.name, 40) || 'A user'}’s invitation was approved${d.by ? ` by ${clip(d.by, 30)}` : ''}.`, link: adminUrl(ctx, '/access') }),
  'invite-accepted': (d, ctx) => ({ title: 'Invitation Accepted', body: `${clip(d.name, 40) || 'A new member'} set up their account.`, link: adminUrl(ctx, d.uid ? `/users` : '/users') }),
  'invite-expired': (d, ctx) => ({ title: 'Expired Invitation Used', body: `${clip(d.name, 40) || 'Someone'} tried an expired invite link. Send them a new one.`, link: adminUrl(ctx, '/access') }),
  'invite-error': (d, ctx) => ({ title: 'Invitation Problem', body: `${clip(d.name, 40) || 'A user'}: ${clip(d.reason, 80) || 'their invitation couldn’t be completed.'}`, link: adminUrl(ctx, '/access') }),
  'support-request': (d, ctx) => ({ title: 'New Support Request', body: `${clip(d.name, 40) || 'Someone'} sent a message through the contact form.`, link: adminUrl(ctx, '/billing?tab=messages') }),
  'bug-report': (d, ctx) => ({ title: 'New Bug Report', body: `${clip(d.name, 40) || 'A member'} reported: ${clip(d.title, 60)}`, link: appUrl(ctx, '/report') }),
  'feature-suggestion': (d, ctx) => ({ title: 'New Suggestion', body: `${clip(d.name, 40) || 'A member'} suggested: ${clip(d.title, 60)}`, link: appUrl(ctx, '/report') }),
};

/** Admin-only: recipients are re-checked against users/{uid}.role at send time. */
export async function adminEvent(ctx, type, id, data) {
  const make = ADMIN_EVENTS[type];
  if (!make) return { skipped: 'unknown-type' };
  if (ctx.env.ADMIN_EVENTS_OFF?.split(',').includes(type)) return { skipped: 'disabled' };
  const eventId = `admin:${type}:${id}`;
  const { title, body, link } = make(data || {}, ctx);
  const eventDocId = await claimEvent(ctx, eventId, { type: `admin:${type}`, by: 'server', title, adminOnly: true });
  if (!eventDocId) return { duplicate: true };
  return deliver(ctx, { eventDocId, eventId, category: 'admin', title, body, link, tag: `admin-${type}`, data: { type, recordId: String(id) }, recipients: await loadAdmins(ctx), urgent: true });
}

/** Members tell us about a bug report / suggestion they just filed (verified against the record). */
export async function memberAdminEvent(ctx, caller, { type, id }) {
  const col = { 'bug-report': 'bugReports', 'feature-suggestion': 'featureSuggestions' }[type];
  if (!col) throw new HttpError(400, 'Unknown event.');
  const rec = await firestore(ctx).get(`${col}/${String(id || '').slice(0, 128)}`);
  if (!rec) throw new HttpError(404, 'Not found.');
  if (rec.authorId !== caller.uid) throw new HttpError(403, 'Not yours.');
  if (Date.now() - ms(rec.createdAt) > RECENT_MS) throw new HttpError(400, 'Too old.');
  return adminEvent(ctx, type, rec.id, { name: rec.authorName, title: rec.title });
}

/** Cron: trusted events queued by the Netlify functions (access approvals, redemptions, cancellations). */
export async function drainQueue(ctx) {
  const fs = firestore(ctx);
  const items = await fs.query('notificationQueue', { orderBy: [['createdAt', 'asc']], limit: 5 });
  const out = [];
  for (const q of items) {
    await fs.commit([{ delete: q.path }]);                      // at-most-once; the event id also dedupes
    if (q.type === 'live-cancelled') out.push(await liveCancelled(ctx, q.data || {}));
    else out.push(await adminEvent(ctx, q.type, q.data?.id || q.id, q.data || {}));
  }
  return out;
}

/** Cron: new public submissions (no sign-in, so they can't call us) → admin alerts. */
export async function scanSubmissions(ctx, cfg) {
  const fs = firestore(ctx);
  const cursors = cfg.cursors || {};
  const now = new Date();
  const sources = [
    { key: 'accessRequests', field: 'requestedAt', type: 'access-request', data: (r) => ({ name: r.name, type: r.type }) },
    { key: 'contactMessages', field: 'createdAt', type: 'support-request', data: (r) => ({ name: r.name }) },
  ];
  const out = [];
  const next = {};
  for (const src of sources) {
    const since = cursors[src.key] ? new Date(ms(cursors[src.key])) : null;
    if (!since) { next[src.key] = now; continue; }                // first run: start from now, don't replay history
    const rows = await fs.query(src.key, { where: [[src.field, '>', since]], orderBy: [[src.field, 'asc']], limit: 10 });
    for (const r of rows) {
      if (src.key === 'accessRequests' && r.status !== 'pending') continue;
      out.push(await adminEvent(ctx, src.type, r.id, src.data(r)));
    }
    if (rows.length) next[src.key] = rows[rows.length - 1][src.field];
  }
  if (Object.keys(next).length) {
    await fs.commit([{ merge: 'notificationSettings/config', data: { cursors: next }, fields: Object.keys(next).map(k => `cursors.${k}`) }]);
  }
  return out;
}

// ── admin "send a notification" ──────────────────────────────────────────────
const SEND_CATEGORIES = ['general', 'class', 'notice', 'admin'];

export async function adminSend(ctx, caller, body) {
  if (!caller.isAdmin) throw new HttpError(403, 'Admins only.');
  const title = clip(body.title, 80);
  const text = clip(body.body, 240);
  const category = SEND_CATEGORIES.includes(body.category) ? body.category : 'general';
  const visibleTo = category === 'admin' ? ['admins'] : (Array.isArray(body.audience) && body.audience.length ? body.audience.filter(r => typeof r === 'string').slice(0, 50) : ['all']);
  const path = typeof body.link === 'string' && /^\/[\w\-/?=&.%]*$/.test(body.link) ? body.link : '/home';
  if (!title || !text) throw new HttpError(400, 'Add a title and a message.');
  const recipients = category === 'admin' ? await loadAdmins(ctx) : byVisibility(await loadMembers(ctx), visibleTo);
  if (body.preview) {
    return { preview: true, recipients: recipients.length, withPush: recipients.filter(r => r.prefs?.enabled !== false).length, title, body: text, category, link: appUrl(ctx, path) };
  }
  const key = String(body.requestId || '').slice(0, 64);
  if (!/^[\w-]{8,64}$/.test(key)) throw new HttpError(400, 'Missing request id.');
  const eventId = `send:${caller.uid}:${key}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'admin-send', by: caller.uid, byName: caller.name || '', title, body: text, audience: visibleTo, adminOnly: category === 'admin' });
  if (!eventDocId) return { duplicate: true };
  return deliver(ctx, { eventDocId, eventId, category, title, body: text, link: appUrl(ctx, path), tag: `send-${key}`, data: { sentBy: caller.name || '' }, recipients });
}

/** A test push to the caller's own devices. */
export async function testPush(ctx, caller) {
  const [me] = await loadPeople(ctx, [caller.uid]);
  if (!me) throw new HttpError(403, 'Your account isn’t approved yet.');
  const eventId = `test:${caller.uid}:${Math.floor(Date.now() / 30_000)}`;   // at most one every 30 s
  const eventDocId = await claimEvent(ctx, eventId, { type: 'test', by: caller.uid, title: 'Test notification' });
  if (!eventDocId) return { duplicate: true };
  return deliver(ctx, {
    eventDocId, eventId, category: 'general', title: 'Test notification', body: 'Push notifications are working on this device. 🎉', link: appUrl(ctx, '/notifications'),
    tag: 'test', recipients: [{ ...me, prefs: { ...me.prefs, enabled: true, quietHours: { enabled: false }, categories: { general: true } } }], inApp: 'none',
  });
}

export { settings, sendNotice, isMember, isAdminProfile };
