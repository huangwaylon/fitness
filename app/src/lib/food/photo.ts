// マイ食品's photo, made on the phone (docs/food-data.md "Pictures"; lib/photo.ts the making): the picked image's
// square (centred, or slid along its long side: cropOf) drawn into one PHOTO_PX canvas, encoded by PHOTO_FIT (WebP, else
// JPEG at 0.8, at 0.65 past 48 KB; at most 64 KB).
import { drawFit, photoId, type Fit } from '../photo.ts';

const PHOTO_PX = 384;
export const PHOTO_FIT: Fit = { max: 65_536, soft: 48 * 1024, q: [0.8, 0.65] };

/** The source's square: its short side, at `t` (0…1) along the long side (0.5: centred). */
export function cropOf(w: number, h: number, t = 0.5): { sx: number; sy: number; s: number } {
  const s = Math.min(w, h), k = Math.min(1, Math.max(0, t));
  return { sx: w > h ? Math.round((w - s) * k) : 0, sy: h > w ? Math.round((h - s) * k) : 0, s };
}

/** The square at `t` drawn at PHOTO_PX and encoded: its bytes and id, or null (nothing fit). */
export async function makePhoto(im: CanvasImageSource, w: number, h: number, t: number): Promise<{ blob: Blob; id: string } | null> {
  const { sx, sy, s } = cropOf(w, h, t);
  const blob = await drawFit(PHOTO_PX, PHOTO_PX, (g) => g.drawImage(im, sx, sy, s, s, 0, 0, PHOTO_PX, PHOTO_PX), PHOTO_FIT);
  return blob ? { blob, id: await photoId(blob) } : null;
}
