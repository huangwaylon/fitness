// トレイル's photos, made on the phone (docs/hiking.md "Photos"; relay/src/img.ts HIKE takes only these): the picked
// image decoded and drawn whole (lib/photo.ts: its orientation, the encoding, the Exif cut, the id) into two canvases,
// the full picture (long edge at most HPIC_FULL_PX) and its thumb (HPIC_THUMB_PX), never scaled up, each at most FULL
// and THUMB's bytes.
import { HPIC_FULL_PX, HPIC_THUMB_PX } from '#lib/contract/hikePic.ts';
import { decodePhoto, drawFit, photoId, type Fit } from '#lib/photo.ts';

/** The pictures' bytes at most (the relay's HIMG_MAX is 1 MB), and where JPEG's quality steps down: WebP at 0.82 when
 *  it fits, else JPEG at 0.82, 0.7 past `soft`, 0.55 past `max`. */
export const FULL: Fit = { max: 900_000, soft: 520_000, q: [0.82, 0.7, 0.55] };
export const THUMB: Fit = { max: 160_000, soft: 90_000, q: [0.82, 0.7, 0.55] };

/** A picture's size with its long edge at most `edge` (never scaled up), its aspect kept. */
export function fitSize(w: number, h: number, edge: number): { w: number; h: number } {
  const k = Math.min(1, edge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The whole image drawn at `w`×`h` and encoded by `fit`, or null. */
const draw = (im: CanvasImageSource, w: number, h: number, fit: Fit) => drawFit(w, h, (g) => g.drawImage(im, 0, 0, w, h), fit);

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
    const full = await draw(d.im, f.w, f.h, FULL);
    const th = full ? await draw(d.im, t.w, t.h, THUMB) : null;
    if (!full || !th) return null;
    // (a picture no larger than a thumb: the two the same bytes, one id)
    const [img, thId] = await Promise.all([photoId(full), photoId(th)]);
    return { full, th, img, thId, w: f.w, h: f.h };
  } finally {
    URL.revokeObjectURL(d.url);
  }
}
