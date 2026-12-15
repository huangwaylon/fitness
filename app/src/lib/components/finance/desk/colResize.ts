// A column header's grip (EntryTable.svelte), as an action: dragged, the column's width followed (at least MIN_W px),
// let go, done (the widths kept on this computer by the table).
import type { Action } from 'svelte/action';

/** A column's narrowest (px). */
const MIN_W = 48;

interface ColResize {
  /** The width as the drag goes (px). */
  onwidth: (px: number) => void;
  /** The drag let go. */
  ondone: () => void;
}

/** `use:colResize`: the grip's pointer drag resizes its header cell (its parent), from the width it started at. */
export const colResize: Action<HTMLElement, ColResize> = (grip, initial) => {
  let o = initial;
  const down = (ev: PointerEvent): void => {
    ev.preventDefault();
    ev.stopPropagation();
    const start = grip.parentElement!.getBoundingClientRect().width, x0 = ev.clientX;
    grip.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => o.onwidth(Math.max(MIN_W, Math.round(start + e.clientX - x0)));
    // (let go, or the pointer taken away: a cancel, a lost capture; the width kept either way, once)
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
    const up = () => {
      grip.removeEventListener('pointermove', move);
      for (const k of ends) grip.removeEventListener(k, up);
      o.ondone();
    };
    grip.addEventListener('pointermove', move);
    for (const k of ends) grip.addEventListener(k, up);
  };
  grip.addEventListener('pointerdown', down);
  return {
    update: (next) => void (o = next),
    destroy: () => grip.removeEventListener('pointerdown', down)
  };
};
