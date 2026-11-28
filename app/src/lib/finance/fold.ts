// The money's state on a phone (the お金 sheet and the /money app, docs/finance.md): the record's `fin_*` rows (the
// island's snapshot carries them for a member; the /money app fetches them alone) with this phone's events on top, in
// queue order, folded by ledgerOf (each slot's latest), and the entries still on their way (保存中…). Pure.
import type { EventRow } from '#lib/contract/api.ts';
import { isFinType } from '#lib/contract/finance.ts';
import { ledgerOf, type FinRow, type Ledger } from './ledger.ts';

/** An event of this phone's (sync/queue.ts QueuedEvent's fields read here). */
export interface FinQueued {
  id: string;
  type: string;
  data: Record<string, unknown>;
  /** The record acked it (its row may not be in the rows yet). */
  ackedAt?: number;
}

/** The record's rows of the money, in their order (the others skipped; one whose data isn't JSON is a bad row). */
export function finRowsOf(rows: readonly EventRow[]): FinRow[] {
  const out: FinRow[] = [];
  for (const r of rows) {
    if (!isFinType(r[3])) continue;
    let d: unknown;
    try {
      d = JSON.parse(r[4]);
    } catch {
      d = null;
    }
    out.push({ type: r[3], d: d && typeof d === 'object' && !Array.isArray(d) ? (d as Record<string, unknown>) : {} });
  }
  return out;
}

/** A row's slot (its type and its data's id: the record keeps one row a slot), or null for one not the money's. */
function slotOf(r: EventRow): string | null {
  if (!isFinType(r[3])) return null;
  try {
    const d = JSON.parse(r[4]) as { id?: unknown };
    return typeof d?.id === 'string' ? `${r[3]}|${d.id}` : null;
  } catch {
    return null;
  }
}

/** `prev` with `add` over it, a row a slot (a slot's newer row replacing its older): the /money app's
 *  copy after a read since its last (the money's rows only; a row without a readable slot dropped). */
export function mergeFinRows(prev: readonly EventRow[], add: readonly EventRow[]): EventRow[] {
  const by = new Map<string, EventRow>();
  for (const r of [...prev, ...add]) {
    const s = slotOf(r);
    if (s) {
      by.delete(s);
      by.set(s, r);
    }
  }
  return [...by.values()];
}

/** The last rows read and their money rows (a tap's recompute reads the record's ~50k rows once, not each time). */
let last: { rows: readonly EventRow[]; fin: FinRow[] } | null = null;
const finRowsCached = (rows: readonly EventRow[]): FinRow[] => (last?.rows === rows ? last.fin : (last = { rows, fin: finRowsOf(rows) }).fin);

/** The money now: the rows, then the events (oldest first) over them; `pending`, the entries an unacked event writes
 *  (none in the demo, `settled`: its events are never sent, so never "saving"). */
export function finFold(rows: readonly EventRow[], events: readonly FinQueued[], settled = false): { ledger: Ledger; pending: Set<string> } {
  const pending = new Set<string>();
  const mine: FinRow[] = [];
  for (const ev of events) {
    if (!isFinType(ev.type)) continue;
    mine.push({ type: ev.type, d: ev.data });
    if (!settled && ev.ackedAt === undefined && ev.type === 'fin_e' && typeof ev.data.id === 'string') pending.add(ev.data.id);
  }
  return { ledger: ledgerOf([...finRowsCached(rows), ...mine]), pending };
}
