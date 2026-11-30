// The desk's pure helpers beside the table: the 定期 grid (each template a row, each month a cell: recorded, due or
// not scheduled) and the URL's debounced write. The key: ../pair.ts.
import { finInstanceId, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { recurringRows } from '#lib/finance/recurring.ts';
import { shiftMonth } from '#lib/finance/dates.ts';

/** A grid's cell: `rec` an instance exists (its amount; `del` deleted, still recorded), `due` scheduled and not yet,
 *  `off` not scheduled that month. */
export type GridCell = { month: string; state: 'rec'; amt: number; del: boolean } | { month: string; state: 'due' | 'off' };

/** The `n` months ending with `last`, oldest first. */
export const monthsEnding = (last: string, n: number): string[] => Array.from({ length: n }, (_, i) => shiftMonth(last, i - n + 1));

/** Each template's cells over `months`. */
export function recurGrid(templates: readonly FinTemplate[], all: ReadonlyMap<string, FinEntry>, months: readonly string[]): { t: FinTemplate; cells: GridCell[] }[] {
  const byMonth = months.map((m) => recurringRows(templates, all, m));
  return templates.map((t, ti) => ({
    t,
    cells: months.map((month, mi): GridCell => {
      const e = all.get(finInstanceId(t.id, month));
      if (e) return { month, state: 'rec', amt: e.amt, del: e.del !== undefined };
      return { month, state: byMonth[mi][ti].scheduled ? 'due' : 'off' };
    })
  }));
}

/** `write` (the URL's replaceState) once `ms` have passed without another (a search typed: Safari throttles
 *  replaceState, ~100 calls in 30 s, and throws past it); `flush` writes a waiting one now (the page hidden). */
export function debounced(write: (v: string) => void, ms = URL_WAIT_MS): { set(v: string): void; flush(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null, next: string | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (next !== null) write(next);
    next = null;
  };
  return {
    set(v) {
      next = v;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, ms);
    },
    flush
  };
}
/** The URL's wait after the view's last change (ms). */
const URL_WAIT_MS = 400;
