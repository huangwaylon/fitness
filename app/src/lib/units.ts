// Distances in km or miles (docs/design.md §Trips): a choice of this phone's (旅行's 設定 tab, DEVICE travelUnits; km by
// default), never synced: the guides, the trails, 保存した場所. Reactive without runes: a read of `units.current` in a
// template or an effect is tracked (createSubscriber), so every `{km:}` the guide shows follows the switch at once.
//   fmtKm(9.8)          '9.8 km' | '6.1 mi'
//   fmtM(444)           '444 m' | '1,457 ft'      (a height)
//   kmParts, mParts     the figure and unit apart: { value: '9.8', unit: 'km' }
//   fmtDist(1234)       '1.2 km' | '0.8 mi'       (a distance given in metres, rounded as a list row says it)
//   units.current       'km' | 'mi'
//   setUnits('mi')
import { createSubscriber } from 'svelte/reactivity';
import { DEVICE, localKV, writeRaw } from '#lib/sync/storage.ts';

export type Units = 'km' | 'mi';
export const UNITS: readonly Units[] = ['km', 'mi'];

/** A mile in km (international mile). */
const KM_PER_MI = 1.609344;

const parse = (v: string | null | undefined): Units | null => (v === 'km' || v === 'mi' ? v : null);

function initial(): Units {
  try {
    return parse(localKV()?.getItem(DEVICE.travelUnits)) ?? 'km';
  } catch {
    return 'km';
  }
}

let value: Units = initial();
let changed: (() => void) | null = null;
const subscribe = createSubscriber((update) => {
  changed = update;
  return () => (changed = null);
});

/** The distance unit shown on this phone. */
export const units = {
  get current(): Units {
    subscribe();
    return value;
  }
};

/** Pick km or miles on this phone (kept for the next launch). */
export function setUnits(u: Units): void {
  if (u === value) return;
  value = u;
  writeRaw(localKV(), DEVICE.travelUnits, u);
  changed?.();
}

const NUM = [new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }), new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })];

/** A figure and its unit apart (a stat cell's: kmParts, mParts); joined, fmtKm's and fmtM's. */
export type Parts = { value: string; unit: string };
const joined = (p: Parts): string => `${p.value} ${p.unit}`;

/** A distance (given in km) in this phone's unit: one decimal under 100 ('9.8' km, '6.1' mi), whole past it ('1,234'). */
export function kmParts(km: number): Parts {
  const u = units.current;
  const n = u === 'mi' ? km / KM_PER_MI : km;
  return { value: NUM[Math.abs(n) < 100 ? 0 : 1].format(n), unit: u };
}
/** kmParts as one string: '9.8 km', '6.1 mi'. @public (the guide's `{km:}` tokens) */
export const fmtKm = (km: number): string => joined(kmParts(km));

/** A height in metres: '444' m or '1,457' ft. */
export const mParts = (m: number): Parts =>
  units.current === 'mi' ? { value: Math.round(m * 3.28084).toLocaleString('en-US'), unit: 'ft' } : { value: m.toLocaleString('en-US'), unit: 'm' };
/** mParts as one string: '444 m', '1,457 ft'. */
export const fmtM = (m: number): string => joined(mParts(m));

/** A mile in metres, a foot in metres (international). */
const MI_M = 1609.344, FT_M = 0.3048;

/** A whole-unit distance: one decimal under 10 ('1.2 km'), whole past it ('12 km'). */
function far(n: number, u: string): string {
  const tenths = Math.round(n * 10) / 10;
  return tenths < 10 ? `${tenths.toFixed(1)} ${u}` : `${Math.round(n).toLocaleString('en-US')} ${u}`;
}

/** A distance in metres as a row says it: '350 m', '1.2 km', '12 km'; in miles '500 ft' (under a tenth of a mile),
 *  '0.8 mi', '12 mi'. */
export function fmtDist(m: number): string {
  if (units.current === 'mi') return m < MI_M / 10 ? `${Math.max(10, Math.round(m / FT_M / 10) * 10)} ft` : far(m / MI_M, 'mi');
  const tens = Math.round(m / 10) * 10;
  return tens < 1000 ? `${Math.max(10, tens)} m` : far(m / 1000, 'km');
}
