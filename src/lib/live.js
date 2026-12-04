import { auth } from './firebase';

function getLiveUrl() {
  const fromEnv = import.meta.env.VITE_LIVE_FUNCTION_URL;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : '/.netlify/functions/live';
}

/** Calls the Netlify `live` function as the signed-in user. The function
 * decides what this person may do — nothing sensitive is decided here. */
export async function callLive(action, payload = {}, { keepalive = false } = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const response = await fetch(getLiveUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...payload }),
    keepalive, // lets a "leave" still go out while the tab is closing
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}
