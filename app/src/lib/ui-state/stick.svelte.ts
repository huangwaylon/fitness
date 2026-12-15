// The island's stick (docs/design.md "The stick"): on or off, kept on this phone only (DEVICE.stick), off by default; the
// say picker's 「スティックで あるく」. `?stick=1|0` sets it for the tab without keeping it.
import { DEVICE, localKV, writeRaw } from '#lib/sync/storage.ts';

const parse = (v: string | null | undefined): boolean | null => (v === '1' ? true : v === '0' ? false : null);

function initial(): boolean {
  const q = typeof location === 'undefined' ? null : parse(new URLSearchParams(location.search).get('stick'));
  if (q !== null) return q;
  try {
    return parse(localKV()?.getItem(DEVICE.stick)) ?? false;
  } catch {
    return false;
  }
}

export const stick = $state<{ on: boolean }>({ on: initial() });

export function setStick(on: boolean): void {
  stick.on = on;
  writeRaw(localKV(), DEVICE.stick, on ? '1' : '0');
}
