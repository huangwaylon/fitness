// The desk's changes as batches (DeskApp.svelte): every change (one cell, a bulk change, a settlement, a template, the
// config) is a list of ops, each a slot's data before and after, sent as ONE `events` group (all or none: the record's
// `group`, relay/src/store.ts) under a batch id, so ⌘Z can send the inverse as another. A bulk change is previewed
// first: its row count and what it moves the balance by. Pure.
import { finClean, finNet, type FinEntry } from '#lib/contract/finance.ts';
import { isFinType, type FinType } from '#lib/contract/finSlot.ts';
import { GROUP_MAX } from '#lib/contract/api.ts';
import { sameData } from '#lib/finance/sameData.ts';
import { swallowed } from '#lib/quiet.ts';
import type { PersonId } from '#lib/types.ts';
import { GRID_KINDS, kindOf } from './batchKind.ts';

type Data = Record<string, unknown>;

/** One slot's change: its data before (null: the slot was empty) and after. @public (desk/bankStage.ts) */
export interface Op {
  type: FinType;
  before: Data | null;
  after: Data;
}

export interface Batch {
  id: string;
  /** What the status line and ⌘Z name (in English, the desk's). */
  label: string;
  ops: Op[];
}

/** A batch of one slot's change (an entry, a recurring cost or the config: `before` null when the slot was empty). */
export const opBatch = (id: string, label: string, type: FinType, before: object | null, after: object): Batch =>
  ({ id, label, ops: [{ type, before: before as Data | null, after: after as Data }] });

/** A grid's change (batchKind.ts GRID_KINDS: a cell, the new-row line, a paste or fill, a clear, a bulk change): made
 *  only in Edit, so in view only ⌘Z never undoes one (an import's, a dialog's, Recurring's or Settings' does). */
export const gridBatch = (b: Pick<Batch, 'id'>): boolean => {
  const k = kindOf(b.id);
  return k !== null && GRID_KINDS.has(k);
};

/** The most rows a batch may change: one group alone is all or none up to the record's GROUP_MAX. */
export const BATCH_MAX = GROUP_MAX;

/** A batch with each op's data cleaned as the record keeps it (contract/finance.ts finClean: one clean line a text),
 *  so what the desk shows, sends and later compares for ⌘Z (sameData) is what the record holds: a note typed with a double
 *  space otherwise reads as changed by someone else, and its undo is skipped. */
export const cleanBatch = (b: Batch): Batch => ({ ...b, ops: b.ops.map((op) => ({ ...op, after: finClean(op.type, op.after) })) });

/** A batch's events for `events`: one group, each event's id the batch's and its index. */
export function eventsOf(b: Batch): { id: string; type: FinType; data: Data; group: string }[] {
  return b.ops.map((op, i) => ({ id: `${b.id}-${i}`, type: op.type, data: op.after, group: b.id }));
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
    ops.push({ type: 'fin_e', before: e as unknown as Data, after: n as unknown as Data });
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
 *  ops' `after` would write the old values of the other fields back over that edit, so it's planned again first. */
export const stalePlan = (p: Pick<BulkPlan, 'batch'>, current: (type: FinType, id: string) => Data | null): boolean =>
  p.batch.ops.some((op) => !sameData(current(op.type, String(op.after.id)), op.before));

/** A slot written first by `after`, undone: an entry deleted; a bank line back to its facts alone (pending: a line is
 *  never removed, contract/finBank.ts). */
export function undone(type: FinType, after: Data, now: number): Data {
  if (type !== 'fin_b') return { ...after, del: now };
  const { x: _x, v: _v, cat: _c, note: _n, ...facts } = after;
  return facts;
}

/** A slot read now (its data, or null: empty). */
export type Current = (type: FinType, id: string) => Data | null;

/**
 * THE inverse of changes (⌘Z of a batch, Undo import of a run's fin_log rows: logOps): each slot `ops` changed, in
 * their order, put back as it was before the first of them, over the record as it is now (`current`). A slot changed
 * since by someone else (not what the last of them wrote) is left alone (`skipped`): an undo never writes over another's
 * later edit. A slot filled from empty (a new entry, template or line) is undone (`undone`), never removed: the record
 * keeps its rows. @public (desk/bankStage.ts runInverse)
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

/** A run's fin_log rows (`finlog {run}`, any order) as its ops, oldest first, for inverseOps (Undo import); a row
 *  whose data isn't JSON, or of no money type, left out. @public (desk/bankStage.ts runInverse) */
export function logOps(rows: readonly { type: string; before: string | null; after: string; seq: number }[]): Op[] {
  const out: Op[] = [];
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    if (!isFinType(r.type)) continue;
    try {
      const before = r.before === null ? null : (JSON.parse(r.before) as Data), after = JSON.parse(r.after) as Data;
      if (after && typeof after === 'object') out.push({ type: r.type, before, after });
    } catch {
      swallowed('fin.log.json'); // (a row not JSON: nothing to put back)
    }
  }
  return out;
}
