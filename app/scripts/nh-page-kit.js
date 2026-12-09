// @ts-nocheck -- a plain browser module (the converters' pages import it as /kit.js), not part of the app's build.
// What the converters' pages (scripts/*-page.js, run in Chrome by scripts/nh.ts openConverterPage, which serves this
// as /kit.js) share: the sRGB transfer functions, an image fetched as decoded (no colour conversion, no premultiplied
// alpha), its pixels at a size, ImageData on a canvas, and a gray material's gradient.

export const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** An image as it is in its file (no colour conversion, straight alpha); null for no URL or a missing file. */
export async function bitmap(url) {
  if (!url) return null;
  const r = await fetch(url);
  if (!r.ok) return null;
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

/** An image's pixels at w × h (scaled by the canvas: a smooth downscale). */
export function pixels(bm, w, h) {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bm, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

/** ImageData on a canvas of its size. */
export function canvasOf(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

/** The gradient for a gray material: <name>Color_Grd, else the one of its part (trunk, flowers, leaves). */
export function grdFor(name, all) {
  const base = name.replace(/^m/, '');
  const exact = all.find((x) => x.split('/').pop().replace(/^m/, '').startsWith(`${base}Color_Grd`));
  if (exact) return exact;
  if (/Trunk/.test(name)) return all.find((x) => /TrunkColor_Grd/.test(x));
  if (/Flow|Petal/.test(name)) return all.find((x) => /(Flow|Petal)Color_Grd/.test(x));
  return all.find((x) => !/TrunkColor|FlowColor|PetalColor/.test(x)) ?? null;
}
