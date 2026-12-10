// 保存した場所's distances (docs/places.md): a list's home, and the places near a trail's track (the trail map's layer: docs/hiking.md "Saved places"). Pure. (A distance as a row says
// it: lib/units.ts fmtDist.)

import { distM, M_LAT, mLon as mLonAt, type LL } from '#lib/contract/geo.ts';

/** A list's home's reach (m: homeOf). */
const HOME_M = 300_000;

/** A fresh phone's first view (保存した場所): every point, or, spread over more than 90° of longitude (a list with places
 *  abroad: the whole world can't be fitted on a phone, MapLibre's fit of it lands at sea), those within HOME_M of the
 *  median point (the list's home). */
export function homeOf(lls: readonly LL[]): LL[] {
  if (!lls.length) return [];
  let w = Infinity, e = -Infinity;
  for (const [x] of lls) ((w = Math.min(w, x)), (e = Math.max(e, x)));
  if (e - w <= 90) return [...lls];
  const mid = (k: 0 | 1) => lls.map((p) => p[k]).sort((a, b) => a - b)[lls.length >> 1];
  const m: LL = [mid(0), mid(1)];
  const near = lls.filter((p) => distM(m, p) <= HOME_M);
  return near.length ? near : [m];
}

/**
 * The points within `maxM` of a track (its [lon, lat] points), nearest first, at most `cap` (the defaults: the saved
 * places a trail's or a trip day's map shows, map/places/layer.svelte.ts): a box test first (the
 * track's box grown by maxM), then each survivor's distance to the segments in its grid cell (maxM square; each
 * segment filed under every cell its box grown by a cell touches), on a flat projection about the track's middle
 * latitude (true to a few metres over a day's walk). ~1 ms for 3,400 places and an 8,000-point track. A point of NaNs
 * (TRACK_BREAK) ends a piece: no segment joins the points either side of it (a trip day's separate lines and stops,
 * never a chord from the day's end back to its start: R9c TR-L2); a piece of one point is that point.
 */
export const TRACK_BREAK: readonly [number, number] = [NaN, NaN];
export function nearTrack<T extends { lat: number; lng: number }>(items: readonly T[], track: readonly (readonly number[])[], maxM = 2000, cap = 40): { it: T; d: number }[] {
  if (!track.length) return [];
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  for (const [lon, lat] of track) if (!Number.isNaN(lon) && !Number.isNaN(lat)) ((w = Math.min(w, lon)), (e = Math.max(e, lon)), (s = Math.min(s, lat)), (n = Math.max(n, lat)));
  if (w === Infinity) return [];
  const mLat = M_LAT, mLon = mLonAt((s + n) / 2);
  const gLat = maxM / mLat, gLon = maxM / mLon;
  const xs = track.map((p) => p[0] * mLon), ys = track.map((p) => p[1] * mLat);
  const cell = (v: number) => Math.floor(v / maxM);
  const at = (cx: number, cy: number) => cx * 1_000_003 + cy;
  const grid = new Map<number, number[]>();
  /** A segment's end: the next point, or its own start at a piece's end (a break, the track's end). */
  const next = (i: number) => (i + 1 < xs.length && !Number.isNaN(xs[i + 1]) && !Number.isNaN(ys[i + 1]) ? i + 1 : i);
  for (let i = 0; i < xs.length; i++) {
    if (Number.isNaN(xs[i]) || Number.isNaN(ys[i])) continue;
    const j = next(i);
    const x0 = cell(Math.min(xs[i], xs[j])) - 1, x1 = cell(Math.max(xs[i], xs[j])) + 1;
    const y0 = cell(Math.min(ys[i], ys[j])) - 1, y1 = cell(Math.max(ys[i], ys[j])) + 1;
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = at(cx, cy), l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    }
  }
  const out: { it: T; d: number }[] = [];
  const max2 = maxM * maxM;
  for (const it of items) {
    if (it.lat < s - gLat || it.lat > n + gLat || it.lng < w - gLon || it.lng > e + gLon) continue;
    const px = it.lng * mLon, py = it.lat * mLat;
    const segs = grid.get(at(cell(px), cell(py)));
    if (!segs) continue;
    let best = Infinity;
    for (const i of segs) {
      const j = next(i);
      const ax = xs[i], ay = ys[i], dx = xs[j] - ax, dy = ys[j] - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
      const ex = px - (ax + t * dx), ey = py - (ay + t * dy), d2 = ex * ex + ey * ey;
      if (d2 < best) best = d2;
    }
    if (best <= max2) out.push({ it, d: Math.sqrt(best) });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, cap);
}
