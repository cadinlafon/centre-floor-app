import { auth } from './firebase';
import { chatUploadError } from '../utils/chatFiles';

function getMediaUrl() {
  const fromEnv = import.meta.env.VITE_MEDIA_FUNCTION_URL;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : '/.netlify/functions/media';
}

/** Calls the Netlify media function as the signed-in user. */
export async function callMedia(action, payload = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const response = await fetch(getMediaUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

const EXTENSION_TYPES = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
};

/** Browsers leave file.type empty for some audio formats (.m4a, .flac). */
export function contentTypeFor(file) {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return EXTENSION_TYPES[ext] || '';
}

/** PUTs a file straight to a signed B2 URL, reporting progress. Resolves when
 * the upload finishes; call the returned `abort()` to cancel. */
export function uploadToSignedUrl(url, file, contentType, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload failed (${xhr.status}). Check the bucket's CORS settings.`));
    };
    xhr.onerror = () => reject(new Error('Upload failed — network error or the bucket blocked the request (CORS).'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Uploads a chat attachment to B2 and returns the descriptor stored on the
 * message. Throws a readable error if the file isn't allowed. */
export async function uploadChatFile(target, file, isAdmin, onProgress) {
  const contentType = contentTypeFor(file) || 'application/octet-stream';
  const reason = chatUploadError({ name: file.name, contentType, size: file.size, isAdmin });
  if (reason) throw new Error(reason);

  // target is { room } for Class Chat or { thread } for a private Teacher Chat.
  const { url, key } = await callMedia('chat-upload-url', {
    ...target, fileName: file.name, contentType, size: file.size,
  });
  await uploadToSignedUrl(url, file, contentType, onProgress).promise;
  return { name: file.name, size: file.size, type: contentType, key };
}
