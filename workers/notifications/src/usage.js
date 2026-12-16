// Cloudflare's free plan stops the Worker after 100,000 requests in a day (it resets at midnight
// UTC). Nothing can run after that, so we count as we go: admins are warned at 80,000 and new
// registrations pause at 92,000, leaving the rest for members and admins.
//
// Counting every request would cost a database write each, so a random 1 in 50 adds 50.
import { firestore } from './firestore.js';
import { adminEvent } from './events.js';

export const DAILY_LIMIT = 100_000;
const setting = (env, name, fallback) => Number(env[name]) || fallback;
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

let seen = { day: '', count: 0, until: 0 };
export const resetUsageCache = () => { seen = { day: '', count: 0, until: 0 }; };

export async function countRequest(ctx) {
  const every = setting(ctx.env, 'USAGE_SAMPLE', 50);
  if (Math.random() * every >= 1) return;
  await firestore(ctx).commit([{ increment: `usage/${today()}`, fields: { count: every } }]);
}

/** Today's count, re-read at most once a minute. */
async function countToday(ctx, now = Date.now()) {
  const day = today(now);
  if (seen.day === day && now < seen.until) return seen.count;
  const count = (await firestore(ctx).get(`usage/${day}`))?.count || 0;
  seen = { day, count, until: now + 60_000 };
  return count;
}

export async function registrationPaused(ctx) {
  try { return (await countToday(ctx)) >= setting(ctx.env, 'DAILY_PAUSE_AT', 92_000); }
  catch (err) { console.error('usage check failed', err.message); return false; }   // never block people by mistake
}

/** Cron: push a warning to admins, once a day for each level. */
export async function checkUsage(ctx, now = Date.now()) {
  const count = await countToday(ctx, now);
  const level = count >= setting(ctx.env, 'DAILY_PAUSE_AT', 92_000) ? 'usage-paused'
    : count >= setting(ctx.env, 'DAILY_WARN_AT', 80_000) ? 'usage-warning' : null;
  if (!level) return { count };
  return { count, alert: level, result: await adminEvent(ctx, level, today(now), { count }) };
}
