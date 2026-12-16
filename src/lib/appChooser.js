// Admins get "Member App or Admin?" when the app is opened fresh: after it was closed, or after
// being away for a while. Opening it from a notification goes straight to that page instead.
//
// Élan Admin is served from the same address at /studio, so switching stays inside the installed
// app (another site would open with Safari's bars) and you're already signed in.

export const STUDIO_PATH = '/studio';
export const AWAY_MS = 30 * 60_000;

const CHOSEN = 'elan:app-chosen';        // sessionStorage: forgotten when the app is closed
const LEFT_AT = 'elan:left-at';          // localStorage: when the app was last put away
const PENDING_CACHE = 'elan-nav';        // written by push-handler.js when a notification is tapped
const PENDING_KEY = '/__pending-link';

const read = (store, key) => { try { return window[store].getItem(key); } catch { return null; } };
const write = (store, key, value) => {
  try { if (value === null) window[store].removeItem(key); else window[store].setItem(key, value); } catch { /* private mode */ }
};

const listeners = new Set();
let asking = false;
const setAsking = (value) => { if (asking !== value) { asking = value; listeners.forEach(fn => fn()); } };
export const subscribeChooser = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const chooserIsAsking = () => asking;

export function openChooser() { write('sessionStorage', CHOSEN, null); setAsking(true); }
export function closeChooser() { write('sessionStorage', CHOSEN, '1'); setAsking(false); }

const wasAway = (now = Date.now()) => { const at = Number(read('localStorage', LEFT_AT)); return Boolean(at) && now - at > AWAY_MS; };

/** The link of a notification tapped in the last minute, if any (and forgets it). */
export async function takePendingLink() {
  try {
    const cache = await caches.open(PENDING_CACHE);
    const hit = await cache.match(PENDING_KEY);
    if (!hit) return null;
    await cache.delete(PENDING_KEY);
    const { link, at } = await hit.json();
    return typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') && Date.now() - at < 60_000 ? link : null;
  } catch { return null; }
}

/** Go to the notification's page. Some phones open the app at its start page instead. */
async function followPendingLink() {
  const link = await takePendingLink();
  if (!link) return false;
  closeChooser();
  const here = new URL(window.location.href);
  const there = new URL(link, here.origin);
  if (there.pathname !== here.pathname) window.location.assign(link);
  return true;
}

/**
 * Call once, before the app renders. Anything other than the start page (a notification or a
 * link to a page) means they already know where they're going.
 */
export function startChooser() {
  const url = new URL(window.location.href);
  const fromPush = url.searchParams.get('from') === 'push';
  const askedFor = url.searchParams.has('choose');
  const atStart = url.pathname === '/' || url.pathname === '/home';
  if (fromPush || askedFor) {
    url.searchParams.delete('from');
    url.searchParams.delete('choose');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
  if (askedFor || (atStart && !fromPush && wasAway())) write('sessionStorage', CHOSEN, null);
  else if (fromPush || !atStart) write('sessionStorage', CHOSEN, '1');
  asking = read('sessionStorage', CHOSEN) !== '1';
  write('localStorage', LEFT_AT, null);
  followPendingLink();

  const leaving = () => write('localStorage', LEFT_AT, String(Date.now()));
  window.addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return leaving();
    const away = wasAway();
    if (await followPendingLink()) return;
    if (away) openChooser();
  });
}

/**
 * The same, for Élan Admin at /studio: follow a tapped notification, and after being away a
 * while go back to the choice (unless `busy()`, e.g. broadcasting). Returns a cleanup.
 */
export function watchStudio(busy = () => false) {
  const leaving = () => write('localStorage', LEFT_AT, String(Date.now()));
  const changed = async () => {
    if (document.hidden) return leaving();
    const away = wasAway();
    write('localStorage', LEFT_AT, null);
    const link = await takePendingLink();
    if (busy()) return;
    if (link) { const there = new URL(link, window.location.origin); if (there.pathname !== window.location.pathname) window.location.assign(link); }
    else if (away) window.location.assign('/?choose=1');
  };
  const message = (e) => { if (e.data?.type === 'elan-open' && e.data.link && !busy()) window.location.assign(e.data.link); };
  document.addEventListener('visibilitychange', changed);
  window.addEventListener('pagehide', leaving);
  navigator.serviceWorker?.addEventListener('message', message);
  return () => {
    document.removeEventListener('visibilitychange', changed);
    window.removeEventListener('pagehide', leaving);
    navigator.serviceWorker?.removeEventListener('message', message);
  };
}
