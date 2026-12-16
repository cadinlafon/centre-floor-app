// Élan's server: the Cloudflare Worker (workers/notifications), which serves /api/<name>.
// VITE_SERVER_URL overrides it (`npm run local` points it at the stand-in on this computer).
const BASE = String(import.meta.env.VITE_SERVER_URL || '').trim().replace(/\/$/, '') || 'https://api.elanfitnessmethod.com';

export const apiUrl = (name) => `${BASE}/api/${name}`;
