import { cache } from './cache.js';

// Google auth for the Worker, with WebCrypto only (no Node, no firebase-admin):
//  • verifyIdToken — checks a Firebase Auth ID token (RS256, Google's published keys, aud/iss/exp)
//  • accessToken   — a service-account OAuth token for Firestore + FCM, cached until near expiry

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SCOPES = 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/identitytoolkit';

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlJson = (obj) => b64url(enc.encode(JSON.stringify(obj)));
function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(fromB64url(s)));

export class AuthError extends Error {
  constructor(message) { super(message); this.status = 401; }
}

// ── ID tokens ────────────────────────────────────────────────────────────────
let jwks = { keys: null, until: 0 };

async function signingKey(ctx, kid) {
  if (!jwks.keys || Date.now() > jwks.until || !jwks.keys[kid]) {
    const res = await ctx.http(JWKS_URL);
    if (!res.ok) throw new Error(`Couldn't load Google's signing keys (${res.status})`);
    const body = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
    const keys = {};
    for (const k of body.keys || []) {
      keys[k.kid] = await crypto.subtle.importKey('jwk', { kty: k.kty, n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    }
    jwks = { keys, until: Date.now() + Math.min(maxAge, 6 * 3600) * 1000 };
  }
  return jwks.keys[kid];
}

/** Returns the token's claims ({ uid, email, … }) or throws AuthError. */
export async function verifyIdToken(ctx, token) {
  const projectId = ctx.env.FIREBASE_PROJECT_ID;
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new AuthError('Please sign in.');
  let header, claims;
  try { header = decodeJson(parts[0]); claims = decodeJson(parts[1]); } catch { throw new AuthError('Invalid sign-in token.'); }
  // Local development only: the Auth emulator issues unsigned tokens. Requires BOTH emulator
  // hosts to be set, which a deployed Worker never has.
  const emulator = Boolean(ctx.env.FIREBASE_AUTH_EMULATOR_HOST && ctx.env.FIRESTORE_EMULATOR_HOST);
  if (!(emulator && header.alg === 'none')) {
    if (header.alg !== 'RS256' || !header.kid) throw new AuthError('Invalid sign-in token.');
    const key = await signingKey(ctx, header.kid);
    if (!key) throw new AuthError('Invalid sign-in token.');
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) throw new AuthError('Invalid sign-in token.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError('Token is for a different project.');
  if (!claims.sub || typeof claims.sub !== 'string' || claims.sub.length > 128) throw new AuthError('Invalid sign-in token.');
  if (!(claims.exp > now) || claims.iat > now + 300 || (claims.auth_time && claims.auth_time > now + 300)) throw new AuthError('Your sign-in has expired. Please refresh.');
  return { uid: claims.sub, email: claims.email || null };
}

// ── service account → OAuth token ────────────────────────────────────────────
let cached = { token: null, until: 0 };

function serviceAccount(env) {
  let sa;
  try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { /* handled below */ }
  if (!sa?.client_email || !sa?.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT secret is missing or invalid.');
  return sa;
}

async function importPrivateKey(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  return crypto.subtle.importKey('pkcs8', fromB64url(body.replace(/\+/g, '-').replace(/\//g, '_')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

export async function accessToken(ctx) {
  // Local tests: the Firestore emulator accepts "owner"; FCM is mocked there.
  if (ctx.env.FIRESTORE_EMULATOR_HOST && !ctx.env.FIREBASE_SERVICE_ACCOUNT) return 'owner';
  if (cached.token && Date.now() < cached.until) return cached.token;
  // Another instance may have signed one recently (saves an RSA signature on cold starts).
  const shared = await cache(ctx).get('oauth:v2');
  if (shared?.token && Date.now() < shared.until) { cached = shared; return shared.token; }
  const sa = serviceAccount(ctx.env);
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.${b64urlJson({ iss: sa.client_email, scope: SCOPES, aud: tokenUri, iat: now, exp: now + 3600 })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importPrivateKey(sa.private_key), enc.encode(unsigned));
  const res = await ctx.http(tokenUri, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`Google OAuth failed (${res.status})`);
  const { access_token: token, expires_in: ttl } = await res.json();
  cached = { token, until: Date.now() + (Number(ttl || 3600) - 300) * 1000 };
  await cache(ctx).put('oauth:v2', cached, (cached.until - Date.now()) / 1000);
  return token;
}

/** Stable, URL-safe id for a string (device tokens, event ids). */
export async function hashId(s) {
  return b64url(await crypto.subtle.digest('SHA-256', enc.encode(String(s)))).slice(0, 32);
}

/** Test hook: forget cached keys/tokens. */
export function resetGoogleCaches() { jwks = { keys: null, until: 0 }; cached = { token: null, until: 0 }; }
