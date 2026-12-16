import { FieldValue } from 'firebase-admin/firestore';
import { getDb, getCallerUser, readJsonBody, json, respond } from '../lib/server.js';
import { fileDeleters } from '../lib/dataStorage.js';
import { requestsUsed } from '../lib/platform.js';
import { COUNTS, runDataSet } from '../lib/dataCleanup.js';
import { CONFIRM_ALL, CONFIRM_ONE, DATA_SET_IDS } from '../../src/features/admin/dataSets.js';
import { isAdminProfile } from '../../src/utils/videoVisibility.js';

// Élan Admin → Data.
//
//   summary   admins        how much there is of each kind, whether you may delete, recent deletions
//   delete    superadmins   { dataset | 'everything', confirm, runId } — deletes for up to ~7 seconds
//                           and returns { more: true } if there's still some left; the page calls again
//
// Deleting is for superadmins only (any admin, if nobody is a superadmin yet), needs the typed
// confirmation here on the server too, and every run is recorded in dataDeletions.

const BUDGET_MS = 7000;

async function mayDelete(db, caller) {
  if (caller.role === 'superadmin') return true;
  if (!isAdminProfile(caller)) return false;
  return (await db.collection('users').where('role', '==', 'superadmin').limit(1).get()).empty;
}

async function handleRequest(event) {
  const started = Date.now();
  const db = getDb();
  if (!db) return json(500, { ok: false, error: 'Server is not configured.' });
  let body;
  try { body = await readJsonBody(event); } catch { return json(400, { ok: false, error: 'Invalid JSON body' }); }
  const caller = await getCallerUser(db, event);
  if (!caller || !isAdminProfile(caller) || caller.disabled === true) return json(403, { ok: false, error: 'Admins only.' });

  if (body.action === 'summary') {
    const ctx = { db };
    const counts = Object.fromEntries(await Promise.all(Object.entries(COUNTS).map(async ([id, fn]) => [id, await fn(ctx).catch(() => null)])));
    const history = (await db.collection('dataDeletions').orderBy('startedAt', 'desc').limit(15).get()).docs.map(d => {
      const h = d.data();
      return { id: d.id, dataset: h.dataset, byName: h.byName || '', docs: h.docs || 0, files: h.files || 0, users: h.users || 0, failedFiles: h.failedFiles || 0, kept: h.kept || 0, done: Boolean(h.done), startedAt: h.startedAt?.toMillis?.() || null };
    });
    return json(200, { ok: true, counts, canDelete: await mayDelete(db, caller), history });
  }

  if (body.action !== 'delete') return json(400, { ok: false, error: 'Unknown action' });
  if (!(await mayDelete(db, caller))) return json(403, { ok: false, error: 'Only a superadmin can delete data.' });
  const dataset = String(body.dataset || '');
  if (dataset !== 'everything' && !DATA_SET_IDS.includes(dataset)) return json(400, { ok: false, error: 'Unknown data set.' });
  if (body.confirm !== (dataset === 'everything' ? CONFIRM_ALL : CONFIRM_ONE)) return json(400, { ok: false, error: 'Type the confirmation exactly to delete.' });
  const runId = /^[\w-]{8,64}$/.test(String(body.runId || '')) ? body.runId : null;
  if (!runId) return json(400, { ok: false, error: 'Missing run id.' });

  const ctx = { db, deadline: started + BUDGET_MS, callerId: caller.id, files: fileDeleters(), counts: { docs: 0, files: 0, failedFiles: 0, kept: 0, users: 0 }, used: requestsUsed };
  const log = db.collection('dataDeletions').doc(runId);
  const run = await log.get();
  if (!run.exists) await log.set({ dataset, by: caller.id, byName: caller.name || '', startedAt: FieldValue.serverTimestamp(), done: false, docs: 0, files: 0, users: 0, failedFiles: 0, kept: 0 });
  else if (run.get('dataset') !== dataset) return json(400, { ok: false, error: 'That run was for something else.' });
  // Where the earlier calls of this run got to.
  ctx.finished = [...(run.exists ? run.get('finished') || [] : [])];
  ctx.cursor = { ...(run.exists ? run.get('cursor') || {} : {}) };

  const done = await runDataSet(ctx, dataset);
  const c = ctx.counts;
  await log.update({
    docs: FieldValue.increment(c.docs), files: FieldValue.increment(c.files), users: FieldValue.increment(c.users),
    // Files that couldn't be removed are retried on every call, so only the last call's tally counts.
    ...(done ? { failedFiles: c.failedFiles, kept: c.kept } : {}),
    done, finished: ctx.finished, cursor: ctx.cursor, updatedAt: FieldValue.serverTimestamp(), ...(done ? { finishedAt: FieldValue.serverTimestamp() } : {}),
  });
  return json(200, { ok: true, more: !done, ...c });
}

export default async function handler(event) {
  return respond('data', handleRequest, event);
}
