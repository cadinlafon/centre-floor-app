import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const FIREBASE_SERVICE_ACCOUNT_JSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';

// The frontend is served from Firebase Hosting (a different origin than these
// Netlify functions), so every response needs CORS headers, and the browser
// sends an OPTIONS preflight first because of the Authorization header.
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// firebase-admin v12+ uses modular subpath exports; the old namespaced
// admin.apps / admin.firestore() API no longer exists on the default import.
export function getDb() {
  if (!FIREBASE_SERVICE_ACCOUNT_JSON) return null;
  if (!getApps().length) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON — check the Netlify env var was pasted as the exact, complete file contents on one line.');
    }
    initializeApp({ credential: cert(serviceAccount) });
  }
  return getFirestore();
}

// These functions get invoked with a genuine Web API Request-shaped `event`
// (event.body is a ReadableStream, event.headers is a Headers object) rather
// than the classic Lambda shape — these helpers handle both.
export function getHeader(event, name) {
  if (event.headers?.get) return event.headers.get(name) || '';
  const lower = name.toLowerCase();
  return event.headers?.[name] || event.headers?.[lower]
    || event.headers?.[name[0].toUpperCase() + name.slice(1)] || '';
}

export function getMethod(event) {
  return event.method || event.httpMethod || 'GET';
}

export async function readJsonBody(event) {
  if (event.body == null) return {};
  if (typeof event.text === 'function') {
    const text = await event.text();
    return text ? JSON.parse(text) : {};
  }
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  return raw ? JSON.parse(raw) : {};
}

/** Resolve the caller's profile from their Firebase ID token, so we never
 * trust a client-supplied identity for who's allowed to do what. */
export async function getCallerUser(db, event) {
  const token = getHeader(event, 'authorization').replace(/^Bearer\s+/i, '');
  if (!token) return null;

  let decoded;
  try {
    decoded = await getAuth().verifyIdToken(token);
  } catch {
    return null;
  }

  const profileSnap = await db.collection('users').doc(decoded.uid).get();
  return profileSnap.exists
    ? { ...profileSnap.data(), id: decoded.uid, authId: decoded.uid }
    : { id: decoded.uid, authId: decoded.uid };
}

export function json(statusCode, obj) {
  return { statusCode, body: JSON.stringify(obj) };
}

/** Handlers build plain {statusCode, headers, body} results; this turns one
 * into the Response object this deployment's runtime insists on. */
export function toResponse(result) {
  return new Response(result.body ?? '', {
    status: result.statusCode,
    headers: { 'Content-Type': 'application/json', ...(result.headers || {}), ...CORS_HEADERS },
  });
}

/** Runs a request handler with OPTIONS preflight handling and a crash guard
 * so a thrown error becomes a readable JSON 500 instead of a blank 502.
 *
 * Each function file must export this via a plain `export default async
 * function` — Netlify decides between its old (plain-object) and new
 * (Response) runtimes by statically parsing that export, and a wrapped or
 * `const`-assigned handler gets misread as the old runtime. */
export async function respond(name, handleRequest, event) {
  if (getMethod(event) === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  try {
    return toResponse(await handleRequest(event));
  } catch (error) {
    console.error(`${name} function crashed:`, error);
    return toResponse(json(500, { ok: false, error: error.message || 'Internal error' }));
  }
}
