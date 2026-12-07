// The desk's bank import, staging (bankStage.ts): states against the stored lines, the chain (onto the line before
// with no day cap, into the line after), missing lines (whole days; never for an account whose statements leave lines
// out, nor across a break), differs (a balance moved in a group of the same day and yen; an old entry relinked or
// deleted, never both counted), the suggestions (a settlement either way, recurring months by recurring.ts, partial
// refunds; each readied, never ticked), the bank's renames of a shop, the commit's groups, a re-drop writing nothing, a run undone, and the edit path at 12,000 lines. Made-up
// lines only.
import { describe, expect, it } from 'vitest';
import { bankKey } from '#lib/contract/bankKey.ts';
import { sonyFutsu, type SourceLine } from '#lib/contract/sources/index.ts';
import { finBankOf, type FinBank } from '#lib/contract/finBank.ts';
import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import type { FinRules } from '#lib/contract/finRules.ts';
import { apply, importRun, inLineView, lineOps, prepare, prepared, type LineEdit, type StageCtx, type StagedLine } from './bankStage.ts';
import { BATCH_MAX, inverseOps, logOps, type Batch } from './batches.ts';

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
/** The real format's traits (oldest first, balances, whole days). */
const SONY = { order: sonyFutsu.order, balance: sonyFutsu.balance, wholeDays: sonyFutsu.wholeDays };
const ctxOf = (all: FinEntry[] = [], bank: FinBank[] = [], templates: FinTemplate[] = [tpl], o: Partial<StageCtx> = {}): StageCtx => ({
  me: 'A', acct: 'sony', names, share: 8000, bank: new Map(bank.map((b) => [b.id, b])), all: new Map(all.map((x) => [x.id, x])), templates, config: { split: { A: 5000, B: 5000 } },
  src: SONY, complete: true, rules: null, ...o
});
/** The staging under edits (prepare, then apply). */
const stage = (lines: SourceLine[], ctx: StageCtx, edits: ReadonlyMap<string, LineEdit> = new Map()) => apply(prepare(lines, ctx), edits, [...ctx.all.values()]);
const staged = (lines: SourceLine[], ctx: StageCtx, edits?: ReadonlyMap<string, LineEdit>) => stage(lines, ctx, edits).lines;
/** A stored line of a file's (its key n 0), decided personal unless given. */
const kept = (l: SourceLine, o: Partial<FinBank> = {}): FinBank => ({ id: bankKey('A', 'sony', l.d!, l.yen!, 0), acct: 'sony', d: l.d!, yen: l.yen!, bal: l.bal, memo: l.memo, v: 'p', ...o });
let k = 0;
const ids = () => `n${k++}`;
/** The record after a run: its entries and lines over `ctx`'s. */
function applied(ctx: StageCtx, runs: Batch[]): StageCtx {
  const all = new Map(ctx.all), bank = new Map(ctx.bank);
  for (const b of runs) for (const op of b.ops) {
    if (op.type === 'fin_e') all.set(String(op.after.id), op.after as unknown as FinEntry);
    else bank.set(String(op.after.id), finBankOf(op.after)!);
  }
  return { ...ctx, all, bank };
}
const by = (ls: StagedLine[], n: number) => ls.find((l) => l.n === n)!;
/** Every suggestion accepted (its line included: a person's tick, the act it readied kept). */
const accept = (lines: SourceLine[], ctx: StageCtx, more: [string, LineEdit][] = []) =>
  new Map<string, LineEdit>([...staged(lines, ctx).filter((l) => l.offer).map((l): [string, LineEdit] => [l.key, { inc: true }]), ...more]);
const accepted = (lines: SourceLine[], ctx: StageCtx) => staged(lines, ctx, accept(lines, ctx));
const ops = (ls: StagedLine[]) => importRun(ls, 'sony', 'A', 2e12, ids, 'run-V').flatMap((b) => b.ops);

describe('the first statement', () => {
  it('keys every line, all new; suggestions: a look-alike, a recurring month to record, B\'s transfer, a refund of a shared debit; none ticked', () => {
    const ctx = ctxOf([e('mm')]);
    const ls = staged(file(), ctx);
    expect(ls.map((l) => l.state)).toEqual(Array(7).fill('new'));
    expect(ls.filter((l) => l.inc)).toEqual([]);
    expect(ls.map((l) => l.offer)).toEqual([false, true, true, false, true, false, false]);
    expect(by(ls, 2).key).toBe(bankKey('A', 'sony', '2026-11-01', -1200, 0));
    expect([by(ls, 2).memo, by(ls, 2).label, by(ls, 2).apv, by(ls, 2).e.desc]).toEqual(['Visaデビット 12 111111 OK STORE', 'OK STORE', '111111', 'OK STORE']);
    expect([by(ls, 6).act, by(ls, 6).inc, by(ls, 6).why]).toEqual([{ k: 'link', id: 'mm' }, false, 'Looks like 2026-11-05 みどり']);
    expect([by(ls, 3).act, by(ls, 3).e]).toEqual([{ k: 'recur', tpl: 'rent', month: '2026-11' }, { desc: '口座振替 家賃', cat: '家賃', ps: 8000 }]);
    expect([by(ls, 4).act, by(ls, 4).why]).toEqual([{ k: 'settle' }, 'Record settlement from うめ']);
    expect([by(ls, 5).inc, by(ls, 5).off, by(ls, 5).act]).toEqual([false, 'p', { k: 'new' }]);
    const inc = staged(file(), ctx, new Map<string, LineEdit>([[by(ls, 2).key, { inc: true, ps: 5000, cat: '日用品' }]]));
    expect([by(inc, 7).inc, by(inc, 7).offer, by(inc, 7).why, by(inc, 7).e.ps, by(inc, 7).e.cat]).toEqual([false, true, 'Refund of 2026-11-01', 5000, '日用品']);
    // (nothing ticked, nothing shared: every line personal, B's transfer not spending)
    expect(stage(file(), ctx).sums).toMatchObject({ inc: { n: 0, yen: 0 }, personal: { n: 6 }, notSpend: { n: 1 }, writes: 7 });
  });

  it('the commit (the suggestions accepted): per line its entry then its line, one group; links, a recorded month, B\'s settlement, personal; the sums', () => {
    const ctx = ctxOf([e('mm')]);
    const { lines: ls, sums } = stage(file(), ctx, accept(file(), ctx));
    const run = importRun(ls, 'sony', 'A', 1e12, ids, 'run-T');
    expect(run.map((b) => [b.id, b.ops.length])).toEqual([['run-T-0', 9]]);
    expect(run[0].ops.map((o) => [o.type, o.after.x ?? o.after.v ?? o.after.id])).toEqual([
      ['fin_b', 'p'], ['fin_e', 'rent#2026-11'], ['fin_b', 'rent#2026-11'], ['fin_e', expect.any(String)], ['fin_b', expect.any(String)], ['fin_b', 'p'], ['fin_b', 'mm'], ['fin_b', 'p'], ['fin_b', 'p']
    ]);
    expect(run[0].ops[3].after).toMatchObject({ k: 's', payer: 'B', amt: 20_000, ps: 0 });
    expect(sums).toMatchObject({ inc: { n: 3, yen: 120_161 }, personal: { n: 4, yen: 3700 }, notSpend: { n: 0, yen: 0 }, updated: 0, gone: 0, writes: 7, unresolved: 0 });
    expect(by(ls, 7).why).toBe('Refund of 2026-11-01 (personal)');
  });

  it('a group never splits a line: at most BATCH_MAX ops, a line\'s entry and line together', () => {
    bal = 0;
    const many = Array.from({ length: BATCH_MAX }, (_, i) => L(i + 2, '2026-11-01', -(i + 1), `shop ${i}`));
    const edits = new Map<string, LineEdit>(staged(many, ctxOf()).map((l) => [l.key, { inc: true }]));
    const run = importRun(staged(many, ctxOf(), edits), 'sony', 'A', 1, ids, 'run-U');
    expect(run.map((b) => b.ops.length)).toEqual([BATCH_MAX, BATCH_MAX]);
    expect(run.every((b) => b.ops.at(-1)!.type === 'fin_b' && b.ops[0].type === 'fin_e')).toBe(true);
  });

  it('a newest-first format read oldest first: the same keys and states', () => {
    const asc = staged(file(), ctxOf());
    const desc = staged([...file()].reverse(), ctxOf([], [], [tpl], { src: { ...SONY, order: 'desc' } }));
    expect(desc.map((l) => [l.key, l.state])).toEqual(asc.map((l) => [l.key, l.state]));
  });
});

describe('the suggestions', () => {
  it('a payment to B: the settlement A recorded (±3 days); a recurring month recorded on a phone (±5 days); each taken once', () => {
    bal = 10_000;
    const f = [L(2, '2026-11-10', -5000, '振込 ウメ'), L(3, '2026-11-12', -90_000, '口座振替'), L(4, '2026-11-13', -90_000, '口座振替')];
    const ctx = ctxOf([e('sa', { k: 's', ps: 0, amt: 5000, d: '2026-11-08', cat: '' }), e('rent#2026-11', { amt: 90_000, d: '2026-11-08' })], [], []);
    const ls = staged(f, ctx);
    expect(ls.map((l) => [l.act, l.inc, l.offer])).toEqual([[{ k: 'link', id: 'sa' }, false, true], [{ k: 'link', id: 'rent#2026-11' }, false, true], [{ k: 'new' }, false, false]]);
    const ed = staged(f, ctx, new Map<string, LineEdit>([[ls[1].key, { act: { k: 'new' } }]]));
    expect([ed[1].act, ed[2].act]).toEqual([{ k: 'new' }, { k: 'link', id: 'rent#2026-11' }]);
  });

  it('a debit to B with no entry: Record settlement to うめ (one group: A\'s settlement and the link), the mirror of money from her', () => {
    bal = 50_000;
    const f = [L(2, '2026-11-10', -8000, '振込 ウメ')];
    expect(staged(f, ctxOf([], [], []))[0]).toMatchObject({ act: { k: 'settle' }, inc: false, offer: true, why: 'Record settlement to うめ' });
    const ls = accepted(f, ctxOf([], [], []));
    const run = importRun(ls, 'sony', 'A', 1, ids, 'run-S');
    expect(run).toHaveLength(1);
    expect(run[0].ops.map((o) => o.type)).toEqual(['fin_e', 'fin_b']);
    expect(run[0].ops[0].after).toMatchObject({ k: 's', payer: 'A', amt: 8000, ps: 0 });
    expect(run[0].ops[1].after.x).toBe(run[0].ops[0].after.id);
    // (the balance moves by her owing less: A paid her 8,000)
    expect(stage(f, ctxOf([], [], []), accept(f, ctxOf([], [], []))).sums.netAfter).toBe(8000);
  });

  it('recurring months by recurring.ts: a variable cost fits any amount; the real due day (the 31st in November is the 30th), the month before found', () => {
    bal = 50_000;
    const phone: FinTemplate = { id: 'phone', desc: '携帯', cat: '通信', payer: 'A', amt: null, ps: null, months: [], day: 31, from: '2026-01', to: null };
    const f = [L(2, '2026-12-02', -4321, 'ケータイ')];
    const ls = accepted(f, ctxOf([], [], [phone]));
    expect([ls[0].act, ls[0].why, ls[0].e]).toEqual([{ k: 'recur', tpl: 'phone', month: '2026-11' }, 'Record 携帯 for 2026-11', { desc: 'ケータイ', cat: '通信', ps: 5000 }]);
    expect(ops(ls)[0].after).toMatchObject({ id: 'phone#2026-11', amt: 4321, d: '2026-12-02' });
    // (B's cost never A's line; a month recorded already never again)
    expect(staged(f, ctxOf([], [], [{ ...phone, payer: 'B' }]))[0].act).toEqual({ k: 'new' });
    expect(staged(f, ctxOf([e('phone#2026-11', { del: 1 })], [], [phone]))[0].act).toEqual({ k: 'new' });
  });

  it('partial refunds: a running total per debit (two refunds of a 3,000 debit fit, a third past what\'s left doesn\'t)', () => {
    bal = 50_000;
    const f = [L(2, '2026-11-01', -3000, 'SHOP X', '222222'), L(3, '2026-11-03', 1000, 'SHOP X', '222222'), L(4, '2026-11-04', 1500, 'SHOP X', '222222'), L(5, '2026-11-05', 800, 'SHOP X', '222222')];
    const first = staged(f, ctxOf([], [], []));
    const ls = staged(f, ctxOf([], [], []), new Map<string, LineEdit>([[first[0].key, { inc: true, ps: 5000, cat: '日用品' }]]));
    expect(ls.slice(1).map((l) => [l.why, l.inc, l.e.ps])).toEqual([['Refund of 2026-11-01', false, 5000], ['Refund of 2026-11-01', false, 5000], ['', false, 8000]]);
    // a stored debit (an earlier statement's, shared): its refund at its entry's split, the total counted there too
    const stored = kept(f[0], { v: undefined, x: 'old' });
    const later = staged([f[1], f[2], f[3]], ctxOf([e('old', { amt: 3000, d: '2026-11-01', ps: 6000, desc: 'X', cat: 'C' })], [stored], []));
    expect(later.map((l) => [l.why, l.e.ps])).toEqual([['Refund of 2026-11-01', 6000], ['Refund of 2026-11-01', 6000], ['', 8000]]);
  });
});

describe('the next statement', () => {
  const first = () => {
    const ctx = ctxOf([e('mm')]);
    return applied(ctx, importRun(accepted(file(), ctx), 'sony', 'A', 1e12, ids, 'run-T'));
  };

  it('the same file again: every line decided, nothing to send, 0 new', () => {
    const ctx = first();
    const { lines: ls, sums } = stage(file(), ctx);
    expect(ls.every((l) => l.state === 'decided')).toBe(true);
    expect(ls.filter((l) => inLineView(l, 'new'))).toEqual([]);
    expect(sums.writes).toBe(0);
    expect(importRun(ls, 'sony', 'A', 2e12, ids, 'run-V')).toEqual([]);
  });

  it('a memo the bank rewrote: the line\'s memo alone updated, its decision kept', () => {
    const ctx = first();
    const f = file();
    f[4] = { ...f[4], memo: 'ミドリマート' };
    expect(ops(staged(f, ctx)).map((o) => [o.type, o.after.memo, o.after.x])).toEqual([['fin_b', 'ミドリマート', 'mm']]);
    // (the entry's memo a person wrote, みどり: never touched)
    expect(staged(f, ctx).filter((l) => l.rename)).toEqual([]);
  });

  it('a shop the bank renamed (romanized, then Japanese), its entry still in the old wording: offered (on), counted, kept on a person\'s word', () => {
    const c0 = ctxOf([], [], []);
    bal = 10_000;
    const f1 = [L(2, '2026-11-10', -500, 'KAEDE CAFE/NFC', '333333'), L(3, '2026-11-10', -700, 'AOBA', '444444'), L(4, '2026-11-11', -900, 'TSUBAKI', '555555')];
    const edits = new Map<string, LineEdit>(staged(f1, c0).map((l) => [l.key, { inc: true }]));
    const ctx = applied(c0, importRun(staged(f1, c0, edits), 'sony', 'A', 1, ids, 'run-R'));
    // (a person wrote AOBA's memo since)
    const aoba = [...ctx.all.values()].find((x) => x.desc === 'AOBA')!;
    const c1 = { ...ctx, all: new Map(ctx.all).set(aoba.id, { ...aoba, desc: 'ランチ' }) };
    bal = 10_000;
    const f2 = [L(2, '2026-11-10', -500, 'カエデカフェ/NFC', '333333'), L(3, '2026-11-10', -700, 'アオバ', '444444'), L(4, '2026-11-11', -900, 'TSUBAKI', '555555')];
    const { lines: ls, sums } = stage(f2, c1);
    expect(ls.map((l) => [l.state, l.rename?.desc ?? null, l.renameOn])).toEqual([['decided', 'カエデカフェ', true], ['decided', null, false], ['decided', null, false]]);
    expect(ls[0].why).toBe('Renamed by the bank: KAEDE CAFE → カエデカフェ');
    expect([sums.renamed, sums.updated, ls.filter((l) => inLineView(l, 'renamed')).length]).toEqual([1, 2, 1]);
    const o = ops(ls);
    expect(o.map((x) => [x.type, x.after.desc ?? x.after.memo])).toEqual([['fin_e', 'カエデカフェ'], ['fin_b', 'Visaデビット 12 333333 カエデカフェ/NFC'], ['fin_b', 'Visaデビット 12 444444 アオバ']]);
    expect(o[0].after).toMatchObject({ ...ctx.all.get(String(o[0].after.id)), desc: 'カエデカフェ' });
    // kept: the line's memo alone
    const kept2 = stage(f2, c1, new Map<string, LineEdit>([[ls[0].key, { rename: false }]]));
    expect([kept2.sums.renamed, ops(kept2.lines).map((x) => x.type)]).toEqual([0, ['fin_b', 'fin_b']]);
  });

  it('a correction mid-file (a line taken back, the balances after it moved): that line gone, the others\' balances updated, 0 new', () => {
    const ctx = first();
    const f = file().filter((l) => l.row !== 5).map((l) => (l.row > 5 ? { ...l, bal: l.bal! + 800 } : l));
    const { lines: ls, sums } = stage(f, ctx);
    expect(ls.filter((l) => inLineView(l, 'new'))).toEqual([]);
    expect(ls.filter((l) => l.state === 'missing').map((l) => [l.d, l.yen])).toEqual([['2026-11-04', -800]]);
    expect([sums.updated, sums.gone]).toEqual([3, 1]);
    expect(ops(ls).map((o) => [o.after.d, o.after.gone ?? o.after.bal])).toEqual([...f.filter((l) => l.row > 5).map((l) => [l.d, l.bal]), ['2026-11-04', 2e12]]);
  });

  it('an overlapping export: its old days decided, its new lines to review (a past decision suggested)', () => {
    const ctx = first();
    bal = file().at(-1)!.bal!;
    const next = [...file().slice(5), L(9, '2026-11-08', -700, 'カフェ'), L(10, '2026-11-09', -900, 'BOOKS')];
    const ls = staged(next, ctx);
    expect(ls.map((l) => l.state)).toEqual(['decided', 'decided', 'new', 'new']);
    expect([by(ls, 9).off, by(ls, 9).why, by(ls, 9).offer]).toEqual(['p', 'Like 2026-11-04 · personal', false]);
  });

  it('a line whose entry was deleted differs (to review again, no old entry to resolve); off, it writes its line anew', () => {
    const ctx = first();
    const all = new Map(ctx.all);
    all.set('mm', { ...all.get('mm')!, del: 5 });
    const ls = staged(file(), { ...ctx, all });
    expect([by(ls, 6).state, by(ls, 6).why, by(ls, 6).inc, by(ls, 6).old]).toEqual(['differs', 'Its entry was deleted', false, null]);
    expect(lineOps(by(ls, 6), 'sony', 'A', 1, ids).map((o) => [o.type, o.after.v])).toEqual([['fin_b', 'p']]);
  });

  it('a line whose entry is of other yen differs: kept linked by default (nothing sent); a new entry instead waits till the old is relinked or deleted', () => {
    const ctx = first();
    const all = new Map(ctx.all);
    all.set('mm', { ...all.get('mm')!, amt: 2500 });
    const c2 = { ...ctx, all };
    const ls = staged(file(), c2);
    const l = by(ls, 6);
    expect([l.state, l.why, l.act, l.inc, l.old?.id]).toEqual(['differs', 'Its entry is 2,500 yen now', { k: 'link', id: 'mm' }, true, 'mm']);
    expect(stage(file(), c2).sums.writes).toBe(0);
    const asNew = stage(file(), c2, new Map<string, LineEdit>([[l.key, { act: { k: 'new' } }]]));
    expect([by(asNew.lines, 6).unresolved, asNew.sums.unresolved, lineOps(by(asNew.lines, 6), 'sony', 'A', 1, ids)]).toEqual([true, 1, []]);
    const del = stage(file(), c2, new Map<string, LineEdit>([[l.key, { act: { k: 'new' }, old: 'del' }]]));
    const o = lineOps(by(del.lines, 6), 'sony', 'A', 7, () => 'nn');
    expect(o.map((x) => [x.type, x.after.id, x.after.del ?? x.after.x])).toEqual([['fin_e', 'mm', 7], ['fin_e', 'nn', undefined], ['fin_b', l.key, 'nn']]);
    // (the balance: the old entry's part out, the new one's in)
    expect(del.sums.unresolved).toBe(0);
    expect(del.sums.netAfter - del.sums.netNow).toBe(3000 * 0.2 - 2500 * 0.5);
  });

  it('a same-day shift: a balance moved inside a group of the same day and yen differs (its decision kept by default), never a silent update', () => {
    bal = 10_000;
    const f1 = [L(2, '2026-11-10', -500, 'A SHOP'), L(3, '2026-11-10', -300, 'B SHOP'), L(4, '2026-11-10', -500, 'C SHOP')];
    const c0 = ctxOf([], [], []);
    const ctx = applied(c0, importRun(staged(f1, c0, new Map<string, LineEdit>([[bankKey('A', 'sony', '2026-11-10', -500, 0), { inc: true }]])), 'sony', 'A', 1, ids, 'run-1'));
    bal = 10_000;
    const f2 = [L(2, '2026-11-10', -300, 'B SHOP'), L(3, '2026-11-10', -500, 'A SHOP'), L(4, '2026-11-10', -500, 'C SHOP')];
    const ls = staged(f2, ctx);
    const shifted = ls.find((l) => l.key.endsWith(':-500:0'))!;
    expect([shifted.state, shifted.act.k, shifted.inc, shifted.why]).toEqual(['differs', 'link', true, 'Another line has the same day and yen, and this one’s balance moved: check which is which']);
    // (the lone -300's balance moved too: one of its own day and yen, so updated as a correction is)
    expect(ls.map((l) => l.state)).toEqual(['decided', 'differs', 'decided']);
  });
});

describe('the chain', () => {
  const before = (d: string, b: number): FinBank => ({ id: bankKey('A', 'sony', d, -100, 0), acct: 'sony', d, yen: -100, bal: b, memo: 'BEFORE', v: 'p' });
  it('onto the stored line before with no day cap: a quiet fortnight is no break; a balance that doesn\'t follow on breaks at the first line', () => {
    const f = file();
    expect(prepare(f, ctxOf([], [before('2026-10-15', 100_000)])).chain).toBe('ok');
    const p = prepare(f, ctxOf([], [before('2026-10-15', 99_000), kept(f[3])]));
    expect([p.chain, p.lines.every((l) => l.base.state === 'bad'), p.lines.some((l) => l.base.state === 'missing')]).toEqual(['broken', true, false]);
    expect(importRun(apply(p, new Map()).lines, 'sony', 'A', 1, ids, 'run-B')).toEqual([]);
    // (of the day before's lines, the chain's end: the line its day's others don't follow on from)
    const a = { ...before('2026-10-31', 99_000), id: 'A:sony:2026-10-31:-100:0' }, b = { ...before('2026-10-31', 100_000), id: 'A:sony:2026-10-31:-100:1', bal: 100_000 };
    expect(prepare(f, ctxOf([], [a, { ...b, bal: 98_900 }])).chain).toBe('broken');
    expect(prepare(f, ctxOf([], [{ ...a, bal: 100_100 }, b])).chain).toBe('ok');
  });

  it('a break mid-file: lines from it can\'t go in, nothing marked missing', () => {
    const f = file();
    f[4] = { ...f[4], bal: f[4].bal! - 1 };
    const p = prepare(f, ctxOf([], [kept({ ...f[3], d: '2026-11-04', yen: -1, bal: null })]));
    expect(p.chain).toBe('broken');
    expect(p.lines.map((l) => l.base.state)).toEqual(['new', 'new', 'new', 'new', 'bad', 'bad', 'bad']);
  });

  it('the tail against the next stored line: it leads in (ok), or doesn\'t (tail: the file\'s lines go in, nothing marked missing)', () => {
    const f = file(), last = f.at(-1)!;
    const next = (b: number): FinBank => ({ id: bankKey('A', 'sony', '2026-11-20', -100, 0), acct: 'sony', d: '2026-11-20', yen: -100, bal: b, memo: 'NEXT', v: 'p' });
    const inside = kept({ ...f[3], yen: -42, bal: null });
    expect(prepare(f, ctxOf([], [next(last.bal! - 100), inside])).chain).toBe('ok');
    const p = prepare(f, ctxOf([], [next(last.bal! - 99), inside]));
    expect([p.chain, p.lines.filter((l) => l.base.state === 'new').length, p.lines.some((l) => l.base.state === 'missing')]).toEqual(['tail', 7, false]);
  });
});

describe('missing lines', () => {
  const f = file();
  const onFirst = kept({ ...f[0], yen: -42, bal: null }), onLast = kept({ ...f[6], yen: -43, bal: null });
  const missing = (o: Partial<StageCtx>) => staged(f, ctxOf([], [onFirst, onLast], [], o)).filter((l) => l.state === 'missing').map((l) => l.d);
  it('a format of whole days: the first and last days too; else strictly inside', () => {
    expect(missing({})).toEqual(['2026-11-01', '2026-11-07']);
    expect(missing({ src: { ...SONY, wholeDays: false } })).toEqual([]);
  });
  it('an account whose statements leave lines out (a card\'s): none, ever', () => {
    expect(missing({ complete: false })).toEqual([]);
    expect(missing({ complete: false, src: { ...SONY, balance: false } })).toEqual([]);
  });
});

describe('Undo import', () => {
  it('the shared inverse over the run\'s fin_log rows: its entries deleted, its lines back to their facts (pending); a slot changed since skipped', () => {
    const ctx0 = ctxOf([e('mm')]);
    const run = importRun(accepted(file(), ctx0), 'sony', 'A', 1e12, ids, 'run-T');
    const ctx = applied(ctx0, run);
    let seq = 0;
    const rows = run.flatMap((b) => b.ops.map((o) => ({ type: o.type, before: o.before ? JSON.stringify(o.before) : null, after: JSON.stringify(o.after), seq: seq++ })));
    const cur = (type: string, id: string) => ((type === 'fin_e' ? ctx.all.get(id) : ctx.bank.get(id)) as unknown as Record<string, unknown>) ?? null;
    const changed = (type: string, id: string) => (id === 'rent#2026-11' ? { ...cur(type, id)!, amt: 1 } : cur(type, id));
    const inv = inverseOps(logOps(rows.reverse()), changed, 3e12);
    expect(inv.skipped).toBe(1);
    expect(inv.ops.filter((o) => o.type === 'fin_e').map((o) => o.after.del)).toEqual([3e12]);
    expect(inv.ops.filter((o) => o.type === 'fin_b').every((o) => o.after.x === undefined && o.after.v === undefined && finBankOf(o.after) !== null)).toBe(true);
    // undone, the statement again: every line to review
    const back = applied(ctx, [{ id: 'u', label: '', ops: inv.ops }]);
    expect(staged(file(), back).filter((l) => inLineView(l, 'new'))).toHaveLength(7);
  });
});

describe('prepared once', () => {
  it('kept per record read and file: the same context prepares nothing again; another bank read, anew', () => {
    const owner = {}, f = file(), ctx = ctxOf();
    const p = prepared(owner, f, ctx);
    expect(prepared(owner, f, { ...ctx })).toBe(p);
    expect(prepared(owner, f, { ...ctx, bank: new Map() })).not.toBe(p);
    expect(prepared({}, f, ctx)).not.toBe(p);
  });
});

describe('the memo and the import rules', () => {
  const rules = (o: Partial<FinRules> = {}): FinRules => ({
    id: 'A:rules',
    rules: [
      { match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' },
      { match: ['WEBSHOP'], set: { v: 'p' }, cat: '買い物' },
      { match: ['MART'], set: { share: 5000 } }
    ],
    ...o
  });
  const f = () => {
    bal = 50_000;
    return [
      L(2, '2026-11-10', -2480, 'FRESHMART TOGOSHI', '222222'),
      L(3, '2026-11-11', -1980, 'フレッシュマート戸越店'),
      L(4, '2026-11-12', -3200, 'WEBSHOP.CO.JP', '333333'),
      L(5, '2026-11-13', 900, '振込 タナカ'),
      L(6, '2026-11-14', -640, 'CITY MART'),
      L(7, '2026-11-15', -700, 'カフェ')
    ];
  };

  it('a past decision readies the split and category, never the memo: ticked, a new entry’s memo is the 摘要’s shop (the regression)', () => {
    bal = 60_000;
    const old = L(2, '2026-10-29', -1500, 'FRESHMART TOGOSHI', '111111');
    const ctx = ctxOf([e('p1', { d: '2026-10-29', amt: 1500, desc: 'FRESHMART · groceries', cat: '食費', ps: 8000 })], [kept(old, { v: undefined, x: 'p1' })]);
    const line = L(2, '2026-11-10', -2480, 'FRESHMART TOGOSHI', '222222');
    const [l] = staged([line], ctx);
    expect([l.why, l.inc, l.e]).toEqual(['Like 2026-10-29 · shared 80 : 20', false, { desc: 'FRESHMART TOGOSHI', cat: '食費', ps: 8000 }]);
    const [on] = staged([line], ctx, new Map([[l.key, { inc: true }]]));
    expect(on.e.desc).toBe('FRESHMART TOGOSHI');
    expect(ops([on])[0].after).toMatchObject({ desc: 'FRESHMART TOGOSHI', ps: 8000, cat: '食費' });
    // (a person's edit is theirs)
    const ed = staged([line], ctx, new Map([[l.key, { inc: true, desc: 'Dinner' }]]));
    expect(ed[0].e.desc).toBe('Dinner');
  });

  it('a rule IS the default: shared at its split (ticked, its category), personal, money in’s default; romanized and Japanese aliases; the first match', () => {
    const ls = staged(f(), ctxOf([], [], [], { rules: rules({ credit: 'p' }) }));
    expect(ls.map((l) => [l.inc, l.inc ? l.e.ps : l.off, l.e.cat, l.why, l.offer])).toEqual([
      [true, 8000, '食費', 'Rule: FRESHMART', false],
      [true, 8000, '食費', 'Rule: FRESHMART', false],
      [false, 'p', '買い物', 'Rule: WEBSHOP', false],
      [false, 'p', '', 'Rule: money in', false],
      [true, 5000, '', 'Rule: MART', false],
      [false, 'p', '', '', false]
    ]);
    // (the memo the 摘要's shop; the rule kept as the line's note)
    expect(ls.slice(0, 2).map((l) => l.e.desc)).toEqual(['FRESHMART TOGOSHI', 'フレッシュマート戸越店']);
    const o = ops(ls);
    expect(o.filter((x) => x.type === 'fin_e').map((x) => [x.after.desc, x.after.ps])).toEqual([['FRESHMART TOGOSHI', 8000], ['フレッシュマート戸越店', 8000], ['CITY MART', 5000]]);
    expect(o.filter((x) => x.type === 'fin_b').map((x) => [x.after.v ?? 'x', x.after.note ?? null])).toEqual([
      ['x', 'Rule: FRESHMART'], ['x', 'Rule: FRESHMART'], ['p', 'Rule: WEBSHOP'], ['p', 'Rule: money in'], ['x', 'Rule: MART'], ['p', null]
    ]);
    expect(stage(f(), ctxOf([], [], [], { rules: rules() })).sums.inc.n).toBe(3);
  });

  it('a person’s choice over a rule’s: unticked, another split; the note only while the rule’s decision stands (a category edit keeps it)', () => {
    const ctx = ctxOf([], [], [], { rules: rules() });
    const [a, b, c] = staged(f(), ctx);
    const ls = staged(f(), ctx, new Map<string, LineEdit>([[a.key, { inc: false }], [b.key, { ps: 5000 }], [c.key, { cat: '日用品' }]]));
    expect([ls[0].inc, ls[0].rule, ls[1].e.ps, ls[1].rule, ls[2].e.cat, ls[2].rule]).toEqual([false, null, 5000, null, '日用品', 'Rule: WEBSHOP']);
  });

  it('the specific links first (a look-alike, a settlement), the past decision after; a rule never overrides a decided line, a pending one’s it does', () => {
    const lines = f();
    const ctx = ctxOf([e('look', { d: '2026-11-09', amt: 2480, desc: 'Lunch' })], [kept(lines[2]), kept(lines[1], { v: undefined })], [], { rules: rules() });
    const ls = staged(lines, ctx);
    expect([ls[0].act, ls[0].inc, ls[0].offer, ls[0].rule]).toEqual([{ k: 'link', id: 'look' }, false, true, null]);
    expect([ls[1].state, ls[1].inc, ls[1].why]).toEqual(['pending', true, 'Rule: FRESHMART']);
    expect([ls[2].state, ls[2].why]).toEqual(['decided', '']);
    // (a rule before the merchant's past decision: a shop once personal now shared by its rule)
    bal = 60_000;
    const old = L(2, '2026-10-29', -1500, 'CITY MART');
    const [m] = staged([L(2, '2026-11-14', -640, 'CITY MART')], ctxOf([], [kept(old)], [], { rules: rules() }));
    expect([m.inc, m.why]).toEqual([true, 'Rule: MART']);
    // (money from the other member: a settlement to record, never the credit default)
    bal = 60_000;
    const [s] = staged([L(2, '2026-11-03', 20_000, '振込 ウメ')], ctxOf([], [], [], { rules: rules({ credit: 'p' }) }));
    expect([s.act, s.why, s.rule]).toEqual([{ k: 'settle' }, 'Record settlement from うめ', null]);
  });
});

describe('a large statement (12,000 lines: years of a busy account)', () => {
  it('prepares in under a second; the whole edit path (edits, apply, the views\' counts, the shown lines) under 100 ms an edit', () => {
    const shops = Array.from({ length: 300 }, (_, i) => `SHOP ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const lines: SourceLine[] = [];
    let b = 10_000_000;
    for (let i = 0; i < 12_000; i++) {
      const d = new Date(Date.UTC(2024, 0, 1) + Math.floor(i / 12) * 86_400_000).toISOString().slice(0, 10);
      const yen = i % 10 === 9 ? 100 + (i % 7) * 10 : -(300 + (i % 40) * 50);
      b += yen;
      lines.push({ row: i + 2, d, yen, bal: b, memo: visa(i % 20 === 19 ? '利息' : shops[i % 299], i % 3 ? String(100_000 + (i % 500)) : null), bad: [] });
    }
    // 6,000 entries of repeating amounts; 3,000 stored lines decided (a third linked); a recurring cost
    const all = Array.from({ length: 6000 }, (_, i) => e(`x${i}`, { d: lines[i * 2].d!, amt: 300 + (i % 40) * 50 }));
    const bank = lines.slice(0, 3000).map((l, i) => kept(l, i % 3 === 0 && l.yen! < 0 ? { v: undefined, x: `x${i}` } : {}));
    const ctx = ctxOf(all, bank, [{ ...tpl, amt: null, day: 15 }]);
    prepare(lines.slice(0, 500), ctx);
    const t0 = performance.now();
    const p = prepare(lines, ctx);
    const prepMs = performance.now() - t0;
    let edits = new Map<string, LineEdit>();
    const VIEWS = ['new', 'in', 'off', 'done', 'renamed', 'missing', 'bad'] as const;
    const times: number[] = [];
    let ls: StagedLine[] = [];
    for (let n = 0; n < 20; n++) {
      const t = performance.now();
      const key = p.lines[3000 + n * 400].base.key;
      edits = new Map(edits).set(key, { ...edits.get(key), inc: true, ps: 5000 });
      const r = apply(p, edits, all);
      ls = r.lines;
      const byKey = new Map(ls.map((l) => [l.key, l]));
      const counts = VIEWS.map((v) => ls.filter((l) => inLineView(l, v)).length);
      const visible = ls.filter((l) => inLineView(l, 'new'));
      expect(byKey.size + counts[0] + visible.length + r.sums.writes).toBeGreaterThan(0);
      times.push(performance.now() - t);
    }
    const editMax = Math.max(...times.slice(2)), editAvg = times.slice(2).reduce((a, x) => a + x, 0) / (times.length - 2);
    // the commit's ops, once
    const t2 = performance.now();
    const run = importRun(ls, 'sony', 'A', 1, ids, 'run-Z');
    const commitMs = performance.now() - t2;
    console.info(`bank import bench, 12,000 lines: prepare ${prepMs.toFixed(0)} ms; edit avg ${editAvg.toFixed(1)} ms, max ${editMax.toFixed(1)} ms; commit plan ${commitMs.toFixed(0)} ms (${run.length} groups)`);
    expect(ls).toHaveLength(12_000);
    expect(ls.some((l) => l.why.startsWith('Refund of'))).toBe(true);
    expect(prepMs).toBeLessThan(1000);
    expect(editMax).toBeLessThan(100);
  });
});
