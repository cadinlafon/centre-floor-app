import { auth } from './firebase';
import { MEMBER_URL } from './adminSite';
import { apiUrl } from './serverUrl';
import { DAILY_LIMIT_CODE, serverIsTurningUsAway } from './dailyLimit';

const limitError = () => Object.assign(new Error('We have hit our daily limit. Please try again tomorrow.'), { code: DAILY_LIMIT_CODE });
const REGISTERING = ['check', 'redeem'];

/** Calls the server's `access` endpoint (request approval and secure join links). */
export async function callAccess(action, payload = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  let response;
  try {
    response = await fetch(apiUrl('access'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (err) {
    if (REGISTERING.includes(action) && await serverIsTurningUsAway()) throw limitError();
    throw err;
  }
  const data = await response.json().catch(() => ({}));
  if (data.code === DAILY_LIMIT_CODE || (REGISTERING.includes(action) && response.status === 429)) throw limitError();
  if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

// Always the member app (local dev without VITE_MEMBER_SITE_URL: this tab's own origin).
const joinBase = () => (import.meta.env.DEV && !import.meta.env.VITE_MEMBER_SITE_URL ? window.location.origin : MEMBER_URL);
export const joinLink = (token) => `${joinBase()}/join/${token}`;
