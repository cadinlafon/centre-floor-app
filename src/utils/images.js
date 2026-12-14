/** Shrinks a picture to a small JPEG data URL, so it can live inside a Firestore document. */
export async function compressImage(file, { maxSide = 1100, maxBytes = 300_000 } = {}) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a picture.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('That picture couldn’t be read. Try a JPG or PNG.'); });
  const canvas = document.createElement('canvas');
  for (let side = maxSide; side >= 400; side -= 200) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.55]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= maxBytes) return url;
    }
  }
  throw new Error('That picture is too detailed to attach. Try a smaller one.');
}
