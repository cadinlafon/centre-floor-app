// Delivery: in-app records → push to each eligible device → bookkeeping.
//
// Idempotency: every event has an id (e.g. "chat:<messageId>"). claimEvent() creates
// notificationEvents/<hash(id)> with "must not exist", so a retried or repeated event is a no-op.
//
// Budget: the Cloudflare free plan allows 50 outbound requests per invocation and every FCM
// send is one. Pushes that don't fit are written to notificationOutbox and the cron sends them
// within a minute. Failed-but-retryable sends (429/5xx) go there too, with backoff.
import { ConflictError, firestore, ms } from './firestore.js';
import { accessToken, hashId } from './google.js';
import { wantsPush } from '../../../src/features/notifications/shared.js';

const FCM_URL = (project) => `https://fcm.googleapis.com/v1/projects/${project}/messages:send`;
const RESERVE = 4;                 // requests kept back for the bookkeeping writes at the end
const MAX_ATTEMPTS = 5;

export async function claimEvent(ctx, eventId, meta) {
  const id = await hashId(eventId);
  try {
    await firestore(ctx).commit([{ create: `notificationEvents/${id}`, data: { eventId, ...meta, sent: 0, failed: 0, queued: 0, skipped: 0, createdAt: new Date() } }]);
    return id;
  } catch (err) {
    if (err instanceof ConflictError) return null;   // already handled
    throw err;
  }
}

/** One FCM HTTP v1 send. Returns 'sent' | 'invalid' (token is dead) | 'retry' | 'failed'. */
export async function sendPush(ctx, token, msg) {
  const data = Object.fromEntries(Object.entries({
    title: msg.title, body: msg.body, link: msg.link, tag: msg.tag || msg.category, category: msg.category,
    eventId: msg.eventId, itemId: msg.itemId || '',
    // Admin alerts get the Élan logo with the admin badge (Android & desktop; iOS always shows the app icon).
    icon: msg.category === 'admin' ? '/icons/icon-admin-192.png' : '/icons/icon-192.png',
  }).map(([k, v]) => [k, String(v ?? '')]));
  // Data-only web push: the service worker always shows it (iOS requires a visible notification),
  // so we control the text, the tag (replaces older pushes of the same kind) and the click target.
  const message = { token, data, webpush: { headers: { Urgency: msg.urgent ? 'high' : 'normal', TTL: String(msg.ttl || 86400) }, fcm_options: { link: msg.link } } };
  let res;
  try {
    res = await ctx.http(FCM_URL(ctx.env.FIREBASE_PROJECT_ID), {
      method: 'POST', headers: { authorization: `Bearer ${await accessToken(ctx)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message, validate_only: ctx.env.FCM_VALIDATE_ONLY === '1' }),
    });
  } catch { return 'retry'; }
  if (res.ok) return 'sent';
  let code = '';
  try { const b = await res.json(); code = b?.error?.details?.find(d => d.errorCode)?.errorCode || b?.error?.status || ''; } catch { /* ignore */ }
  if (res.status === 404 || code === 'UNREGISTERED' || (res.status === 400 && code === 'INVALID_ARGUMENT')) return 'invalid';
  if (res.status === 403 && code === 'SENDER_ID_MISMATCH') return 'invalid';
  if (res.status === 429 || res.status >= 500) return 'retry';
  return 'failed';
}

const remaining = (ctx) => ctx.limit - ctx.used - RESERVE;

/**
 * Delivers one notification.
 *   recipients  [{ uid, isAdmin, prefs }]   already filtered for eligibility (never the sender)
 *   inApp       'item' (default) | 'none' | { collapseId } (one rolling entry per user, e.g. chat)
 * Returns { sent, failed, queued, skipped, removed }.
 */
export async function deliver(ctx, { eventDocId, eventId, category, title, body, link, data = {}, recipients, inApp = 'item', tag, urgent = false, ttl, pushBodyFor, devices: knownDevices }) {
  const fs = firestore(ctx);
  const now = new Date();
  const stats = { sent: 0, failed: 0, queued: 0, skipped: 0, removed: 0, recipients: recipients.length };
  const itemId = inApp?.collapseId || (await hashId(eventId));

  // 1. In-app notification centre (kept even when the push is off or missed).
  if (inApp !== 'none' && recipients.length) {
    const writes = [];
    for (const r of recipients) {
      const path = `notifications/${r.uid}/items/${itemId}`;
      const item = { category, title, body, link, eventId, data, read: false, createdAt: now };
      if (inApp?.collapseId) {
        writes.push({ merge: path, data: item, fields: Object.keys(item) });
        writes.push({ increment: path, fields: { count: 1 } });
      } else writes.push({ set: path, data: item });
    }
    await fs.commit(writes);
  }

  // 2. Devices of the people who want a push for this category right now.
  const pushTo = recipients.filter(r => wantsPush(r.prefs, category, { isAdmin: r.isAdmin }));
  stats.skipped = recipients.length - pushTo.length;
  const wanted = new Set(pushTo.map(r => r.uid));
  const devices = !pushTo.length ? [] : knownDevices ? knownDevices.filter(d => wanted.has(d.uid)) : await devicesFor(ctx, [...wanted]);
  const prefsByUid = Object.fromEntries(pushTo.map(r => [r.uid, r.prefs]));

  const outbox = [];
  const removed = [];
  const succeeded = [];
  for (const d of devices) {
    const msg = { eventId, category, title, body: pushBodyFor ? pushBodyFor(prefsByUid[d.uid]) : body, link, tag, urgent, itemId, ttl };
    if (remaining(ctx) <= 0) { outbox.push({ d, msg }); continue; }
    const result = await sendPush(ctx, d.token, msg);
    if (result === 'sent') { stats.sent++; succeeded.push(d.id); } else if (result === 'invalid') { stats.removed++; removed.push(d.id); } else if (result === 'retry') outbox.push({ d, msg, attempts: 1 }); else stats.failed++;
  }
  stats.queued = outbox.length;

  // 3. Bookkeeping in one write.
  const writes = [
    ...removed.map(id => ({ delete: `notificationDevices/${id}` })),
    ...succeeded.map(id => ({ merge: `notificationDevices/${id}`, data: { lastSuccessAt: now }, fields: ['lastSuccessAt'] })),
    ...outbox.map(({ d, msg, attempts = 0 }) => ({
      set: `notificationOutbox/${itemId}_${d.id}`,
      data: { eventDocId: eventDocId || null, deviceId: d.id, uid: d.uid, msg, attempts, nextAt: new Date(Date.now() + (attempts ? 60_000 : 0)), createdAt: now },
    })),
  ];
  if (outbox.length) writes.push({ merge: 'notificationSettings/config', data: { outboxPending: true }, fields: ['outboxPending'] });
  if (eventDocId) writes.push({ merge: `notificationEvents/${eventDocId}`, data: { ...stats, status: outbox.length ? 'sending' : 'done', title, category, sentAt: now }, fields: ['sent', 'failed', 'queued', 'skipped', 'removed', 'recipients', 'status', 'title', 'category', 'sentAt'] });
  await fs.commit(writes);
  return stats;
}

/** Active, enabled devices of these users. One query for all devices (a studio has few). */
export async function devicesFor(ctx, uids = null) {
  const want = uids && new Set(uids);
  const all = await firestore(ctx).query('notificationDevices', { where: [['active', '==', true]] });
  return all.filter(d => (!want || want.has(d.uid)) && d.enabled !== false && d.token);
}

/** Cron: sends queued pushes that are due, as many as the budget allows. */
export async function drainOutbox(ctx) {
  const fs = firestore(ctx);
  const due = await fs.query('notificationOutbox', { where: [['nextAt', '<=', new Date()]], orderBy: [['nextAt', 'asc']], limit: Math.max(1, remaining(ctx) - 2) });
  if (!due.length) {
    await fs.commit([{ merge: 'notificationSettings/config', data: { outboxPending: false }, fields: ['outboxPending'] }]);
    return { sent: 0, left: 0 };
  }
  const devices = await fs.getMany([...new Set(due.map(o => `notificationDevices/${o.deviceId}`))]);
  const writes = [];
  const perEvent = {};
  const bump = (id, k) => { if (!id) return; perEvent[id] = perEvent[id] || { sent: 0, failed: 0, queued: 0, removed: 0 }; perEvent[id][k]++; };
  let sent = 0;
  for (const o of due) {
    if (remaining(ctx) <= 0) break;
    const d = devices[`notificationDevices/${o.deviceId}`];
    writes.push({ delete: o.path });
    bump(o.eventDocId, 'queued');
    if (!d || d.active === false || d.enabled === false || d.uid !== o.uid) continue;   // device gone or changed hands
    const result = await sendPush(ctx, d.token, o.msg);
    if (result === 'sent') { sent++; bump(o.eventDocId, 'sent'); writes.push({ merge: d.path, data: { lastSuccessAt: new Date() }, fields: ['lastSuccessAt'] }); } else if (result === 'invalid') { bump(o.eventDocId, 'removed'); writes.push({ delete: d.path }); } else if (result === 'retry' && (o.attempts || 0) + 1 < MAX_ATTEMPTS) {
      writes.pop(); // keep it, with backoff
      writes.push({ merge: o.path, data: { attempts: (o.attempts || 0) + 1, nextAt: new Date(Date.now() + 2 ** (o.attempts || 0) * 60_000) }, fields: ['attempts', 'nextAt'] });
      perEvent[o.eventDocId] && perEvent[o.eventDocId].queued--;
    } else bump(o.eventDocId, 'failed');
  }
  for (const [id, c] of Object.entries(perEvent)) {
    writes.push({ increment: `notificationEvents/${id}`, fields: { sent: c.sent, failed: c.failed, removed: c.removed, queued: -c.queued } });
  }
  await fs.commit(writes);
  return { sent, left: due.length - sent };
}

export const toMs = ms;
