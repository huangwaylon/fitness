// A hike's track (docs/hiking.md "Data"): a line of points into a track file, shared by the build's script
// (scripts/hiking-tracks.ts: the baked trails), the relay's YAMAP import (relay/src/hikeRoute.ts) and the phone's GPX
// import (a user-registered hike's `hike_trk`, contract/hike.ts): the only converter (lib/hiking/track.ts's, which it
// replaced, is gone). The elevation smoothed over the raw points (a 15-point centred mean: GPS noise), then the
// line simplified (Douglas–Peucker, 5 m), coordinates to 5 decimals, elevations to 1. Pure (distances: geo.ts).
import { distM } from './geo.ts';

/** A track file: the baked trails' (static/hiking/tracks/<slug>.json) and a `hike_trk`'s body. */
export interface TrackFile {
  v: 1;
  /** The raw track's length (m): the simplified line is a little shorter (the trail view stretches to it). */
  len: number;
  /** [lon, lat, ele (m, smoothed)], 5 and 1 decimals. */
  pts: [number, number, number][];
  /** The waypoints (the summits). */
  wpts: { lon: number; lat: number; name: string }[];
}

/** A raw track point (a GPX's, YAMAP's); `brk`, the first of a GPX's later segment (the gap before it is no walk). */
export interface TrackPt { lat: number; lon: number; ele: number; brk?: true }
/** Whether a track's points say their heights: a GPX without <ele> reads every point as 0 m (parseGpx), and a real
 *  track never smooths to exactly 0 everywhere, so all 0 is "no elevation" (the trail's climb and its time by distance
 *  alone; no new key, so old rows and old pages read as ever). */
export const hasEle = (eles: Iterable<number>): boolean => {
  for (const z of eles) if (z !== 0) return true;
  return false;
};
/** A raw waypoint. */
export interface TrackWpt { lat: number; lon: number; name: string }

/** A `hike_trk`'s data at most, as JSON (its own cap, as a `wnote`'s: every other event's is the record's 20,000). */
export const HIKE_TRK_CHARS = 60_000;
/** The tolerances fitTrack tries (m), in order (a long day's track needs the coarser). */
const FIT_TOLS = [5, 10, 20, 40, 80] as const;
/** Room left in HIKE_TRK_CHARS for the event's own keys (`id`). */
const FIT_ROOM = 64;

/** An attribute's number, double- or single-quoted (NaN: none). */
const attr = (tag: string, k: string): number => {
  const m = new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? Number(m[1] ?? m[2]) : NaN;
};
const text = (s: string): string => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

/** A GPX's track points (every <trkpt>, in order, across segments: each later segment's first marked `brk`; a file
 *  with none, a planned route's <rtept>s) and waypoints. A point without <ele> is 0 m; one without a number throws. */
export function parseGpx(gpx: string): { pts: TrackPt[]; wpts: TrackWpt[] } {
  const ptsOf = (tag: 'trkpt' | 'rtept', seg: 'trkseg' | 'rte'): TrackPt[] => {
    const out: TrackPt[] = [];
    const segs = [...gpx.matchAll(new RegExp(`<${seg}\\b[^>]*>([\\s\\S]*?)<\\/${seg}>`, 'g'))].map((m) => m[1]);
    for (const body of segs.length ? segs : [gpx]) {
      let first = true;
      for (const m of body.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${tag}>)`, 'g'))) {
        const ele = /<ele>([^<]*)<\/ele>/.exec(m[2] ?? '')?.[1];
        out.push({ lat: attr(m[1], 'lat'), lon: attr(m[1], 'lon'), ele: ele === undefined ? 0 : Number(ele), ...(first && out.length ? { brk: true as const } : {}) });
        first = false;
      }
    }
    return out;
  };
  let pts = ptsOf('trkpt', 'trkseg');
  if (!pts.length) pts = ptsOf('rtept', 'rte');
  const wpts = [...gpx.matchAll(/<wpt\b([^>]*?)>([\s\S]*?)<\/wpt>/g)].map((m) => ({
    lat: attr(m[1], 'lat'), lon: attr(m[1], 'lon'), name: text(/<name>([\s\S]*?)<\/name>/.exec(m[2])?.[1] ?? '')
  }));
  if (pts.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !Number.isFinite(p.ele))) throw new Error('parseGpx: a track point without a number');
  return { pts, wpts };
}

/** A centred moving average of `w` points (15: it tames GPS elevation noise), narrower at the ends. */
export function smooth(v: readonly number[], w = 15): number[] {
  const h = w >> 1, out: number[] = [];
  for (let i = 0; i < v.length; i++) {
    const lo = Math.max(0, i - h), hi = Math.min(v.length, i + h + 1);
    let s = 0;
    for (let j = lo; j < hi; j++) s += v[j];
    out.push(s / (hi - lo));
  }
  return out;
}

/** The indices Douglas–Peucker keeps at `tol` metres (on a local flat projection round the first point): always the
 *  first and the last. `work.n` counts the distances measured (its cost: hikeTrack.test's budget, counted, not timed). */
export function simplify(pts: readonly { lat: number; lon: number }[], tol = 5, work?: { n: number }): number[] {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  // (its own radius on purpose, not geo.ts M_LAT: a change would move which points are kept, so the track files' bytes)
  const r = (Math.PI / 180) * 6371000, k = Math.cos((pts[0].lat * Math.PI) / 180);
  const x = pts.map((p) => p.lon * r * k), y = pts.map((p) => p.lat * r);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (work) work.n += b - a - 1;
    const dx = x[b] - x[a], dy = y[b] - y[a], len = Math.hypot(dx, dy);
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = len === 0 ? Math.hypot(x[i] - x[a], y[i] - y[a]) : Math.abs(dy * x[i] - dx * y[i] + x[b] * y[a] - y[b] * x[a]) / len;
      if (d > far) ((far = d), (at = i));
    }
    if (far > tol) ((keep[at] = 1), stack.push([a, at], [at, b]));
  }
  const out: number[] = [];
  keep.forEach((v, i) => v && out.push(i));
  return out;
}

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Raw points and waypoints as a track file: the elevations smoothed over the raw points first, then the line
 *  simplified at `tol` m. Throws on fewer than two points. */
export function trackOf(pts: readonly TrackPt[], wpts: readonly TrackWpt[], tol = 5): TrackFile {
  if (pts.length < 2) throw new Error('trackOf: fewer than two track points');
  const se = smooth(pts.map((p) => p.ele));
  let len = 0;
  for (let i = 1; i < pts.length; i++) if (!pts[i].brk) len += distM([pts[i - 1].lon, pts[i - 1].lat], [pts[i].lon, pts[i].lat]);
  return {
    v: 1,
    len: Math.round(len),
    pts: simplify(pts, tol).map((i) => [r5(pts[i].lon), r5(pts[i].lat), r1(se[i])]),
    wpts: wpts.map((w) => ({ lon: r5(w.lon), lat: r5(w.lat), name: w.name }))
  };
}

/** A GPX as a track file (trackOf). */
export const toTrack = (gpx: string, tol = 5): TrackFile => {
  const { pts, wpts } = parseGpx(gpx);
  return trackOf(pts, wpts, tol);
};

/** The track file a `hike_trk` carries: trackOf at 5 m, else 10, 20, 40, 80, the first whose JSON fits HIKE_TRK_CHARS
 *  with the event's id; null when none does (or fewer than two points). */
export function fitTrack(pts: readonly TrackPt[], wpts: readonly TrackWpt[]): TrackFile | null {
  if (pts.length < 2) return null;
  for (const tol of FIT_TOLS) {
    const t = trackOf(pts, wpts, tol);
    if (JSON.stringify(t).length <= HIKE_TRK_CHARS - FIT_ROOM) return t;
  }
  return null;
}
