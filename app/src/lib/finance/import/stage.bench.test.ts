// The stage's bench (docs/finance.md "Budgets"): 12,000 lines (years of a busy account) against 200 rules of 10 patterns,
// 6,000 entries and 3,000 stored lines: prepare once, then the edit path (edits, apply, the views' counts) per edit,
// the commit's ops; and the Bank tab's rows, filter and months over the same lines. CI asserts counts only (the work is
// what it should be); the times are printed, and checked against generous budgets only with FIN_BENCH=1 (a quiet
// machine: `FIN_BENCH=1 npx vitest run src/lib/finance/import/stage.bench.test.ts`). Made-up lines only.
import { describe, expect, it } from 'vitest';
import { bankKey } from '../../contract/bankKey.ts';
import type { FinBank } from '../../contract/finBank.ts';
import type { FinEntry } from '../../contract/finance.ts';
import { finRulesOf, RULE_PATTERNS_MAX, RULES_MAX, type FinRules } from '../../contract/finRules.ts';
import { keyStatement } from '../../contract/statement.ts';
import type { SourceLine } from '../../contract/sources/index.ts';
import { bankMonths, bankRows, filterRows } from '../../components/finance/desk/bankTab.ts';
import { apply, inLineView } from './apply.ts';
import { importRun } from './commit.ts';
import { prepare } from './prepare.ts';
import { fromOf } from './suggest.ts';
import type { LineEdit, StageCtx, StagedLine } from './types.ts';

const BUDGET = process.env.FIN_BENCH === '1';
const ms = (t: number) => performance.now() - t;

const N = 12_000;
const shop = (i: number) => `SHOP ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26) % 26)}${Math.floor(i / 676)}`;
const lines: SourceLine[] = [];
let b = 10_000_000;
for (let i = 0; i < N; i++) {
  const d = new Date(Date.UTC(2024, 0, 1) + Math.floor(i / 12) * 86_400_000).toISOString().slice(0, 10);
  const yen = i % 10 === 9 ? 100 + (i % 7) * 10 : -(300 + (i % 40) * 50);
  b += yen;
  const memo = i % 20 === 19 ? '決算利息' : shop(i % 2999);
  lines.push({ row: i + 2, d, yen, bal: b, memo: i % 3 ? `Visaデビット 12 ${100_000 + (i % 500)} ${memo}` : memo, bad: [] });
}
const keyed = keyStatement({ order: 'asc' }, 'A', 'sony', lines);
// 200 rules × 10 patterns: the first 199 name shops (most patterns never match), the last money in
const rules: FinRules = finRulesOf({
  id: 'A:rules',
  rules: [
    ...Array.from({ length: RULES_MAX - 1 }, (_, r) => ({ id: `r${r + 1}`, match: Array.from({ length: RULE_PATTERNS_MAX }, (_, p) => (p === 0 ? shop(r * 7) : `NOWHERE ${r}-${p}`)), set: r % 2 ? { v: 'p' } : { share: 8000 } })),
    { id: 'in', match: [], dir: 'in', set: { v: 'p' } }
  ]
})!;
const entry = (i: number): FinEntry => ({ id: `x${i}`, k: 'x', d: lines[i * 2].d!, amt: 300 + (i % 40) * 50, payer: 'A', ps: 5000, desc: 'x', cat: '食費' });
const all = Array.from({ length: 6000 }, (_, i) => entry(i));
const bank: FinBank[] = keyed.slice(0, 3000).map((l, i) => ({ id: l.key!, acct: 'sony', d: l.d!, yen: l.yen!, bal: l.bal, memo: l.memo, ...(i % 3 === 0 && l.yen! < 0 ? { x: `x${i}` } : { v: 'p' as const }) }));
const ctx: StageCtx = {
  me: 'A', acct: 'sony', names: { A: 'ウェイ', B: 'うめ' }, share: 8000, bank: new Map(bank.map((x) => [x.id, x])), all: new Map(all.map((x) => [x.id, x])),
  templates: [{ id: 'rent', desc: '家賃', cat: '家賃', payer: 'A', amt: null, ps: 8000, months: [], day: 15, from: '2024-01', to: null }],
  config: { split: { A: 5000, B: 5000 } }, src: { balance: true, wholeDays: true }, complete: true, rules
};

describe('the stage at 12,000 lines × 200 rules × 10 patterns', () => {
  it('prepares, applies per edit and plans the commit: the counts (times printed; budgets with FIN_BENCH=1)', () => {
    let t = performance.now();
    const p = prepare(keyed, ctx);
    const prepMs = ms(t);
    let edits = new Map<string, LineEdit>();
    const VIEWS = ['new', 'in', 'off', 'done', 'renamed', 'missing', 'bad'] as const;
    const times: number[] = [];
    let ls: StagedLine[] = [];
    for (let n = 0; n < 20; n++) {
      t = performance.now();
      const key = p.lines[3000 + n * 400].base.key;
      edits = new Map(edits).set(key, { ...edits.get(key), included: true, ps: 5000 });
      ls = apply(p, edits, all).lines;
      for (const v of VIEWS) ls.filter((l) => inLineView(l, v));
      times.push(ms(t));
    }
    t = performance.now();
    const run = importRun(ls, 'sony', 'A', 1, (() => { let k = 0; return () => `n${k++}`; })(), 'run-Z');
    const commitMs = ms(t);
    const from = ls.reduce((m, l) => m.set(fromOf(l), (m.get(fromOf(l)) ?? 0) + 1), new Map<string, number>());
    const editMax = Math.max(...times.slice(2));
    console.info(`stage bench: prepare ${prepMs.toFixed(0)} ms; edit max ${editMax.toFixed(1)} ms; commit plan ${commitMs.toFixed(0)} ms (${run.length} groups); from ${JSON.stringify(Object.fromEntries(from))}`);
    expect(ls).toHaveLength(N);
    expect(ls.filter((l) => l.state === 'decided')).toHaveLength(3000);
    expect(ls.filter((l) => l.state === 'new')).toHaveLength(N - 3000);
    // (every new line's default from a step: the rules name some shops, money in its default or a refund)
    expect([...from.keys()].sort()).toEqual(['default', 'link', 'past', 'rule']);
    expect(from.get('rule')).toBeGreaterThan(500);
    expect(run.reduce((n, g) => n + g.ops.length, 0)).toBeGreaterThan(N - 3000);
    if (BUDGET) {
      expect(prepMs).toBeLessThan(2000);
      expect(editMax).toBeLessThan(150);
    }
  });

  it('the Bank tab: rows, a search and the months over 12,000 lines (a poll again reads its memos once)', () => {
    const lines2: FinBank[] = keyed.map((l, i) => ({ id: l.key ?? bankKey('A', 'sony', l.d!, l.yen!, i), acct: 'sony', d: l.d!, yen: l.yen!, bal: l.bal, memo: l.memo, ...(i % 3 ? { v: 'p' as const } : {}) }));
    let t = performance.now();
    const rows = bankRows(lines2, ctx.all, 'A');
    const first = ms(t);
    t = performance.now();
    const again = bankRows(lines2, ctx.all, 'A');
    const second = ms(t);
    t = performance.now();
    const hits = filterRows(again, { status: 'all', from: '', to: '', q: 'shop a' });
    const months = bankMonths(again, all, 'A');
    const rest = ms(t);
    console.info(`bank tab bench: rows ${first.toFixed(0)} ms, again ${second.toFixed(0)} ms; filter + months ${rest.toFixed(0)} ms`);
    expect([rows.length, again.length, months.length]).toEqual([N, N, 33]);
    expect(hits.length).toBeGreaterThan(0);
    if (BUDGET) expect(first + second + rest).toBeLessThan(1500);
  });
});
