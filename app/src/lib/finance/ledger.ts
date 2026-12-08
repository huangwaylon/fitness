// The money app's state from the record's rows (contract/finance.ts): each `fin_e`, `fin_t` and `fin_c` slot's latest
// op read into the entries (deleted ones kept: the restore list and the recurring months need them), the live
// templates and the config over its defaults. A row the contract doesn't read is skipped and counted (a bank line,
// `fin_b`, is the desk's alone: never folded here). Pure.
import { FIN_CFG_DEFAULT, finConfigOf, finEntryOf, finTemplateOf, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';

/** A `fin_*` row as the snapshot carries it: its type and its op's data. */
export interface FinRow {
  type: string;
  d: Record<string, unknown>;
}

export interface Ledger {
  /** Every entry by id, deleted ones too (the restore list; recurringRows: a deleted instance is the slot recorded over). */
  all: Map<string, FinEntry>;
  /** The same, as a list (the folds of balance.ts skip the deleted). */
  entries: FinEntry[];
  /** The templates not deleted, by day, then description, then id. */
  templates: FinTemplate[];
  config: FinConfig;
  /** Rows not read (another type, or malformed). */
  bad: number;
}

const copyConfig = (c: Readonly<FinConfig>): FinConfig => ({ cats: [...c.cats], split: { ...c.split }, notes: [...c.notes] });

/** The slots read so far (ledgerFold): what more rows fold into, then ledgerFrom reads out. */
export interface LedgerFold {
  all: Map<string, FinEntry>;
  tpls: Map<string, FinTemplate>;
  config: FinConfig | null;
  bad: number;
}

/** Each row as the contract read it (null: unread), kept by the row's object: a fold over rows it has read before (a
 *  desk edit's slots, a phone's poll's copy: lib/finance/fold.ts) checks only the new ones. Rows are never changed in
 *  place (a slot's new data is a new row). */
type Read = { t: 'fin_e'; v: FinEntry } | { t: 'fin_t'; v: FinTemplate } | { t: 'fin_c'; v: FinConfig } | null;
const readKept = new WeakMap<FinRow, Read>();
function readRow(r: FinRow): Read {
  let x = readKept.get(r);
  if (x === undefined) {
    const { type, d } = r;
    const v = type === 'fin_e' ? finEntryOf(d) : type === 'fin_t' ? finTemplateOf(d) : type === 'fin_c' ? finConfigOf(d) : null;
    x = v ? ({ t: type, v } as Read) : null;
    readKept.set(r, x);
  }
  return x;
}

/** `rows` read (each checked by the contract, once a row: readRow) into `into` (changed), or into a new fold; a copy of
 *  one (`copyFold`) takes more rows over a fold kept (lib/finance/fold.ts: the phone's ops over the record's). */
export function ledgerFold(rows: Iterable<FinRow>, into: LedgerFold = { all: new Map(), tpls: new Map(), config: null, bad: 0 }): LedgerFold {
  for (const r of rows) {
    const x = readRow(r);
    if (!x) into.bad++;
    else if (x.t === 'fin_e') into.all.set(x.v.id, x.v);
    else if (x.t === 'fin_t') into.tpls.set(x.v.id, x.v);
    else into.config = x.v;
  }
  return into;
}

export const copyFold = (f: LedgerFold): LedgerFold => ({ all: new Map(f.all), tpls: new Map(f.tpls), config: f.config, bad: f.bad });

/** A fold's ledger (its `all` the fold's own: a fold read out is never folded into again, only a copyFold of it). */
export function ledgerFrom({ all, tpls, config, bad }: LedgerFold): Ledger {
  const templates = [...tpls.values()]
    .filter((t) => t.del === undefined)
    .sort((a, b) => a.day - b.day || (a.desc < b.desc ? -1 : a.desc > b.desc ? 1 : 0) || (a.id < b.id ? -1 : 1));
  return { all, entries: [...all.values()], templates, config: config ?? copyConfig(FIN_CFG_DEFAULT), bad };
}

/** The state of `rows` in the record's order (a slot's later row replaces its earlier: the record keeps one each). */
export const ledgerOf = (rows: Iterable<FinRow>): Ledger => ledgerFrom(ledgerFold(rows));
