// The Worker's entry point: notifications (index.js), the app's API (api.js) and the
// once-a-minute job (live classes, the daily-limit warning, scheduled notifications).
import { getDb } from '../../../server/lib/server.js';
import { configured, storageConfigured } from '../../../server/lib/liveCore.js';
import { runSchedulerTick } from '../../../server/lib/liveScheduler.js';
import { handleApi } from './api.js';
import { store } from './compat/context.js';
import { handleCron, handleFetch, makeContext } from './index.js';
import { checkUsage, countRequest } from './usage.js';

export async function handleRequest(request, env, execCtx, fetcher) {
  const counted = countRequest(makeContext(env, fetcher)).catch(err => console.error('usage count failed', err.message));
  execCtx?.waitUntil(counted);
  if (new URL(request.url).pathname.startsWith('/api/')) return handleApi(request, env, fetcher);
  return handleFetch(request, env, fetcher);
}

export async function handleScheduled(env, fetcher, now = Date.now()) {
  const ctx = makeContext(env, fetcher);
  const log = {};
  const step = async (name, fn) => { try { log[name] = await fn(); } catch (err) { log[name] = { error: err.message }; console.error('cron step failed', name, err?.message); } };
  // Live classes need LiveKit and storage; until those secrets are set there is nothing to do.
  await step('classes', () => store.run(ctx, () => (configured() && storageConfigured() ? runSchedulerTick(getDb(), now, { lean: true }) : 'not-set-up')));
  await step('usage', () => checkUsage(ctx, now));
  // Notifications get whatever is left of this run's 50 outbound requests.
  const left = Math.max(10, Number(env.SUBREQUEST_LIMIT || 50) - ctx.used);
  await step('notifications', () => handleCron({ ...env, SUBREQUEST_LIMIT: String(left) }, fetcher, now));
  return log;
}

export default {
  fetch: (request, env, ctx) => handleRequest(request, env, ctx),
  scheduled: (event, env, ctx) => { ctx.waitUntil(handleScheduled(env, undefined, event.scheduledTime)); },
};
