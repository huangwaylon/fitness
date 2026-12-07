// Settings' categories renamed or removed (ConfigPanel.svelte, docs/finance.md "The desktop"): the rows that use one
// moved to another (or to none) with the config's change, previewed with counts: the entries (deleted ones too), the
// recurring costs, this member's personal bank lines and import rules (another member's are theirs: they stay, and
// still edit, contract/finCats.ts). The config's op first (the record then knows the new name), each group at most
// BATCH_MAX ops (lib/finance/ops.ts packOps). Pure.
import type { FinBank } from '#lib/contract/finBank.ts';
import type { FinRules } from '#lib/contract/finRules.ts';
import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { opOf, packOps, type Batch, type Op } from '#lib/finance/ops.ts';

/** A category's rows to another ('' none). */
export interface CatMove { from: string; to: string }
/** The rows a move takes from its category: entries, recurring costs, personal bank lines, import rules. */
export interface MoveCount { e: number; t: number; b: number; r: number }
export interface MoveRows {
  entries: readonly FinEntry[];
  templates: readonly FinTemplate[];
  /** This member's bank lines. */
  bank: readonly FinBank[];
  /** This member's import rules (null: none). */
  rules: FinRules | null;
}

/** Settings' categories the edit drops (saved, not in `next`), each to its new name when renamed (`renamed`: the saved
 *  name → the one it has now), else to none ('': ConfigPanel lets a person choose another). */
export function catsGone(saved: readonly string[], next: readonly string[], renamed: ReadonlyMap<string, string>): CatMove[] {
  return saved.filter((c) => !next.includes(c)).map((from) => ({ from, to: next.includes(renamed.get(from) ?? '') ? renamed.get(from)! : '' }));
}

/** How many rows of each kind use `cat`. */
export function moveCount(cat: string, rows: MoveRows): MoveCount {
  return {
    e: rows.entries.filter((e) => e.cat === cat).length,
    t: rows.templates.filter((t) => t.cat === cat).length,
    b: rows.bank.filter((b) => b.v === 'p' && b.cat === cat).length,
    r: rows.rules?.rules.filter((r) => r.cat === cat).length ?? 0
  };
}
export const countOf = (n: MoveCount): number => n.e + n.t + n.b + n.r;

/** The moves' ops (a row once, at its category's move): entries, then recurring costs, bank lines, the rules.
 *  @internal (exported for the tests) */
export function moveOps(moves: readonly CatMove[], rows: MoveRows): Op[] {
  const to = new Map(moves.filter((m) => m.from !== m.to).map((m) => [m.from, m.to]));
  const ops: Op[] = [];
  for (const e of rows.entries) if (to.has(e.cat)) ops.push(opOf('fin_e', e, { ...e, cat: to.get(e.cat)! }));
  for (const t of rows.templates) if (to.has(t.cat)) ops.push(opOf('fin_t', t, { ...t, cat: to.get(t.cat)! }));
  for (const b of rows.bank)
    if (b.v === 'p' && b.cat !== undefined && to.has(b.cat)) ops.push(opOf('fin_b', b, { ...b, cat: to.get(b.cat) || undefined }));
  const rs = rows.rules;
  if (rs?.rules.some((r) => r.cat !== undefined && to.has(r.cat)))
    ops.push(opOf('fin_r', rs, { ...rs, rules: rs.rules.map((r) => (r.cat !== undefined && to.has(r.cat) ? { ...r, cat: to.get(r.cat) || undefined } : r)) }));
  return ops;
}

/** Settings saved with its moves: the config's op first, then the rows, in groups of at most BATCH_MAX (`id` each
 *  group's id), each named by `label` (and its part when more than one). */
export function movePlan(before: (FinConfig & { id: 'cfg' }) | null, after: FinConfig & { id: 'cfg' }, moves: readonly CatMove[], rows: MoveRows, id: () => string, label: string): Batch[] {
  const rowOps = moveOps(moves, rows);
  return packOps([[opOf('fin_c', before, after)], ...rowOps.map((o) => [o])], (ops, i, n) => ({ id: id(), label: n > 1 ? `${label} (part ${i + 1} of ${n})` : label, ops }));
}
