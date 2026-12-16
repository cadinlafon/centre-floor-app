// /api/<name> — what the Netlify functions used to do (joining, billing, files, live classes,
// data, calendar). The code is in server/; this adds CORS, the request budget and the
// daily-limit pause. /api/status says whether registration is paused.
import access from '../../../server/functions/access.js';
import billing from '../../../server/functions/billing.js';
import calendar from '../../../server/functions/calendar.js';
import data from '../../../server/functions/data.js';
import live from '../../../server/functions/live.js';
import media from '../../../server/functions/media.js';
import { setRequestProbe } from '../../../server/lib/platform.js';
import { current, store } from './compat/context.js';
import { corsHeaders, makeContext } from './index.js';
import { registrationPaused } from './usage.js';

setRequestProbe(() => current().used);

const HANDLERS = { access, billing, calendar, data, live, media };
export const LIMIT_MESSAGE = 'We have hit our daily limit. Please try again tomorrow.';
const REGISTERING = ['check', 'redeem'];

const reply = (status, body, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

export async function handleApi(request, env, fetcher) {
  const origin = request.headers.get('origin');
  const cors = corsHeaders(env, origin);
  const allowed = Boolean(cors['access-control-allow-origin']);
  if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
  if (origin && !allowed) return reply(403, { ok: false, error: 'Origin not allowed.' }, cors);

  const name = /^\/api\/([\w-]+)\/?$/.exec(new URL(request.url).pathname)?.[1];
  const ctx = makeContext(env, fetcher);
  try {
    if (name === 'status') return reply(200, { ok: true, registrationPaused: await registrationPaused(ctx) }, cors);
    if (!Object.hasOwn(HANDLERS, name || '')) return reply(404, { ok: false, error: 'Not found.' }, cors);

    if (name === 'access' && request.method === 'POST') {
      const { action } = await request.clone().json().catch(() => ({}));
      if (REGISTERING.includes(action) && await registrationPaused(ctx)) return reply(503, { ok: false, code: 'daily-limit', error: LIMIT_MESSAGE }, cors);
    }

    const res = await store.run(ctx, () => HANDLERS[name](request));
    const headers = new Headers(res.headers);
    for (const key of [...headers.keys()]) if (key.startsWith('access-control-')) headers.delete(key);
    Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
    return new Response(res.body, { status: res.status, headers });
  } catch (err) {
    console.error('api error', name, err?.message);
    return reply(500, { ok: false, error: 'Something went wrong. Please try again.' }, cors);
  }
}
