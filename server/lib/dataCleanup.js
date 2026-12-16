// Élan Admin → Data: the deleting. Each data set (src/features/admin/dataSets.js) is a list of
// steps; every step is safe to run again, so a run that hits the time limit simply continues on
// the next call (the page keeps calling until `more` is false).
//
// Stored files (Backblaze) are removed before their records. If a file can't be removed, its
// record is kept so the delete can be retried — nothing is left orphaned in paid storage.
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { EVERYTHING } from '../../src/features/admin/dataSets.js';

// How much one step handles at once. Cloudflare allows 50 outbound requests per run, so the
// Worker sets these low (wrangler.toml) and the page calls again until everything is gone.
const size = (name, fallback) => Number(process.env[name]) || fallback;
const CHUNK = () => size('DATA_CHUNK', 200);
const RECURSIVE_CHUNK = () => size('DATA_RECURSIVE_CHUNK', 40);
const MEMBER_CHUNK = () => size('DATA_MEMBER_CHUNK', 25);
const ADMIN_ROLES = ['admin', 'superadmin'];

/**
 * ctx: { db, deadline, callerId, files: { main(key), recording(key) } | null,
 *        counts: { docs, files, failedFiles, kept } }
 */
const outOfTime = (ctx) => Date.now() > ctx.deadline || (ctx.used?.() || 0) >= size('DATA_REQUEST_BUDGET', Infinity);

async function removeRefs(ctx, refs, recursive = false) {
  if (!refs.length) return;
  if (recursive) {
    for (let i = 0; i < refs.length; i += RECURSIVE_CHUNK()) await Promise.all(refs.slice(i, i + RECURSIVE_CHUNK()).map(r => ctx.db.recursiveDelete(r)));
  } else {
    const w = ctx.db.bulkWriter();
    w.onWriteError(e => e.failedAttempts < 3);
    refs.forEach(r => w.delete(r));
    await w.close();
  }
  ctx.counts.docs += refs.length;
}

async function removeFiles(ctx, keys, kind = 'main') {
  const failed = new Set();
  const del = ctx.files?.[kind];
  for (const key of [...new Set(keys.filter(Boolean))]) {
    if (!del) { failed.add(key); continue; }
    try { await del(key); ctx.counts.files++; } catch { failed.add(key); }
  }
  ctx.counts.failedFiles += failed.size;
  return failed;
}

/**
 * Deletes everything a query matches, CHUNK at a time. `prepare(docs)` may return the docs that
 * must stay (e.g. their files couldn't be removed); paging skips past them. Returns true when done.
 */
async function wipe(ctx, query, { recursive = false, prepare } = {}) {
  let after = null;
  for (;;) {
    if (outOfTime(ctx)) return false;
    const limit = recursive ? RECURSIVE_CHUNK() : CHUNK();
    let q = query.orderBy(FieldPath.documentId()).limit(limit);
    if (after) q = q.startAfter(after);
    const snap = await q.get();
    if (snap.empty) return true;
    const keep = prepare ? await prepare(snap.docs) : new Set();
    ctx.counts.kept += keep.size;
    await removeRefs(ctx, snap.docs.filter(d => !keep.has(d.id)).map(d => d.ref), recursive);
    if (keep.size) after = snap.docs[snap.docs.length - 1];
    if (snap.size < limit) return true;
  }
}
const col = (ctx, name) => ctx.db.collection(name);

/**
 * Walks every member's notification inbox (or conversation) once per run of the page's calls:
 * ctx.cursor remembers how far it got, so a later call doesn't start over.
 */
async function eachRef(ctx, key, refs, fn) {
  const after = ctx.cursor?.[key] || '';
  for (const ref of [...refs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (ref.id <= after) continue;
    if (outOfTime(ctx) || (await fn(ref)) === false) return false;
    if (ctx.cursor) ctx.cursor[key] = ref.id;
  }
  return true;
}
const wipeAll = (...names) => names.map(n => (ctx) => wipe(ctx, col(ctx, n)));

// A step returns true when it's finished.
const STEPS = {
  'notification-inbox': [
    async (ctx) => {
      // notifications/{uid} usually has no document of its own, only items/ under it.
      const refs = await col(ctx, 'notifications').listDocuments();
      for (let i = 0; i < refs.length; i += RECURSIVE_CHUNK()) {
        if (outOfTime(ctx)) return false;
        const part = refs.slice(i, i + RECURSIVE_CHUNK());
        const n = (await Promise.all(part.map(r => r.collection('items').count().get()))).reduce((s, c) => s + c.data().count, 0);
        await Promise.all(part.map(r => ctx.db.recursiveDelete(r)));
        ctx.counts.docs += n;
      }
      return true;
    },
  ],
  'chat-notifications': [
    async (ctx) => eachRef(ctx, 'chatNotices', await col(ctx, 'notifications').listDocuments(),
      (ref) => wipe(ctx, ref.collection('items').where('category', 'in', ['mention', 'thread', 'chat']))),
    (ctx) => wipe(ctx, col(ctx, 'notificationEvents').where('type', 'in', ['chat-message', 'chat-mention', 'thread-reply'])),
  ],
  'notification-history': [
    ...wipeAll('notificationEvents', 'notificationOutbox', 'notificationQueue'),
    async (ctx) => { await ctx.db.doc('notificationSettings/config').set({ outboxPending: false, queuePending: false }, { merge: true }); return true; },
  ],
  'notification-devices': wipeAll('notificationDevices'),

  'chat-messages': [
    (ctx) => wipe(ctx, col(ctx, 'messages'), {
      prepare: async (docs) => {
        const keysOf = (d) => (d.get('attachments') || []).map(a => a?.key).filter(Boolean);
        const failed = await removeFiles(ctx, docs.flatMap(keysOf));
        return new Set(docs.filter(d => keysOf(d).some(k => failed.has(k))).map(d => d.id));
      },
    }),
    ...wipeAll('messageReactions', 'messageReads', 'chatReads', 'chatTyping', 'savedMessages'),
  ],
  'chat-threads': [(ctx) => wipe(ctx, col(ctx, 'chatThreads'), { recursive: true })],
  'scheduled-notifications': [
    (ctx) => wipe(ctx, col(ctx, 'scheduledNotifications')),
    (ctx) => wipe(ctx, col(ctx, 'notificationTemplates')),
  ],
  'teacher-chats': [
    async (ctx) => {
      // listDocuments also finds conversations that only have messages under them.
      for (const thread of await col(ctx, 'teacherChats').listDocuments()) {
        if (outOfTime(ctx)) return false;
        const done = await wipe(ctx, thread.collection('messages'), {
          prepare: async (docs) => {
            const keysOf = (d) => (d.get('attachments') || []).map(a => a?.key).filter(Boolean);
            const failed = await removeFiles(ctx, docs.flatMap(keysOf));
            return new Set(docs.filter(d => keysOf(d).some(k => failed.has(k))).map(d => d.id));
          },
        });
        if (!done) return false;
        // A message whose file couldn't be removed keeps its conversation, so it can be retried.
        if ((await thread.collection('messages').limit(1).get()).empty) await ctx.db.recursiveDelete(thread);
      }
      return true;
    },
    async (ctx) => eachRef(ctx, 'directNotices', await col(ctx, 'notifications').listDocuments(),
      (ref) => wipe(ctx, ref.collection('items').where('category', '==', 'direct'))),
    (ctx) => wipe(ctx, col(ctx, 'notificationEvents').where('type', '==', 'teacher-chat')),
  ],
  'chat-shared': [
    (ctx) => wipe(ctx, col(ctx, 'chatShared'), {
      prepare: async (docs) => {
        const failed = await removeFiles(ctx, docs.map(d => d.get('key')));
        return new Set(docs.filter(d => failed.has(d.get('key'))).map(d => d.id));
      },
    }),
  ],
  'chat-board': [
    async (ctx) => {
      for (;;) {
        if (outOfTime(ctx)) return false;
        const snap = await col(ctx, 'messages').where('pinned', '==', true).limit(CHUNK()).get();
        if (snap.empty) return true;
        const w = ctx.db.bulkWriter();
        snap.docs.forEach(d => w.update(d.ref, { pinned: false, pinnedAt: FieldValue.delete(), pinnedBy: FieldValue.delete(), pinnedByName: FieldValue.delete() }));
        await w.close();
        ctx.counts.docs += snap.size;
      }
    },
    (ctx) => wipe(ctx, col(ctx, 'messages').where('type', '==', 'system')),
  ],

  members: [
    async (ctx) => {
      const users = (await col(ctx, 'users').get()).docs
        .filter(d => !ADMIN_ROLES.includes(d.get('role')) && d.id !== ctx.callerId);
      for (let i = 0; i < users.length; i += MEMBER_CHUNK()) {
        if (outOfTime(ctx)) return false;
        const uids = users.slice(i, i + MEMBER_CHUNK()).map(d => d.id);
        await getAuth().deleteUsers(uids);                      // missing accounts are simply skipped
        const devices = await col(ctx, 'notificationDevices').where('uid', 'in', uids).get();
        await removeRefs(ctx, devices.docs.map(d => d.ref));
        await removeRefs(ctx, uids.flatMap(u => ['notificationPrefs', 'presence'].map(c => ctx.db.doc(`${c}/${u}`))));
        await removeRefs(ctx, uids.flatMap(u => ['billing', 'notifications'].map(c => ctx.db.doc(`${c}/${u}`))), true);
        await removeRefs(ctx, uids.map(u => ctx.db.doc(`users/${u}`)), true);   // with their live notes
        ctx.counts.users = (ctx.counts.users || 0) + uids.length;
      }
      return true;
    },
  ],
  'access-requests': wipeAll('accessRequests', 'signupInvites', 'invites'),
  absences: wipeAll('absences'),

  plans: wipeAll('billingPlans'),
  payments: [...wipeAll('payments'), (ctx) => wipe(ctx, col(ctx, 'billing'), { recursive: true })],

  recordings: [
    (ctx) => wipe(ctx, col(ctx, 'liveRecordings'), {
      prepare: async (docs) => {
        const keep = new Set();
        for (const d of docs) {
          const r = d.data();
          if (r.status === 'recording') { keep.add(d.id); continue; }
          if (!r.merged && r.mediaKey && (await removeFiles(ctx, [r.mediaKey], 'recording')).size) { keep.add(d.id); continue; }
          if (r.videoId) {
            const v = await col(ctx, 'videos').doc(r.videoId).get();
            if (v.exists) { await removeFiles(ctx, [v.get('thumbnailKey')]); await removeRefs(ctx, [v.ref]); }
          }
        }
        return keep;
      },
    }),
  ],
  'live-classes': [
    (ctx) => wipe(ctx, col(ctx, 'liveSessions'), { recursive: true, prepare: async (docs) => new Set(docs.filter(d => d.get('status') === 'live').map(d => d.id)) }),
    ...wipeAll('liveActivity', 'liveHealth'),
  ],
  videos: [
    (ctx) => wipe(ctx, col(ctx, 'videos'), {
      prepare: async (docs) => {
        const keep = new Set();
        for (const d of docs) {
          const v = d.data();
          // A published recording's file belongs to the recording, which goes back to "ready to review".
          const fromRecording = v.source === 'live' || Array.isArray(v.parts);
          if ((await removeFiles(ctx, [fromRecording ? null : v.mediaKey, v.thumbnailKey])).size) { keep.add(d.id); continue; }
          if (fromRecording) {
            const recs = v.recordingId ? [col(ctx, 'liveRecordings').doc(v.recordingId)] : (await col(ctx, 'liveRecordings').where('videoId', '==', d.id).get()).docs.map(x => x.ref);
            await Promise.all(recs.map(r => r.update({ status: 'review', videoId: null }).catch(() => {})));
          }
        }
        return keep;
      },
    }),
    ...wipeAll('videoViews'),
  ],
  'video-stats': wipeAll('videoViews'),

  notices: wipeAll('notices', 'noticeSubmissions', 'announcements', 'homeMessages'),
  popups: wipeAll('popups', 'popupSubmissions', 'contentEvents'),
  feedback: wipeAll('bugReports', 'featureSuggestions', 'bugReportComments', 'featureSuggestionComments', 'contactMessages', 'classChangeRequests', 'accountRemovalRequests'),
};

/** Runs a data set (or 'everything') until it's done or out of time. Returns true when finished. */
export async function runDataSet(ctx, id) {
  const ids = id === 'everything' ? EVERYTHING : [id];
  for (const one of ids) {
    for (const [index, step] of (STEPS[one] || []).entries()) {
      const key = `${one}:${index}`;
      if (ctx.finished?.includes(key)) continue;       // done by an earlier call of this run
      if (outOfTime(ctx)) return false;
      if (!(await step(ctx))) return false;
      ctx.finished?.push(key);
    }
  }
  return true;
}

// ── counts for the page ──────────────────────────────────────────────────────
const n = async (q) => (await q.count().get()).data().count;
const sum = async (ctx, names) => (await Promise.all(names.map(c => n(col(ctx, c))))).reduce((a, b) => a + b, 0);
export const COUNTS = {
  'notification-inbox': async (ctx) => n(ctx.db.collectionGroup('items')),
  'notification-history': (ctx) => sum(ctx, ['notificationEvents', 'notificationOutbox', 'notificationQueue']),
  'notification-devices': (ctx) => sum(ctx, ['notificationDevices']),
  'chat-messages': (ctx) => sum(ctx, ['messages']),
  'chat-threads': (ctx) => sum(ctx, ['chatThreads']),
  'chat-shared': (ctx) => sum(ctx, ['chatShared']),
  'scheduled-notifications': (ctx) => sum(ctx, ['scheduledNotifications', 'notificationTemplates']),
  'teacher-chats': async (ctx) => (await col(ctx, 'teacherChats').listDocuments()).length,
  'chat-board': (ctx) => n(col(ctx, 'messages').where('pinned', '==', true)),
  members: async (ctx) => (await n(col(ctx, 'users'))) - (await n(col(ctx, 'users').where('role', 'in', ADMIN_ROLES))),
  'access-requests': (ctx) => sum(ctx, ['accessRequests']),
  absences: (ctx) => sum(ctx, ['absences']),
  plans: (ctx) => sum(ctx, ['billingPlans']),
  payments: (ctx) => sum(ctx, ['payments']),
  recordings: (ctx) => sum(ctx, ['liveRecordings']),
  'live-classes': (ctx) => sum(ctx, ['liveSessions']),
  videos: (ctx) => sum(ctx, ['videos']),
  'video-stats': (ctx) => sum(ctx, ['videoViews']),
  notices: (ctx) => sum(ctx, ['notices']),
  popups: (ctx) => sum(ctx, ['popups']),
  feedback: (ctx) => sum(ctx, ['bugReports', 'featureSuggestions', 'contactMessages', 'classChangeRequests', 'accountRemovalRequests']),
};
