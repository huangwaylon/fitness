// A rule as its form holds it (RuleForm.svelte: Settings' RulesPanel.svelte, BankImport.svelte's Make a rule): the
// patterns as typed, the action, the payer's % as typed, the category; and back. Everything else about rules (the
// shape, making one, matching, words, changes) is contract/finRules.ts's. Pure.
import { ruleOf, type FinRule } from '#lib/contract/finRules.ts';
import { percentBp } from '#lib/finance/money.ts';
import { shareText } from '../entryDraft.ts';

/** A rule as its form holds it: the patterns as typed (comma-separated), the action, the payer's % when shared. */
export interface RuleDraft { pats: string; act: 'share' | 'p' | 'n'; pct: string; cat: string }

export const draftOf = (r: FinRule): RuleDraft => ({
  pats: r.match.join(', '),
  act: 'share' in r.set ? 'share' : r.set.v,
  pct: 'share' in r.set ? shareText(r.set.share) : '80',
  cat: r.cat ?? ''
});

/** A draft's rule, or why not. */
export function ruleOfDraft(d: RuleDraft): FinRule | { error: string } {
  if (d.act !== 'share') return ruleOf(d.pats, { v: d.act }, d.cat);
  const ps = percentBp(d.pct);
  return ps === null ? { error: 'A split is the payer’s %: 0 to 100' } : ruleOf(d.pats, { share: ps }, d.cat);
}
