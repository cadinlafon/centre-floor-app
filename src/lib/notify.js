import { auth } from './firebase';

// Client for the Cloudflare notifications Worker (workers/notifications). Every call carries
// the signed-in person's Firebase ID token; the Worker decides everything else server-side.
// If VITE_NOTIFY_URL isn't set (e.g. before the Worker is deployed), calls are skipped quietly.
export const NOTIFY_URL = (import.meta.env.VITE_NOTIFY_URL || '').replace(/\/$/, '');
// Same Worker through the Netlify domain (netlify.toml /notify-api/*), for networks that block *.workers.dev.
const FALLBACK_URL = (import.meta.env.VITE_NOTIFY_FALLBACK_URL || '').replace(/\/$/, '');
export const notifyConfigured = () => Boolean(NOTIFY_URL);

const PREF = 'elan:notify-base';
const wait = (ms) => new Promise(r => setTimeout(r, ms));
/** fetch() rejects (TypeError "Load failed" / "Failed to fetch") only when the request never got an answer. */
export const isNetworkError = (err) => err instanceof TypeError || /load failed|failed to fetch|networkerror|network connection/i.test(String(err?.message));

async function reach(path, init) {
  let preferred = null;
  try { preferred = sessionStorage.getItem(PREF); } catch { /* private mode */ }
  const bases = [...new Set([preferred, NOTIFY_URL, FALLBACK_URL].filter(b => b && [NOTIFY_URL, FALLBACK_URL].includes(b)))];
  let last;
  for (const base of bases) {
    // iOS can drop the first request after a system prompt (the app was briefly paused), so retry once.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${base}${path}`, init);
        try { sessionStorage.setItem(PREF, base); } catch { /* fine */ }
        return res;
      } catch (err) {
        last = err;
        if (!isNetworkError(err)) throw err;
        await wait(600 * (attempt + 1));
      }
    }
  }
  throw new Error(`Couldn’t reach the Élan notifications server (${last?.message || 'no connection'}). Check your internet connection — and any content blocker or VPN — then try again.`);
}

export async function callNotify(path, body = {}, { method = 'POST' } = {}) {
  if (!NOTIFY_URL) return { ok: false, skipped: 'not-configured' };
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in.');
  const res = await reach(path, {
    method,
    headers: { authorization: `Bearer ${await user.getIdToken()}`, ...(method === 'GET' ? {} : { 'content-type': 'application/json' }) },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Notifications request failed (${res.status})`);
  return data;
}

/**
 * Fire-and-forget "this just happened" (a chat message, a published notice…). A failed
 * notification must never break the action, so errors are only logged.
 */
export function announce(path, body) {
  callNotify(path, body).catch(err => console.warn('Notification not sent:', err.message));
}
