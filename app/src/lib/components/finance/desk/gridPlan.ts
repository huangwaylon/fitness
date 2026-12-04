// The desk table's many-cell changes (EntryTable.svelte): a paste, a fill down (⌘D), one value into every selected cell
// of a column (⌘Enter) and a range cleared (Delete), each a list of writes (an entry, a column, the text) planned into
// ONE batch (batches.ts: one `events` group, all or none, ⌘Z its inverse) through the same reading a typed cell takes
// (grid.ts cellWrite). A value the record would refuse is an issue with its reason, and a
// plan with any issue sends nothing (never part of a paste). Pure.
import { finClean, finEntryOf, finNet, type FinConfig, type FinEntry, type FinType } from '#lib/contract/finance.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, same, type Batch } from './batches.ts';
import { CLEARABLE, FILLABLE, GRID_COLS, cellText, cellWrite, writable, type GridCol, type Range } from './grid.ts';

type Data = Record<string, unknown>;

/** One cell to write: the entry's id, the column, the text as typed or pasted. */
export interface Write {
  id: string;
  col: GridCol;
  text: string;
}

/** A write the record would refuse: where, what, why. */
interface Issue extends Write {
  error: string;
}

export type GridKind = 'paste' | 'fill' | 'multi' | 'clear';

export interface GridPlan {
  kind: GridKind;
  writes: Write[];
  batch: Batch;
  issues: Issue[];
  /** Cells left as they were: read only (状態, 残高, a settlement's share), or already that value. */
  skipped: number;
  /** Rows of the block below the last row (never made into new rows) and columns past the last. */
  beyond: { rows: number; cols: number };
  /** The all-time balance before and after (A's side). */
  netBefore: number;
  netAfter: number;
  /** Over BATCH_MAX rows: refused. */
  tooMany: boolean;
}

const LABEL: Record<GridKind, string> = { paste: 'Paste', fill: 'Fill down', multi: 'Fill range', clear: 'Clear' };
/** The order a row's writes apply in: the kind first (it resets the share), the payer before the share (A's part is
 *  read by who paid), the share last. */
const ORDER: Record<GridCol, number> = { k: 0, payer: 1, d: 2, desc: 3, cat: 4, amt: 5, ps: 6, del: 7, bal: 8 };

/**
 * Writes planned over `all` (every entry, the balance's), each entry's own in ORDER: the batch (only the rows that
 * change), the issues (any: nothing to send), the cells skipped and the balance before → after.
 */
export function planWrites(kind: GridKind, writes: readonly Write[], all: readonly FinEntry[], names: Record<PersonId, string>, config: Pick<FinConfig, 'split'>, id: string,
  beyond = { rows: 0, cols: 0 }): GridPlan {
  const byId = new Map(all.map((e) => [e.id, e]));
  const perRow = new Map<string, Write[]>();
  for (const w of writes) perRow.set(w.id, [...(perRow.get(w.id) ?? []), w]);
  const issues: Issue[] = [];
  const after = new Map<string, FinEntry>();
  let skipped = 0;
  for (const [rid, ws] of perRow) {
    const e = byId.get(rid);
    if (!e) {
      skipped += ws.length;
      continue;
    }
    let next = e;
    for (const w of [...ws].sort((a, b) => ORDER[a.col] - ORDER[b.col])) {
      const out = writable(next, w.col) ? cellWrite(next, w.col, w.text, names, config) : { skip: true as const };
      if ('skip' in out) skipped++;
      else if ('error' in out) issues.push({ ...w, error: out.error });
      else {
        // (cleaned as the record keeps texts, so a value the same once cleaned is no change: batches.ts cleanBatch)
        const clean = finClean('fin_e', out as unknown as Data) as unknown as FinEntry;
        if (same(next, clean)) skipped++;
        else next = clean;
      }
    }
    if (next !== e && finEntryOf(next as unknown as Data, { imp: true }) === null) issues.push({ ...ws[0], error: 'This row would get a value that can’t be saved' });
    else if (next !== e && !same(e, next)) after.set(rid, next);
  }
  const ops = [...after].map(([rid, n]) => ({ type: 'fin_e' as FinType, before: byId.get(rid) as unknown as Data, after: n as unknown as Data }));
  return {
    kind,
    writes: [...writes],
    batch: { id, label: `${LABEL[kind]} (${ops.length})`, ops },
    issues,
    skipped,
    beyond,
    netBefore: finNet(all),
    netAfter: finNet(all.map((e) => after.get(e.id) ?? e)),
    tooMany: ops.length > BATCH_MAX || new Set(writes.map((w) => w.id)).size > BATCH_MAX
  };
}

/** A plan with nothing wrong and something to send. */
export const sendable = (p: GridPlan): boolean => !p.issues.length && !p.tooMany && p.batch.ops.length > 0;

/** A pasted block's writes at `at` (its top-left cell) over the rows in view and the shown columns `cols`: rows past the
 *  last and columns past the last left out (counted). */
export function pasteWrites(block: readonly (readonly string[])[], at: { r: number; c: number }, rows: readonly FinEntry[], gc: readonly GridCol[] = GRID_COLS): { writes: Write[]; beyond: { rows: number; cols: number } } {
  const writes: Write[] = [];
  const fit = Math.max(0, Math.min(block.length, rows.length - at.r));
  const width = block[0]?.length ?? 0;
  const cols = Math.max(0, Math.min(width, gc.length - at.c));
  for (let i = 0; i < fit; i++)
    for (let j = 0; j < cols; j++) writes.push({ id: rows[at.r + i].id, col: gc[at.c + j], text: block[i][j] ?? '' });
  return { writes, beyond: { rows: block.length - fit, cols: width - cols } };
}

/** ⌘D: the range's top row copied down its other rows (a one-row range: the row above copied into it), the fillable
 *  columns only (FILLABLE: never an amount or a kind; a settlement's share none). */
export function fillWrites(g: Range, rows: readonly FinEntry[], names: Record<PersonId, string>, cols: readonly GridCol[] = GRID_COLS): Write[] {
  const src = g.r0 === g.r1 ? g.r0 - 1 : g.r0;
  if (!rows[src]) return [];
  const writes: Write[] = [];
  for (let r = Math.max(src + 1, g.r0); r <= Math.min(g.r1, rows.length - 1); r++) copyRow(rows[src], rows[r], g, names, cols, writes);
  return writes;
}

/** The fill handle: the block `g` (its rows, its columns) repeated down the rows below it to row `to`; the block itself
 *  never written. */
export function extendWrites(g: Range, to: number, rows: readonly FinEntry[], names: Record<PersonId, string>, cols: readonly GridCol[] = GRID_COLS): Write[] {
  const h = g.r1 - g.r0 + 1;
  const writes: Write[] = [];
  for (let r = g.r1 + 1; r <= Math.min(to, rows.length - 1); r++) copyRow(rows[g.r0 + ((r - g.r1 - 1) % h)], rows[r], g, names, cols, writes);
  return writes;
}

/** `from`'s fillable cells in the range's columns written into `into` (FILLABLE: never an amount or a kind). */
function copyRow(from: FinEntry, into: FinEntry, g: Range, names: Record<PersonId, string>, cols: readonly GridCol[], writes: Write[]): void {
  for (let c = g.c0; c <= g.c1; c++) {
    const col = cols[c];
    // (a settlement has no share to copy: its targets keep theirs)
    if (col && FILLABLE.includes(col) && writable(from, col)) writes.push({ id: into.id, col, text: cellText(from, col, names) });
  }
}

/** ⌘Enter: one text into every selected cell of column `c`. */
export function columnWrites(g: Range, c: number, text: string, rows: readonly FinEntry[], cols: readonly GridCol[] = GRID_COLS): Write[] {
  const writes: Write[] = [];
  for (let r = g.r0; r <= Math.min(g.r1, rows.length - 1); r++) writes.push({ id: rows[r].id, col: cols[c], text });
  return writes;
}

/** Delete / Backspace: the range's clearable cells emptied (a memo; a category back to 未分類). */
export function clearWrites(g: Range, rows: readonly FinEntry[], cols: readonly GridCol[] = GRID_COLS): Write[] {
  const writes: Write[] = [];
  for (let r = g.r0; r <= Math.min(g.r1, rows.length - 1); r++)
    for (let c = g.c0; c <= g.c1; c++) if (CLEARABLE.includes(cols[c])) writes.push({ id: rows[r].id, col: cols[c], text: '' });
  return writes;
}
