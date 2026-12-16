// The server's free plan has a daily limit. New sign-ups pause just before it is reached (the
// server says so), and if it is ever used up completely the server stops answering properly.
import { apiUrl } from './serverUrl';

export const DAILY_LIMIT_CODE = 'daily-limit';

/**
 * Over the limit, Cloudflare answers with its own error page, which the browser hides from the
 * app, so the request just "fails". A no-cors request still succeeds if anything answered at all,
 * which tells that apart from being offline or blocked.
 */
export async function serverIsTurningUsAway() {
  if (!import.meta.env.PROD || !navigator.onLine) return false;   // in development this origin isn't allowed anyway
  try {
    await fetch(apiUrl('status'), { mode: 'no-cors', cache: 'no-store' });
    return true;
  } catch {
    return false;
  }
}

/** True when new sign-ups should wait until tomorrow. */
export async function registrationPaused() {
  try {
    const res = await fetch(apiUrl('status'), { cache: 'no-store' });
    if (res.status === 429) return true;
    return Boolean((await res.json()).registrationPaused);
  } catch {
    return serverIsTurningUsAway();
  }
}
