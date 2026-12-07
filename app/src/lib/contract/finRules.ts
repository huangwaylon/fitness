// A member's import rules (`fin_r`, docs/finance.md "Import rules"): THE one module for them. The shape the record keeps
// (finRulesOf, the relay's check through contract/shopCheck.ts; finRulesRead for reading, the old shape too), a rule made
// from typed parts (ruleOf), matching (ruleFor), the words for one (describeRule), a change to the list (rulesWith) and
// the change two lists make, rule by rule (rulesDiff: History, the CLI). The desk (lib/finance/import/, RulesPanel.svelte,
// RuleForm.svelte), the owner's CLI (relay/scripts/fin-rules.ts) and the tests all go through here. Its owner's alone
// (contract/finSlot.ts FIN_AUDIENCE), one slot each (`fin_r|<P>:rules`), data on the record, never in the code (it tells
// the owner's shopping; the repo is public).
//
// A rule (a stable `id`) names lines by folded substrings of the memo's shop (contract/bankMemo.ts memoParts; foldKey:
// case, width, kana and punctuation alike, so a romanized and a Japanese alias are two patterns of one rule), optionally
// only money in or out (`dir`) and one account (`acct`); `match` empty names every line of its `dir` (a default: put it
// after the rules it should yield to). It sets a NEW or PENDING line's default: shared at a split (the line included),
// personal or not spending (left out), and a category (never on not spending). Where a rule sits among the import's
// steps is lib/finance/import/suggest.ts's (PRECEDENCE). Pure.
import { isAcct, type AcctId } from './bankKey.ts';
import { FIN_CAT, isBp, splitText } from './finance.ts';
import { foldKey } from './fold.ts';
import { isRec } from './guards.ts';
import { only } from './ops.ts';
import { isClean, cleanLine } from './text.ts';

/** What a rule sets: shared at the payer's share (basis points), or left out as personal (`p`) / not spending (`n`). */
export type RuleSet = { share: number } | { v: 'p' | 'n' };
/** Money in (yen > 0) or out. */
export type RuleDir = 'in' | 'out';
/** A rule but its id: what a form or the CLI makes (rulesWith gives it one). */
export interface RuleBody {
  /** Substrings of the shop (folded: contract/fold.ts foldKey), any one matching; [] every line of `dir`. */
  match: string[];
  dir?: RuleDir;
  acct?: AcctId;
  set: RuleSet;
  cat?: string;
}
/** @public (the relay's tools) */
export interface FinRule extends RuleBody {
  /** Stable and unique in the list (a line's `r`: contract/finBank.ts). */
  id: string;
}
/** A member's rules, first match first. */
export interface FinRules {
  id: string;
  rules: FinRule[];
}

/** Rules at most, patterns a rule, a pattern's characters. */
export const RULES_MAX = 200;
export const RULE_PATTERNS_MAX = 10;
export const RULE_PATTERN_MAX = 40;
/** A rule's id: `r` and a number as rulesWith makes them, or any short word (an imported file's). @public (finBank.ts) */
export const RULE_ID = /^[A-Za-z0-9_-]{1,16}$/;
/** A member's rules' slot id. @public (the desk) */
export const rulesId = (me: 'A' | 'B'): string => `${me}:rules`;
/** The data's characters at most (the relay's cap for fin_r: relay/src/store.ts). @public (relay/src/store.ts) */
export const FIN_RULES_CHARS = 120_000;

const RULE_KEYS = ['id', 'match', 'dir', 'acct', 'set', 'cat'] as const;
function readRule(r: unknown, legacy: boolean): FinRule | null {
  if (!isRec(r) || !only(r, legacy ? ['match', 'set', 'cat'] : RULE_KEYS)) return null;
  const { id, match, dir, acct, set } = r;
  let { cat } = r;
  if (!legacy && (typeof id !== 'string' || !RULE_ID.test(id))) return null;
  if (dir !== undefined && dir !== 'in' && dir !== 'out') return null;
  if (acct !== undefined && !isAcct(acct)) return null;
  if (!Array.isArray(match) || match.length > RULE_PATTERNS_MAX || (!match.length && (legacy || dir === undefined))) return null;
  if (!match.every((p) => isClean(p, RULE_PATTERN_MAX) && foldKey(p) !== '') || new Set(match).size !== match.length) return null;
  if (!isRec(set)) return null;
  const s: RuleSet | null = only(set, ['share']) && isBp(set.share) ? { share: set.share } : only(set, ['v']) && (set.v === 'p' || set.v === 'n') ? { v: set.v } : null;
  if (!s || (cat !== undefined && !isClean(cat, FIN_CAT))) return null;
  // (a category on not spending: refused; an old rule's dropped as it's read)
  if (cat !== undefined && 'v' in s && s.v === 'n') {
    if (!legacy) return null;
    cat = undefined;
  }
  return {
    id: legacy ? '' : (id as string), match: [...(match as string[])], ...(dir !== undefined && { dir }), ...(acct !== undefined && { acct }),
    set: s, ...(cat !== undefined && { cat: cat as string })
  };
}

/** A member's rules from an op's data (`{id: '<P>:rules', rules}`, texts clean), or null: at most RULES_MAX rules of
 *  distinct ids, each 0…RULE_PATTERNS_MAX distinct patterns of RULE_PATTERN_MAX characters (none folding to nothing; none
 *  only with a `dir`), no category on not spending. THE record's check (only this shape is written). */
export function finRulesOf(d: Record<string, unknown>): FinRules | null {
  if (!only(d, ['id', 'rules']) || typeof d.id !== 'string' || !/^[AB]:rules$/.test(d.id)) return null;
  if (!Array.isArray(d.rules) || d.rules.length > RULES_MAX) return null;
  const rules = d.rules.map((r) => readRule(r, false));
  if (rules.some((r) => r === null) || new Set(rules.map((r) => r!.id)).size !== rules.length) return null;
  return { id: d.id, rules: rules as FinRule[] };
}

/**
 * A member's rules as the record holds them, for reading: this shape (finRulesOf), or the one before 2026-12-07 (its
 * rules without ids, `credit` money in's default), read as this one: ids `r1`… in order, and `credit` a last rule
 * `{match: [], dir: 'in'}` (a category on a not-spending rule dropped). Only finRulesOf's shape is ever written: the
 * owner's rules are rewritten once (`fin-rules import`), then the old shape reads no more (TRANSITION: delete after).
 * @public (the desk, the relay's tools)
 */
export function finRulesRead(d: Record<string, unknown>): FinRules | null {
  const now = finRulesOf(d);
  if (now || !only(d, ['id', 'rules', 'credit']) || typeof d.id !== 'string' || !/^[AB]:rules$/.test(d.id)) return now;
  if (!Array.isArray(d.rules) || d.rules.length > RULES_MAX || (d.credit !== undefined && d.credit !== 'p' && d.credit !== 'n')) return null;
  const rules = d.rules.map((r) => readRule(r, true));
  if (rules.some((r) => r === null)) return null;
  const out = (rules as FinRule[]).map((r, i) => ({ ...r, id: `r${i + 1}` }));
  if (d.credit !== undefined) out.push({ id: `r${out.length + 1}`, match: [], dir: 'in', set: { v: d.credit as 'p' | 'n' } });
  return out.length > RULES_MAX ? null : { id: d.id, rules: out };
}

/** What a rule decides for a line: the rule (its id and index), the set, its category ('' none) and its words for the
 *  staging's Note (`Rule: <pattern>`, `Rule: money in`; never stored: a line keeps the id, `r`). */
export interface RuleHit { id: string; i: number; set: RuleSet; cat: string; why: string }

/** The rules' patterns folded, once per rules read. */
const folded = new WeakMap<FinRules, string[][]>();

/**
 * The rule for a line (its shop, bankMemo.ts memoParts(memo).shop, signed yen and account), or null: the first rule of
 * the line's direction and account a pattern of which is in the shop (folded), or with no patterns. Only a new or
 * pending line's default (the caller's: a decided line keeps its decision).
 */
export function ruleFor(rules: FinRules | null | undefined, line: { shop: string; yen: number; acct?: AcctId }): RuleHit | null {
  if (!rules) return null;
  const pats = folded.get(rules) ?? folded.set(rules, rules.rules.map((r) => r.match.map(foldKey))).get(rules)!;
  const shop = foldKey(line.shop), dir: RuleDir = line.yen > 0 ? 'in' : 'out';
  for (let i = 0; i < pats.length; i++) {
    const r = rules.rules[i];
    if ((r.dir && r.dir !== dir) || (r.acct && line.acct && r.acct !== line.acct)) continue;
    if (pats[i].length ? shop && pats[i].some((p) => shop.includes(p)) : true)
      return { id: r.id, i, set: r.set, cat: r.cat ?? '', why: r.match.length ? `Rule: ${r.match[0]}` : `Rule: money ${r.dir}` };
  }
  return null;
}

// ---------------------------------------------------------------- made, said, changed

/** Patterns as typed: split on commas (, 、 ，), each one clean line, once each. */
export const patternsOf = (text: string): string[] => [...new Set(text.split(/[,、，]/).map((p) => cleanLine(p, 1000)).filter((p) => p))];

/** A rule from its parts (patterns as typed or listed; none only with a `dir`), or why not, in words. */
export function ruleOf(match: string | readonly string[], set: RuleSet, cat = '', o: { dir?: RuleDir; acct?: AcctId } = {}): RuleBody | { error: string } {
  const pats = typeof match === 'string' ? patternsOf(match) : patternsOf(match.join(','));
  if (!pats.length && !o.dir) return { error: 'Name a shop: one or more patterns, comma-separated (or a direction: every line of it)' };
  if (pats.length > RULE_PATTERNS_MAX) return { error: `${RULE_PATTERNS_MAX} patterns a rule at most` };
  const long = pats.find((p) => p.length > RULE_PATTERN_MAX);
  if (long) return { error: `A pattern is ${RULE_PATTERN_MAX} characters at most: ${long}` };
  if (pats.some((p) => !foldKey(p))) return { error: 'A pattern needs letters or digits' };
  if ('share' in set && !isBp(set.share)) return { error: 'A split is the payer’s %: 0 to 100' };
  const c = cleanLine(cat, FIN_CAT);
  if (c && 'v' in set && set.v === 'n') return { error: 'Not spending has no category' };
  return { match: pats, ...(o.dir && { dir: o.dir }), ...(o.acct && { acct: o.acct }), set: 'share' in set ? { share: set.share } : { v: set.v }, ...(c && { cat: c }) };
}

/** What a rule does, in words: "Shared 80 : 20", "Personal", "Not spending". */
export const actionText = (set: RuleSet): string => ('share' in set ? `Shared ${splitText(set.share)}` : set.v === 'p' ? 'Personal' : 'Not spending');
/** The lines a rule names, in words: "FRESHMART, フレッシュマート", "Money in: 給与振込", "Any money in". */
export const matchText = (r: RuleBody): string =>
  r.match.length ? `${r.dir ? `Money ${r.dir}: ` : ''}${r.match.join(', ')}` : `Any money ${r.dir}`;
/** A rule in one line: "FRESHMART, フレッシュマート → Shared 80 : 20 · 食費". */
export const describeRule = (r: RuleBody): string => `${matchText(r)}${r.acct ? ` (${r.acct})` : ''} → ${actionText(r.set)}${r.cat ? ` · ${r.cat}` : ''}`;

/** A new rule's id: `r` and one more than the list's highest. */
export const newRuleId = (rules: readonly { id: string }[]): string => `r${rules.reduce((n, r) => Math.max(n, /^r(\d+)$/.exec(r.id) ? Number(r.id.slice(1)) : 0), 0) + 1}`;

/** A change to a member's rules: `rule` added (last, or `first`; a new id), or at `at` replaced (its id kept; null:
 *  deleted); `move` two swapped. */
export interface RulesChange { at?: number; rule?: RuleBody | null; first?: boolean; move?: [number, number] }
/** The member's rules after a change, or null when the result isn't the record's (an index out of range, past the
 *  limits). */
export function rulesWith(cur: FinRules | null, me: 'A' | 'B', ch: RulesChange): FinRules | null {
  const rules = [...(cur?.rules ?? [])];
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < rules.length;
  const body = ({ id: _id, ...b }: RuleBody & { id?: string }): RuleBody => b;
  if (ch.rule !== undefined) {
    if (ch.at === undefined) {
      if (!ch.rule) return null;
      const r = { id: newRuleId(rules), ...body(ch.rule) };
      if (ch.first) rules.unshift(r);
      else rules.push(r);
    } else if (!inRange(ch.at)) return null;
    else if (ch.rule) rules[ch.at] = { id: rules[ch.at].id, ...body(ch.rule) };
    else rules.splice(ch.at, 1);
  }
  if (ch.move) {
    const [i, j] = ch.move;
    if (!inRange(i) || !inRange(j)) return null;
    [rules[i], rules[j]] = [rules[j], rules[i]];
  }
  return finRulesOf({ id: rulesId(me), rules });
}

/** The lines a change from `before` to `after` makes, rule by rule (by id): `+ [n] …` a rule new (its place), `- [n] …`
 *  one gone, `~ [n] … → …` one changed, then whether the order of those kept moved. [] when the same. @public (History,
 *  the CLI) */
export function rulesDiff(before: FinRules | null, after: FinRules | null): string[] {
  const b = before?.rules ?? [], a = after?.rules ?? [];
  const bi = new Map(b.map((r) => [r.id, r])), ai = new Map(a.map((r) => [r.id, r]));
  const out = [
    ...b.flatMap((r, i) => (ai.has(r.id) ? [] : [`- [${i + 1}] ${describeRule(r)}`])),
    ...a.flatMap((r, i) => {
      const was = bi.get(r.id);
      return !was ? [`+ [${i + 1}] ${describeRule(r)}`] : describeRule(was) === describeRule(r) ? [] : [`~ [${i + 1}] ${describeRule(was)} → ${describeRule(r)}`];
    })
  ];
  const kept = (xs: FinRule[], other: Map<string, FinRule>) => xs.filter((r) => other.has(r.id)).map((r) => r.id).join('\n');
  if (kept(b, ai) !== kept(a, bi)) out.push('~ the order changed (the first match wins)');
  return out;
}
