// トレイル's photos, made on the phone (docs/hiking.md "Photos"; relay/src/img.ts HIKE takes only these): the picked
// image decoded by an <img> (WebKit applies its EXIF orientation: lib/food/photo.ts decodePhoto), drawn whole into two
// canvases, the full picture (long edge at most HPIC_FULL_PX) and its thumb (HPIC_THUMB_PX), never scaled up, each
// encoded WebP where the browser can (WebKit's canvas falls back to PNG: then JPEG, its quality stepped down to fit),
// at most FULL_MAX and THUMB_MAX bytes. A canvas's output carries no location; WebKit's JPEG has an Exif segment of its
// own (APP1: its resolution), cut with every APP1 and APP13 (food/photo.ts stripJpeg), as the relay refuses them. Each
// named by the first 128 bits of its SHA-256 (photoId), so the op and the pictures work offline.
import { HPIC_FULL_PX, HPIC_THUMB_PX } from '#lib/contract/hikePic.ts';
import { decodePhoto, photoId, stripJpeg } from '#lib/food/photo.ts';

/** The pictures' bytes at most (the relay's HIMG_MAX is 1 MB), and where JPEG's quality steps down. */
export const FULL_MAX = 900_000;
const FULL_SOFT = 520_000;
export const THUMB_MAX = 160_000;
const THUMB_SOFT = 90_000;

/** A picture's size with its long edge at most `edge` (never scaled up), its aspect kept. */
export function fitSize(w: number, h: number, edge: number): { w: number; h: number } {
  const k = Math.min(1, edge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The bytes to keep from an encoder (`type`, quality → its blob, null if none): WebP at 0.82 when it fits, else JPEG
 *  at 0.82, 0.7 past `soft`, 0.55 past `max`; null: none fit. */
export async function encodeFit(enc: (type: string, q: number) => Promise<Blob | null>, max: number, soft: number): Promise<Blob | null> {
  const webp = await enc('image/webp', 0.82);
  if (webp?.type === 'image/webp' && webp.size <= max) return webp;
  let jpeg = await enc('image/jpeg', 0.82);
  if (jpeg && jpeg.size > soft) jpeg = await enc('image/jpeg', 0.7);
  if (jpeg && jpeg.size > max) jpeg = await enc('image/jpeg', 0.55);
  return jpeg?.type === 'image/jpeg' && jpeg.size <= max ? jpeg : null;
}

/** The whole image drawn at `w`×`h` and encoded (above), or null. */
async function draw(im: CanvasImageSource, w: number, h: number, max: number, soft: number): Promise<Blob | null> {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, w, h);
  const blob = await encodeFit(async (type, q) => {
    const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, type, q));
    return b?.type === 'image/jpeg' ? new Blob([stripJpeg(new Uint8Array(await b.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }) : b;
  }, max, soft);
  cv.width = cv.height = 0;
  return blob;
}

/** A trail photo made from a picked file: its two pictures, their ids and the full one's size; null when it won't
 *  decode or encode. */
export type HikePhoto = { full: Blob; th: Blob; img: string; thId: string; w: number; h: number };
export async function makeHikePhoto(file: Blob): Promise<HikePhoto | null> {
  const d = await decodePhoto(file);
  if (!d) return null;
  try {
    const f = fitSize(d.w, d.h, HPIC_FULL_PX), t = fitSize(d.w, d.h, HPIC_THUMB_PX);
    // (an image under 16 px a side: the relay's floor)
    if (Math.min(t.w, t.h) < 16) return null;
    const full = await draw(d.im, f.w, f.h, FULL_MAX, FULL_SOFT);
    const th = full ? await draw(d.im, t.w, t.h, THUMB_MAX, THUMB_SOFT) : null;
    if (!full || !th) return null;
    // (a picture no larger than a thumb: the two the same bytes, one id)
    const [img, thId] = await Promise.all([photoId(full), photoId(th)]);
    return { full, th, img, thId, w: f.w, h: f.h };
  } finally {
    URL.revokeObjectURL(d.url);
  }
}
