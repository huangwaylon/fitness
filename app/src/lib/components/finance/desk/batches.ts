// The desk's changes as batches (DeskApp.svelte): every change (one cell, a bulk change, a settlement, a template, the
// config) is a list of ops, each a slot's data before and after, sent as ONE `events` group (all or none: the record's
// `group`, relay/src/store.ts) under a batch id, so ⌘Z can send the inverse as another. A bulk change is previewed
// first: its row count and what it moves the balance by. Pure.
import { FIN_BASE_KEY } from '#lib/contract/api.ts';
import { finBaseStale, finClean, finNet, type FinEntry, type FinLogRow } from '#lib/contract/finance.ts';
import { pendingOf } from '#lib/contract/finBank.ts';
import { isFinType, type FinType } from '#lib/contract/finSlot.ts';
import { isRec } from '#lib/contract/guards.ts';
import { BATCH_MAX, opOf, packOps, type Batch, type Op } from '#lib/finance/ops.ts';
import { sameData } from '#lib/contract/sameData.ts';
import { swallowed } from '#lib/quiet.ts';
import type { PersonId } from '#lib/types.ts';
import { GRID_KINDS, kindOf } from './batchKind.ts';

type Data = Record<string, unknown>;

export { BATCH_MAX, type Batch } from '#lib/finance/ops.ts';

/** A batch of one slot's change (an entry, a recurring cost or the config: `before` null when the slot was empty). */
export const opBatch = (id: string, label: string, type: FinType, before: object | null, after: object): Batch =>
  ({ id, label, ops: [{ type, before: before as Data | null, after: after as Data }] });

/** A grid's change (batchKind.ts GRID_KINDS: a cell, the new-row line, a paste or fill, a clear, a bulk change): made
 *  only in Edit, so in view only ⌘Z never undoes one (an import's, a dialog's, Recurring's or Settings' does). */
export const gridBatch = (b: Pick<Batch, 'id'>): boolean => {
  const k = kindOf(b.id);
  return k !== null && GRID_KINDS.has(k);
};

/** A batch with each op's data cleaned as the record keeps it (contract/finance.ts finClean: one clean line a text),
 *  so what the desk shows, sends and later compares for ⌘Z (sameData) is what the record holds: a note typed with a double
 *  space otherwise reads as changed by someone else, and its undo is skipped. */
export const cleanBatch = (b: Batch): Batch => ({ ...b, ops: b.ops.map((op) => ({ ...op, after: finClean(op.type, op.after) })) });

/** A batch's events for `events`: one group, each event's id the batch's and its index; an entry's or a recurring
 *  cost's edit with the slot it was made over (`base`, contract/api.ts FIN_BASE_KEY: the record refuses the group
 *  `stale` when it moved meanwhile, never a silent revert of the other phone's change, LM-04). */
export function eventsOf(b: Batch): { id: string; type: FinType; data: Data; group: string; [FIN_BASE_KEY]?: Data }[] {
  return b.ops.map((op, i) => ({ id: `${b.id}-${i}`, type: op.type, data: op.after, group: b.id, ...(op.before && (op.type === 'fin_e' || op.type === 'fin_t') ? { [FIN_BASE_KEY]: op.before } : {}) }));
}

/** A bulk change of the selected entries. */
export type BulkChange =
  | { kind: 'cat'; cat: string }
  | { kind: 'payer'; payer: PersonId }
  /** The payer's share (basis points) of each expense (the desk's `payer : other`); settlements keep 0. */
  | { kind: 'share'; bp: number }
  | { kind: 'del' }
  | { kind: 'restore' };

/** The entry after a change, or null when it changes nothing (already so, or not for it: a settlement's share).
 *  @internal (exported for the tests) */
export function changed(e: FinEntry, c: BulkChange, now: number): FinEntry | null {
  const { del: _d, ...live } = e;
  let next: FinEntry;
  switch (c.kind) {
    case 'cat': next = { ...e, cat: c.cat }; break;
    case 'payer': next = { ...e, payer: c.payer }; break;
    case 'share':
      if (e.k === 's') return null;
      next = { ...e, ps: c.bp };
      break;
    case 'del':
      if (e.del !== undefined) return null;
      next = { ...e, del: now };
      break;
    case 'restore':
      if (e.del === undefined) return null;
      next = live;
      break;
  }
  return sameData(e, next) ? null : next;
}

export interface BulkPlan {
  batch: Batch;
  /** The change asked for (planned again at send when a row moved since: stalePlan). */
  change: BulkChange;
  /** Entries the change leaves as they were (already so, or a settlement's share). */
  unchanged: number;
  /** The all-time balance before and after (A's side). */
  netBefore: number;
  netAfter: number;
  /** A delete: confirmed by typing. */
  destructive: boolean;
  /** Over BATCH_MAX rows: refused (narrow the selection). */
  tooMany: boolean;
}

const BULK_LABEL: Record<BulkChange['kind'], string> = { cat: 'Change category', payer: 'Change who paid', share: 'Change split', del: 'Delete', restore: 'Restore' };
const bulkLabel = (c: BulkChange): string => BULK_LABEL[c.kind];

/** A bulk change previewed: the batch it would send and what it does to the balance. `all`: every entry (the balance). */
export function planBulk(selected: readonly FinEntry[], all: readonly FinEntry[], c: BulkChange, now: number, id: string): BulkPlan {
  const ops: Op[] = [];
  const after = new Map<string, FinEntry>();
  for (const e of selected) {
    const n = changed(e, c, now);
    if (!n) continue;
    ops.push(opOf('fin_e', e, n));
    after.set(e.id, n);
  }
  const netBefore = finNet(all);
  const netAfter = finNet(all.map((e) => after.get(e.id) ?? e));
  return {
    batch: { id, label: `${bulkLabel(c)} (${ops.length})`, ops },
    change: c,
    unchanged: selected.length - ops.length,
    netBefore,
    netAfter,
    destructive: c.kind === 'del',
    tooMany: ops.length > BATCH_MAX
  };
}

/** Whether a previewed plan was made over rows that have changed since (another device's edit, read in meanwhile): its
 *  ops' `after` would write the old values of the other fields back over that edit, so it's planned again first. The
 *  record's own rule (contract/finance.ts finBaseStale), so the preview is planned again exactly when the record would
 *  refuse the send: an empty slot, or an op over none (a new row), is never stale. */
export const stalePlan = (p: Pick<BulkPlan, 'batch'>, current: (type: FinType, id: string) => Data | null): boolean =>
  p.batch.ops.some((op) => finBaseStale(op.type, current(op.type, String(op.after.id)), op.before));

/** A slot written first by `after`, undone: an entry deleted; a bank line back to pending (contract/finBank.ts
 *  pendingOf: its decision and the rule that made it gone; a line is never removed). */
const undone = (type: FinType, after: Data, now: number): Data => (type === 'fin_b' ? pendingOf(after) : { ...after, del: now });

/** A slot read now (its data, or null: empty). */
export type Current = (type: FinType, id: string) => Data | null;

/**
 * THE inverse of changes (⌘Z of a batch, Undo import of a run's fin_log rows: logOps): each slot `ops` changed, in
 * their order, put back as it was before the first of them, over the record as it is now (`current`). A slot changed
 * since by someone else (not what the last of them wrote) is left alone (`skipped`): an undo never writes over another's
 * later edit. A slot filled from empty (a new entry, template or line) is undone (`undone`), never removed: the record
 * keeps its rows. @internal (exported for the tests)
 */
export function inverseOps(ops: readonly Op[], current: Current, now: number): { ops: Op[]; skipped: number } {
  const slots = new Map<string, { type: FinType; id: string; before: Data | null; after: Data }>();
  for (const op of ops) {
    const id = String(op.after.id), key = `${op.type}|${id}`;
    const s = slots.get(key);
    if (s) s.after = op.after;
    else slots.set(key, { type: op.type, id, before: op.before, after: op.after });
  }
  const out: Op[] = [];
  let skipped = 0;
  for (const s of slots.values()) {
    const cur = current(s.type, s.id);
    if (!sameData(cur, s.after)) {
      skipped++;
      continue;
    }
    out.push({ type: s.type, before: cur, after: s.before ?? undone(s.type, s.after, now) });
  }
  return { ops: out, skipped };
}

/** ⌘Z: the batch that puts back what `b` changed (inverseOps), under the id `id`. */
export function inverseOf(b: Batch, current: Current, now: number, id: string): { batch: Batch; skipped: number } {
  const { ops, skipped } = inverseOps(b.ops, current, now);
  return { batch: { id, label: `Undo: ${b.label}`, ops }, skipped };
}

/** A run's fin_log rows (`finlog {run}`, any order) as its ops, oldest first, for inverseOps (Undo import: undoRun); a
 *  row whose data isn't a JSON object, or of no money type, left out. @internal (exported for the tests) */
export function logOps(rows: readonly { type: string; before: string | null; after: string; seq: number }[]): Op[] {
  const out: Op[] = [];
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    if (!isFinType(r.type)) continue;
    try {
      const before: unknown = r.before === null ? null : JSON.parse(r.before), after: unknown = JSON.parse(r.after);
      if (isRec(after) && (before === null || isRec(before))) out.push({ type: r.type, before, after });
    } catch {
      swallowed('fin.log.json'); // (a row not JSON: nothing to put back)
    }
  }
  return out;
}

/** The inverse's ops by line: each bank line's op with the entries it names before or after (its link's entry, a
 *  differs line's old one), in their order; an entry no line names its own unit. */
function byLine(ops: readonly Op[]): Op[][] {
  const lineOf = new Map<string, string>();
  for (const op of ops)
    if (op.type === 'fin_b') for (const x of [op.before?.x, op.after.x]) if (typeof x === 'string') lineOf.set(x, String(op.after.id));
  const units = new Map<string, Op[]>();
  for (const op of ops) {
    const id = String(op.after.id), k = op.type === 'fin_b' ? `b|${id}` : lineOf.has(id) ? `b|${lineOf.get(id)!}` : `e|${id}`;
    (units.get(k) ?? units.set(k, []).get(k)!).push(op);
  }
  return [...units.values()];
}

/** Undo import: a run's fin_log rows (`finlog {run}`) put back (inverseOps over logOps; only entries and lines: what a
 *  run writes), as batches of at most BATCH_MAX ops (`id()` each one's id), a line never split from its entries (an
 *  entry's delete and its line's unlink in one group: byLine, packOps), and how many were left as they are (changed
 *  since). */
export function undoRun(rows: readonly FinLogRow[], current: (type: 'fin_e' | 'fin_b', id: string) => Data | null, now: number, id: () => string): { batches: Batch[]; skipped: number } {
  const inv = inverseOps(logOps(rows.map((r) => ({ seq: r[0], type: r[3], before: r[5], after: r[6] }))), (t, k) => (t === 'fin_e' || t === 'fin_b' ? current(t, k) : null), now);
  return { batches: packOps(byLine(inv.ops), (ops) => ({ id: id(), label: 'Undo import', ops })), skipped: inv.skipped };
}
