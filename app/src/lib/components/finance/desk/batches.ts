// The desk's changes as batches (DeskApp.svelte): every change (one cell, a bulk change, a settlement, a template, the
// config) is a list of ops, each a slot's data before and after, sent as ONE `events` group (all or none: the record's
// `group`, relay/src/store.ts) under a batch id, so ⌘Z can send the inverse as another. A bulk change is previewed
// first: its row count and what it moves the balance by. Pure.
import { finClean, finNet, type FinConfig, type FinEntry, type FinType } from '#lib/contract/finance.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import { GROUP_MAX } from '#lib/contract/api.ts';
import type { PersonId } from '#lib/types.ts';
import { wire } from '../finWire.ts';

type Data = Record<string, unknown>;

/** One slot's change: its data before (null: the slot was empty) and after. */
interface Op {
  type: FinType;
  before: Data | null;
  after: Data;
}

export interface Batch {
  id: string;
  /** What the status line and ⌘Z name (kanji). */
  label: string;
  ops: Op[];
}

/** A batch of one slot's change (an entry, a recurring cost or the config: `before` null when the slot was empty). */
export const opBatch = (id: string, label: string, type: FinType, before: object | null, after: object): Batch =>
  ({ id, label, ops: [{ type, before: before as Data | null, after: after as Data }] });

/** A grid's change (EntryTable: a cell `dke`, the new-row line `dkl`, a paste or fill `dkg`, a clear `dkx`; DeskApp's
 *  bulk `dkb`): made only in Edit, so in view only ⌘Z never undoes one (an import's, a dialog's, 定期's or 設定's does). */
export const gridBatch = (b: Pick<Batch, 'id'>): boolean => /^dk[eglxb]/.test(b.id);

/** The most rows a batch may change: one group alone is all or none up to the record's GROUP_MAX. */
export const BATCH_MAX = GROUP_MAX;

/** Whether two slot datas are the same (keys in any order; the import's mark ignored). */
export function same(a: object | null, b: object | null): boolean {
  if (a === null || b === null) return a === b;
  const x = wire(a), y = wire(b);
  const ka = Object.keys(x).sort(), kb = Object.keys(y).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && JSON.stringify(x[k]) === JSON.stringify(y[k]));
}

/** A batch with each op's data cleaned as the record keeps it (contract/finance.ts finClean: one clean line a text),
 *  so what the desk shows, sends and later compares for ⌘Z (same) is what the record holds: a note typed with a double
 *  space otherwise reads as changed by someone else, and its undo is skipped. */
export const cleanBatch = (b: Batch): Batch => ({ ...b, ops: b.ops.map((op) => ({ ...op, after: finClean(op.type, op.after) })) });

/** A batch's events for `events`: one group, each event's id the batch's and its index. */
export function eventsOf(b: Batch): { id: string; type: FinType; data: Data; group: string }[] {
  return b.ops.map((op, i) => ({ id: `${b.id}-${i}`, type: op.type, data: wire(op.after), group: b.id }));
}

/** A bulk change of the selected entries. */
export type BulkChange =
  | { kind: 'cat'; cat: string }
  | { kind: 'payer'; payer: PersonId }
  /** The payer's share (basis points) of each expense (the desk's `payer : other`); settlements keep 0. */
  | { kind: 'share'; bp: number }
  /** Marked as an expense or a settlement (withKind: the share set to suit). */
  | { kind: 'type'; k: 'x' | 's'; config: Pick<FinConfig, 'split'> }
  | { kind: 'del' }
  | { kind: 'restore' };

/** An entry's type switched: a settlement's share is 0, an expense's the payer's default. */
export const withKind = (e: FinEntry, k: 'x' | 's', config: Pick<FinConfig, 'split'>): FinEntry =>
  k === e.k ? e : { ...e, k, ps: k === 's' ? 0 : defaultSplitFor(config, e.payer) };

/** The entry after a change, or null when it changes nothing (already so, or not for it: a settlement's share). */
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
    case 'type': next = withKind(e, c.k, c.config); break;
    case 'del':
      if (e.del !== undefined) return null;
      next = { ...e, del: now };
      break;
    case 'restore':
      if (e.del === undefined) return null;
      next = live;
      break;
  }
  return same(e, next) ? null : next;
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

const BULK_LABEL: Record<Exclude<BulkChange['kind'], 'type'>, string> = { cat: 'Change category', payer: 'Change who paid', share: 'Change split', del: 'Delete', restore: 'Restore' };
const bulkLabel = (c: BulkChange): string => (c.kind === 'type' ? (c.k === 's' ? 'Mark as settlement' : 'Mark as expense') : BULK_LABEL[c.kind]);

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
  p.batch.ops.some((op) => !same(current(op.type, String(op.after.id)), op.before));

/**
 * ⌘Z: the batch that puts back what `b` changed, over the record as it is now (`current`: a slot's data, or null).
 * A slot changed since by someone else is left alone (`skipped`): an undo never writes over another's later edit. A slot
 * `b` filled from empty (a new entry or template) is deleted (`del`), never removed: the record keeps its rows.
 */
export function inverseOf(b: Batch, current: (type: FinType, id: string) => Data | null, now: number, id: string): { batch: Batch; skipped: number } {
  const ops: Op[] = [];
  let skipped = 0;
  for (const op of b.ops) {
    const cur = current(op.type, String(op.after.id));
    if (!same(cur, op.after)) {
      skipped++;
      continue;
    }
    const back = op.before ?? { ...op.after, del: now };
    ops.push({ type: op.type, before: cur, after: back });
  }
  return { batch: { id, label: `Undo: ${b.label}`, ops }, skipped };
}
