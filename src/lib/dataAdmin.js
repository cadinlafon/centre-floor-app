import { auth } from './firebase';
import { apiUrl } from './serverUrl';
import { markAdminBusy } from './adminBusy';

// Élan Admin → Data (the server’s `data` endpoint).
export async function callData(action, payload = {}) {
  const done = markAdminBusy(); // a long delete isn't inactivity
  try { return await requestData(action, payload); } finally { done(); }
}

async function requestData(action, payload) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const res = await fetch(apiUrl('data'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
