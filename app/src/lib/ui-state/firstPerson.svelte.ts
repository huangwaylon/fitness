// The rooms' first-person view (docs/design.md "First person"): on or off, kept on this phone only (DEVICE.fpv), the
// same in the tent, the homes and the museum. `?fpv=1|0` sets it for the tab without keeping it.
import { DEVICE, localKV, writeRaw, type KV } from '#lib/sync/storage.ts';

const parse = (v: string | null | undefined): boolean | null => (v === '1' ? true : v === '0' ? false : null);
/** The key it was kept under till 12-15: reset to off once for every phone (a room's eye button had put the island at
 *  the eyes on opening; the user: off by default), dropped as it's read. */
const OLD_FPV = 'island.fpv';

/** This phone's kept choice (DEVICE.fpv), off when there's none; the old key ignored and removed. */
function storedFirstPerson(kv: KV | null): boolean {
  try {
    kv?.removeItem(OLD_FPV);
    return parse(kv?.getItem(DEVICE.fpv)) ?? false;
  } catch {
    return false;
  }
}

function initial(): boolean {
  const q = typeof location === 'undefined' ? null : parse(new URLSearchParams(location.search).get('fpv'));
  return q ?? storedFirstPerson(localKV());
}

/** `on` the choice; `at`: the island's camera at my eyes now (past half its glide: Island3D), what the island's first
 *  person's controls key off (the stick, the reach rule), never the choice alone. */
export const firstPerson = $state<{ on: boolean; at: boolean }>({ on: initial(), at: false });

export function setFirstPerson(on: boolean): void {
  firstPerson.on = on;
  writeRaw(localKV(), DEVICE.fpv, on ? '1' : '0');
}
