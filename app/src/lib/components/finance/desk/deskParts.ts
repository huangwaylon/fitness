// The desk's pure helpers beside the table: the 定期 grid (each template a row, each month a cell: recorded, due or
// not scheduled) and the URL's debounced write. The key: ../pair.ts.
import { finInstanceId, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { recurringRows } from '#lib/finance/recurring.ts';
import { shiftMonth } from '#lib/finance/dates.ts';

/** A grid's cell: `rec` its instance live (its amount), `due` scheduled and not yet (`again`: its instance deleted, an
 *  import undone: recorded over it), `off` not scheduled that month. */
export type GridCell = { month: string; state: 'rec'; amt: number } | { month: string; state: 'due'; again: boolean } | { month: string; state: 'off' };

/** The `n` months ending with `last`, oldest first. */
export const monthsEnding = (last: string, n: number): string[] => Array.from({ length: n }, (_, i) => shiftMonth(last, i - n + 1));

/** Each template's cells over `months`. */
export function recurGrid(templates: readonly FinTemplate[], all: ReadonlyMap<string, FinEntry>, months: readonly string[]): { t: FinTemplate; cells: GridCell[] }[] {
  const byMonth = months.map((m) => recurringRows(templates, all, m));
  return templates.map((t, ti) => ({
    t,
    cells: months.map((month, mi): GridCell => {
      const r = byMonth[mi][ti];
      if (r.recorded) return { month, state: 'rec', amt: all.get(finInstanceId(t.id, month))!.amt };
      return r.scheduled ? { month, state: 'due', again: r.deleted !== null } : { month, state: 'off' };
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
