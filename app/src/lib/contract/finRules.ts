// A member's import rules (`fin_r`, docs/finance.md "The record"): its owner's alone (contract/finSlot.ts FIN_AUDIENCE),
// one slot each (`fin_r|<P>:rules`), kept as data on the record, never in the code (they tell the owner's shopping and
// the repo is public). A rule names a shop by folded substrings of the memo's shop (contract/bankMemo.ts memoParts:
// romanized and Japanese aliases alike) and sets a new or pending line's decision: shared at a split, personal or not
// spending, with a category; `credit` the default for money in. Read by the relay's check (contract/shopCheck.ts) and
// the desk's import (desk/bankStage.ts); never a phone's. Pure (no statement reader: the caller reads the shop).
import { FIN_CAT, isBp } from './finance.ts';
import { foldKey } from './fold.ts';
import { only } from './ops.ts';
import { cleanLine } from './text.ts';

type Rec = Record<string, unknown>;

/** What a rule sets: shared at the payer's share (basis points), or left out as personal (`p`) / not spending (`n`). */
type RuleSet = { share: number } | { v: 'p' | 'n' };
export interface FinRule {
  /** Substrings of the shop (folded: contract/fold.ts foldKey), any one matching. */
  match: string[];
  set: RuleSet;
  cat?: string;
}
/** A member's rules, first match first; `credit` money in's default when no rule matches. */
export interface FinRules {
  id: string;
  rules: FinRule[];
  credit?: 'p' | 'n';
}

/** Rules at most, patterns a rule, a pattern's characters. @public (the desk's rules editor) */
export const RULES_MAX = 200;
export const RULE_PATTERNS_MAX = 10;
export const RULE_PATTERN_MAX = 40;
/** A member's rules' slot id. @public (the desk) */
export const rulesId = (me: 'A' | 'B'): string => `${me}:rules`;
/** The data's characters at most (the relay's cap for fin_r: relay/src/store.ts). @public (relay/src/store.ts) */
export const FIN_RULES_CHARS = 120_000;

const isClean = (v: unknown, max: number): v is string => typeof v === 'string' && v !== '' && cleanLine(v, max) === v;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function ruleOf(r: unknown): FinRule | null {
  if (!isRec(r) || !only(r, ['match', 'set', 'cat'])) return null;
  const { match, set, cat } = r;
  if (!Array.isArray(match) || !match.length || match.length > RULE_PATTERNS_MAX) return null;
  if (!match.every((p) => isClean(p, RULE_PATTERN_MAX) && foldKey(p) !== '') || new Set(match).size !== match.length) return null;
  if (!isRec(set)) return null;
  const s: RuleSet | null = only(set, ['share']) && isBp(set.share) ? { share: set.share } : only(set, ['v']) && (set.v === 'p' || set.v === 'n') ? { v: set.v } : null;
  if (!s || (cat !== undefined && !isClean(cat, FIN_CAT))) return null;
  return { match: [...(match as string[])], set: s, ...(cat !== undefined && { cat: cat as string }) };
}

/** A member's rules from an op's data (`{id: '<P>:rules', rules, credit?}`, texts clean), or null: at most RULES_MAX
 *  rules of 1…RULE_PATTERNS_MAX distinct patterns of RULE_PATTERN_MAX characters (none folding to nothing). */
export function finRulesOf(d: Rec): FinRules | null {
  if (!only(d, ['id', 'rules', 'credit']) || typeof d.id !== 'string' || !/^[AB]:rules$/.test(d.id)) return null;
  if (!Array.isArray(d.rules) || d.rules.length > RULES_MAX) return null;
  const rules = d.rules.map(ruleOf);
  if (rules.some((r) => r === null)) return null;
  if (d.credit !== undefined && d.credit !== 'p' && d.credit !== 'n') return null;
  return { id: d.id, rules: rules as FinRule[], ...(d.credit !== undefined && { credit: d.credit as 'p' | 'n' }) };
}

/** What a rule decides for a line: the set, its category ('' none) and its words for the Note (`Rule: <pattern>`). */
export interface RuleHit { set: RuleSet; cat: string; why: string }

/** The rules' patterns folded, once per rules read. */
const folded = new WeakMap<FinRules, string[][]>();

/**
 * The rule for a line (its shop, bankMemo.ts memoParts(memo).shop, and signed yen), or null: the first rule a pattern
 * of which is in the shop (folded); else for money in, `credit`. Only a new or pending line's default (the caller's: a decided line keeps its
 * decision).
 */
export function ruleFor(rules: FinRules | null | undefined, line: { shop: string; yen: number }): RuleHit | null {
  if (!rules) return null;
  const pats = folded.get(rules) ?? folded.set(rules, rules.rules.map((r) => r.match.map(foldKey))).get(rules)!;
  const shop = foldKey(line.shop);
  if (shop)
    for (let i = 0; i < pats.length; i++) {
      if (pats[i].some((p) => shop.includes(p))) return { set: rules.rules[i].set, cat: rules.rules[i].cat ?? '', why: `Rule: ${rules.rules[i].match[0]}` };
    }
  return line.yen > 0 && rules.credit ? { set: { v: rules.credit }, cat: '', why: 'Rule: money in' } : null;
}
