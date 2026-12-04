// The money app's state from the record's rows (contract/finance.ts): each `fin_e`, `fin_t`, `fin_c` and `fin_x` slot's
// latest op read into the entries (deleted ones kept: the restore list and the recurring months need them), the live
// templates, the config over its defaults and the desk import's left-out bank rows. A row the contract doesn't read is skipped and counted. Pure.
import { FIN_CFG_DEFAULT, finConfigOf, finEntryOf, finMarkOf, finTemplateOf, type FinConfig, type FinEntry, type FinMark, type FinTemplate } from '#lib/contract/finance.ts';

/** A `fin_*` row as the snapshot carries it: its type and its op's data. */
export interface FinRow {
  type: string;
  d: Record<string, unknown>;
  /** When the record took it (ISO; the desk's: the desk import's "Imported on"). */
  at?: string;
}

export interface Ledger {
  /** Every entry by id, deleted ones too (recurringRows reads its ids: a deleted instance still records its month). */
  all: Map<string, FinEntry>;
  /** The same, as a list (the folds of balance.ts skip the deleted). */
  entries: FinEntry[];
  /** The templates not deleted, by day, then description, then id. */
  templates: FinTemplate[];
  config: FinConfig;
  /** The bank rows the desk's import left out, by id (`del`: included since). */
  marks: Map<string, FinMark>;
  /** Rows not read (another type, or malformed). */
  bad: number;
}

const copyConfig = (c: Readonly<FinConfig>): FinConfig => ({ cats: [...c.cats], split: { ...c.split }, notes: [...c.notes] });

/** The slots read so far (ledgerFold): what more rows fold into, then ledgerFrom reads out. */
export interface LedgerFold {
  all: Map<string, FinEntry>;
  tpls: Map<string, FinTemplate>;
  config: FinConfig | null;
  marks: Map<string, FinMark>;
  bad: number;
}

/** `rows` read (each checked by the contract) into `into` (changed), or into a new fold; a copy of one (`copyFold`)
 *  takes more rows over a fold kept (lib/finance/fold.ts: the phone's ops over the record's, never checked again). */
export function ledgerFold(rows: Iterable<FinRow>, into: LedgerFold = { all: new Map(), tpls: new Map(), config: null, marks: new Map(), bad: 0 }): LedgerFold {
  for (const { type, d } of rows) {
    if (type === 'fin_e') {
      // the import's mark is the record's to set, so a row from the record may carry it
      const e = finEntryOf(d, { imp: true });
      if (e) into.all.set(e.id, e);
      else into.bad++;
    } else if (type === 'fin_t') {
      const t = finTemplateOf(d);
      if (t) into.tpls.set(t.id, t);
      else into.bad++;
    } else if (type === 'fin_c') {
      const c = finConfigOf(d);
      if (c) into.config = c;
      else into.bad++;
    } else if (type === 'fin_x') {
      const m = finMarkOf(d);
      if (m) into.marks.set(m.id, m);
      else into.bad++;
    } else into.bad++;
  }
  return into;
}

export const copyFold = (f: LedgerFold): LedgerFold => ({ all: new Map(f.all), tpls: new Map(f.tpls), config: f.config, marks: new Map(f.marks), bad: f.bad });

/** A fold's ledger (its `all` the fold's own: a fold read out is never folded into again, only a copyFold of it). */
export function ledgerFrom({ all, tpls, config, marks, bad }: LedgerFold): Ledger {
  const templates = [...tpls.values()]
    .filter((t) => t.del === undefined)
    .sort((a, b) => a.day - b.day || (a.desc < b.desc ? -1 : a.desc > b.desc ? 1 : 0) || (a.id < b.id ? -1 : 1));
  return { all, entries: [...all.values()], templates, config: config ?? copyConfig(FIN_CFG_DEFAULT), marks, bad };
}

/** The state of `rows` in the record's order (a slot's later row replaces its earlier: the record keeps one each). */
export const ledgerOf = (rows: Iterable<FinRow>): Ledger => ledgerFrom(ledgerFold(rows));
