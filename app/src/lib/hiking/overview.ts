// トレイル's 地図 tab (docs/hiking.md "Screens"): one pin a trail on the overview map and the two framings the 日本 ·
// アメリカ switch jumps to. Pure. Every guide trail is pinned at its `center`; a registered hike only with a track (one
// without sits at user.ts's Tokyo stand-in, which is nowhere it was walked). A framing is the box round its anchor city
// (Tokyo, Seattle: where we'd leave from) and the pins inside its area, a margin round it; the map opens on Japan's.
import type { Trail } from './types.ts';
import { statusOf, type Status } from './list.ts';

export type Frame = 'jp' | 'us';
export const FRAMES: readonly Frame[] = ['jp', 'us'];

export interface Pin {
  slug: string;
  lon: number;
  lat: number;
  /** Its list section (list.ts statusOf): the pin's colour. */
  status: Status;
}

export type Box = [[west: number, south: number], [east: number, north: number]];

/** Each framing's anchor (lon, lat) and the area whose pins it takes in: Japan (GSI's box, user.ts inJapan); the
 *  contiguous US with Alaska's south (a registered hike in Colorado widens アメリカ's framing; New Zealand's never). */
const AREA: Record<Frame, { anchor: [number, number]; w: number; s: number; e: number; n: number }> = {
  jp: { anchor: [139.767, 35.681], w: 122, s: 20, e: 154, n: 46 },
  us: { anchor: [-122.335, 47.608], w: -170, s: 18, e: -60, n: 72 }
};
/** The margin round a framing's box (degrees): a pin at its edge clear of the map's own. */
const MARGIN = 0.3;

const pinnable = (t: Trail): boolean => !t.user || t.user.track;

/** The pins: the guide's trails, then the registered hikes with a track. */
export function pinsOf(trails: readonly Trail[], today: string): Pin[] {
  return trails.filter(pinnable).map((t) => ({ slug: t.slug, lon: t.center.lon, lat: t.center.lat, status: statusOf(t, today) }));
}

const inArea = (f: Frame, lon: number, lat: number): boolean => ((a) => lon >= a.w && lon <= a.e && lat >= a.s && lat <= a.n)(AREA[f]);

/** The framing's box: its anchor and its area's pins, MARGIN round. */
export function frameBox(f: Frame, pins: readonly Pick<Pin, 'lon' | 'lat'>[]): Box {
  const [ax, ay] = AREA[f].anchor;
  let w = ax, e = ax, s = ay, n = ay;
  for (const p of pins) if (inArea(f, p.lon, p.lat)) ((w = Math.min(w, p.lon)), (e = Math.max(e, p.lon)), (s = Math.min(s, p.lat)), (n = Math.max(n, p.lat)));
  return [[w - MARGIN, s - MARGIN], [e + MARGIN, n + MARGIN]];
}

/** The framing the map's centre is in (the switch's pressed one), or null: neither (panned out to the Pacific). */
export const frameAt = (lon: number, lat: number): Frame | null => FRAMES.find((f) => inArea(f, lon, lat)) ?? null;
