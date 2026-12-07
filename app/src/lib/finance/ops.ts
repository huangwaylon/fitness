// The money's changes as the desk sends them (docs/finance.md "The desktop"): an op is one slot's data before and
// after; a batch the ops sent as ONE `events` group (all or none). `opOf` makes an op from a type's own data (an entry
// for fin_e, a line for fin_b, …), so no caller casts. The desk's batches (desk/batches.ts) and the import's commit
// (lib/finance/import/commit.ts). Pure.
import { GROUP_MAX } from '../contract/api.ts';
import type { FinBank } from '../contract/finBank.ts';
import type { FinRules } from '../contract/finRules.ts';
import type { FinConfig, FinEntry, FinTemplate } from '../contract/finance.ts';
import type { FinType } from '../contract/finSlot.ts';

type Data = Record<string, unknown>;

/** Each type's data as the record keeps it. */
export interface FinData { fin_e: FinEntry; fin_t: FinTemplate; fin_c: FinConfig & { id: 'cfg' }; fin_b: FinBank; fin_r: FinRules }

/** One slot's change: its data before (null: the slot was empty) and after (the wire's shape: opOf makes one typed). */
export interface Op {
  type: FinType;
  before: Data | null;
  after: Data;
}

/** An op of a type from that type's data (a key holding undefined dropped, as the record's JSON drops it). */
export function opOf<T extends FinType>(type: T, before: FinData[T] | null, after: FinData[T]): Op {
  const data = (v: object): Data => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));
  return { type, before: before && data(before), after: data(after) };
}

export interface Batch {
  id: string;
  /** What the status line and ⌘Z name (in English, the desk's). */
  label: string;
  ops: Op[];
}

/** The most rows a batch may change: one group alone is all or none up to the record's GROUP_MAX. */
export const BATCH_MAX = GROUP_MAX;

/** Ops packed into batches of at most BATCH_MAX, one unit's ops (a line's: its entries with it) never split; empty
 *  units send nothing. `batch(ops, i, n)` names each. */
export function packOps(units: Iterable<Op[]>, batch: (ops: Op[], i: number, n: number) => Batch): Batch[] {
  const groups: Op[][] = [[]];
  for (const ops of units) {
    if (!ops.length) continue;
    if (groups.at(-1)!.length + ops.length > BATCH_MAX) groups.push([]);
    groups.at(-1)!.push(...ops);
  }
  const parts = groups.filter((g) => g.length);
  return parts.map((ops, i) => batch(ops, i, parts.length));
}
