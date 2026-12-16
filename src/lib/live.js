import { auth } from './firebase';
import { apiUrl } from './serverUrl';

/** Calls the server’s `live` endpoint as the signed-in user. The server
 * decides what this person may do — nothing sensitive is decided here. */
export async function callLive(action, payload = {}, { keepalive = false } = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const response = await fetch(apiUrl('live'), {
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
