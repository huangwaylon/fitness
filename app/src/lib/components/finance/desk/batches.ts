// The desk's changes as batches (DeskApp.svelte): every change (one cell, a bulk change, a settlement, a template, the
// config) is a list of ops, each a slot's data before and after, sent as ONE `events` group (all or none: the record's
// `group`, relay/src/store.ts) under a batch id, so ⌘Z can send the inverse as another. A bulk change is previewed
// first: its row count and what it moves the balance by. Pure.
import { FIN_BP, finClean, finNet, isFinYen, type FinEntry, type FinType } from '#lib/contract/finance.ts';
import { GROUP_MAX, isLocalDate } from '#lib/contract/api.ts';
import { parseYen } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import type { FinConfig } from '#lib/contract/finance.ts';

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

/** The most rows a batch may change: one group alone is all or none up to the record's GROUP_MAX. */
export const BATCH_MAX = GROUP_MAX;

/** An entry as a phone sends it: never the import's mark (the record's; it carries it over on an edit). */
export function wire(d: Data): Data {
  const { imp: _imp, ...rest } = d;
  return rest;
}

/** Whether two slot datas are the same (keys in any order; the import's mark ignored). */
export function same(a: Data | null, b: Data | null): boolean {
  if (a === null || b === null) return a === b;
  const ka = Object.keys(wire(a)).sort(), kb = Object.keys(wire(b)).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && JSON.stringify(a[k]) === JSON.stringify(b[k]));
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
  /** A's share (basis points) of each expense, whoever paid; settlements keep 0. */
  | { kind: 'share'; aBp: number }
  | { kind: 'del' }
  | { kind: 'restore' };

/** The entry after a change, or null when it changes nothing (already so, or not for it: a settlement's share). */
export function changed(e: FinEntry, c: BulkChange, now: number): FinEntry | null {
  const { del: _d, ...live } = e;
  let next: FinEntry;
  switch (c.kind) {
    case 'cat': next = { ...e, cat: c.cat }; break;
    case 'payer': next = { ...e, payer: c.payer }; break;
    case 'share':
      if (e.k === 's') return null;
      next = { ...e, ps: e.payer === 'A' ? c.aBp : FIN_BP - c.aBp };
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
  return same(e as unknown as Data, next as unknown as Data) ? null : next;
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

const BULK_LABEL: Record<BulkChange['kind'], string> = { cat: 'カテゴリー変更', payer: '支払った人の変更', share: '分担の変更', del: '削除', restore: '復元' };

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
    batch: { id, label: `${BULK_LABEL[c.kind]}（${ops.length}件）`, ops },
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
export const stalePlan = (p: BulkPlan, current: (type: FinType, id: string) => Data | null): boolean =>
  p.batch.ops.some((op) => !same(current(op.type, String(op.after.id)), op.before));

/** A percent typed or pasted (A's share: `60`, `60%`, or to two decimals, `33.33`: the old app's thirds, which the grid
 *  copies exactly so a paste or ⌘D never rounds a share) as basis points 0…FIN_BP, or null. */
export function percentBp(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?%?$/.exec(text.normalize('NFKC').trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp <= FIN_BP ? bp : null;
}

/** A table cell's column (EntryTable.svelte). */
export type CellCol = 'd' | 'desc' | 'cat' | 'payer' | 'ps' | 'amt' | 'k';

/** A cell typed into: the entry after it, or what's wrong (said in the status line) for a value the record would refuse
 *  (a date not on the calendar, an amount outside 1…FIN_AMT_MAX yen, a share outside 0–100). `ps` is A's share. */
export function cellEdit(e: FinEntry, col: CellCol, value: string, config: Pick<FinConfig, 'split'>): FinEntry | { error: string } {
  // (a number as a Japanese keyboard types it, full-width digits, ￥ and ，, is the shared readers' to read; texts kept as typed)
  const v = value.trim();
  switch (col) {
    case 'd': return isLocalDate(v) ? { ...e, d: v } : { error: '日付は YYYY-MM-DD で' };
    case 'desc': return { ...e, desc: v };
    case 'cat': return { ...e, cat: v };
    case 'payer': return { ...e, payer: v === 'B' ? 'B' : 'A' };
    case 'amt': {
      const y = parseYen(v);
      return isFinYen(y) ? { ...e, amt: y } : { error: '金額は1円〜1億円で' };
    }
    case 'ps': {
      const a = percentBp(v);
      if (a === null) return { error: '分担は0〜100で' };
      if (e.k === 's') return e;
      return { ...e, ps: e.payer === 'A' ? a : FIN_BP - a };
    }
    case 'k': return withKind(e, v === 's' ? 's' : 'x', config);
  }
}

/** One entry edited (a cell): its batch, or null when nothing changed. */
export function editBatch(e: FinEntry, next: FinEntry, id: string, label: string): Batch | null {
  return same(e as unknown as Data, next as unknown as Data) ? null : { id, label, ops: [{ type: 'fin_e', before: e as unknown as Data, after: next as unknown as Data }] };
}

/** An entry's kind switched: a settlement's share is 0, an expense's the payer's default. */
export function withKind(e: FinEntry, k: 'x' | 's', config: Pick<FinConfig, 'split'>): FinEntry {
  return k === e.k ? e : { ...e, k, ps: k === 's' ? 0 : defaultSplitFor(config, e.payer) };
}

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
  return { batch: { id, label: `取り消し: ${b.label}`, ops }, skipped };
}
