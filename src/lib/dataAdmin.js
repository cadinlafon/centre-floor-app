import { auth } from './firebase';

// The `data` Netlify function (Élan Admin → Data). Same Netlify site as the access function.
function dataUrl() {
  const own = import.meta.env.VITE_DATA_FUNCTION_URL;
  if (typeof own === 'string' && own.trim()) return own.trim();
  const access = import.meta.env.VITE_ACCESS_FUNCTION_URL;
  if (typeof access === 'string' && /\/access\/?$/.test(access.trim())) return access.trim().replace(/\/access\/?$/, '/data');
  return '/.netlify/functions/data';
}

export async function callData(action, payload = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const res = await fetch(dataUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
