// A member's import rules (`fin_r`, docs/finance.md "Import rules"): THE one module for them. The shape the record keeps
// (finRulesOf, the relay's check through contract/shopCheck.ts), a rule made from typed patterns (ruleOf), matching
// (ruleFor), the words for one (describeRule) and a change to the list (rulesWith): the desk's import and Settings
// (desk/bankStage.ts, RulesPanel.svelte, RuleForm.svelte), the owner's CLI (relay/scripts/fin-rules.ts) and the tests
// all go through here. Its owner's alone (contract/finSlot.ts FIN_AUDIENCE), one slot each (`fin_r|<P>:rules`), data
// on the record, never in the code (it tells the owner's shopping; the repo is public).
//
// A rule names a shop by folded substrings of the memo's shop (contract/bankMemo.ts memoParts; foldKey: case, width,
// kana and punctuation alike, so a romanized and a Japanese alias are two patterns of one rule) and sets a NEW or
// PENDING line's default: shared at a split (the line included), personal or not spending (left out), and a category;
// `credit` money in's default when no rule matches. The precedence in the import (desk/bankStage.ts suggest):
//   1. the specific links: a settlement, a transfer naming the other member, a recurring month, a look-alike, a
//      refund (suggested, never ticked);
//   2. the first matching rule (else, for money in, `credit`): a default, its Note "Rule: <first pattern>";
//   3. the merchant's last decision (suggested, never ticked).
// A decided line never changes; nothing ever sets an entry's memo (the line's own, memoDesc). Pure.
import { FIN_CAT, isBp, splitText } from './finance.ts';
import { foldKey } from './fold.ts';
import { only } from './ops.ts';
import { cleanLine } from './text.ts';

type Rec = Record<string, unknown>;

/** What a rule sets: shared at the payer's share (basis points), or left out as personal (`p`) / not spending (`n`). */
export type RuleSet = { share: number } | { v: 'p' | 'n' };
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

/** Rules at most, patterns a rule, a pattern's characters. */
export const RULES_MAX = 200;
export const RULE_PATTERNS_MAX = 10;
export const RULE_PATTERN_MAX = 40;
/** A member's rules' slot id. @public (the desk) */
export const rulesId = (me: 'A' | 'B'): string => `${me}:rules`;
/** The data's characters at most (the relay's cap for fin_r: relay/src/store.ts). @public (relay/src/store.ts) */
export const FIN_RULES_CHARS = 120_000;

const isClean = (v: unknown, max: number): v is string => typeof v === 'string' && v !== '' && cleanLine(v, max) === v;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function readRule(r: unknown): FinRule | null {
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
  const rules = d.rules.map(readRule);
  if (rules.some((r) => r === null)) return null;
  if (d.credit !== undefined && d.credit !== 'p' && d.credit !== 'n') return null;
  return { id: d.id, rules: rules as FinRule[], ...(d.credit !== undefined && { credit: d.credit as 'p' | 'n' }) };
}

/** What a rule decides for a line: the rule's index (-1: money in's default), the set, its category ('' none) and its
 *  words for the Note (`Rule: <pattern>`). */
export interface RuleHit { i: number; set: RuleSet; cat: string; why: string }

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
      if (pats[i].some((p) => shop.includes(p))) return { i, set: rules.rules[i].set, cat: rules.rules[i].cat ?? '', why: `Rule: ${rules.rules[i].match[0]}` };
    }
  return line.yen > 0 && rules.credit ? { i: -1, set: { v: rules.credit }, cat: '', why: 'Rule: money in' } : null;
}

// ---------------------------------------------------------------- made, said, changed

/** Patterns as typed: split on commas (, 、 ，), each one clean line, once each. */
export const patternsOf = (text: string): string[] => [...new Set(text.split(/[,、，]/).map((p) => cleanLine(p, 1000)).filter((p) => p))];

/** A rule from its parts (patterns as typed or listed), or why not, in words. */
export function ruleOf(match: string | readonly string[], set: RuleSet, cat = ''): FinRule | { error: string } {
  const pats = typeof match === 'string' ? patternsOf(match) : patternsOf(match.join(','));
  if (!pats.length) return { error: 'Name a shop: one or more patterns, comma-separated' };
  if (pats.length > RULE_PATTERNS_MAX) return { error: `${RULE_PATTERNS_MAX} patterns a rule at most` };
  const long = pats.find((p) => p.length > RULE_PATTERN_MAX);
  if (long) return { error: `A pattern is ${RULE_PATTERN_MAX} characters at most: ${long}` };
  if (pats.some((p) => !foldKey(p))) return { error: 'A pattern needs letters or digits' };
  if ('share' in set && !isBp(set.share)) return { error: 'A split is the payer’s %: 0 to 100' };
  const c = cleanLine(cat, FIN_CAT);
  return { match: pats, set: 'share' in set ? { share: set.share } : { v: set.v }, ...(c && { cat: c }) };
}

/** What a rule (or money in's default) does, in words: "Shared 80 : 20", "Personal", "Not spending". */
export const actionText = (set: RuleSet): string => ('share' in set ? `Shared ${splitText(set.share)}` : set.v === 'p' ? 'Personal' : 'Not spending');
/** A rule in one line: "FRESHMART, フレッシュマート → Shared 80 : 20 · 食費". */
export const describeRule = (r: FinRule): string => `${r.match.join(', ')} → ${actionText(r.set)}${r.cat ? ` · ${r.cat}` : ''}`;

/** A change to a member's rules: `rule` added (last, or `first`), or at `at` replaced (null: deleted); `move` two
 *  swapped; `credit` set (null: none). */
export interface RulesChange { at?: number; rule?: FinRule | null; first?: boolean; move?: [number, number]; credit?: 'p' | 'n' | null }
/** The member's rules after a change, or null when the result isn't the record's (an index out of range, past the
 *  limits). */
export function rulesWith(cur: FinRules | null, me: 'A' | 'B', ch: RulesChange): FinRules | null {
  const rules = [...(cur?.rules ?? [])];
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < rules.length;
  if (ch.rule !== undefined) {
    if (ch.at === undefined) {
      if (!ch.rule) return null;
      if (ch.first) rules.unshift(ch.rule);
      else rules.push(ch.rule);
    } else if (!inRange(ch.at)) return null;
    else if (ch.rule) rules[ch.at] = ch.rule;
    else rules.splice(ch.at, 1);
  }
  if (ch.move) {
    const [i, j] = ch.move;
    if (!inRange(i) || !inRange(j)) return null;
    [rules[i], rules[j]] = [rules[j], rules[i]];
  }
  const credit = ch.credit === undefined ? cur?.credit : (ch.credit ?? undefined);
  return finRulesOf({ id: rulesId(me), rules, ...(credit && { credit }) });
}
