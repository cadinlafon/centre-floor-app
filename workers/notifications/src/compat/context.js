// The request (or cron tick) the server code is running for: its settings and a fetch that
// counts subrequests (Cloudflare's free plan allows 50 outbound requests per run).
import { AsyncLocalStorage } from 'node:async_hooks';

export const store = new AsyncLocalStorage();

// Outside the Worker router (the backend tests) fall back to the process environment.
const fallback = { get env() { return process.env; }, used: 0, http: (url, init) => fetch(url, init) };
export const current = () => store.getStore() || fallback;
