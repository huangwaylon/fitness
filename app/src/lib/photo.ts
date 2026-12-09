// A photo made on the phone (マイ食品's: food/photo.ts; a trail's: components/hiking/photo.ts; relay/src/img.ts takes only
// these): the picked image decoded by an <img> (WebKit applies its EXIF orientation), drawn into a canvas, encoded WebP
// where the browser can (WebKit's canvas falls back to PNG: then JPEG, its quality stepped down to fit), at most a cap.
// A canvas's output carries no location, but WebKit's JPEG has an Exif segment of its own (APP1: its resolution, 76
// bytes): every APP1 and APP13 is cut (stripJpeg), as the relay refuses them. Its id: the first 128 bits of its
// SHA-256, so the op and the picture work offline.

/** An encoder: its blob of `type` at quality `q`, null if none. */
export type Encoder = (type: string, q: number) => Promise<Blob | null>;
/** The bytes at most, where JPEG's quality steps down (q[1] past `soft`, q[2] if any past `max`), its qualities (q[0]:
 *  the WebP's and the first JPEG's). */
export interface Fit { max: number; soft: number; q: readonly [number, number, number?] }

/** The bytes to keep from an encoder by `fit` (WebP when it fits, else JPEG stepped down); null: none fit. */
export async function encodeFit(enc: Encoder, fit: Fit): Promise<Blob | null> {
  const [q0, q1, q2] = fit.q;
  const webp = await enc('image/webp', q0);
  if (webp?.type === 'image/webp' && webp.size <= fit.max) return webp;
  let jpeg = await enc('image/jpeg', q0);
  if (jpeg && jpeg.size > fit.soft) jpeg = await enc('image/jpeg', q1);
  if (q2 !== undefined && jpeg && jpeg.size > fit.max) jpeg = await enc('image/jpeg', q2);
  return jpeg?.type === 'image/jpeg' && jpeg.size <= fit.max ? jpeg : null;
}

/** A JPEG without its APP1 (Exif, XMP) and APP13 (IPTC) segments, the rest as it was; anything else as it is. */
export function stripJpeg(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1];
    if (m === 0xda) break;
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (m !== 0xe1 && m !== 0xed) keep.push(b.subarray(i, end));
    i = end;
  }
  keep.push(b.subarray(i));
  const out = new Uint8Array(keep.reduce((n, x) => n + x.length, 0));
  keep.reduce((at, x) => (out.set(x, at), at + x.length), 0);
  return out;
}

/** A canvas's encoder: its blob of `type` at `q`, a JPEG's APP1 and APP13 cut. */
const canvasEnc = (cv: HTMLCanvasElement): Encoder => async (type, q) => {
  const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, type, q));
  return b?.type === 'image/jpeg' ? new Blob([stripJpeg(new Uint8Array(await b.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }) : b;
};

/** A `w`×`h` canvas, smoothed, `paint` drawing into it, encoded by `fit`; null: no canvas, or nothing fit. */
export async function drawFit(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, fit: Fit): Promise<Blob | null> {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  paint(g);
  const blob = await encodeFit(canvasEnc(cv), fit);
  cv.width = cv.height = 0;
  return blob;
}

/** The picture's id (a CustomOp's `img`, a hike photo's). */
export async function photoId(b: Blob): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()));
  return Array.from(d.subarray(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** A picked file decoded (its oriented size), or null; `url` its object URL (the crop's preview: revoke it after). */
export async function decodePhoto(file: Blob): Promise<{ im: HTMLImageElement; w: number; h: number; url: string } | null> {
  const url = URL.createObjectURL(file), im = new Image();
  im.decoding = 'async';
  im.src = url;
  try {
    await im.decode();
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
  return im.naturalWidth && im.naturalHeight ? { im, w: im.naturalWidth, h: im.naturalHeight, url } : (URL.revokeObjectURL(url), null);
}
