// Every kind of notification, one function each. Each one re-reads the real record
// (message, notice, class…) and checks it, so a caller can only trigger a notification
// for something that genuinely happened — and only once (see claimEvent).
import { claimEvent, deliver, devicesFor } from './deliver.js';
import { firestore, ms } from './firestore.js';
import { admins, byVisibility, except, isMember, loadAdmins, loadMembers, loadPeople, noticeAudience } from './recipients.js';
import { noticeKind, normalizeReminderMinutes } from '../../../src/features/notifications/shared.js';
import { isAdminProfile } from '../../../src/utils/videoVisibility.js';
import { findUrls } from '../../../src/features/chat/text.js';
import { parseThreadId } from '../../../src/features/teacherChat/shared.js';
import { cache } from './cache.js';
import { hashId } from './google.js';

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
  const members = await loadMembers(ctx);
  // @mentioned people get their own push (and an inbox entry) instead of the plain one.
  const mentioned = new Set((Array.isArray(msg.mentions) ? msg.mentions : []).filter(u => typeof u === 'string' && u !== caller.uid).slice(0, 25));
  let mentionStats = null;
  if (mentioned.size) {
    const mEventId = `mention:${msg.id}`;
    const mDocId = await claimEvent(ctx, mEventId, { type: 'chat-mention', by: caller.uid, room: msg.room, title: room.name });
    if (mDocId) {
      mentionStats = await deliver(ctx, {
        eventDocId: mDocId, eventId: mEventId, category: 'mention', title: room.name, body: 'You were mentioned in a message',
        link: appUrl(ctx, `${room.path}?m=${encodeURIComponent(msg.id)}`), tag: `mention-${msg.id}`,
        data: { chatId: msg.room, messageId: msg.id }, recipients: members.filter(p => mentioned.has(p.uid)), urgent: true,
      });
    }
  }
  const recipients = except(members.filter(p => owners.has(p.uid) && !mentioned.has(p.uid)), caller.uid);
  // Kept simple and private: the chat's name and "New message" — never who wrote it or what it says.
  const stats = await deliver(ctx, {
    eventDocId, eventId, category: 'chat', title: room.name, body: 'New message',
    link: appUrl(ctx, room.path), tag: `chat-${msg.room}`,
    data: { chatId: msg.room, messageId: msg.id },
    recipients, devices, inApp: 'none',
  });
  return mentionStats ? { ...stats, mentions: mentionStats } : stats;
}

// ── teacher chat ─────────────────────────────────────────────────────────────
const threadMessage = (ctx, caller, threadId, messageId) => {
  const t = parseThreadId(String(threadId || '').slice(0, 260));
  if (!t || (caller.uid !== t.teacherId && caller.uid !== t.studentId)) throw new HttpError(403, 'Not your conversation.');
  return { ...t, path: `teacherChats/${t.teacherId}__${t.studentId}/messages/${String(messageId || '').replace(/\//g, '').slice(0, 128)}` };
};

/** A private message: tell the other person, and nobody else. Never says what it says. */
export async function teacherChat(ctx, caller, { threadId, messageId }) {
  const t = threadMessage(ctx, caller, threadId, messageId);
  const msg = await firestore(ctx).get(t.path);
  if (!msg) throw new HttpError(404, 'Message not found.');
  if (msg.senderId !== caller.uid) throw new HttpError(403, 'You can only notify about your own messages.');
  if (Date.now() - ms(msg.createdAt) > RECENT_MS) throw new HttpError(400, 'That message is too old to notify about.');
  const toTeacher = caller.uid === t.studentId;
  const title = toTeacher ? 'Student Chat' : 'Teacher Chat';
  const eventId = `direct:${threadId}:${msg.id}`;
  const eventDocId = await claimEvent(ctx, eventId, { type: 'teacher-chat', by: caller.uid, title });
  if (!eventDocId) return { duplicate: true };
  return deliver(ctx, {
    eventDocId, eventId, category: 'direct', title, body: 'New message',
    link: appUrl(ctx, toTeacher ? `/teacher-chat/${encodeURIComponent(t.studentId)}` : '/teacher-chat'), tag: `direct-${threadId}`,
    data: { threadId: String(threadId), messageId: msg.id },
    recipients: await loadPeople(ctx, [toTeacher ? t.teacherId : t.studentId]),
    inApp: { collapseId: `direct-${threadId}` }, urgent: true,      // one rolling entry per conversation
  });
}

// ── link previews ────────────────────────────────────────────────────────────
// The sender asks for a preview of the first link in their message. We fetch the page here
// (never from people's phones), read its title/description/image, and save it on the message,
// so everyone sees the same card. Re-asking after an edit refreshes or removes it.
const PREVIEW_TTL = 24 * 3600;
const MAX_HTML = 200_000;
const BLOCKED_HOST = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i;

function metaFrom(html, pageUrl) {
  const head = html.slice(0, MAX_HTML);
  const attr = (tag, name) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? (m[2] ?? m[3]) : null; };
  const meta = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(m[0], 'property') || attr(m[0], 'name') || '').toLowerCase();
    const content = attr(m[0], 'content');
    if (key && content && !(key in meta)) meta[key] = content;
  }
  const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : '')).replace(/\s+/g, ' ').trim();
  const title = decode(meta['og:title'] || meta['twitter:title'] || /<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1]);
  const description = decode(meta['og:description'] || meta['twitter:description'] || meta.description);
  let image = meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || meta['twitter:image:src'] || '';
  try { image = image ? new URL(decode(image), pageUrl).href : ''; } catch { image = ''; }
  if (!image.startsWith('https://')) image = '';                 // no mixed content
  const site = decode(meta['og:site_name']) || new URL(pageUrl).hostname.replace(/^www\./, '');
  return { title: clip(title, 140), description: clip(description, 220), image: image.slice(0, 600), site: clip(site, 60) };
}

export async function fetchPreview(ctx, url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || BLOCKED_HOST.test(u.hostname) || (u.port && !['80', '443'].includes(u.port)) || u.username || u.password) return null;
  const key = `lp:v1:${await hashId(u.href)}`;
  const kv = cache(ctx);
  const hit = await kv.get(key);
  if (hit) return hit.none ? null : hit;
  let preview = null;
  try {
    const res = await ctx.http(u.href, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; ElanLinkPreview/1.0)', accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout?.(6000) });
    const type = res.headers.get('content-type') || '';
    if (res.ok && /text\/html|application\/xhtml/i.test(type)) {
      // Only the start of the page (where <head> is) is read.
      const reader = res.body.getReader();
      const chunks = []; let size = 0;
      while (size < MAX_HTML) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); size += value.length; }
      reader.cancel().catch(() => {});
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.length; }
      const html = new TextDecoder().decode(bytes);
      const finalUrl = res.url || u.href;
      const m = metaFrom(html, finalUrl);
      if (m.title || m.image) preview = { url: u.href, ...m };
    } else if (res.ok && /^image\//i.test(type) && u.protocol === 'https:') {
      preview = { url: u.href, title: '', description: '', image: u.href, site: u.hostname.replace(/^www\./, '') };
      res.body?.cancel?.();
    }
  } catch { /* unreachable, slow or blocked: no card */ }
  await kv.put(key, preview || { none: true }, preview ? PREVIEW_TTL : 3600);
  return preview;
}

export async function linkPreview(ctx, caller, { messageId, threadId }) {
  const fs = firestore(ctx);
  const path = threadId ? threadMessage(ctx, caller, threadId, messageId).path : `messages/${String(messageId || '').slice(0, 128)}`;
  const msg = await fs.get(path);
  if (!msg) throw new HttpError(404, 'Message not found.');
  if (msg.senderId !== caller.uid) throw new HttpError(403, 'Only the sender can add a preview.');
  const url = findUrls(msg.text)[0] || null;
  const preview = url ? await fetchPreview(ctx, url) : null;
  if (!preview && !msg.linkPreview) return { preview: null };
  await fs.commit([{ merge: path, data: { linkPreview: preview }, fields: ['linkPreview'] }]);
  return { preview };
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
  if (ms(notice.publishAt) > Date.now() + 60_000) throw new HttpError(400, 'This notice isn’t published yet.');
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
  'usage-warning': (d, ctx) => ({ title: 'Daily limit warning', body: `About ${Math.round((d.count || 0) / 1000)},000 of today’s 100,000 server requests are used. New registrations pause at 92,000.`, link: adminUrl(ctx, '/') }),
  'usage-paused': (d, ctx) => ({ title: 'Registrations paused for today', body: 'The server is almost at its daily limit. New sign-ups are asked to try again tomorrow.', link: adminUrl(ctx, '/') }),
  'access-request': (d, ctx) => ({ title: 'New User Access Request', body: `${clip(d.name, 40) || 'Someone'} requested ${d.type === 'online' ? 'online' : 'studio'} access.`, link: adminUrl(ctx, '/access') }),
  'invite-approved': (d, ctx) => ({ title: 'Invitation Approved', body: `${clip(d.name, 40) || 'A user'}’s invitation was approved${d.by ? ` by ${clip(d.by, 30)}` : ''}.`, link: adminUrl(ctx, '/access') }),
  'invite-accepted': (d, ctx) => ({ title: 'Invitation Accepted', body: `${clip(d.name, 40) || 'A new member'} set up their account.`, link: adminUrl(ctx, d.uid ? `/users` : '/users') }),
  'invite-expired': (d, ctx) => ({ title: 'Expired Invitation Used', body: `${clip(d.name, 40) || 'Someone'} tried an expired invite link. Send them a new one.`, link: adminUrl(ctx, '/access') }),
  'invite-error': (d, ctx) => ({ title: 'Invitation Problem', body: `${clip(d.name, 40) || 'A user'}: ${clip(d.reason, 80) || 'their invitation couldn’t be completed.'}`, link: adminUrl(ctx, '/access') }),
  'support-request': (d, ctx) => ({ title: 'New Support Request', body: `${clip(d.name, 40) || 'Someone'} sent a message through the contact form.`, link: adminUrl(ctx, '/billing?tab=messages') }),
  'bug-report': (d, ctx) => ({ title: 'New Bug Report', body: `${clip(d.name, 40) || 'A member'} reported: ${clip(d.title, 60)}`, link: appUrl(ctx, '/report') }),
  'feature-suggestion': (d, ctx) => ({ title: 'New Suggestion', body: `${clip(d.name, 40) || 'A member'} suggested: ${clip(d.title, 60)}`, link: appUrl(ctx, '/report') }),
  absence: (d, ctx) => ({ title: 'Can’t Make It', body: `${clip(d.name, 40) || 'A member'} can’t make ${clip(d.title, 50) || 'class'}${d.when ? ` (${d.when})` : ''}${d.reason ? ` — ${d.reason}` : ''}.`, link: adminUrl(ctx, '/absences') }),
};
const REASONS = { sick: 'sick', travel: 'travelling', work: 'work', family: 'family', other: '' };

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
  const col = { 'bug-report': 'bugReports', 'feature-suggestion': 'featureSuggestions', absence: 'absences' }[type];
  if (!col) throw new HttpError(400, 'Unknown event.');
  const rec = await firestore(ctx).get(`${col}/${String(id || '').slice(0, 220)}`);
  if (!rec) throw new HttpError(404, 'Not found.');
  if (rec.authorId !== caller.uid) throw new HttpError(403, 'Not yours.');
  if (Date.now() - ms(rec.createdAt) > RECENT_MS) throw new HttpError(400, 'Too old.');
  if (type === 'absence') {
    const cfg = await settings(ctx);
    const when = rec.classStart ? new Intl.DateTimeFormat('en-US', { timeZone: cfg.studioTimeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms(rec.classStart))) : '';
    // The id includes when it was sent, so "can't make it" → "can make it" → "can't" alerts again.
    return adminEvent(ctx, type, `${rec.id}:${ms(rec.createdAt)}`, { name: rec.authorName, title: rec.eventTitle, when, reason: REASONS[rec.reason] || '' });
  }
  return adminEvent(ctx, type, rec.id, { name: rec.authorName, title: rec.title });
}

/** Cron: trusted events queued by server/ (notifyQueue.js) (access approvals, redemptions, cancellations). */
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

// ── scheduled items ──────────────────────────────────────────────────────────
const WEEK = 7 * 86400_000;

/**
 * Cron: anything an admin scheduled that is now due. `dueAt` is only set while something is
 * waiting, so one cheap query finds it. It's cleared (or moved a week on) before sending,
 * and every send claims an event id, so nothing can go out twice.
 */
export async function runScheduled(ctx, now = Date.now()) {
  const fs = firestore(ctx);
  const due = await fs.query('scheduledNotifications', { where: [['dueAt', '<=', now]], orderBy: [['dueAt', 'asc']], limit: 3 });
  const out = [];
  for (const item of due) {
    let next = null;
    if (item.repeat === 'weekly') { next = item.dueAt; while (next <= now) next += WEEK; }
    const update = (data) => fs.commit([{ merge: item.path, data, fields: Object.keys(data) }]);
    await update({ dueAt: next, sendAt: next || item.sendAt, status: next ? 'pending' : 'sending' });
    try {
      const result = await sendScheduled(ctx, item);
      await update({ status: next ? 'pending' : 'sent', lastSentAt: new Date(now), error: result?.skipped ? `Not sent: ${result.skipped}` : null });
      out.push({ id: item.id, kind: item.kind });
    } catch (err) {
      await update({ status: next ? 'pending' : 'failed', error: String(err.message || 'Failed').slice(0, 200) });
      out.push({ id: item.id, error: err.message });
    }
  }
  return out;
}

async function sendScheduled(ctx, item) {
  const fs = firestore(ctx);
  if (item.kind === 'notice') {
    const notice = await fs.get(`notices/${String(item.noticeId || '').slice(0, 128)}`);
    if (!notice || notice.active === false || notice.notify === false) return { skipped: 'the announcement was turned off or removed' };
    if (notice.expiresAt && ms(notice.expiresAt) < Date.now()) return { skipped: 'the announcement had expired' };
    return sendNotice(ctx, notice, item.createdBy || 'cron');
  }
  if (item.kind === 'video') {
    const video = await fs.get(`videos/${String(item.videoId || '').slice(0, 128)}`);
    if (!video || video.draft === true || ms(video.publishAt) > Date.now() + 60_000) return { skipped: 'the video isn’t published' };
    const eventId = `video:${video.id}`;
    const eventDocId = await claimEvent(ctx, eventId, { type: 'video-published', by: item.createdBy || 'cron', title: 'New class video' });
    if (!eventDocId) return { duplicate: true };
    return deliver(ctx, {
      eventDocId, eventId, category: 'video', title: 'New class video', body: clip(video.title, 120) || 'A new video is ready to watch.',
      link: appUrl(ctx, `/videos?q=${encodeURIComponent(clip(video.title, 60))}`), tag: `video-${video.id}`, data: { videoId: video.id },
      recipients: byVisibility(await loadMembers(ctx), video.visibleTo || ['all']),
    });
  }
  // An admin's own notification. `createdBy` must still be an admin when it goes out.
  const [by] = await loadPeople(ctx, [item.createdBy]);
  if (!by?.isAdmin) return { skipped: 'the person who scheduled it is no longer an admin' };
  return adminSend(ctx, { uid: by.uid, isAdmin: true, name: item.createdByName || '' }, {
    title: item.title, body: item.body, category: item.category, audience: item.audience, link: item.link,
    requestId: `sch-${item.id}-${Math.floor(Date.now() / 3_600_000)}`.slice(0, 64),
  });
}

// ── admin "send a notification" ──────────────────────────────────────────────
const SEND_CATEGORIES = ['general', 'class', 'notice', 'admin'];
const LINK = /^\/[\w\-/?=&.%]*$/;

export async function adminSend(ctx, caller, body) {
  if (!caller.isAdmin) throw new HttpError(403, 'Admins only.');
  const title = clip(body.title, 80);
  const text = clip(body.body, 240);
  const category = SEND_CATEGORIES.includes(body.category) ? body.category : 'general';
  const visibleTo = category === 'admin' ? ['admins'] : (Array.isArray(body.audience) && body.audience.length ? body.audience.filter(r => typeof r === 'string').slice(0, 50) : ['all']);
  const path = typeof body.link === 'string' && LINK.test(body.link) ? body.link : '/home';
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
