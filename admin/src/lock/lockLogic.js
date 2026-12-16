// Élan Admin's lock screen, the same idea as the PF app's: Face ID (a passkey), the account
// password, or a PIN, and a lock after some minutes without activity. Like PF's, it locks the
// app on this device; what the database allows is still decided by Firestore rules.
import { isAdminBusy, lastBusyAt } from '../../../src/lib/adminBusy.js';

export const DEFAULT_SECURITY = { enabled: true, passkey: true, password: true, pin: true, timeoutEnabled: true, timeoutMinutes: 5 };
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 240;
export const MAX_PIN_TRIES = 5;

export function clampMinutes(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_SECURITY.timeoutMinutes;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, n));
}

/** The saved settings with anything missing filled in. */
export function securitySettings(data) {
  const out = { ...DEFAULT_SECURITY };
  for (const key of ['enabled', 'passkey', 'password', 'pin', 'timeoutEnabled']) if (typeof data?.[key] === 'boolean') out[key] = data[key];
  out.timeoutMinutes = clampMinutes(data?.timeoutMinutes ?? out.timeoutMinutes);
  return out;
}

/** Which ways this admin can unlock on this device. Never none for someone with a password. */
export function unlockMethods({ settings, keys, host, passkeys: canPasskey, hasPassword, pinFails = 0 }) {
  const passkey = Boolean(settings.passkey && canPasskey && (keys?.passkeys || []).some(p => p.host === host));
  const pin = Boolean(settings.pin && keys?.pin?.hash && pinFails < MAX_PIN_TRIES);
  const allowed = Boolean(settings.password && hasPassword);
  const fallback = !passkey && !pin && !allowed && hasPassword;
  return { passkey, pin, password: allowed || fallback, fallback };
}

// ── This session: unlocked until the app is closed, or the timeout ───────────
const UNLOCKED = 'elan:admin-unlocked';   // the uid that unlocked
const ACTIVE = 'elan:admin-active';
const PIN_FAILS = 'elan:admin-pin-fails';
const get = (store, key) => { try { return globalThis[store].getItem(key); } catch { return null; } };
const set = (store, key, value) => {
  try { if (value === null) globalThis[store].removeItem(key); else globalThis[store].setItem(key, value); } catch { /* private mode */ }
};

export const touch = (now = Date.now()) => set('sessionStorage', ACTIVE, String(now));
export function recordUnlock(uid) { set('sessionStorage', UNLOCKED, uid); set('localStorage', PIN_FAILS, null); touch(); }
export function clearUnlock() { set('sessionStorage', UNLOCKED, null); set('sessionStorage', ACTIVE, null); }
export const hasUnlock = (uid) => get('sessionStorage', UNLOCKED) === uid;
export const pinFails = () => Number(get('localStorage', PIN_FAILS)) || 0;
export const countPinFail = () => set('localStorage', PIN_FAILS, String(pinFails() + 1));

export function timedOut(settings, now = Date.now()) {
  if (!settings.timeoutEnabled || isAdminBusy()) return false;
  const last = Math.max(Number(get('sessionStorage', ACTIVE)) || 0, lastBusyAt());
  return now - last > settings.timeoutMinutes * 60_000;
}

// ── Face ID / Touch ID / Windows Hello (WebAuthn) ────────────────────────────
export const passkeysSupported = () => typeof window !== 'undefined' && Boolean(window.PublicKeyCredential);

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const toBase64Url = (buffer) => toBase64(buffer).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text) => fromBase64(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '='));
const asCredentials = (ids) => ids.map(id => ({ type: 'public-key', id: fromBase64Url(id) }));

export function deviceName(agent = navigator.userAgent, touchPoints = navigator.maxTouchPoints) {
  if (/iPhone/.test(agent)) return 'iPhone';
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return 'iPad';
  if (/Macintosh/.test(agent)) return 'Mac';
  if (/Android/.test(agent)) return 'Android';
  return /Windows/.test(agent) ? 'Windows' : 'This device';
}

/** A passkey for this account on this web address. */
export async function createPasskey({ uid, email, name, exclude = [] }) {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Élan Admin' },
      user: { id: new TextEncoder().encode(uid), name: email || name || 'Admin', displayName: name || email || 'Admin' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      excludeCredentials: asCredentials(exclude),
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      attestation: 'none',
      timeout: 60_000,
    },
  });
  if (!credential) throw new Error('Face ID setup was cancelled.');
  return toBase64Url(credential.rawId);
}

export async function verifyPasskey(ids) {
  const assertion = await navigator.credentials.get({
    publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: asCredentials(ids), userVerification: 'required', timeout: 60_000 },
  });
  if (!assertion) throw new Error('Face ID was cancelled.');
}

// ── PIN: only a salted hash is stored ────────────────────────────────────────
export const isValidPin = (pin) => /^\d{4,10}$/.test(pin);
async function derive(pin, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toBase64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromBase64(salt), iterations: 150_000, hash: 'SHA-256' }, material, 256));
}
export async function hashPin(pin) {
  const salt = toBase64(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(pin, salt) };
}
export const verifyPin = async (pin, saved) => Boolean(saved?.hash && saved.salt) && (await derive(pin, saved.salt)) === saved.hash;
