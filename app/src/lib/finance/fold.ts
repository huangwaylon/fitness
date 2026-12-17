// The money's state on a phone (the お金 sheet and the /money app, docs/finance.md): the record's `fin_*` rows (the
// island's snapshot carries them for a member; the /money app fetches them alone) with this phone's events on top, in
// queue order, folded by ledgerOf (each slot's latest), and the entries still on their way (保存中…). Pure.
import type { EventRow } from '#lib/contract/api.ts';
import { finSlot, isFinType } from '#lib/contract/finSlot.ts';
import { copyFold, ledgerFold, ledgerFrom, type FinRow, type Ledger, type LedgerFold } from './ledger.ts';

/** An event of this phone's (sync/queue.ts QueuedEvent's fields read here). */
export interface FinQueued {
  id: string;
  type: string;
  data: Record<string, unknown>;
  /** The record acked it (its row may not be in the rows yet). */
  ackedAt?: number;
}

/** Each of the record's rows as the money reads it (its FinRow, `d` {} when not a JSON object; its slot, null when
 *  unreadable; null: not the money's), kept by the row's object: a poll's merge and fold read only the rows it
 *  brings (ledger.ts keeps each FinRow's contract check the same way). */
type RowRead = { row: FinRow; slot: string | null } | null;
const rowsKept = new WeakMap<EventRow, RowRead>();
function readOf(r: EventRow): RowRead {
  let x = rowsKept.get(r);
  if (x === undefined) {
    if (!isFinType(r[3])) x = null;
    else {
      let d: unknown;
      try {
        d = JSON.parse(r[4]);
      } catch {
        d = null;
      }
      const ok = !!d && typeof d === 'object' && !Array.isArray(d);
      const data = ok ? (d as Record<string, unknown>) : {};
      x = { row: { type: r[3], d: data }, slot: ok ? finSlot(r[3], data) : null };
    }
    rowsKept.set(r, x);
  }
  return x;
}

/** The record's rows of the money, in their order (the others skipped; one whose data isn't JSON is a bad row). */
export function finRowsOf(rows: readonly EventRow[]): FinRow[] {
  const out: FinRow[] = [];
  for (const r of rows) {
    const x = readOf(r);
    if (x) out.push(x.row);
  }
  return out;
}

/** The last merge's answer and its rows by slot: the next merge over that answer starts from a copy of the map. */
let merged: { out: readonly EventRow[]; by: Map<string, EventRow> } | null = null;

/** `prev` with `add` over it, a row a slot (a slot's newer row replacing its older): the /money app's
 *  copy after a read since its last (the money's rows only; a row without a readable slot dropped). Over the last
 *  merge's answer, only `add` is read. */
export function mergeFinRows(prev: readonly EventRow[], add: readonly EventRow[]): EventRow[] {
  let by: Map<string, EventRow>;
  if (merged && merged.out === prev) by = new Map(merged.by);
  else {
    by = new Map();
    put(by, prev);
  }
  put(by, add);
  const out = [...by.values()];
  merged = { out, by };
  return out;
}
function put(by: Map<string, EventRow>, rows: readonly EventRow[]): void {
  for (const r of rows) {
    const s = readOf(r)?.slot;
    if (s) {
      by.delete(s);
      by.set(s, r);
    }
  }
}

/** The record's money rows last folded (the very rows: `fin`, in order), their fold and ledger: a recompute whose money
 *  rows are those (an island change elsewhere, an empty poll) never reads or checks them again (the island's sheet
 *  re-checked the whole ledger at every island change while open: 4 ms at 5k entries, 13.5 at 20k on a Mac). */
type Base = { fin: readonly EventRow[]; fold: LedgerFold; ledger: Ledger };
type Folded = { ledger: Ledger; pending: Set<string> };
let base: Base | null = null;
/** The last answer and what it was of (the base, this phone's money events and their acks, `settled`). */
let last: { base: Base; events: readonly FinQueued[]; acks: (number | undefined)[]; settled: boolean; out: Folded } | null = null;

const sameRefs = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

function baseOf(rows: readonly EventRow[]): Base {
  const fin = rows.filter((r) => isFinType(r[3]));
  if (base && sameRefs(base.fin, fin)) return base;
  const fold = ledgerFold(finRowsOf(fin));
  const b: Base = { fin, fold, ledger: ledgerFrom(fold) };
  base = b;
  return b;
}

/** The money now: the rows, then the events (oldest first) over them; `pending`, the entries an unacked event writes
 *  (none in the demo, `settled`: its events are never sent, so never "saving"). The same answer (the very objects) for
 *  the same money rows and money events: the sheet's views derived from it don't run again. */
export function finFold(rows: readonly EventRow[], events: readonly FinQueued[], settled = false): Folded {
  const b = baseOf(rows);
  const mine = events.filter((ev) => isFinType(ev.type));
  const acks = mine.map((ev) => ev.ackedAt);
  if (last && last.base === b && last.settled === settled && sameRefs(last.events, mine) && sameRefs(last.acks, acks)) return last.out;
  const pending = new Set<string>();
  for (const ev of mine) if (!settled && ev.ackedAt === undefined && ev.type === 'fin_e' && typeof ev.data.id === 'string') pending.add(ev.data.id);
  const ledger = mine.length ? ledgerFrom(ledgerFold(mine.map((ev) => ({ type: ev.type, d: ev.data })), copyFold(b.fold))) : b.ledger;
  const out: Folded = { ledger, pending };
  last = { base: b, events: mine, acks, settled, out };
  return out;
}
