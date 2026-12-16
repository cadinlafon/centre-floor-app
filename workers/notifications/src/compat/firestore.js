// The parts of firebase-admin/firestore the server code uses, over Firestore's REST API
// (firebase-admin doesn't run on Cloudflare). Behaviour matches the Admin SDK for everything
// used here; tests/*-backend.test.mjs run against this too (npm run test:worker-backend).
import { accessToken } from '../google.js';
import { current } from './context.js';

// ── values ───────────────────────────────────────────────────────────────────
export class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = seconds; this.nanoseconds = nanoseconds; }
  static fromMillis(ms) { const s = Math.floor(ms / 1000); return new Timestamp(s, Math.round((ms - s * 1000) * 1e6)); }
  static fromDate(date) { return Timestamp.fromMillis(date.getTime()); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  static parse(iso) {
    const [, head, fraction = ''] = /^(.*?)(?:\.(\d+))?Z$/.exec(iso) || [null, iso];
    return new Timestamp(Math.floor(Date.parse(`${head}Z`) / 1000), Number(fraction.padEnd(9, '0').slice(0, 9)));
  }
  toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
  toDate() { return new Date(this.toMillis()); }
  toISOString() { return `${new Date(this.seconds * 1000).toISOString().slice(0, 19)}.${String(this.nanoseconds).padStart(9, '0')}Z`; }
  valueOf() { return this.toMillis(); }
}

class Sentinel { constructor(kind, value) { this.kind = kind; this.value = value; } }
export const FieldValue = {
  serverTimestamp: () => new Sentinel('serverTimestamp'),
  increment: (n) => new Sentinel('increment', n),
  delete: () => new Sentinel('delete'),
  arrayUnion: (...items) => new Sentinel('arrayUnion', items),
  arrayRemove: (...items) => new Sentinel('arrayRemove', items),
};
export const FieldPath = { documentId: () => '__name__' };

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Timestamp) && !(v instanceof Sentinel);
const SIMPLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const quote = (segment) => (SIMPLE.test(segment) ? segment : `\`${segment.replace(/[`\\]/g, '\\$&')}\``);
const fieldPath = (segments) => segments.map(quote).join('.');

function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Timestamp) return { timestampValue: v.toISOString() };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  switch (typeof v) {
    case 'boolean': return { booleanValue: v };
    case 'number': return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    case 'string': return { stringValue: v };
    case 'object': return { mapValue: { fields: encodeFields(v) } };
    default: return { nullValue: null };
  }
}
const encodeFields = (obj) => Object.fromEntries(Object.entries(obj).filter(([, x]) => x !== undefined && !(x instanceof Sentinel)).map(([k, x]) => [k, encode(x)]));

function decode(v) {
  if (!v || 'nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return Timestamp.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('referenceValue' in v) return v.referenceValue;
  return null;
}
const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decode(x)]));

// ── transport ────────────────────────────────────────────────────────────────
const project = () => current().env.FIREBASE_PROJECT_ID || current().env.GCLOUD_PROJECT;
const root = () => `projects/${project()}/databases/(default)/documents`;
const nameOf = (path) => (path ? `${root()}/${path}` : root());
const pathOf = (name) => name.slice(root().length + 1);

async function call(url, body, method = 'POST') {
  const ctx = current();
  const emulator = ctx.env.FIRESTORE_EMULATOR_HOST;
  const base = emulator ? `http://${emulator}/v1` : 'https://firestore.googleapis.com/v1';
  const res = await ctx.http(`${base}/${url}`, {
    method,
    headers: { authorization: `Bearer ${emulator ? 'owner' : await accessToken(ctx)}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const error = Array.isArray(data) ? data[0]?.error : data?.error;
    throw Object.assign(new Error(`Firestore ${res.status}: ${error?.message || text}`.slice(0, 300)), { status: error?.status || '' });
  }
  return data;
}

// ── writes ───────────────────────────────────────────────────────────────────
/** Pulls the server-side sentinels out of a document, returning the transforms they need. */
function transformsOf(data, prefix, transforms) {
  for (const [key, value] of Object.entries(data)) {
    const segments = [...prefix, key];
    if (value instanceof Sentinel) {
      const path = fieldPath(segments);
      if (value.kind === 'serverTimestamp') transforms.push({ fieldPath: path, setToServerValue: 'REQUEST_TIME' });
      else if (value.kind === 'increment') transforms.push({ fieldPath: path, increment: encode(value.value) });
      else if (value.kind === 'arrayUnion') transforms.push({ fieldPath: path, appendMissingElements: { values: value.value.map(encode) } });
      else if (value.kind === 'arrayRemove') transforms.push({ fieldPath: path, removeAllFromArray: { values: value.value.map(encode) } });
    } else if (isMap(value)) transformsOf(value, segments, transforms);
  }
  return transforms;
}
/** Every leaf a merge touches (nested maps merge field by field, like the Admin SDK). */
function leafPaths(data, prefix = [], out = []) {
  for (const [key, value] of Object.entries(data)) {
    const segments = [...prefix, key];
    if (value === undefined || (value instanceof Sentinel && value.kind !== 'delete')) continue;
    if (isMap(value) && Object.keys(value).length) leafPaths(value, segments, out);
    else out.push(fieldPath(segments));
  }
  return out;
}
const withTransforms = (write, transforms) => (transforms.length ? { ...write, updateTransforms: transforms } : write);

const writes = {
  set(path, data, { merge } = {}) {
    const write = { update: { name: nameOf(path), fields: encodeFields(data) } };
    if (merge) write.updateMask = { fieldPaths: leafPaths(data) };
    return withTransforms(write, transformsOf(data, [], []));
  },
  create(path, data) {
    return { ...writes.set(path, data), currentDocument: { exists: false } };
  },
  update(path, data) {
    // update() keys are field paths ("a.b"); each replaces what is at that path.
    const nested = {};
    const mask = [];
    const transforms = [];
    for (const [key, value] of Object.entries(data)) {
      const segments = key.split('.');
      if (value instanceof Sentinel && value.kind !== 'delete') { transformsOf({ [segments.at(-1)]: value }, segments.slice(0, -1), transforms); continue; }
      if (value === undefined) continue;
      mask.push(fieldPath(segments));
      if (value instanceof Sentinel) continue;
      let at = nested;
      segments.slice(0, -1).forEach(s => { at = at[s] ||= {}; });
      at[segments.at(-1)] = value;
    }
    return withTransforms({ update: { name: nameOf(path), fields: encodeFields(nested) }, updateMask: { fieldPaths: mask }, currentDocument: { exists: true } }, transforms);
  },
  delete: (path) => ({ delete: nameOf(path) }),
};

async function commit(list, transaction) {
  for (let i = 0; i < list.length || (i === 0 && transaction); i += 450) {
    await call(`${root()}:commit`, { writes: list.slice(i, i + 450), ...(transaction ? { transaction } : {}) });
  }
}

// ── reads ────────────────────────────────────────────────────────────────────
class DocumentSnapshot {
  constructor(ref, doc) { this.ref = ref; this.id = ref.id; this.exists = Boolean(doc); this.fields = doc ? decodeFields(doc.fields || {}) : undefined; }
  data() { return this.fields; }
  get(field) { return field.split('.').reduce((at, key) => at?.[key], this.fields); }
}
const snapshots = (list) => ({ docs: list, size: list.length, empty: !list.length, forEach: (fn) => list.forEach(fn) });

async function readDoc(ref, transaction) {
  const res = await call(`${root()}:batchGet`, { documents: [nameOf(ref.path)], ...(transaction ? { transaction } : {}) });
  return new DocumentSnapshot(ref, res.find(r => r.found)?.found || null);
}

const OPS = { '==': 'EQUAL', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '>=': 'GREATER_THAN_OR_EQUAL', in: 'IN', 'not-in': 'NOT_IN', 'array-contains': 'ARRAY_CONTAINS', 'array-contains-any': 'ARRAY_CONTAINS_ANY' };

class Query {
  constructor(parentPath, collectionId, options = {}) {
    this.parentPath = parentPath;
    this.collectionId = collectionId;
    this.options = { filters: [], orders: [], ...options };
  }
  clone(extra) { return new Query(this.parentPath, this.collectionId, { ...this.options, ...extra }); }
  where(field, op, value) { return this.clone({ filters: [...this.options.filters, [field, op, value]] }); }
  orderBy(field, direction = 'asc') { return this.clone({ orders: [...this.options.orders, [field, direction]] }); }
  limit(n) { return this.clone({ limit: n }); }
  /** A snapshot from this query, or one value per orderBy field. */
  startAfter(...values) { return this.clone({ after: values }); }

  structured() {
    const { filters, orders, limit, after, group } = this.options;
    const field = (f) => ({ fieldPath: f === '__name__' ? f : fieldPath(f.split('.')) });
    const where = filters.map(([f, op, value]) => ({ fieldFilter: { field: field(f), op: OPS[op], value: encode(value) } }));
    const query = { from: [{ collectionId: this.collectionId, ...(group ? { allDescendants: true } : {}) }] };
    if (where.length) query.where = where.length === 1 ? where[0] : { compositeFilter: { op: 'AND', filters: where } };
    if (orders.length) query.orderBy = orders.map(([f, d]) => ({ field: field(f), direction: d === 'desc' ? 'DESCENDING' : 'ASCENDING' }));
    if (limit) query.limit = limit;
    if (after) {
      const snapshot = after[0] instanceof DocumentSnapshot ? after[0] : null;
      query.startAt = {
        before: false,
        values: orders.map(([f], i) => {
          const value = snapshot ? (f === '__name__' ? snapshot.ref.path : snapshot.get(f)) : after[i];
          return f === '__name__' ? { referenceValue: nameOf(value) } : encode(value);
        }),
      };
    }
    return query;
  }
  async get(transaction) {
    const res = await call(`${nameOf(this.parentPath)}:runQuery`, { structuredQuery: this.structured(), ...(transaction ? { transaction } : {}) });
    return snapshots(res.filter(r => r.document).map(r => new DocumentSnapshot(new DocumentReference(pathOf(r.document.name)), r.document)));
  }
  count() {
    return {
      get: async () => {
        const res = await call(`${nameOf(this.parentPath)}:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: this.structured(), aggregations: [{ count: {}, alias: 'n' }] } });
        const n = Number(res[0]?.result?.aggregateFields?.n?.integerValue || 0);
        return { data: () => ({ count: n }) };
      },
    };
  }
}

const randomId = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), b => chars[b % chars.length]).join('');
};

class CollectionReference extends Query {
  constructor(path) {
    const cut = path.lastIndexOf('/');
    super(cut < 0 ? '' : path.slice(0, cut), path.slice(cut + 1));
    this.path = path;
    this.id = this.collectionId;
  }
  doc(id = randomId()) { return new DocumentReference(`${this.path}/${id}`); }
  async add(data) { const ref = this.doc(); await ref.create(data); return ref; }
  /** Every document id here, including ones that only have subcollections under them. */
  async listDocuments() {
    const refs = [];
    let pageToken = '';
    do {
      const res = await call(`${nameOf(this.path)}?pageSize=300&showMissing=true&mask.fieldPaths=_none_${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, null, 'GET');
      (res.documents || []).forEach(d => refs.push(new DocumentReference(pathOf(d.name))));
      pageToken = res.nextPageToken || '';
    } while (pageToken);
    return refs;
  }
}

class DocumentReference {
  constructor(path) { this.path = path; this.id = path.slice(path.lastIndexOf('/') + 1); }
  get parent() { return new CollectionReference(this.path.slice(0, this.path.lastIndexOf('/'))); }
  collection(name) { return new CollectionReference(`${this.path}/${name}`); }
  get() { return readDoc(this); }
  set(data, options) { return commit([writes.set(this.path, data, options)]); }
  create(data) { return commit([writes.create(this.path, data)]); }
  update(data) { return commit([writes.update(this.path, data)]); }
  delete() { return commit([writes.delete(this.path)]); }
}

/** Collects writes, then sends them together. */
class WriteBatch {
  constructor() { this.writes = []; }
  set(ref, data, options) { this.writes.push(writes.set(ref.path, data, options)); return this; }
  create(ref, data) { this.writes.push(writes.create(ref.path, data)); return this; }
  update(ref, data) { this.writes.push(writes.update(ref.path, data)); return this; }
  delete(ref) { this.writes.push(writes.delete(ref.path)); return this; }
  commit() { return commit(this.writes); }
}

class Firestore {
  collection(path) { return new CollectionReference(path); }
  doc(path) { return new DocumentReference(path); }
  collectionGroup(id) { return new Query('', id, { group: true }); }
  batch() { return new WriteBatch(); }
  bulkWriter() { const batch = new WriteBatch(); batch.onWriteError = () => {}; batch.close = () => batch.commit(); return batch; }

  /** Deletes a document (or collection) and everything under it. */
  async recursiveDelete(ref) {
    const isDoc = ref instanceof DocumentReference;
    const parent = isDoc ? ref.path : ref.parentPath;
    for (;;) {
      // A query with no collection id and allDescendants returns everything below the parent.
      const from = isDoc ? [{ allDescendants: true }] : [{ collectionId: ref.collectionId, allDescendants: false }];
      const res = await call(`${nameOf(parent)}:runQuery`, { structuredQuery: { from, select: { fields: [{ fieldPath: '__name__' }] }, limit: 400 } });
      const found = res.filter(r => r.document).map(r => pathOf(r.document.name));
      const last = found.length < 400;
      if (isDoc) {
        await commit([...found, ...(last ? [ref.path] : [])].map(writes.delete));
        if (last) return;
      } else {
        for (const path of found) await this.recursiveDelete(new DocumentReference(path));
        if (last) return;
      }
    }
  }

  async runTransaction(fn) {
    let retry;
    for (let attempt = 1; ; attempt++) {
      const { transaction } = await call(`${root()}:beginTransaction`, retry ? { options: { readWrite: { retryTransaction: retry } } } : {});
      const batch = new WriteBatch();
      const tx = {
        get: (target) => (target instanceof DocumentReference ? readDoc(target, transaction) : target.get(transaction)),
        set: (...a) => { batch.set(...a); return tx; },
        create: (...a) => { batch.create(...a); return tx; },
        update: (...a) => { batch.update(...a); return tx; },
        delete: (...a) => { batch.delete(...a); return tx; },
      };
      try {
        const result = await fn(tx);
        await commit(batch.writes, transaction);
        return result;
      } catch (err) {
        await call(`${root()}:rollback`, { transaction }).catch(() => {});
        if (err.status !== 'ABORTED' || attempt >= 5) throw err;
        retry = transaction;
        await new Promise(r => setTimeout(r, attempt * 100 + Math.random() * 100));
      }
    }
  }
}

const db = new Firestore();
export const getFirestore = () => db;
