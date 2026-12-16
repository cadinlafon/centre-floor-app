import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

// The apps are served from a different origin than this API, so every response needs CORS
// headers (the Worker narrows the origin to the app's own sites).
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// firebase-admin v12+ uses modular subpath exports. On Cloudflare these imports resolve to
// the small REST versions in workers/notifications/src/compat/.
export function getDb() {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT || '';
  if (!json) return null;
  if (!getApps().length) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(json);
    } catch {
      throw new Error('The FIREBASE_SERVICE_ACCOUNT secret is not valid JSON — it must be the complete key file contents.');
    }
    initializeApp({ credential: cert(serviceAccount) });
  }
  return getFirestore();
}

export function getHeader(request, name) {
  return request.headers.get(name) || '';
}

export async function readJsonBody(request) {
  const text = await request.text();
  return text ? JSON.parse(text) : {};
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

/** Handlers build plain {statusCode, headers, body} results; this turns one into a Response. */
export function toResponse(result) {
  return new Response(result.body ?? '', {
    status: result.statusCode,
    headers: { 'Content-Type': 'application/json', ...(result.headers || {}), ...CORS_HEADERS },
  });
}

/** Runs a request handler with OPTIONS preflight handling and a crash guard,
 * so a thrown error becomes a readable JSON 500. */
export async function respond(name, handleRequest, request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  try {
    return toResponse(await handleRequest(request));
  } catch (error) {
    console.error(`${name} failed:`, error);
    return toResponse(json(500, { ok: false, error: error.message || 'Internal error' }));
  }
}
