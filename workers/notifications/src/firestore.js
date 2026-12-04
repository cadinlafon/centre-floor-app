// A small Firestore REST client for the Worker (the Admin SDK doesn't run on Workers).
// Each call is ONE subrequest — that matters on the Cloudflare free plan (50 per invocation).
import { accessToken } from './google.js';

export class ConflictError extends Error {}

// ── value encoding ───────────────────────────────────────────────────────────
export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  switch (typeof v) {
    case 'boolean': return { booleanValue: v };
    case 'number': return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    case 'string': return { stringValue: v };
    case 'object': return { mapValue: { fields: encodeFields(v) } };
    default: return { nullValue: null };
  }
}
export const encodeFields = (obj) => Object.fromEntries(Object.entries(obj).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)]));

export function decode(v) {
  if (!v || 'nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('referenceValue' in v) return v.referenceValue;
  return null;
}
const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decode(x)]));

/** Milliseconds from a decoded Firestore value (Date) or a number. */
export const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : 0);

// Field paths with characters outside [A-Za-z0-9_] must be back-quoted in masks.
const quotePath = (p) => p.split('.').map(seg => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(seg) ? seg : `\`${seg.replace(/[`\\]/g, '\\$&')}\``)).join('.');

// ── client ───────────────────────────────────────────────────────────────────
export function firestore(ctx) {
  const { env } = ctx;
  const project = env.FIREBASE_PROJECT_ID;
  const root = `projects/${project}/databases/(default)/documents`;
  const base = env.FIRESTORE_EMULATOR_HOST ? `http://${env.FIRESTORE_EMULATOR_HOST}/v1` : 'https://firestore.googleapis.com/v1';
  const name = (path) => `${root}/${path}`;

  async function call(url, init = {}) {
    const res = await ctx.http(`${base}/${url}`, {
      ...init, headers: { authorization: `Bearer ${await accessToken(ctx)}`, 'content-type': 'application/json', ...(init.headers || {}) },
    });
    if (res.status === 404 && init.allow404) return null;
    const text = await res.text();
    const body = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const status = body?.error?.status || '';
      if (res.status === 409 || status === 'ALREADY_EXISTS' || status === 'FAILED_PRECONDITION') throw new ConflictError(body?.error?.message || 'Conflict');
      throw new Error(`Firestore ${res.status}: ${body?.error?.message || text}`.slice(0, 300));
    }
    return body;
  }

  const toDoc = (d) => (d?.fields || d?.name ? { id: d.name.split('/').pop(), path: d.name.slice(root.length + 1), ...decodeFields(d.fields || {}) } : null);

  /** Turns { field: [op, value] } filters into a structured query filter. */
  function whereClause(filters = []) {
    const ops = { '==': 'EQUAL', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '>=': 'GREATER_THAN_OR_EQUAL', in: 'IN', 'array-contains': 'ARRAY_CONTAINS' };
    const list = filters.map(([field, op, value]) => ({ fieldFilter: { field: { fieldPath: quotePath(field) }, op: ops[op], value: encode(value) } }));
    if (!list.length) return undefined;
    return list.length === 1 ? list[0] : { compositeFilter: { op: 'AND', filters: list } };
  }

  return {
    name,
    async get(path) {
      return toDoc(await call(name(path), { allow404: true }));
    },
    /** Many documents in one request. Returns { path: doc|null }. */
    async getMany(paths, { fields } = {}) {
      const out = {};
      if (!paths.length) return out;
      const res = await call(`${root}:batchGet`, { method: 'POST', body: JSON.stringify({ documents: paths.map(name), ...(fields ? { mask: { fieldPaths: fields.map(quotePath) } } : {}) }) });
      for (const r of res) {
        if (r.found) out[r.found.name.slice(root.length + 1)] = toDoc(r.found);
        else if (r.missing) out[r.missing.slice(root.length + 1)] = null;
      }
      return out;
    },
    /** query('users', { where: [['status','==','approved']], orderBy: [['createdAt','desc']], limit: 10, parent: 'chatThreads/x' }) */
    async query(collectionId, { where, orderBy, limit, parent, select } = {}) {
      const structuredQuery = {
        from: [{ collectionId }],
        select: select ? { fields: select.map(f => ({ fieldPath: quotePath(f) })) } : undefined,
        where: whereClause(where),
        orderBy: orderBy?.map(([field, dir]) => ({ field: { fieldPath: quotePath(field) }, direction: dir === 'desc' ? 'DESCENDING' : 'ASCENDING' })),
        limit,
      };
      const parentPath = parent ? name(parent) : root;
      const res = await call(`${parentPath}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery }) });
      return res.filter(r => r.document).map(r => toDoc(r.document));
    },
    /**
     * Atomic batch. Writes:
     *   { set: path, data }                      replace the document
     *   { merge: path, data, fields? }           update only the given fields (dotted paths allowed in `fields`)
     *   { create: path, data }                   fails with ConflictError if it already exists
     *   { delete: path }
     *   { increment: path, fields: { a: 1 } }    atomic counters (document is created if missing)
     */
    async commit(writes) {
      if (!writes.length) return;
      const body = writes.map((w) => {
        if (w.delete) return { delete: name(w.delete) };
        if (w.increment) {
          return {
            transform: { document: name(w.increment), fieldTransforms: Object.entries(w.fields).map(([f, n]) => ({ fieldPath: quotePath(f), increment: encode(n) })) },
          };
        }
        const path = w.set || w.merge || w.create;
        const write = { update: { name: name(path), fields: encodeFields(w.data) } };
        if (w.merge) write.updateMask = { fieldPaths: (w.fields || Object.keys(w.data)).map(quotePath) };
        if (w.create) write.currentDocument = { exists: false };
        return write;
      });
      for (let i = 0; i < body.length; i += 450) {
        await call(`${root}:commit`, { method: 'POST', body: JSON.stringify({ writes: body.slice(i, i + 450) }) });
      }
    },
  };
}
