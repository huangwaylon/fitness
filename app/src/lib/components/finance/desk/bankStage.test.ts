// The desk's bank import, staging (bankStage.ts): states against the stored lines, the suggestions, the commit's
// groups (a line never split; nothing for a line unchanged), a re-drop writing nothing, a correction mid-file, the
// chain's break, missing lines gone, a run undone. Made-up lines only.
import { describe, expect, it } from 'vitest';
import { bankKey } from '#lib/contract/bankKey.ts';
import type { SourceLine } from '#lib/contract/sources/source.ts';
import { finBankOf, type FinBank } from '#lib/contract/finBank.ts';
import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { importRun, inLineView, lineOps, lineSums, runInverse, stageLines, type LineEdit, type StageCtx, type StagedLine } from './bankStage.ts';
import { BATCH_MAX, type Batch } from './batches.ts';

const names = { A: 'ウェイ', B: 'うめ' };
let bal = 100_000;
/** A statement line (made up): money in > 0, out < 0; the balance follows; a Visa debit's memo as the bank prints it. */
const visa = (memo: string, apv: string | null) => (apv ? `Visaデビット 12 ${apv} ${memo}` : memo);
const L = (row: number, d: string, yen: number, memo: string, apv: string | null = null): SourceLine => ((bal += yen), { row, d, yen, bal, memo: visa(memo, apv), bad: [] });
function file(): SourceLine[] {
  bal = 100_000;
  return [
    L(2, '2026-11-01', -1200, 'OK STORE', '111111'),
    L(3, '2026-11-02', -97_161, '口座振替 家賃'),
    L(4, '2026-11-03', 20_000, '振込 ウメ'),
    L(5, '2026-11-04', -800, 'カフェ'),
    L(6, '2026-11-05', -3000, 'MIDORI MART'),
    L(7, '2026-11-06', 1200, 'OK STORE', '111111'),
    L(8, '2026-11-07', -500, 'BOOKS')
  ];
}
const e = (id: string, o: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-05', amt: 3000, payer: 'A', ps: 5000, desc: 'みどり', cat: '食費', ...o });
const tpl: FinTemplate = { id: 'rent', desc: '家賃', cat: '家賃', payer: 'A', amt: 97_161, ps: 8000, months: [], day: 2, from: '2026-01', to: null };
const ctxOf = (all: FinEntry[] = [], bank: FinBank[] = [], templates: FinTemplate[] = [tpl]): StageCtx => ({
  me: 'A', acct: 'sony', names, share: 8000, bank: new Map(bank.map((b) => [b.id, b])), all: new Map(all.map((x) => [x.id, x])), templates, config: { split: { A: 5000, B: 5000 } }
});
let k = 0;
const ids = () => `n${k++}`;
/** The record after a run: its entries and lines over `ctx`'s. */
function apply(ctx: StageCtx, runs: Batch[]): StageCtx {
  const all = new Map(ctx.all), bank = new Map(ctx.bank);
  for (const b of runs) for (const op of b.ops) {
    if (op.type === 'fin_e') all.set(String(op.after.id), op.after as unknown as FinEntry);
    else bank.set(String(op.after.id), finBankOf(op.after)!);
  }
  return { ...ctx, all, bank };
}
const by = (ls: StagedLine[], n: number) => ls.find((l) => l.n === n)!;

describe('the first statement', () => {
  it('keys every line, all new; suggestions: a look-alike, a recurring month to record, B\'s transfer, a refund of a shared debit', () => {
    const ctx = ctxOf([e('mm')]);
    const ls = stageLines(file(), ctx, new Map());
    expect(ls.map((l) => l.state)).toEqual(Array(7).fill('new'));
    expect(by(ls, 2).key).toBe(bankKey('A', 'sony', '2026-11-01', -1200, 0));
    expect([by(ls, 6).act, by(ls, 6).inc, by(ls, 6).why]).toEqual([{ k: 'link', id: 'mm' }, true, 'Looks like 2026-11-05 みどり']);
    expect([by(ls, 3).act, by(ls, 3).e]).toEqual([{ k: 'recur', tpl: 'rent', month: '2026-11' }, { desc: '家賃', cat: '家賃', ps: 8000 }]);
    expect([by(ls, 4).act, by(ls, 4).why]).toEqual([{ k: 'settle' }, 'Record settlement from うめ']);
    // nothing suggested: off (personal), the memo as the entry's
    expect([by(ls, 5).inc, by(ls, 5).off, by(ls, 5).act]).toEqual([false, 'p', { k: 'new' }]);
    // the refund: the debit included, so the credit mirrors its split as a negative entry
    const inc = stageLines(file(), ctx, new Map<string, LineEdit>([[by(ls, 2).key, { inc: true, ps: 5000, cat: '日用品' }]]));
    expect([by(inc, 7).inc, by(inc, 7).why, by(inc, 7).e.ps, by(inc, 7).e.cat]).toEqual([true, 'Refund of 2026-11-01', 5000, '日用品']);
  });

  it('the commit: per line its entry then its line, one group; links, a recorded month, B\'s settlement, personal and not spending', () => {
    const ctx = ctxOf([e('mm')]);
    const ls = stageLines(file(), ctx, new Map());
    const run = importRun(ls, 'sony', 'A', 1e12, ids, 'run-T');
    expect(run.map((b) => [b.id, b.ops.length])).toEqual([['run-T-0', 9]]);
    const ops = run[0].ops.map((o) => [o.type, o.after.x ?? o.after.v ?? o.after.id]);
    expect(ops).toEqual([
      ['fin_b', 'p'], ['fin_e', 'rent#2026-11'], ['fin_b', 'rent#2026-11'], ['fin_e', 'n0'], ['fin_b', 'n0'], ['fin_b', 'p'], ['fin_b', 'mm'], ['fin_b', 'p'], ['fin_b', 'p']
    ]);
    expect(run[0].ops[3].after).toMatchObject({ k: 's', payer: 'B', amt: 20_000, ps: 0 });
    expect(lineSums(ls, [...ctx.all.values()], 'sony', 'A')).toMatchObject({ inc: { n: 3, yen: 120_161 }, personal: { n: 4, yen: 3700 }, notSpend: { n: 0, yen: 0 }, updated: 0, gone: 0 });
    // (the refund of a personal debit: personal too)
    expect(by(ls, 7).why).toBe('Refund of 2026-11-01 (personal)');
  });

  it('a group never splits a line: at most BATCH_MAX ops, a line\'s entry and line together', () => {
    bal = 0;
    const many = Array.from({ length: BATCH_MAX }, (_, i) => L(i + 2, '2026-11-01', -(i + 1), `shop ${i}`));
    const edits = new Map<string, LineEdit>(stageLines(many, ctxOf(), new Map()).map((l) => [l.key, { inc: true }]));
    const run = importRun(stageLines(many, ctxOf(), edits), 'sony', 'A', 1, ids, 'run-U');
    expect(run.map((b) => b.ops.length)).toEqual([BATCH_MAX, BATCH_MAX]);
    expect(run.every((b) => b.ops.at(-1)!.type === 'fin_b' && b.ops[0].type === 'fin_e')).toBe(true);
  });
});

describe('the suggestions\' links', () => {
  it('a payment to B: the settlement A recorded (±3 days); a recurring month recorded on a phone (±5 days); each taken once', () => {
    bal = 10_000;
    const f = [L(2, '2026-11-10', -5000, '振込 ウメ'), L(3, '2026-11-12', -90_000, '口座振替'), L(4, '2026-11-13', -90_000, '口座振替')];
    const ctx = ctxOf([e('sa', { k: 's', ps: 0, amt: 5000, d: '2026-11-08', cat: '' }), e('rent#2026-11', { amt: 90_000, d: '2026-11-08' })], [], []);
    const ls = stageLines(f, ctx, new Map());
    expect(ls.map((l) => [l.act, l.inc])).toEqual([[{ k: 'link', id: 'sa' }, true], [{ k: 'link', id: 'rent#2026-11' }, true], [{ k: 'new' }, false]]);
    // (the second: the instance taken; a new entry instead of the link, by hand)
    const ed = stageLines(f, ctx, new Map<string, LineEdit>([[ls[1].key, { act: { k: 'new' } }]]));
    expect([ed[1].act, ed[2].act]).toEqual([{ k: 'new' }, { k: 'link', id: 'rent#2026-11' }]);
  });
});

describe('the next statement', () => {
  const first = () => {
    const ctx = ctxOf([e('mm')]);
    return apply(ctx, importRun(stageLines(file(), ctx, new Map()), 'sony', 'A', 1e12, ids, 'run-T'));
  };

  it('the same file again: every line decided, nothing to send, 0 new', () => {
    const ctx = first();
    const ls = stageLines(file(), ctx, new Map());
    expect(ls.every((l) => l.state === 'decided')).toBe(true);
    expect(ls.filter((l) => inLineView(l, 'new'))).toEqual([]);
    expect(importRun(ls, 'sony', 'A', 2e12, ids, 'run-V')).toEqual([]);
  });

  it('a memo the bank rewrote: the line\'s memo alone updated, its decision kept', () => {
    const ctx = first();
    const f = file();
    f[4] = { ...f[4], memo: 'ミドリマート' };
    const ops = importRun(stageLines(f, ctx, new Map()), 'sony', 'A', 2e12, ids, 'run-V').flatMap((b) => b.ops);
    expect(ops.map((o) => [o.type, o.after.memo, o.after.x])).toEqual([['fin_b', 'ミドリマート', 'mm']]);
  });

  it('a correction mid-file (a line taken back, the balances after it moved): that line gone, the others\' balances updated, 0 new', () => {
    const ctx = first();
    const f = file().filter((l) => l.row !== 5).map((l) => (l.row > 5 ? { ...l, bal: l.bal! + 800 } : l));
    const ls = stageLines(f, ctx, new Map());
    expect(ls.filter((l) => inLineView(l, 'new'))).toEqual([]);
    expect(ls.filter((l) => l.state === 'missing').map((l) => [l.d, l.yen])).toEqual([['2026-11-04', -800]]);
    const ops = importRun(ls, 'sony', 'A', 2e12, ids, 'run-V').flatMap((b) => b.ops);
    expect(ops.map((o) => [o.after.d, o.after.gone ?? o.after.bal])).toEqual([...f.filter((l) => l.row > 5).map((l) => [l.d, l.bal]), ['2026-11-04', 2e12]]);
  });

  it('an overlapping export: its old days decided, its new lines to review; a break in the chain refuses the lines from it', () => {
    const ctx = first();
    bal = file().at(-1)!.bal!;
    const next = [...file().slice(5), L(9, '2026-11-08', -700, 'カフェ'), L(10, '2026-11-09', -900, 'BOOKS')];
    const ls = stageLines(next, ctx, new Map());
    expect(ls.map((l) => l.state)).toEqual(['decided', 'decided', 'new', 'new']);
    // a past decision of the same shop: the new line follows it (personal)
    expect([by(ls, 9).off, by(ls, 9).why]).toEqual(['p', 'Like 2026-11-04']);
    const gap = [...file().slice(5), { ...next[3], bal: next[3].bal! - 1 }];
    expect(stageLines(gap, ctx, new Map()).map((l) => l.state)).toEqual(['decided', 'decided', 'bad']);
  });

  it('a line whose entry was deleted differs (to review again); included, it writes its line anew', () => {
    const ctx = first();
    const all = new Map(ctx.all);
    all.set('mm', { ...all.get('mm')!, del: 5 });
    const ls = stageLines(file(), { ...ctx, all }, new Map());
    expect([by(ls, 6).state, by(ls, 6).why, by(ls, 6).inc]).toEqual(['differs', 'Its entry was deleted', false]);
    expect(lineOps(by(ls, 6), 'sony', 'A', 1, ids).map((o) => [o.type, o.after.v])).toEqual([['fin_b', 'p']]);
  });

  it('an undo of the run: its entries deleted, its lines back to their facts (pending); a slot changed since skipped', () => {
    const ctx0 = ctxOf([e('mm')]);
    const run = importRun(stageLines(file(), ctx0, new Map()), 'sony', 'A', 1e12, ids, 'run-T');
    const ctx = apply(ctx0, run);
    let seq = 0;
    const rows = run.flatMap((b) => b.ops.map((o) => ({ type: o.type, id: String(o.after.id), before: o.before ? JSON.stringify(o.before) : null, after: JSON.stringify(o.after), seq: seq++ })));
    const cur = (type: string, id: string) => (type === 'fin_e' ? (ctx.all.get(id) as unknown as Record<string, unknown>) : (ctx.bank.get(id) as unknown as Record<string, unknown>)) ?? null;
    const changed = (type: string, id: string) => (id === 'rent#2026-11' ? { ...cur(type, id)!, amt: 1 } : cur(type, id));
    const inv = runInverse(rows, changed, 3e12);
    expect(inv.skipped).toBe(1);
    expect(inv.ops.filter((o) => o.type === 'fin_e').map((o) => o.after.del)).toEqual([3e12]);
    expect(inv.ops.filter((o) => o.type === 'fin_b').every((o) => o.after.x === undefined && o.after.v === undefined && finBankOf(o.after) !== null)).toBe(true);
  });
});

describe('a large statement (12,000 lines: years of a busy account)', () => {
  it('stages in well under a second: merchants and approval numbers indexed, each memo keyed once', () => {
    const shops = Array.from({ length: 300 }, (_, i) => `SHOP ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const lines: SourceLine[] = [];
    let b = 10_000_000;
    for (let i = 0; i < 12_000; i++) {
      const d = new Date(Date.UTC(2024, 0, 1) + Math.floor(i / 12) * 86_400_000).toISOString().slice(0, 10);
      const yen = i % 10 === 9 ? 100 + (i % 7) * 10 : -(300 + (i % 40) * 50);
      b += yen;
      lines.push({ row: i + 2, d, yen, bal: b, memo: visa(i % 20 === 19 ? '利息' : shops[i % 299], i % 3 ? String(100_000 + (i % 500)) : null), bad: [] });
    }
    // 6,000 entries of repeating amounts; 3,000 stored lines decided (a third linked)
    const all = Array.from({ length: 6000 }, (_, i) => e(`x${i}`, { d: lines[i * 2].d!, amt: 300 + (i % 40) * 50 }));
    const bank = lines.slice(0, 3000).map((l, i) => ({ id: bankKey('A', 'sony', l.d!, l.yen!, 0), acct: 'sony' as const, d: l.d!, yen: l.yen!, bal: l.bal, memo: l.memo, ...(i % 3 === 0 && l.yen! < 0 ? { x: `x${i}` } : { v: 'p' as const }) }));
    const ctx = ctxOf(all, bank, []);
    stageLines(lines.slice(0, 500), ctx, new Map());
    const t0 = performance.now();
    const ls = stageLines(lines, ctx, new Map());
    const ms = performance.now() - t0;
    expect(ls).toHaveLength(12_000);
    expect(ls.some((l) => l.why.startsWith('Refund of'))).toBe(true);
    expect(ms).toBeLessThan(500);
  });
});
