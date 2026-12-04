import { auth } from './firebase';
import { MEMBER_URL } from './adminSite';

function getAccessUrl() {
  const fromEnv = import.meta.env.VITE_ACCESS_FUNCTION_URL;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : '/.netlify/functions/access';
}

/** Calls the Netlify `access` function (request approval and secure join links). */
export async function callAccess(action, payload = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const response = await fetch(getAccessUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

// Always the member app (local dev without VITE_MEMBER_SITE_URL: this tab's own origin).
const joinBase = () => (import.meta.env.DEV && !import.meta.env.VITE_MEMBER_SITE_URL ? window.location.origin : MEMBER_URL);
export const joinLink = (token) => `${joinBase()}/join/${token}`;
