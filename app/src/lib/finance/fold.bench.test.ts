// The money's fold at 20,000 entries (docs/finance.md "Budgets"): a phone's poll (one row more merged into the copy,
// the ledger folded again: lib/finance/fold.ts) and a desk edit (one slot replaced, the ledger read again from every
// slot: desk/deskStore.svelte.ts). Each row's JSON and contract check is kept per row, so a poll or an edit reads only
// the rows it brings. CI asserts the counts; the times are printed, and held to budgets only with FIN_BENCH=1 (a quiet
// machine: `FIN_BENCH=1 npx vitest run src/lib/finance/fold.bench.test.ts`). Made-up entries only.
import { describe, expect, it } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';
import type { FinEntry } from '#lib/contract/finance.ts';
import { finFold, mergeFinRows } from './fold.ts';
import { ledgerOf, type FinRow } from './ledger.ts';

const BUDGET = process.env.FIN_BENCH === '1';
const N = 20_000;
const entry = (i: number, amt = 1000 + (i % 900)): FinEntry => ({ id: `e${i}`, k: 'x', d: `2026-${String((i % 12) + 1).padStart(2, '0')}-01`, amt, payer: i % 2 ? 'A' : 'B', ps: 5000, desc: `shop ${i % 300}`, cat: 'Food' });
const ev = (e: FinEntry, n: number): EventRow => [`ev${n}`, '2026-11-01T00:00:00Z', 'A', 'fin_e', JSON.stringify(e)] as EventRow;
const time = (f: () => void, n: number): number => {
  const t = performance.now();
  for (let i = 0; i < n; i++) f();
  return (performance.now() - t) / n;
};

describe(`the fold at ${N.toLocaleString('en-US')} entries`, () => {
  it('a poll of one row: merged and folded again', () => {
    let rows = mergeFinRows([], Array.from({ length: N }, (_, i) => ev(entry(i), i)));
    expect(finFold(rows, []).ledger.entries).toHaveLength(N);
    let n = N;
    const poll = () => {
      rows = mergeFinRows(rows, [ev(entry(n % N, 7), n++)]);
      finFold(rows, []);
    };
    poll();
    const each = time(poll, 20);
    const { ledger } = finFold(rows, []);
    expect([ledger.entries.length, ledger.all.get(`e${(n - 1) % N}`)?.amt, ledger.bad]).toEqual([N, 7, 0]);
    console.log(`fold bench: a poll of one row at ${N} entries ${each.toFixed(2)} ms`);
    if (BUDGET) expect(each).toBeLessThan(6);
  });

  it('a desk edit of one slot: the ledger read again from every slot', () => {
    let slots = new Map<string, FinRow>(Array.from({ length: N }, (_, i) => [`fin_e|e${i}`, { type: 'fin_e', d: entry(i) as unknown as Record<string, unknown> }]));
    expect(ledgerOf(slots.values()).entries).toHaveLength(N);
    let n = 0;
    const edit = () => {
      slots = new Map(slots);
      slots.set(`fin_e|e${n % N}`, { type: 'fin_e', d: entry(n++ % N, 9) as unknown as Record<string, unknown> });
      ledgerOf(slots.values());
    };
    edit();
    const each = time(edit, 20);
    expect(ledgerOf(slots.values()).all.get(`e${(n - 1) % N}`)?.amt).toBe(9);
    console.log(`fold bench: a desk edit at ${N} entries ${each.toFixed(2)} ms`);
    if (BUDGET) expect(each).toBeLessThan(6);
  });
});
