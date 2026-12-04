// Short-lived shared cache in Cloudflare KV (binding NOTIFY_CACHE), so a fresh Worker instance
// doesn't have to re-read every member or re-sign a Google token — that keeps each request well
// inside the free plan's 10 ms CPU limit and saves Firestore reads. Without the binding (tests,
// local runs) it falls back to memory.
const mem = new Map();

export function cache(ctx) {
  const ns = ctx.env.NOTIFY_CACHE;
  return {
    async get(key) {
      if (ns) { try { return await ns.get(key, 'json'); } catch { return null; } }
      const e = mem.get(key);
      return e && e.until > Date.now() ? e.value : null;
    },
    async put(key, value, ttlSec) {
      if (ns) { try { await ns.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, Math.round(ttlSec)) }); } catch { /* cache is best effort */ } return; }
      mem.set(key, { value, until: Date.now() + ttlSec * 1000 });
    },
    async del(key) {
      if (ns) { try { await ns.delete(key); } catch { /* fine */ } return; }
      mem.delete(key);
    },
  };
}

export const resetMemoryCache = () => mem.clear();   // tests
