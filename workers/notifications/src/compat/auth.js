// The parts of firebase-admin/auth the server code uses, over Google's Identity Toolkit REST API.
import { accessToken, verifyIdToken } from '../google.js';
import { current } from './context.js';

const fail = (code, message) => Object.assign(new Error(message), { code });

async function call(method, body) {
  const ctx = current();
  const host = ctx.env.FIREBASE_AUTH_EMULATOR_HOST;
  const project = ctx.env.FIREBASE_PROJECT_ID || ctx.env.GCLOUD_PROJECT;
  const base = `${host ? `http://${host}/` : 'https://'}identitytoolkit.googleapis.com/v1/projects/${project}/accounts`;
  const res = await ctx.http(`${base}${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${host ? 'owner' : await accessToken(ctx)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = String(data?.error?.message || `Sign-in service error (${res.status})`);
    if (/EMAIL_EXISTS|DUPLICATE_EMAIL/.test(message)) throw fail('auth/email-already-exists', 'That email address is already in use.');
    if (/USER_NOT_FOUND/.test(message)) throw fail('auth/user-not-found', 'No account with that id.');
    throw fail('auth/internal-error', message);
  }
  return data;
}

const auth = {
  async verifyIdToken(token) {
    const ctx = current();
    const claims = await verifyIdToken({ ...ctx, env: { ...ctx.env, FIREBASE_PROJECT_ID: ctx.env.FIREBASE_PROJECT_ID || ctx.env.GCLOUD_PROJECT }, http: ctx.http }, token);
    return { uid: claims.uid, email: claims.email };
  },
  async getUserByEmail(email) {
    const data = await call(':lookup', { email: [email] });
    const user = data.users?.[0];
    if (!user) throw fail('auth/user-not-found', 'No account with that email.');
    return { uid: user.localId, email: user.email };
  },
  async createUser({ email, password, displayName, emailVerified }) {
    const data = await call('', { email, password, displayName, emailVerified: Boolean(emailVerified) });
    return { uid: data.localId, email };
  },
  async deleteUser(uid) { await call(':delete', { localId: uid }); },
  async deleteUsers(uids) {
    if (!uids.length) return { successCount: 0 };
    await call(':batchDelete', { localIds: uids, force: true });
    return { successCount: uids.length };
  },
};
export const getAuth = () => auth;
