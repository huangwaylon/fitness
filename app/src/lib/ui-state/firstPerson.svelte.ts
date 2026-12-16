// The rooms' first-person view (docs/design.md "First person"): on or off, kept on this phone only (DEVICE.fpv), the
// same in the tent, the homes and the museum. `?fpv=1|0` sets it for the tab without keeping it.
import { DEVICE, devicePref, localKV, remove } from '#lib/sync/storage.ts';

const parse = (v: string | null | undefined): boolean | null => (v === '1' ? true : v === '0' ? false : null);
/** The key it was kept under till 12-15: reset to off once for every phone (the user: off by default), dropped as it's
 *  read. */
const OLD_FPV = 'island.fpv';

/** This phone's kept choice (DEVICE.fpv), off when there's none. */
const pref = devicePref(DEVICE.fpv, parse, false, (on) => (on ? '1' : '0'));

function initial(): boolean {
  const q = typeof location === 'undefined' ? null : parse(new URLSearchParams(location.search).get('fpv'));
  if (q !== null) return q;
  // (the old key ignored and removed)
  remove(localKV(), OLD_FPV);
  return pref.read();
}

export const firstPerson = $state<{ on: boolean }>({ on: initial() });

export function setFirstPerson(on: boolean): void {
  firstPerson.on = on;
  pref.write(on);
}
