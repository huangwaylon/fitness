// A rule as its form holds it (RuleForm.svelte: Settings' RulesPanel.svelte, BankImport.svelte's Make a rule): the
// patterns as typed, which lines (any, money in, money out), the action, the payer's % as typed, the category; and
// back; and the draft a staged line makes (Make a rule). Everything else about rules (the shape, making one, matching,
// words, changes) is contract/finRules.ts's; and History's rows of a change to them, rule by rule. Pure.
import { memoParts } from '#lib/contract/bankMemo.ts';
import { finRulesRead, ruleOf, rulesDiff, RULE_PATTERN_MAX, type RuleBody } from '#lib/contract/finRules.ts';
import { isIncluded } from '#lib/finance/import/apply.ts';
import type { StagedLine } from '#lib/finance/import/types.ts';
import { percentBp } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { shareText } from '../entryDraft.ts';
import { fieldDiffs, type Change, type FieldDiff } from '../history.ts';

/** A History change's rows on the desk (HistoryPanel, HistoryDrawer): the import rules' rule by rule (contract/
 *  finRules.ts rulesDiff: added, gone, changed, the order), any other change's fields (history.ts fieldDiffs). Here,
 *  not in history.ts: the phones' History never loads the rules. */
export function changeRows(c: Change, names: Record<PersonId, string>): FieldDiff[] {
  if (c.type !== 'fin_r') return fieldDiffs(c, names);
  const lines = rulesDiff(c.before && finRulesRead(c.before), finRulesRead(c.after));
  return lines.map((l, i) => ({ k: `rule${i}`, label: l[0] === '+' ? 'Added' : l[0] === '-' ? 'Removed' : 'Changed', was: null, now: l.slice(2) }));
}

/** A rule as its form holds it: the patterns as typed (comma-separated; none: every line of `dir`), the lines it names
 *  (`''` either way), the action, the payer's % when shared. */
export interface RuleDraft { pats: string; dir: '' | 'in' | 'out'; act: 'share' | 'p' | 'n'; pct: string; cat: string }

export const draftOf = (r: RuleBody): RuleDraft => ({
  pats: r.match.join(', '),
  dir: r.dir ?? '',
  act: 'share' in r.set ? 'share' : r.set.v,
  pct: 'share' in r.set ? shareText(r.set.share) : '80',
  cat: r.cat ?? ''
});

/** A draft's rule, or why not. */
export function ruleOfDraft(d: RuleDraft): RuleBody | { error: string } {
  const o = d.dir ? { dir: d.dir } : {};
  if (d.act !== 'share') return ruleOf(d.pats, { v: d.act }, d.act === 'n' ? '' : d.cat, o);
  const ps = percentBp(d.pct);
  return ps === null ? { error: 'A split is the payer’s %: 0 to 100' } : ruleOf(d.pats, { share: ps }, d.cat, o);
}

/**
 * Make a rule from a staged line: its shop, and the line's choice now. Included as a new entry or a recurring month's
 * (a cost the line records): shared at its split and category; else left out as it is (personal with its category, not
 * spending). Money in names money in only (a refund's or a salary's rule never decides a purchase). `share`: the
 * import's default split (a draft left out keeps it for when it's switched to shared).
 */
export function draftFromLine(l: Pick<StagedLine, 'memo' | 'yen' | 'state' | 'included' | 'act' | 'offAs' | 'entry'>, share: number): RuleDraft {
  const shared = isIncluded(l) && (l.act.k === 'new' || l.act.k === 'recur');
  return {
    pats: memoParts(l.memo).shop.slice(0, RULE_PATTERN_MAX),
    dir: l.yen > 0 ? 'in' : '',
    act: shared ? 'share' : l.offAs,
    pct: shareText(shared ? l.entry.ps : share),
    cat: shared || l.offAs === 'p' ? l.entry.cat : ''
  };
}
