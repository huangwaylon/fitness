// The import's commit (docs/finance.md "The desk's import"): each staged line's ops (its entries, then its fin_b), a
// line never split, packed into groups of at most BATCH_MAX (lib/finance/ops.ts), ids `<run>-<i>`; a line decided and
// unchanged sends nothing. And the Bank tab's "Apply rules to pending": the pending lines staged as a file, those a
// rule decides (the precedence's step 7: a link found first keeps its line pending) as one group. Pure.
import type { AcctId } from '../../contract/bankKey.ts';
import type { FinBank } from '../../contract/finBank.ts';
import type { FinEntry } from '../../contract/finance.ts';
import { sameData } from '../../contract/sameData.ts';
import type { StatementLine } from '../../contract/statement.ts';
import type { PersonId } from '../../types.ts';
import { BATCH_MAX, opOf, packOps, type Batch, type Op } from '../ops.ts';
import { apply, lineEntry } from './apply.ts';
import { prepare } from './prepare.ts';
import type { StageCtx, StagedLine } from './types.ts';

/** A line's ops: a differs line's old entry deleted (when asked), its new entry (if its act writes one: a recurring
 *  month's over its deleted instance in `all`, an import undone), then its fin_b (a rule's decision with its id, `r`);
 *  none for a line unchanged (a decided line's memo or balance moved, or a differs line kept as it was: the line alone,
 *  its decision kept). `now` a missing line's `gone`, an old entry's `del`. @internal (exported for the tests) */
export function lineOps(l: StagedLine, acct: AcctId, me: PersonId, now: number, newId: () => string, all?: ReadonlyMap<string, FinEntry>): Op[] {
  if (l.state === 'bad' || l.unresolved) return [];
  const h = l.held;
  const facts: FinBank = { id: l.key, acct, d: l.d, yen: l.yen, bal: l.bal, memo: l.memo, note: h?.note, r: l.rule?.id };
  let after: FinBank;
  const ops: Op[] = [];
  if (l.state === 'missing') {
    if (!h || h.gone !== undefined) return [];
    after = { ...h, gone: now };
  } else if (l.state === 'decided' || l.keep) {
    after = { ...h!, memo: l.memo, bal: l.bal, gone: undefined };
    if (l.rename && l.renameOn && l.state === 'decided') ops.push(opOf('fin_e', l.rename.e, { ...l.rename.e, desc: l.rename.desc }));
  } else if (!l.included) after = { ...facts, v: l.offAs, cat: l.offAs === 'p' && l.entry.cat ? l.entry.cat : undefined };
  else {
    if (l.delOld && l.old) ops.push(opOf('fin_e', l.old, { ...l.old, del: now }));
    const e = lineEntry(l, me, newId);
    if (e) ops.push(opOf('fin_e', (l.act.k === 'recur' && all?.get(e.id)) || null, e));
    after = { ...facts, x: l.act.k === 'link' ? l.act.id : e!.id };
  }
  if (h && sameData(h, after)) return ops;
  ops.push(opOf('fin_b', h, after));
  return ops;
}

/** The commit: each line's ops, a line never split, packed into groups of at most BATCH_MAX ops, ids `<run>-<i>`
 *  (`run`: the desk's batchKind.ts idFor('run'): History's one import, Undo import reads it back); `all` the record's
 *  entries (a recurring month's deleted instance written over). */
export function importRun(lines: readonly StagedLine[], acct: AcctId, me: PersonId, now: number, newId: () => string, run: string, all?: ReadonlyMap<string, FinEntry>): Batch[] {
  return packOps(lines.map((l) => lineOps(l, acct, me, now, newId, all)), (ops, i, n) => ({ id: `${run}-${i}`, label: n > 1 ? `Import ${i + 1}/${n}` : 'Import', ops }));
}

/** Rules applied to the pending lines: the batch (null: none to change), the lines by what they become, and those left
 *  for another time (past one group's BATCH_MAX ops). */
export interface RulesToPending { batch: Batch | null; shared: number; personal: number; notSpend: number; over: number }

/**
 * The Bank tab's "Apply rules to pending (n)": the member's pending lines (no decision, not gone), each account's staged
 * as a file (no chain, nothing missing: they are the stored lines themselves) with the record and rules of `ctx`; the
 * lines whose default is a rule's become as the import would commit them untouched (a new entry at the rule's split,
 * personal or not spending; `r` the rule), ONE group (`id`, `label`). A line a step before the rule finds a link,
 * settlement or refund for stays pending: the import (or a person) decides it.
 */
export function rulesToPending(ctx: Omit<StageCtx, 'acct' | 'src' | 'complete'>, now: number, newId: () => string, id: string, label = 'Apply rules to pending'): RulesToPending {
  const out = { shared: 0, personal: 0, notSpend: 0, over: 0 };
  const ops: Op[] = [];
  if (!ctx.rules?.rules.length) return { batch: null, ...out };
  const pending = [...ctx.bank.values()].filter((b) => b.gone === undefined && !b.x && !b.v).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.id < b.id ? -1 : 1));
  for (const acct of new Set(pending.map((b) => b.acct))) {
    const lines: StatementLine[] = pending.filter((b) => b.acct === acct).map((b) => ({ row: 0, d: b.d, yen: b.yen, bal: b.bal, memo: b.memo, bad: [], key: b.id }));
    const staged = apply(prepare(lines, { ...ctx, acct, src: { balance: false, wholeDays: false }, complete: false }), new Map()).lines;
    for (const l of staged) {
      if (!l.rule) continue;
      const o = lineOps(l, acct, ctx.me, now, newId);
      if (!o.length) continue;
      if (ops.length + o.length > BATCH_MAX) {
        out.over++;
        continue;
      }
      ops.push(...o);
      if (l.included) out.shared++;
      else if (l.offAs === 'p') out.personal++;
      else out.notSpend++;
    }
  }
  return { batch: ops.length ? { id, label, ops } : null, ...out };
}
