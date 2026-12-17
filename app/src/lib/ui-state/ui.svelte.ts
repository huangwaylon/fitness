import { untrack } from 'svelte';

// Tiny shared UI state (not data): whether a full-screen overlay (the Sunday harvest) is open, so pages hold their
// own toasts until it closes; and the open sheets, newest last (the banner renders inside the topmost one).
class Ui {
  sheets = $state<number[]>([]);
  /** The full-height sheets (panel, pop, full) open with their first frame out: nothing of the island shows, so it is
   *  hidden then, not in the tap's frame (IslandScene's data-sheet). */
  up = $state<number[]>([]);
  /** すがた from a room (a mirror, a clothes wardrobe: TentRoom; look/DressSheet, its route's): open. */
  dress = $state(false);
  /** The island's camera when the tent was entered (its world z): the island opens there again on the way out. */
  islandZ: number | null = null;
  /** My villager just came out of a building's door (island/doorOut.ts): where it steps out (world u) and its facing,
   *  once. */
  outAt: { at: readonly [number, number]; face: 'home' | 'l' | 'r' } | null = null;
  takeOutAt(): { at: readonly [number, number]; face: 'home' | 'l' | 'r' } | null {
    const p = this.outAt;
    this.outAt = null;
    return p;
  }
  /** The camera to come back to, once (then null). */
  takeIslandZ(): number | null {
    const z = this.islandZ;
    this.islandZ = null;
    return z;
  }
  /** A full-height sheet (`id`, its dialog `d` just shown: ui/Sheet) joins `up` once its first frame is out, two frames
   *  on (not in the tap's frame, where restyling the island held up the sheet's first frame), if it is still open on the
   *  page then: a Sheet destroyed in between leaves `up` in its cleanup and its removed <dialog> keeps `open`, so
   *  joining after that left its id in for good (every room entered after paused, never drawn: review I2UI-01). */
  upWhenShown(d: HTMLDialogElement, id: number): void {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (d.open && d.isConnected && !this.up.includes(id)) this.up = [...this.up, id];
    }));
  }
  #overlay: () => boolean = () => false;
  /** The harvest overlay is up (read straight from the layout's state: no mirroring effect). */
  get overlay(): boolean {
    return this.#overlay();
  }
  /** The layout says where `overlay` comes from (once, at init). */
  bindOverlay(fn: () => boolean): void {
    this.#overlay = fn;
  }
}

export const ui = new Ui();

let slots = 0;
/** A sheet's place among the open ones (ui.sheets, newest last), taken while `open()` (a Sheet, the hiking photo
 *  viewer: in a component's init): its `id` (unique), and whether it is the topmost now (`top`: it hosts the banner). */
export function useSheetSlot(open: () => boolean = () => true): { readonly id: number; readonly top: boolean } {
  const id = ++slots;
  $effect(() => {
    if (!open()) return;
    untrack(() => (ui.sheets = [...ui.sheets.filter((x) => x !== id), id]));
    return () => untrack(() => void (ui.sheets = ui.sheets.filter((x) => x !== id)));
  });
  return {
    id,
    get top() {
      return open() && ui.sheets.at(-1) === id;
    }
  };
}
