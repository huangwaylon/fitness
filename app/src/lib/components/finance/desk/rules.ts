// The desk's import rules as a person edits them (RulesPanel.svelte in Settings, BankImport.svelte's Make a rule): a
// rule as its form holds it (patterns comma-separated, the action, the split, the category) and back, and the member's
// rules with one added, changed, moved or deleted (contract/finRules.ts: the shape, the limits). Pure.
import { finRulesOf, rulesId, RULE_PATTERN_MAX, RULE_PATTERNS_MAX, RULES_MAX, type FinRule, type FinRules } from '#lib/contract/finRules.ts';
import { FIN_CAT } from '#lib/contract/finance.ts';
import { foldKey } from '#lib/contract/fold.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { percentBp } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { shareText } from '../entryDraft.ts';
import { splitText } from './labels.ts';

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
  const pats = [...new Set(d.pats.split(/[,、，]/).map((p) => cleanLine(p, 1000)).filter((p) => p))];
  if (!pats.length) return { error: 'Name a shop: one or more patterns, comma-separated' };
  if (pats.length > RULE_PATTERNS_MAX) return { error: `${RULE_PATTERNS_MAX} patterns a rule at most` };
  const long = pats.find((p) => p.length > RULE_PATTERN_MAX);
  if (long) return { error: `A pattern is ${RULE_PATTERN_MAX} characters at most: ${long}` };
  if (pats.some((p) => !foldKey(p))) return { error: 'A pattern needs letters or digits' };
  const ps = d.act === 'share' ? percentBp(d.pct) : null;
  if (d.act === 'share' && ps === null) return { error: 'A split is the payer’s %: 0 to 100' };
  const cat = cleanLine(d.cat, FIN_CAT);
  return { match: pats, set: ps !== null ? { share: ps } : { v: d.act as 'p' | 'n' }, ...(cat && { cat }) };
}

/** A rule's action in words: "Shared 80 : 20", "Personal", "Not spending". */
export const actText = (r: FinRule): string => ('share' in r.set ? `Shared ${splitText(r.set.share)}` : r.set.v === 'p' ? 'Personal' : 'Not spending');

/** The member's rules changed: `at` the rule replaced (null: one added, `first` before the rest), `rule` null deleted
 *  it; `credit` set (null: none). Null when the result isn't a record's (over the limits). */
export function rulesWith(cur: FinRules | null, me: PersonId, ch: { at?: number | null; rule?: FinRule | null; first?: boolean; move?: [number, number]; credit?: 'p' | 'n' | null }): FinRules | null {
  const rules = [...(cur?.rules ?? [])];
  if (ch.rule !== undefined) {
    if (ch.at === null || ch.at === undefined) {
      if (ch.rule) (ch.first ? rules.unshift(ch.rule) : rules.push(ch.rule));
    } else if (ch.rule) rules[ch.at] = ch.rule;
    else rules.splice(ch.at, 1);
  }
  if (ch.move) {
    const [i, j] = ch.move;
    if (j < 0 || j >= rules.length) return null;
    [rules[i], rules[j]] = [rules[j], rules[i]];
  }
  if (rules.length > RULES_MAX) return null;
  const credit = ch.credit === undefined ? cur?.credit : (ch.credit ?? undefined);
  return finRulesOf({ id: rulesId(me as 'A' | 'B'), rules, ...(credit && { credit }) });
}
