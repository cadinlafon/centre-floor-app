// Élan notifications — Cloudflare Worker.
//
//   POST /register-device     { token, deviceId, platform, browser, standalone, enabled?, previousToken? }
//   POST /unregister-device   { token }                     (sign-out, or "turn off on this device")
//   GET  /preferences         → { prefs }
//   PUT  /preferences         { prefs }                     (whitelisted + normalized here)
//   POST /chat-message        { messageId }                 sender only, verified against the message
//   POST /thread-reply        { threadId, replyId }         sender only
//   POST /teacher-chat        { threadId, messageId }       sender only; tells the other person
//   POST /notice-published    { noticeId }                  admins; once per notice, ever
//   POST /live-started        { sessionId }                 admins; once per start
//   POST /admin-event         { type: 'bug-report'|'feature-suggestion'|'absence', id }   the author, once
//   POST /link-preview        { messageId }                 sender only: saves a preview of the first link on the message
//   POST /send                { title, body, audience[], category, link, preview?, requestId }   admins
//   POST /test                send a test push to my devices
//   GET  /health
// Cron (every minute): live reminders + "we're live" backstop, queued server events,
// new access requests / contact messages (every 5 min), and the push outbox.
//
// Every request needs a Firebase ID token (Authorization: Bearer …); roles come from users/{uid}.
import { AuthError, hashId, verifyIdToken } from './google.js';
import { firestore } from './firestore.js';
import { drainOutbox } from './deliver.js';
import { ROSTER_KEY, isMember } from './recipients.js';
import { cache } from './cache.js';
import {
  HttpError, adminSend, chatMessage, drainQueue, linkPreview, liveCron, liveStarted, memberAdminEvent, noticePublished,
  runScheduled, scanSubmissions, settings, teacherChat, testPush, threadReply,
} from './events.js';
import { normalizePrefs } from '../../../src/features/notifications/shared.js';
import { isAdminProfile } from '../../../src/utils/videoVisibility.js';

const MAX_DEVICES_PER_USER = 10;

/** Per-invocation context: env + a fetch that counts subrequests (free plan: 50). */
export function makeContext(env, fetcher = fetch) {
  const ctx = { env, used: 0, limit: Number(env.SUBREQUEST_LIMIT || 50) };
  ctx.http = (url, init) => { ctx.used++; return fetcher(url, init); };
  return ctx;
}

// ── rate limits (per isolate; the event ledger is the hard guarantee against repeats) ─────
const LIMITS = { 'chat-message': 30, 'thread-reply': 30, 'teacher-chat': 30, 'register-device': 10, 'unregister-device': 10, preferences: 20, send: 6, test: 3, 'live-started': 10, 'notice-published': 20, 'admin-event': 20, 'link-preview': 30 };
const buckets = new Map();
export const resetRateLimits = () => buckets.clear();   // tests
function rateLimited(uid, route) {
  const max = LIMITS[route] || 20;
  const key = `${uid}:${route}`;
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.start > 60_000) { buckets.set(key, { start: now, n: 1 }); if (buckets.size > 5000) buckets.clear(); return false; }
  b.n++;
  return b.n > max;
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function corsHeaders(env, origin) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && (allowed.includes(origin) || (env.ALLOW_LOCALHOST === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)));
  return ok ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400', vary: 'origin' } : { vary: 'origin' };
}
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

async function readBody(request) {
  const text = await request.text();
  if (text.length > 16_384) throw new HttpError(413, 'Request too large.');
  if (!text) return {};
  try { const b = JSON.parse(text); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* fall through */ }
  throw new HttpError(400, 'Invalid JSON body.');
}

/** Verified caller with their authoritative profile. */
async function caller(ctx, request) {
  const auth = request.headers.get('authorization') || '';
  const { uid } = await verifyIdToken(ctx, auth.startsWith('Bearer ') ? auth.slice(7) : '');
  const profile = await firestore(ctx).get(`users/${uid}`);
  if (!isMember(profile)) {
    // Diagnostics only: why the account wasn't accepted (no names, emails or tokens).
    console.warn('caller refused', profile ? `status=${profile.status ?? '∅'} role=${profile.role ?? '∅'} disabled=${profile.disabled === true}` : 'no users/{uid} profile');
    throw new HttpError(403, 'Your account isn’t approved yet.');
  }
  return { uid, name: profile.name || '', isAdmin: isAdminProfile(profile), profile };
}

// ── devices ──────────────────────────────────────────────────────────────────
const PLATFORMS = ['ios', 'android', 'desktop', 'other'];
const validToken = (t) => typeof t === 'string' && t.length >= 20 && t.length <= 4096 && /^[\w\-:.]+$/.test(t);

async function registerDevice(ctx, me, body) {
  if (!validToken(body.token)) throw new HttpError(400, 'Missing or invalid push token.');
  const deviceId = /^[\w-]{8,64}$/.test(String(body.deviceId || '')) ? body.deviceId : null;
  if (!deviceId) throw new HttpError(400, 'Missing device id.');
  const fs = firestore(ctx);
  const id = await hashId(body.token);
  const now = new Date();
  // Same browser (deviceId) or same token under another doc → replaced: a browser belongs to whoever signed in last.
  const [existing, sameDevice, mine] = await Promise.all([
    fs.get(`notificationDevices/${id}`),
    fs.query('notificationDevices', { where: [['deviceId', '==', deviceId]], limit: 10 }),
    fs.query('notificationDevices', { where: [['uid', '==', me.uid]], limit: 50 }),
  ]);
  const writes = [];
  const drop = new Set(sameDevice.filter(d => d.id !== id).map(d => d.id));
  if (validToken(body.previousToken)) {
    const prev = await hashId(body.previousToken);
    if (prev !== id && mine.some(d => d.id === prev)) drop.add(prev);            // only my own old token
  }
  const keep = mine.filter(d => d.id !== id && !drop.has(d.id)).sort((a, b) => (b.updatedAt?.getTime?.() || 0) - (a.updatedAt?.getTime?.() || 0));
  keep.slice(MAX_DEVICES_PER_USER - 1).forEach(d => drop.add(d.id));
  drop.forEach(d => writes.push({ delete: `notificationDevices/${d}` }));
  writes.push({
    set: `notificationDevices/${id}`,
    data: {
      uid: me.uid, token: body.token, deviceId,
      platform: PLATFORMS.includes(body.platform) ? body.platform : 'other',
      browser: String(body.browser || '').slice(0, 80), standalone: body.standalone === true,
      active: true, enabled: body.enabled !== false,
      isAdmin: me.isAdmin,                                   // informational only; sends re-check the role
      createdAt: existing && existing.uid === me.uid ? existing.createdAt : now, updatedAt: now,
      lastSuccessAt: existing && existing.uid === me.uid ? existing.lastSuccessAt || null : null,
    },
  });
  await fs.commit(writes);
  return { ok: true, deviceDocId: id, enabled: body.enabled !== false };
}

async function unregisterDevice(ctx, me, body) {
  if (!validToken(body.token)) throw new HttpError(400, 'Missing push token.');
  const fs = firestore(ctx);
  const id = await hashId(body.token);
  const d = await fs.get(`notificationDevices/${id}`);
  if (d && d.uid !== me.uid) throw new HttpError(403, 'That device belongs to another account.');
  if (d) await fs.commit([{ delete: `notificationDevices/${id}` }]);
  return { ok: true };
}

// ── router ───────────────────────────────────────────────────────────────────
const ROUTES = {
  'POST /register-device': registerDevice,
  'POST /unregister-device': unregisterDevice,
  'GET /preferences': async (ctx, me) => ({ prefs: normalizePrefs((await firestore(ctx).get(`notificationPrefs/${me.uid}`)) || {}) }),
  'PUT /preferences': async (ctx, me, body) => {
    const prefs = normalizePrefs(body.prefs);
    if (!me.isAdmin) prefs.categories.admin = true;             // not a member-facing switch
    await firestore(ctx).commit([{ set: `notificationPrefs/${me.uid}`, data: { ...prefs, updatedAt: new Date() } }]);
    await cache(ctx).del(ROSTER_KEY);                           // so the change applies right away
    return { prefs };
  },
  'POST /chat-message': chatMessage,
  'POST /thread-reply': threadReply,
  'POST /teacher-chat': teacherChat,
  'POST /notice-published': noticePublished,
  'POST /live-started': liveStarted,
  'POST /admin-event': memberAdminEvent,
  'POST /link-preview': linkPreview,
  'POST /send': adminSend,
  'POST /test': testPush,
};

export async function handleFetch(request, env, fetcher) {
  const origin = request.headers.get('origin');
  const cors = corsHeaders(env, origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: cors['access-control-allow-origin'] ? 204 : 403, headers: cors });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/notifications/, '').replace(/\/$/, '') || '/';
  if (path === '/health') return json(200, { ok: true }, cors);
  if (origin && !cors['access-control-allow-origin']) return json(403, { ok: false, error: 'Origin not allowed.' }, cors);
  const route = ROUTES[`${request.method} ${path}`];
  if (!route) return json(404, { ok: false, error: 'Not found.' }, cors);

  const ctx = makeContext(env, fetcher);
  try {
    const me = await caller(ctx, request);
    const name = path.slice(1);
    if (rateLimited(me.uid, name)) return json(429, { ok: false, error: 'Too many requests — slow down a little.' }, cors);
    const body = request.method === 'GET' ? {} : await readBody(request);
    const result = await route(ctx, me, body);
    return json(200, { ok: true, ...result }, cors);
  } catch (err) {
    if (err instanceof AuthError || err instanceof HttpError) {
      if (err.status !== 401) console.warn('refused', path, err.status, err.message);
      return json(err.status, { ok: false, error: err.message }, cors);
    }
    console.error('notifications error', path, err?.message);       // never logs bodies (chat text)
    return json(500, { ok: false, error: 'Something went wrong sending notifications.' }, cors);
  }
}

/** One cron tick. Each step is independent: one failing doesn't stop the others. */
export async function handleCron(env, fetcher, now = Date.now()) {
  const ctx = makeContext(env, fetcher);
  const log = {};
  const step = async (name, fn) => { try { log[name] = await fn(); } catch (err) { log[name] = { error: err.message }; console.error('cron step failed', name, err?.message); } };
  let cfg = null;
  await step('config', async () => { cfg = await settings(ctx); return 'ok'; });
  if (!cfg) return log;
  await step('live', () => liveCron(ctx, cfg, now));
  await step('scheduled', () => runScheduled(ctx, now));
  const everyFive = Math.floor(now / 60_000) % 5 === 0;
  if (cfg.queuePending || everyFive) {
    await step('queue', async () => {
      const r = await drainQueue(ctx);
      if (!r.length && cfg.queuePending) await firestore(ctx).commit([{ merge: 'notificationSettings/config', data: { queuePending: false }, fields: ['queuePending'] }]);
      return r;
    });
  }
  if (everyFive) await step('submissions', () => scanSubmissions(ctx, cfg));
  if (cfg.outboxPending) await step('outbox', () => drainOutbox(ctx));
  log.subrequests = ctx.used;
  return log;
}

export default {
  fetch: (request, env) => handleFetch(request, env),
  scheduled: (event, env, ctx) => { ctx.waitUntil(handleCron(env, undefined, event.scheduledTime)); },
};
