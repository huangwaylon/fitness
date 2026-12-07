// The owner's import-rules tool's pure parts (scripts/fin-rules.ts; docs/finance.md "Import rules"): a rules file read
// (the export's shape, or the record's), the change two lists make (the diff shown before a write), a change from the
// command line (`add` / `remove`), and the preview: a statement's lines against the member's stored lines and the rules
// (contract/finRules.ts ruleFor: the import's matching itself), counted. Everything about a rule is the contract's.
import { memoParts } from '../../../app/src/lib/contract/bankMemo.ts';
import type { FinBank } from '../../../app/src/lib/contract/finBank.ts';
import { describeRule, finRulesOf, ruleFor, ruleOf, rulesId, type FinRule, type FinRules, type RuleSet, type RulesChange } from '../../../app/src/lib/contract/finRules.ts';
import type { PersonId } from '../../../app/src/lib/contract/api.ts';
import { fold } from '../../../app/src/lib/contract/fold.ts';
import type { KeyedLine } from './sources.ts';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const canon = (r: FinRule): string => JSON.stringify(r);

/** A rules file (`export`'s: `{rules, credit?}`, its id optional and always the owner's) as the record would keep it,
 *  or why not. */
export function rulesFile(v: unknown, owner: PersonId): FinRules | { error: string } {
  if (!isRec(v)) return { error: 'not a JSON object' };
  const { id: _id, ...rest } = v;
  return finRulesOf({ id: rulesId(owner), rules: [], ...rest }) ?? { error: 'not rules the record takes (contract/finRules.ts finRulesOf: the shape, ≤ 200 rules, ≤ 10 patterns of ≤ 40 characters)' };
}

/** The lines a change from `before` to `after` makes: `- ` a rule gone, `+ ` one new (with its place), the order, the
 *  money-in default. [] when the same. */
export function rulesDiff(before: FinRules | null, after: FinRules): string[] {
  const b = before?.rules ?? [], a = after.rules;
  const bs = new Set(b.map(canon)), as = new Set(a.map(canon));
  const out = [
    ...b.flatMap((r, i) => (as.has(canon(r)) ? [] : [`- [${i + 1}] ${describeRule(r)}`])),
    ...a.flatMap((r, i) => (bs.has(canon(r)) ? [] : [`+ [${i + 1}] ${describeRule(r)}`]))
  ];
  const kept = (xs: FinRule[], other: Set<string>) => xs.map(canon).filter((c) => other.has(c));
  if (kept(b, as).join('\n') !== kept(a, bs).join('\n')) out.push('~ the order changed (the first match wins)');
  const word = (c: 'p' | 'n' | undefined) => (c === 'p' ? 'Personal' : c === 'n' ? 'Not spending' : 'none');
  if (before?.credit !== after.credit) out.push(`~ money in: ${word(before?.credit)} → ${word(after.credit)}`);
  return out;
}

/** `add` / `remove`'s change from its flags (`--match`, one of `--shared <bp>` · `--personal` · `--not-spending`,
 *  `--cat`, `--first`; remove's `<index|pattern>`, the index 1-based as `list` prints it), or why not. */
export function changeOf(cmd: 'add' | 'remove', o: { match?: string; shared?: string; personal?: boolean; notSpending?: boolean; cat?: string; first?: boolean; which?: string }, cur: FinRules | null): RulesChange | { error: string } {
  if (cmd === 'remove') {
    const rules = cur?.rules ?? [];
    const w = o.which?.trim() ?? '';
    const n = /^\d+$/.test(w) ? Number(w) - 1 : rules.findIndex((r) => r.match.some((p) => fold(p) === fold(w)));
    return n >= 0 && n < rules.length ? { at: n, rule: null } : { error: `no rule ${w ? `"${w}"` : 'named'} (list shows them, 1-based)` };
  }
  const sets = [o.shared !== undefined, !!o.personal, !!o.notSpending].filter(Boolean).length;
  if (sets !== 1) return { error: 'one of --shared <payer basis points, 8000 = 80 : 20>, --personal, --not-spending' };
  if (o.shared !== undefined && !/^\d{1,5}$/.test(o.shared)) return { error: '--shared is the payer’s share in basis points (8000 = 80 : 20)' };
  const set: RuleSet = o.shared !== undefined ? { share: Number(o.shared) } : { v: o.personal ? 'p' : 'n' };
  const rule = ruleOf(o.match ?? '', set, o.cat ?? '');
  return 'error' in rule ? rule : { rule, first: !!o.first };
}

/** A line's decision as stored: shared (linked), personal, not spending; none (pending or not stored). */
const decidedAs = (b: FinBank | undefined): 'share' | 'p' | 'n' | null => (b?.x ? 'share' : b?.v ?? null);
const setAs = (s: RuleSet): 'share' | 'p' | 'n' => ('share' in s ? 'share' : s.v);

export interface Preview {
  lines: number;
  /** Lines a decision stands for (the rules never touch them), and those new or pending (a rule's to default). */
  decided: number;
  pending: number;
  /** Per rule (its index; -1 money in's default): lines it matches, decided and pending, and decided lines it disagrees
   *  with (a past decision other than its action: worth a look, never changed). */
  rules: { i: number; text: string; decided: number; pending: number; differs: number }[];
  /** Pending lines whose default the proposed rules change against the record's (its rules, or none). */
  changed: number;
  /** Pending lines no rule matches, by merchant key (bankMemo.ts), most first: the next rules to spot. */
  unmatched: { merchant: string; shop: string; n: number; out: number; in: number }[];
}

/**
 * A statement's lines (the account's, keyed as the desk keys them) against the member's stored lines and rules: what
 * each rule matches, what a proposed change of rules would change, and the pending lines no rule names. Read only.
 * (The import's specific links, a settlement, a recurring month, a look-alike, a refund, come before a rule: the counts
 * are the rules' alone.)
 */
export function preview(lines: readonly KeyedLine[], bank: ReadonlyMap<string, FinBank>, rules: FinRules | null, live: FinRules | null = rules): Preview {
  const per = new Map<number, Preview['rules'][number]>();
  const at = (i: number) => per.get(i) ?? per.set(i, { i, text: i < 0 ? `money in → ${rules?.credit === 'p' ? 'Personal' : 'Not spending'}` : describeRule(rules!.rules[i]), decided: 0, pending: 0, differs: 0 }).get(i)!;
  const un = new Map<string, Preview['unmatched'][number]>();
  let decided = 0, pending = 0, changed = 0, n = 0;
  for (const l of lines) {
    if (l.bad.length || !l.d || !l.yen) continue;
    n++;
    const held = bank.get(l.key), was = decidedAs(held);
    const parts = memoParts(l.memo);
    const hit = ruleFor(rules, { shop: parts.shop, yen: l.yen });
    if (was) {
      decided++;
      if (hit) {
        const r = at(hit.i);
        r.decided++;
        if (setAs(hit.set) !== was) r.differs++;
      }
      continue;
    }
    pending++;
    if (hit) at(hit.i).pending++;
    const before = live === rules ? null : ruleFor(live, { shop: parts.shop, yen: l.yen });
    if (live !== rules && JSON.stringify(before && [before.set, before.cat]) !== JSON.stringify(hit && [hit.set, hit.cat])) changed++;
    if (!hit) {
      const k = parts.merchant || parts.shop;
      const u = un.get(k) ?? un.set(k, { merchant: k, shop: parts.shop, n: 0, out: 0, in: 0 }).get(k)!;
      u.n++;
      if (l.yen < 0) u.out++;
      else u.in++;
    }
  }
  if (live === rules) changed = [...per.values()].reduce((s, r) => s + r.pending, 0);
  return {
    lines: n, decided, pending, changed,
    rules: [...per.values()].sort((a, b) => (a.i < 0 ? 1 : b.i < 0 ? -1 : a.i - b.i)),
    unmatched: [...un.values()].sort((a, b) => b.n - a.n || (a.merchant < b.merchant ? -1 : 1))
  };
}
