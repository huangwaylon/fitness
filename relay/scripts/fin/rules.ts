// The owner's import-rules tool's pure parts (scripts/fin-rules.ts; docs/finance.md "Import rules"): a rules file read
// (the export's shape, or the record's; the old shape read too, written as this one), a change from the command line
// (`add` / `remove`), and the preview: a statement staged as the desk stages it (lib/finance/import/: THE precedence,
// suggest.ts), counted by where each line's default comes from. Everything about a rule is the contract's
// (contract/finRules.ts: the shape, matching, the diff).
import { memoParts } from '../../../app/src/lib/contract/bankMemo.ts';
import type { AcctId } from '../../../app/src/lib/contract/bankKey.ts';
import { isAcct } from '../../../app/src/lib/contract/bankKey.ts';
import { describeRule, finRulesRead, ruleFor, ruleOf, rulesId, type FinRules, type RuleSet, type RulesChange } from '../../../app/src/lib/contract/finRules.ts';
import type { PersonId } from '../../../app/src/lib/contract/api.ts';
import { fold } from '../../../app/src/lib/contract/fold.ts';
import { isRec } from '../../../app/src/lib/contract/guards.ts';
import type { Statement } from '../../../app/src/lib/contract/statement.ts';
import { apply } from '../../../app/src/lib/finance/import/apply.ts';
import { prepare } from '../../../app/src/lib/finance/import/prepare.ts';
import { fromOf, stepOf } from '../../../app/src/lib/finance/import/suggest.ts';
import type { From, StageCtx, StagedLine, StepName } from '../../../app/src/lib/finance/import/types.ts';

/** A rules file (`export`'s: `{rules}`, its id optional and always the owner's; the shape before ids too, read as
 *  contract/finRules.ts finRulesRead reads it) as the record would keep it, or why not. */
export function rulesFile(v: unknown, owner: PersonId): FinRules | { error: string } {
  if (!isRec(v)) return { error: 'not a JSON object' };
  const { id: _id, ...rest } = v;
  return finRulesRead({ id: rulesId(owner), rules: [], ...rest }) ?? { error: 'not rules the record takes (contract/finRules.ts finRulesOf: the shape, ids, ≤ 200 rules, ≤ 10 patterns of ≤ 40 characters, none only with --in / --out)' };
}

/** `add` / `remove`'s flags. */
export interface ChangeFlags { match?: string; shared?: string; personal?: boolean; notSpending?: boolean; cat?: string; first?: boolean; in?: boolean; out?: boolean; acct?: string; which?: string }

/** `add` / `remove`'s change from its flags (`--match` (none: every line of the direction), one of `--shared <bp>` ·
 *  `--personal` · `--not-spending`, `--in` / `--out`, `--acct`, `--cat`, `--first`; remove's `<n | id | pattern>`, n
 *  1-based as `list` prints it), or why not. */
export function changeOf(cmd: 'add' | 'remove', o: ChangeFlags, cur: FinRules | null): RulesChange | { error: string } {
  if (cmd === 'remove') {
    const rules = cur?.rules ?? [];
    const w = o.which?.trim() ?? '';
    const n = /^\d+$/.test(w) ? Number(w) - 1 : rules.findIndex((r) => r.id === w || r.match.some((p) => fold(p) === fold(w)));
    return w && n >= 0 && n < rules.length ? { at: n, rule: null } : { error: `no rule ${w ? `"${w}"` : 'named'} (list shows them: a number, an id or a pattern)` };
  }
  const sets = [o.shared !== undefined, !!o.personal, !!o.notSpending].filter(Boolean).length;
  if (sets !== 1) return { error: 'one of --shared <payer basis points, 8000 = 80 : 20>, --personal, --not-spending' };
  if (o.shared !== undefined && !/^\d{1,5}$/.test(o.shared)) return { error: '--shared is the payer’s share in basis points (8000 = 80 : 20)' };
  if (o.in && o.out) return { error: 'one of --in, --out (neither: either way)' };
  if (o.acct !== undefined && !isAcct(o.acct)) return { error: `--acct: an account of contract/bankKey.ts ACCOUNTS` };
  const set: RuleSet = o.shared !== undefined ? { share: Number(o.shared) } : { v: o.personal ? 'p' : 'n' };
  const rule = ruleOf(o.match ?? '', set, o.cat ?? '', { ...(o.in && { dir: 'in' as const }), ...(o.out && { dir: 'out' as const }), ...(o.acct && { acct: o.acct as AcctId }) });
  return 'error' in rule ? rule : { rule, first: !!o.first };
}

/** The record's money the preview stages against (the owner's snapshot kinds `fin` and `bank`). */
export type PreviewCtx = Pick<StageCtx, 'bank' | 'all' | 'templates' | 'config' | 'names'>;

export interface Preview {
  lines: number;
  /** Lines a decision stands for (the rules never touch them), and those new or pending (each a default from a step). */
  decided: number;
  pending: number;
  /** The new and pending lines by where their default comes from (link, rule, past, default), and by step. */
  from: Record<From, number>;
  steps: Partial<Record<StepName, number>>;
  /** Per rule (by id, the list's order): the pending lines it decides, the decided lines it matches and those of them
   *  decided otherwise (worth a look, never changed). */
  rules: { id: string; text: string; decided: number; pending: number; differs: number }[];
  /** Pending lines whose default the proposed rules change against the record's (its rules, or none). */
  changed: number;
  /** Pending lines no step but the merchant's past (or nothing) decides, by merchant key, most first: the next rules. */
  unmatched: { merchant: string; shop: string; n: number; out: number; in: number }[];
}

const stageOf = (st: Statement, c: PreviewCtx, rules: FinRules | null): StagedLine[] =>
  apply(prepare(st.lines, { ...c, me: st.owner, acct: st.acct, share: 8000, src: st.src, complete: false, rules }), new Map()).lines;
/** What a pending line becomes untouched: shared at a split (or linked), personal, not spending; its category. */
const outcome = (l: StagedLine): string => JSON.stringify(l.included ? [l.act.k, l.act.k === 'link' ? l.act.id : l.entry.ps, l.entry.cat] : [l.offAs, l.entry.cat]);

/**
 * A statement against the member's stored lines, their money and rules, staged as the desk stages it: what each rule
 * decides, where every pending line's default comes from, what a proposed change of rules would change, and the
 * pending lines no rule names. Read only.
 */
export function preview(st: Statement, c: PreviewCtx, rules: FinRules | null, live: FinRules | null = rules): Preview {
  const ls = stageOf(st, c, rules);
  const before = live === rules ? ls : stageOf(st, c, live);
  const per = new Map((rules?.rules ?? []).map((r) => [r.id, { id: r.id, text: describeRule(r), decided: 0, pending: 0, differs: 0 }]));
  const from: Record<From, number> = { link: 0, rule: 0, past: 0, default: 0 };
  const steps: Preview['steps'] = {};
  const un = new Map<string, Preview['unmatched'][number]>();
  let decided = 0, pending = 0, changed = 0, n = 0;
  ls.forEach((l, i) => {
    if (l.state === 'bad' || l.state === 'missing') return;
    n++;
    if (l.state === 'decided') {
      decided++;
      const h = l.held!, hit = ruleFor(rules, { shop: memoParts(l.memo).shop, yen: l.yen, acct: st.acct });
      const r = hit && per.get(hit.id);
      if (r) {
        r.decided++;
        const was = h.x ? 'share' : h.v, does = 'share' in hit!.set ? 'share' : hit!.set.v;
        if (was !== does) r.differs++;
      }
      return;
    }
    pending++;
    const f = fromOf(l), s = stepOf(l);
    from[f]++;
    if (s) steps[s] = (steps[s] ?? 0) + 1;
    if (l.rule) per.get(l.rule.id)!.pending++;
    if (outcome(l) !== outcome(before[i])) changed++;
    if (f === 'default' || f === 'past') {
      const parts = memoParts(l.memo), k = parts.merchant || parts.shop;
      const u = un.get(k) ?? un.set(k, { merchant: k, shop: parts.shop, n: 0, out: 0, in: 0 }).get(k)!;
      u.n++;
      if (l.yen < 0) u.out++;
      else u.in++;
    }
  });
  if (live === rules) changed = from.rule;
  return {
    lines: n, decided, pending, from, steps, changed,
    rules: [...per.values()].filter((r) => r.decided || r.pending),
    unmatched: [...un.values()].sort((a, b) => b.n - a.n || (a.merchant < b.merchant ? -1 : 1))
  };
}
