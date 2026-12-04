import { signOut } from 'firebase/auth';
import { app, auth } from './firebase';
import { callNotify, isNetworkError, notifyConfigured } from './notify';

// Web push on this device (FCM). Works in desktop browsers, Android, and on iPhone/iPad
// ONLY when Élan is installed to the Home Screen and opened from there (iOS 16.4+).
// The push handler lives in public/push-handler.js, loaded by the app's service worker.

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';
const STORE = 'elan:push';

const read = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } };
const write = (v) => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* private mode */ } };

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const platform = () => (isIOS() ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : /Mobi/i.test(navigator.userAgent) ? 'other' : 'desktop');
function browserName() {
  const ua = navigator.userAgent;
  const name = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${name}${isStandalone() ? ' (app)' : ''}`;
}
function deviceId() {
  const s = read();
  if (s.deviceId) return s.deviceId;
  const id = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, '');
  write({ ...s, deviceId: id });
  return id;
}

/**
 * Where this device stands:
 *   'not-configured' | 'unsupported' | 'ios-needs-install' | 'denied' | 'off' | 'on'
 */
export function pushStatus() {
  if (!notifyConfigured() || !VAPID_KEY) return 'not-configured';
  if (isIOS() && !isStandalone()) return 'ios-needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const s = read();
  return Notification.permission === 'granted' && s.token && s.uid === auth.currentUser?.uid && s.enabled !== false ? 'on' : 'off';
}

const wait = (ms) => new Promise(r => setTimeout(r, ms));
// Errors worth another try: dropped connections, and push-service hiccups right after the permission prompt.
const transient = (err) => isNetworkError(err) || /token-subscribe-failed|push service|AbortError|timed? ?out/i.test(`${err?.name} ${err?.code} ${err?.message}`);

async function fcmToken() {
  const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) throw new Error('This browser can’t receive push notifications.');
  const registration = await navigator.serviceWorker.ready;     // the app's own service worker (sw.js)
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
    } catch (err) {
      last = err;
      if (!transient(err)) break;
      await wait(800 * (attempt + 1));
    }
  }
  const detail = String(last?.message || last || 'unknown error').replace(/^Messaging: /, '').slice(0, 160);
  throw new Error(`Couldn’t register this ${isIOS() ? 'iPhone' : 'device'} with ${isIOS() ? 'Apple' : 'the browser'}’s push service (${detail}). Check your connection and try again.`);
}

async function register(token, { enabled = true } = {}) {
  const s = read();
  await callNotify('/register-device', {
    token, deviceId: deviceId(), platform: platform(), browser: browserName(), standalone: isStandalone(), enabled,
    previousToken: s.token && s.token !== token ? s.token : undefined,
  });
  write({ ...read(), token, uid: auth.currentUser?.uid, enabled, at: Date.now() });
}

/** Must be called from a tap/click (iOS only shows the permission prompt after a user gesture). */
export async function enablePush() {
  const status = pushStatus();
  if (status === 'not-configured') throw new Error('Push notifications aren’t set up for this app yet.');
  if (status === 'ios-needs-install') throw new Error('On iPhone and iPad, add Élan to your Home Screen first, then open it from there.');
  if (status === 'unsupported') throw new Error('This browser can’t receive push notifications.');
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked. Allow them in your browser or phone settings, then try again.' : 'Notifications weren’t allowed.');
  // iOS pauses the app while its permission prompt is up; give the network a moment to come back.
  await wait(400);
  await register(await fcmToken());
  return 'on';
}

/** Turn push off on this device only (account-wide settings are separate). */
export async function disablePushHere() {
  const s = read();
  if (s.token) await callNotify('/unregister-device', { token: s.token }).catch(() => {});
  try { const { getMessaging, deleteToken } = await import('firebase/messaging'); await deleteToken(getMessaging(app)); } catch { /* fine */ }
  write({ deviceId: s.deviceId, enabled: false });
  return 'off';
}

/**
 * On app start: if this device has push on, make sure the token is current and still
 * registered to whoever is signed in (tokens rotate; a different person may have signed in).
 */
export async function refreshPush() {
  try {
    if (pushStatus() === 'not-configured' || !auth.currentUser || Notification.permission !== 'granted') return;
    const s = read();
    if (s.enabled === false || !s.token) return;
    const token = await fcmToken();
    const stale = token !== s.token || s.uid !== auth.currentUser.uid || Date.now() - (s.at || 0) > 7 * 86400_000;
    if (stale) await register(token);
  } catch (err) {
    console.warn('Push refresh failed:', err.message);
  }
}

/** Sign out, first detaching this device so the next person here doesn't get your notifications. */
export async function signOutAndForgetDevice() {
  const s = read();
  if (s.token && auth.currentUser) {
    await Promise.race([callNotify('/unregister-device', { token: s.token }).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
    write({ deviceId: s.deviceId, enabled: s.enabled });
  }
  await signOut(auth);
}

export const sendTestPush = () => callNotify('/test', {});
