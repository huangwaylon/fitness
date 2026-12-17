// The desk table's fill handle (EntryTable.svelte, docs/finance.md "The desktop"): dragged down, the range grows down
// (to the rows in sight: the pointer held inside the rows' box); let go, the last row reached goes back to the table,
// which repeats the block into the rows below it, previewed (gridPlan.ts extendWrites). The window's listeners, not
// pointer capture: rows scrolled away unmount.
import type { Range } from './grid.ts';
import { fillNav, fillRowAt, type Nav } from './gridNav.ts';

/** The rows' scroll box as the drag reads it (the pointer's y within it). */
interface FillBody {
  /** The box's top on the page, its visible height and how far it's scrolled. */
  top: number;
  height: number;
  scrollTop: number;
}

export interface FillDrag {
  /** The range the drag started from and the cursor's column. */
  g0: Range;
  c: number;
  /** The table's rows and a row's height. */
  n: number;
  rowH: number;
  /** The rows' box now (none: the table gone, the move ignored). */
  body: () => FillBody | null;
  /** The range shown as the drag reaches another row. */
  onmove: (nav: Nav) => void;
  /** Let go (or cancelled): the last row reached (the range's own last: not dragged down). */
  onend: (last: number) => void;
}

/** A pointer at page `clientY` as y within the rows (held inside the box's visible part). @internal (exported for the
 *  tests) */
export const bodyY = (clientY: number, b: FillBody): number => Math.min(Math.max(clientY, b.top), b.top + b.height - 1) - b.top + b.scrollTop;

/** The drag followed on `target` (the window) till the pointer's let go; the listeners removed then. */
export function fillDrag(d: FillDrag, target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window): void {
  let last = d.g0.r1;
  const move = (e: Event) => {
    const b = d.body();
    if (!b) return;
    const r = fillRowAt(bodyY((e as PointerEvent).clientY, b), d.g0, d.n, d.rowH);
    if (r === last) return;
    last = r;
    d.onmove(fillNav(d.g0, d.c, r));
  };
  const up = () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    target.removeEventListener('pointercancel', up);
    d.onend(last);
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
}
