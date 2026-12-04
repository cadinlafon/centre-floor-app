// Rules for files sent in class chat. Imported by both the browser and the
// Netlify media function so the two can never disagree about what's allowed.

export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_CHAT_IMAGE_BYTES = 15 * 1024 * 1024;

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'avif', 'tif', 'tiff', 'svg'];

// Anything that could run or render as active content if someone opened it.
const BLOCKED_EXTENSIONS = [
  'exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'vbs', 'sh', 'bash', 'js', 'mjs', 'jar',
  'apk', 'app', 'dmg', 'html', 'htm', 'xhtml', 'php',
];

export function extensionOf(name) {
  const ext = String(name || '').split('.').pop();
  return ext === name ? '' : ext.toLowerCase();
}

/** Images are recognised by MIME type OR extension, so renaming one to dodge
 * the check (or leaving the type blank) doesn't work. */
export function isImageUpload(name, contentType) {
  return String(contentType || '').startsWith('image/') || IMAGE_EXTENSIONS.includes(extensionOf(name));
}

/** Returns a user-facing reason the upload isn't allowed, or null if it is. */
export function chatUploadError({ name, contentType, size, isAdmin }) {
  const ext = extensionOf(name);
  if (BLOCKED_EXTENSIONS.includes(ext)) return `.${ext} files can't be sent in chat.`;
  const image = isImageUpload(name, contentType);
  if (image && !isAdmin) return 'Only admins can send images.';
  if (!size) return 'That file looks empty.';
  if (image && size > MAX_CHAT_IMAGE_BYTES) return 'Images must be under 15 MB.';
  if (size > MAX_CHAT_FILE_BYTES) return 'Files must be under 25 MB.';
  return null;
}
