/**
 * FE-06 client-side photo compression. Phones take 3–12 MB photos; we keep a small JPEG
 * (longest side 480 px, ~20–60 KB) so it fits in IndexedDB and syncs on 3G.
 */

export const PHOTO_MAX_SIDE = 480;
export const PHOTO_QUALITY = 0.72;

/** Scale (w, h) down to fit within `max` on the longest side. Never scales up. */
export function fitWithin(w: number, h: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

/** Browser only. Returns a JPEG data URL. */
export async function compressPhoto(file: File, max = PHOTO_MAX_SIDE, quality = PHOTO_QUALITY): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not a picture.');
  const bitmap = await loadImage(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read the picture.');
  ctx.fillStyle = '#fff'; // transparent PNGs → white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  if ('close' in bitmap) bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}
