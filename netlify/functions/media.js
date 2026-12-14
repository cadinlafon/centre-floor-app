import { randomUUID } from 'node:crypto';
import {
  S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getDb, getCallerUser, readJsonBody, json, respond } from '../lib/server.js';
import { canViewVideo, isAdminProfile } from '../../src/utils/videoVisibility.js';
import { chatUploadError, isImageUpload, mediaTypeFor } from '../../src/utils/chatFiles.js';
import { inThread } from '../../src/features/teacherChat/shared.js';
import { isPublished } from '../../src/features/videos/shared.js';

// Backblaze B2 is accessed through its S3-compatible API. The bucket is
// PRIVATE: nothing is ever readable without a short-lived signed URL that this
// function hands out after checking who is asking.
const B2_KEY_ID = process.env.B2_KEY_ID || '';
const B2_APPLICATION_KEY = process.env.B2_APPLICATION_KEY || '';
const B2_BUCKET_NAME = process.env.B2_BUCKET_NAME || '';
const B2_S3_ENDPOINT = process.env.B2_S3_ENDPOINT || '';

const UPLOAD_URL_TTL = 60 * 60;       // must be *started* within an hour
const PLAYBACK_URL_TTL = 6 * 60 * 60; // players make many range requests while streaming
const MAX_IDS = 100;
const CHAT_ROOMS = ['class-chat'];

let s3Client = null;
function getS3() {
  if (!B2_KEY_ID || !B2_APPLICATION_KEY || !B2_BUCKET_NAME || !B2_S3_ENDPOINT) return null;
  if (!s3Client) {
    const region = B2_S3_ENDPOINT.match(/s3\.([^.]+)\.backblazeb2\.com/)?.[1] || 'us-west-004';
    s3Client = new S3Client({
      region,
      endpoint: B2_S3_ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: B2_KEY_ID, secretAccessKey: B2_APPLICATION_KEY },
      // Newer AWS SDK builds add CRC32 checksum params to presigned URLs, which
      // B2's S3 API doesn't support — only compute them when truly required.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return s3Client;
}

const UPLOAD_KINDS = {
  media: { prefix: 'media', type: /^(audio|video)\// },
  thumbnail: { prefix: 'thumbnails', type: /^image\// },
};

function safeFileName(name) {
  return String(name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'file';
}

async function signGet(s3, key) {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: B2_BUCKET_NAME, Key: key }),
    { expiresIn: PLAYBACK_URL_TTL },
  );
}

async function loadVideoFor(db, caller, id) {
  const snap = await db.collection('videos').doc(String(id)).get();
  if (!snap.exists) return { error: json(404, { ok: false, error: 'Not found' }) };
  const data = snap.data();
  if (!canViewVideo(data.visibleTo, caller) || (!isPublished(data) && !isAdminProfile(caller))) {
    return { error: json(403, { ok: false, error: 'You do not have access to this recording.' }) };
  }
  return { snap, data };
}

async function handleRequest(event) {
  const db = getDb();
  const s3 = getS3();
  if (!db || !s3) {
    return json(500, { ok: false, error: 'Media storage is not configured.' });
  }

  let body;
  try {
    body = await readJsonBody(event);
  } catch {
    return json(400, { ok: false, error: 'Invalid JSON body' });
  }

  const caller = await getCallerUser(db, event);
  if (!caller) return json(401, { ok: false, error: 'Unauthorized' });
  const admin = isAdminProfile(caller);
  if (!admin && caller.status !== 'approved') {
    return json(403, { ok: false, error: 'Your account is not approved yet.' });
  }

  switch (body.action) {
    case 'upload-url': {
      if (!admin) return json(403, { ok: false, error: 'Admins only' });
      const kind = UPLOAD_KINDS[body.kind];
      if (!kind) return json(400, { ok: false, error: 'Unknown upload kind' });
      const contentType = String(body.contentType || '');
      if (!kind.type.test(contentType)) {
        return json(400, { ok: false, error: `That file type (${contentType || 'unknown'}) isn't allowed here.` });
      }
      const key = `${kind.prefix}/${randomUUID()}/${safeFileName(body.fileName)}`;
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket: B2_BUCKET_NAME, Key: key, ContentType: contentType }),
        { expiresIn: UPLOAD_URL_TTL },
      );
      return json(200, { ok: true, url, key });
    }

    case 'play-url': {
      const { data, error } = await loadVideoFor(db, caller, body.id);
      if (error) return error;
      if (!data.mediaKey) return json(400, { ok: false, error: 'This item has no uploaded file.' });
      // Merged live recordings play as several files in a row.
      if (Array.isArray(data.parts) && data.parts.length) {
        const urls = await Promise.all(data.parts.map(p => signGet(s3, p.mediaKey)));
        return json(200, { ok: true, url: urls[0], urls, durations: data.parts.map(p => p.durationSec || 0) });
      }
      return json(200, { ok: true, url: await signGet(s3, data.mediaKey) });
    }

    case 'thumb-urls': {
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, MAX_IDS) : [];
      const urls = {};
      await Promise.all(ids.map(async (id) => {
        const snap = await db.collection('videos').doc(String(id)).get();
        const data = snap.exists ? snap.data() : null;
        if (data?.thumbnailKey && (admin || (canViewVideo(data.visibleTo, caller) && isPublished(data)))) {
          urls[id] = await signGet(s3, data.thumbnailKey);
        }
      }));
      return json(200, { ok: true, urls });
    }

    case 'chat-upload-url': {
      // Any approved student may send a file; images are admin-only, enforced
      // here (not just in the UI) by refusing to sign an upload URL for them.
      const room = String(body.room || '');
      const thread = String(body.thread || '');
      if (thread) {
        // A private conversation: only its two people, and only while that teacher is the teacher.
        const current = (await db.collection('chatSettings').doc('teacher').get()).data()?.teacherId;
        if (!inThread(thread, caller.id) || !thread.startsWith(`${current}__`)) return json(403, { ok: false, error: 'You can’t send files in this conversation.' });
      } else if (!CHAT_ROOMS.includes(room)) return json(400, { ok: false, error: 'Unknown chat room' });
      const contentType = String(body.contentType || 'application/octet-stream');
      const reason = chatUploadError({
        name: body.fileName, contentType, size: Number(body.size) || 0, isAdmin: admin,
      });
      if (reason) return json(403, { ok: false, error: reason });
      const folder = thread ? `direct/${thread}` : `chat/${room}`;
      const key = `${folder}/${caller.id}/${randomUUID()}/${safeFileName(body.fileName)}`;
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket: B2_BUCKET_NAME, Key: key, ContentType: contentType }),
        { expiresIn: UPLOAD_URL_TTL },
      );
      return json(200, { ok: true, url, key });
    }

    case 'chat-urls': {
      const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, MAX_IDS)
        .filter(k => typeof k === 'string' && (CHAT_ROOMS.some(r => k.startsWith(`chat/${r}/`))
          || (k.startsWith('direct/') && inThread(k.split('/')[1], caller.id))));
      const urls = {};
      await Promise.all(keys.map(async (key) => {
        const name = key.split('/').pop();
        // Images, video and audio display inline (video/audio always served as that type, whatever
        // was uploaded); everything else is forced to download so a shared file can never render as a page.
        const playable = mediaTypeFor(name);
        const inline = playable || isImageUpload(name, '');
        urls[key] = await getSignedUrl(
          s3,
          new GetObjectCommand({
            Bucket: B2_BUCKET_NAME,
            Key: key,
            ...(inline ? {} : { ResponseContentDisposition: `attachment; filename="${name}"` }),
            ...(playable ? { ResponseContentType: playable } : {}),
          }),
          { expiresIn: PLAYBACK_URL_TTL },
        );
      }));
      return json(200, { ok: true, urls });
    }

    case 'replace-thumbnail': {
      // Swaps (or clears) a recording's thumbnail and removes the old file, so
      // editing never leaves orphaned objects in the bucket.
      if (!admin) return json(403, { ok: false, error: 'Admins only' });
      const newKey = body.key ? String(body.key) : null;
      if (newKey && !newKey.startsWith('thumbnails/')) {
        return json(400, { ok: false, error: 'Invalid thumbnail key' });
      }
      const ref = db.collection('videos').doc(String(body.id));
      const snap = await ref.get();
      if (!snap.exists) return json(404, { ok: false, error: 'Not found' });
      const oldKey = snap.data().thumbnailKey;
      await ref.update({ thumbnailKey: newKey });
      if (oldKey && oldKey !== newKey) {
        try {
          await s3.send(new DeleteObjectCommand({ Bucket: B2_BUCKET_NAME, Key: oldKey }));
        } catch (err) {
          console.error('Failed to delete old thumbnail', oldKey, err);
        }
      }
      return json(200, { ok: true });
    }

    case 'delete': {
      if (!admin) return json(403, { ok: false, error: 'Admins only' });
      const ref = db.collection('videos').doc(String(body.id));
      const snap = await ref.get();
      if (!snap.exists) return json(404, { ok: false, error: 'Not found' });
      const data = snap.data();
      const failed = [];
      // A published live recording's file belongs to the recording (Élan Admin → Live → Recordings):
      // removing it from the library leaves the file, and the recording goes back to "ready to review".
      const fromRecording = data.source === 'live' || Array.isArray(data.parts);
      if (fromRecording) {
        const recRefs = data.recordingId
          ? [db.collection('liveRecordings').doc(data.recordingId)]
          : (await db.collection('liveRecordings').where('videoId', '==', ref.id).get()).docs.map(d => d.ref);  // published before recordingId existed
        await Promise.all(recRefs.map(r => r.update({ status: 'review', videoId: null }).catch(() => {})));
      }
      for (const key of [fromRecording ? null : data.mediaKey, data.thumbnailKey].filter(Boolean)) {
        try {
          await s3.send(new DeleteObjectCommand({ Bucket: B2_BUCKET_NAME, Key: key }));
        } catch (err) {
          console.error('Failed to delete B2 object', key, err);
          failed.push(key);
        }
      }
      // Only drop the Firestore record if the files are really gone, so a
      // failed delete can be retried instead of orphaning paid storage.
      if (failed.length) {
        return json(502, { ok: false, error: 'Could not delete the stored file. Nothing was removed — please try again.' });
      }
      await ref.delete();
      return json(200, { ok: true });
    }

    default:
      return json(400, { ok: false, error: 'Unknown action' });
  }
}

export default async function handler(event) {
  return respond('media', handleRequest, event);
}
