// The desk's batch kinds: THE table of what each batch id's prefix says (batches.ts Batch.id, an `events` group's `g`),
// read back by ⌘Z's rule (batches.ts gridBatch) and by the history's groups (../history.ts groupsOf). Every producer
// makes its id here (idFor); every reader asks here (kindOf). The prefixes are stored (fin_log's `g`): never change
// one, only add.
import { newId } from '../source.ts';

/** Each kind's id prefix. @internal (exported for the tests) */
export const KIND = Object.freeze({
  /** A cell typed (EntryTable). */
  edit: 'dke',
  /** The new-row line's entry (EntryTable). */
  line: 'dkl',
  /** A paste, a fill down, a range filled (EntryTable, gridPlan.ts). */
  grid: 'dkg',
  /** A range's memos and categories cleared (EntryTable Delete). */
  clear: 'dkx',
  /** A bulk change of the ticked rows (EntriesTab). */
  bulk: 'dkb',
  /** Add expense / Settle up (EntryDialog). */
  add: 'dkn',
  /** A recurring cost saved (RecurPanel). */
  tpl: 'dkt',
  /** A recurring month recorded (RecurPanel). */
  recur: 'dkr',
  /** Settings saved (ConfigPanel). */
  cfg: 'dkc',
  /** The import rules saved (RulesPanel, BankImport's Make a rule). */
  rules: 'dkq',
  /** A bank line's decision changed (BankPanel: shared, personal, not spending, pending). */
  bank: 'dkp',
  /** ⌘Z, Undo import (deskStore undo, BankImport). */
  undo: 'dku',
  /** A bank import's run, its groups `<run>-<i>` (lib/finance/import/commit.ts importRun). */
  run: 'run-'
} as const);
export type BatchKind = keyof typeof KIND;
/** Prefixes no producer makes any more, still read back from the history: a table import's (`dki`, an import). */
const RETIRED: readonly [BatchKind, string][] = [['run', 'dki']];

/** A new batch id of `kind` (a run's: its prefix, the groups' `-<i>` added by the caller). */
export const idFor = (kind: BatchKind): string => newId(KIND[kind], kind === 'run' ? 12 : 20);

/** The kinds longest prefix first (none is another's prefix today; kept so if one ever is). */
const BY_PREFIX = [...(Object.entries(KIND) as [BatchKind, string][]), ...RETIRED].sort((a, b) => b[1].length - a[1].length);
/** A batch id's (or a group's `g`) kind, or null for none of the desk's (a phone's op, the admin's import). */
export const kindOf = (id: string | null | undefined): BatchKind | null => (id ? (BY_PREFIX.find(([, p]) => id.startsWith(p))?.[0] ?? null) : null);

/** The grid's kinds: made only in Edit, so ⌘Z in view only never undoes one (batches.ts gridBatch). */
export const GRID_KINDS: ReadonlySet<BatchKind> = new Set<BatchKind>(['edit', 'line', 'grid', 'clear', 'bulk']);

/** How the history names a group of each kind (../history.ts groupsOf: a group of one row is a `single` unless it is
 *  an undo or an import). */
export const HISTORY_KIND: Readonly<Record<BatchKind, 'undo' | 'import' | 'clear' | 'bulk'>> = Object.freeze({
  edit: 'bulk', line: 'bulk', grid: 'bulk', clear: 'clear', bulk: 'bulk', add: 'bulk', tpl: 'bulk', recur: 'bulk', cfg: 'bulk', rules: 'bulk', bank: 'bulk',
  undo: 'undo', run: 'import'
});
