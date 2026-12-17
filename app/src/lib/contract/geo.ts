// Distances on the earth, the one place for them (the trails, 保存した場所, the offline maps, the relay's GPX import):
// a point as [lng, lat], metres between two (haversine), and the flat earth over a few km (equirectangular: metres per
// degree of latitude, of longitude at a latitude; within ~0.1 % at a trail's spans; across many km use distM). Pure.

export type LL = [lng: number, lat: number];

/** The earth's radius the distances use (m). */
const R = 6_371_000;
const RAD = Math.PI / 180;

/** Metres between two [lng, lat] points (haversine). */
export function distM(a: readonly number[], b: readonly number[]): number {
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** Metres per degree of latitude (the flat earth's). */
export const M_LAT = 111_320;
/** Metres per degree of longitude at `lat`. */
export const mLon = (lat: number): number => M_LAT * Math.cos(lat * RAD);
/** Metres between two [lng, lat] points a few km apart, the scale at their middle latitude. */
export const flatM = (a: readonly number[], b: readonly number[]): number => Math.hypot((b[0] - a[0]) * mLon((a[1] + b[1]) / 2), (b[1] - a[1]) * M_LAT);
