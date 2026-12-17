// The import's stage (lib/finance/import/: prepare, suggest, apply, commit): states against the stored lines, the chain
// (onto the line before with no day cap, into the line after), missing lines (whole days; never for an account whose
// statements leave lines out, nor across a break), differs (a balance moved in a group of the same day and yen; an old
// entry relinked or deleted, never both counted), the precedence (a settlement either way, recurring months by
// recurring.ts, partial refunds; each readied, never ticked; the rules; the past), the bank's renames of a shop, the
// commit's groups, a re-drop writing nothing, a run undone. Made-up lines only.
import { describe, expect, it } from 'vitest';
import { bankKey } from '../../contract/bankKey.ts';
import { sonyFutsu, type SourceLine } from '../../contract/sources/index.ts';
import { keyStatement } from '../../contract/statement.ts';
import { finBankOf, type FinBank } from '../../contract/finBank.ts';
import type { FinEntry, FinTemplate } from '../../contract/finance.ts';
import type { FinRules } from '../../contract/finRules.ts';
import { inverseOps, logOps } from '../../components/finance/desk/batches.ts';
import { BATCH_MAX, type Batch } from '../ops.ts';
import { apply, inLineView, isOffer } from './apply.ts';
import { PRECEDENCE, WINDOWS } from './suggest.ts';
import { importRun, lineOps, rulesToPending } from './commit.ts';
import { namesMember, prepare as prep, prepared as kept0 } from './prepare.ts';
import type { LineEdit, StageCtx, StagedLine } from './types.ts';

/** A file's lines keyed as the reader keys them (contract/statement.ts), in the file's order. */
const K = (lines: SourceLine[], order: 'asc' | 'desc' = 'asc') => keyStatement({ order }, 'A', 'sony', lines);
const prepare = (lines: SourceLine[], ctx: StageCtx) => prep(K(lines), ctx);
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
const SONY = { balance: sonyFutsu.balance, wholeDays: sonyFutsu.wholeDays };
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
const by = (ls: StagedLine[], n: number) => ls.find((l) => l.row === n)!;
/** Every suggestion accepted (its line included: a person's tick, the act it readied kept). */
const accept = (lines: SourceLine[], ctx: StageCtx, more: [string, LineEdit][] = []) =>
  new Map<string, LineEdit>([...staged(lines, ctx).filter((l) => isOffer(l)).map((l): [string, LineEdit] => [l.key, { included: true }]), ...more]);
const accepted = (lines: SourceLine[], ctx: StageCtx) => staged(lines, ctx, accept(lines, ctx));
const ops = (ls: StagedLine[]) => importRun(ls, 'sony', 'A', 2e12, ids, 'run-V').flatMap((b) => b.ops);

describe('the first statement', () => {
  it('keys every line, all new; suggestions: a look-alike, a recurring month to record, B\'s transfer, a refund of a shared debit; none ticked', () => {
    const ctx = ctxOf([e('mm')]);
    const ls = staged(file(), ctx);
    expect(ls.map((l) => l.state)).toEqual(Array(7).fill('new'));
    expect(ls.filter((l) => l.included)).toEqual([]);
    expect(ls.map((l) => isOffer(l))).toEqual([false, true, true, false, true, false, false]);
    expect(by(ls, 2).key).toBe(bankKey('A', 'sony', '2026-11-01', -1200, 0));
    expect([by(ls, 2).memo, by(ls, 2).label, by(ls, 2).approval, by(ls, 2).entry.desc]).toEqual(['Visaデビット 12 111111 OK STORE', 'OK STORE', '111111', 'OK STORE']);
    expect([by(ls, 6).act, by(ls, 6).included, by(ls, 6).why]).toEqual([{ k: 'link', id: 'mm' }, false, 'Looks like 2026-11-05 みどり']);
    expect([by(ls, 3).act, by(ls, 3).entry]).toEqual([{ k: 'recur', tpl: 'rent', month: '2026-11' }, { desc: '口座振替 家賃', cat: '家賃', ps: 8000 }]);
    expect([by(ls, 4).act, by(ls, 4).why]).toEqual([{ k: 'settle' }, 'Record settlement from うめ']);
    expect([by(ls, 5).included, by(ls, 5).offAs, by(ls, 5).act]).toEqual([false, 'p', { k: 'new' }]);
    const inc = staged(file(), ctx, new Map<string, LineEdit>([[by(ls, 2).key, { included: true, ps: 5000, cat: '日用品' }]]));
    expect([by(inc, 7).included, isOffer(by(inc, 7)), by(inc, 7).why, by(inc, 7).entry.ps, by(inc, 7).entry.cat]).toEqual([false, true, 'Refund of 2026-11-01', 5000, '日用品']);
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
    const edits = new Map<string, LineEdit>(staged(many, ctxOf()).map((l) => [l.key, { included: true }]));
    const run = importRun(staged(many, ctxOf(), edits), 'sony', 'A', 1, ids, 'run-U');
    expect(run.map((b) => b.ops.length)).toEqual([BATCH_MAX, BATCH_MAX]);
    expect(run.every((b) => b.ops.at(-1)!.type === 'fin_b' && b.ops[0].type === 'fin_e')).toBe(true);
  });

  it('a newest-first format read oldest first: the same keys and states', () => {
    const asc = staged(file(), ctxOf());
    const desc = apply(prep(K([...file()].reverse(), 'desc'), ctxOf()), new Map()).lines;
    expect(desc.map((l) => [l.key, l.state])).toEqual(asc.map((l) => [l.key, l.state]));
  });
});

describe('the suggestions', () => {
  it('a payment to B: the settlement A recorded (±3 days); a recurring month recorded on a phone (±5 days); each taken once', () => {
    bal = 10_000;
    const f = [L(2, '2026-11-10', -5000, '振込 ウメ'), L(3, '2026-11-12', -90_000, '口座振替'), L(4, '2026-11-13', -90_000, '口座振替')];
    const ctx = ctxOf([e('sa', { k: 's', ps: 0, amt: 5000, d: '2026-11-08', cat: '' }), e('rent#2026-11', { amt: 90_000, d: '2026-11-08' })], [], []);
    const ls = staged(f, ctx);
    expect(ls.map((l) => [l.act, l.included, isOffer(l)])).toEqual([[{ k: 'link', id: 'sa' }, false, true], [{ k: 'link', id: 'rent#2026-11' }, false, true], [{ k: 'new' }, false, false]]);
    const ed = staged(f, ctx, new Map<string, LineEdit>([[ls[1].key, { act: { k: 'new' } }]]));
    expect([ed[1].act, ed[2].act]).toEqual([{ k: 'new' }, { k: 'link', id: 'rent#2026-11' }]);
  });

  it('a debit to B with no entry: Record settlement to うめ (one group: A\'s settlement and the link), the mirror of money from her', () => {
    bal = 50_000;
    const f = [L(2, '2026-11-10', -8000, '振込 ウメ')];
    expect(staged(f, ctxOf([], [], []))[0]).toMatchObject({ act: { k: 'settle' }, included: false, why: 'Record settlement to うめ' });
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
    expect([ls[0].act, ls[0].why, ls[0].entry]).toEqual([{ k: 'recur', tpl: 'phone', month: '2026-11' }, 'Record 携帯 for 2026-11', { desc: 'ケータイ', cat: '通信', ps: 5000 }]);
    expect(ops(ls)[0].after).toMatchObject({ id: 'phone#2026-11', amt: 4321, d: '2026-12-02' });
    // (B's cost never A's line; a month recorded already never again)
    expect(staged(f, ctxOf([], [], [{ ...phone, payer: 'B' }]))[0].act).toEqual({ k: 'new' });
    expect(staged(f, ctxOf([e('phone#2026-11')], [], [phone]))[0].act).toEqual({ k: 'new' });
  });

  it('a recurring month whose instance was deleted (an import undone): offered again, written over the deleted slot (its `before`)', () => {
    bal = 50_000;
    const phone: FinTemplate = { id: 'phone', desc: '携帯', cat: '通信', payer: 'A', amt: null, ps: null, months: [], day: 31, from: '2026-01', to: null };
    const f = [L(2, '2026-12-02', -4321, 'ケータイ')];
    const gone = e('phone#2026-11', { amt: 4321, del: 1 });
    const ctx = ctxOf([gone], [], [phone]);
    const ls = accepted(f, ctx);
    expect([ls[0].act, ls[0].why]).toEqual([{ k: 'recur', tpl: 'phone', month: '2026-11' }, 'Record again 携帯 for 2026-11']);
    const o = importRun(ls, 'sony', 'A', 1, ids, 'run-R', ctx.all)[0].ops[0];
    expect([o.before, o.after.id, o.after.del]).toEqual([gone, 'phone#2026-11', undefined]);
  });

  it('a transfer is a 振込 / 振替 memo naming the other member as a word of its own: never a shop containing ウメ', () => {
    bal = 50_000;
    const f = [L(2, '2026-11-10', -800, 'ウメヤ', '333333'), L(3, '2026-11-11', -900, 'ウメ ダイニング', '444444'), L(4, '2026-11-12', -700, '振込 ウメコ'), L(5, '2026-11-13', -600, '振込 ウメ'), L(6, '2026-11-14', 500, '振替 ウメダ タロウ')];
    expect(staged(f, ctxOf([], [], [])).map((l) => l.act.k)).toEqual(['new', 'new', 'new', 'settle', 'new']);
    expect([namesMember('振込 ウメ', 'ウメ'), namesMember('振込　ｳﾒ', 'ウメ'), namesMember('ウメ', 'ウメ'), namesMember('振込 ウメ', '')]).toEqual([true, true, false, false]);
  });

  it('partial refunds: a running total per debit (two refunds of a 3,000 debit fit, a third past what\'s left doesn\'t)', () => {
    bal = 50_000;
    const f = [L(2, '2026-11-01', -3000, 'SHOP X', '222222'), L(3, '2026-11-03', 1000, 'SHOP X', '222222'), L(4, '2026-11-04', 1500, 'SHOP X', '222222'), L(5, '2026-11-05', 800, 'SHOP X', '222222')];
    const first = staged(f, ctxOf([], [], []));
    const ls = staged(f, ctxOf([], [], []), new Map<string, LineEdit>([[first[0].key, { included: true, ps: 5000, cat: '日用品' }]]));
    expect(ls.slice(1).map((l) => [l.why, l.included, l.entry.ps])).toEqual([['Refund of 2026-11-01', false, 5000], ['Refund of 2026-11-01', false, 5000], ['', false, 8000]]);
    // a stored debit (an earlier statement's, shared): its refund at its entry's split, the total counted there too
    const stored = kept(f[0], { v: undefined, x: 'old' });
    const later = staged([f[1], f[2], f[3]], ctxOf([e('old', { amt: 3000, d: '2026-11-01', ps: 6000, desc: 'X', cat: 'C' })], [stored], []));
    expect(later.map((l) => [l.why, l.entry.ps])).toEqual([['Refund of 2026-11-01', 6000], ['Refund of 2026-11-01', 6000], ['', 8000]]);
  });

  it('an earlier statement\'s debit found by its approval number (the bank renamed the shop since); its stored refunds counted first', () => {
    bal = 50_000;
    const debit = L(2, '2026-10-20', -3000, 'AMAZON.CO.JP', '555555'), part = L(3, '2026-10-25', 2000, 'AMAZON.CO.JP', '555555');
    const old = e('old', { amt: 3000, d: '2026-10-20', ps: 6000, desc: 'A', cat: 'C' });
    const ctx = ctxOf([old], [kept(debit, { v: undefined, x: 'old' }), kept(part, { v: 'p' })], []);
    // (renamed: the merchant differs, the approval number the same; 1,000 of it left after the stored refund)
    const f = [L(4, '2026-11-02', 2500, 'アマゾン', '555555'), L(5, '2026-11-03', 1000, 'アマゾン', '555555')];
    expect(staged(f, ctx).map((l) => [l.why, l.entry.ps])).toEqual([['', 8000], ['Refund of 2026-10-20', 6000]]);
    // (no stored refund: the first fits)
    const ctx2 = ctxOf([old], [kept(debit, { v: undefined, x: 'old' })], [], { src: { balance: false, wholeDays: false } });
    expect(staged(f, ctx2).map((l) => l.why)).toEqual(['Refund of 2026-10-20', '']);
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
    const edits = new Map<string, LineEdit>(staged(f1, c0).map((l) => [l.key, { included: true }]));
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
    expect([by(ls, 9).offAs, by(ls, 9).why, isOffer(by(ls, 9))]).toEqual(['p', 'Like 2026-11-04 · personal', false]);
  });

  it('a line whose entry was deleted differs (to review again, no old entry to resolve): its decision kept, nothing sent, till a person acts', () => {
    const ctx = first();
    const all = new Map(ctx.all);
    all.set('mm', { ...all.get('mm')!, del: 5 });
    const c2 = { ...ctx, all };
    const { lines: ls, sums } = stage(file(), c2);
    expect([by(ls, 6).state, by(ls, 6).why, by(ls, 6).included, by(ls, 6).old, by(ls, 6).keep]).toEqual(['differs', 'Its entry was deleted', false, null, true]);
    expect([lineOps(by(ls, 6), 'sony', 'A', 1, ids), sums.writes]).toEqual([[], 0]);
    // (its memo rewritten by the bank: the facts alone, still linked)
    const moved = staged(file().map((l) => (l.row === 6 ? { ...l, memo: `${l.memo} X` } : l)), c2);
    expect(lineOps(by(moved, 6), 'sony', 'A', 1, ids).map((o) => [o.type, o.after.x, o.after.v])).toEqual([['fin_b', 'mm', undefined]]);
    // (a person leaves it out: personal; includes it: a new entry)
    const key = by(ls, 6).key;
    const off = staged(file(), c2, new Map<string, LineEdit>([[key, { included: false }]]));
    expect([by(off, 6).keep, lineOps(by(off, 6), 'sony', 'A', 1, ids).map((o) => [o.type, o.after.v])]).toEqual([false, [['fin_b', 'p']]]);
    const on = staged(file(), c2, new Map<string, LineEdit>([[key, { included: true }]]));
    expect(lineOps(by(on, 6), 'sony', 'A', 1, () => 'nn').map((o) => [o.type, o.after.id])).toEqual([['fin_e', 'nn'], ['fin_b', key]]);
  });

  it('a line whose entry is of other yen differs: kept linked by default (nothing sent); a new entry instead waits till the old is relinked or deleted', () => {
    const ctx = first();
    const all = new Map(ctx.all);
    all.set('mm', { ...all.get('mm')!, amt: 2500 });
    const c2 = { ...ctx, all };
    const ls = staged(file(), c2);
    const l = by(ls, 6);
    expect([l.state, l.why, l.act, l.included, l.old?.id]).toEqual(['differs', 'Its entry is 2,500 yen now', { k: 'link', id: 'mm' }, true, 'mm']);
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
    const ctx = applied(c0, importRun(staged(f1, c0, new Map<string, LineEdit>([[bankKey('A', 'sony', '2026-11-10', -500, 0), { included: true }]])), 'sony', 'A', 1, ids, 'run-1'));
    bal = 10_000;
    const f2 = [L(2, '2026-11-10', -300, 'B SHOP'), L(3, '2026-11-10', -500, 'A SHOP'), L(4, '2026-11-10', -500, 'C SHOP')];
    const ls = staged(f2, ctx);
    const shifted = ls.find((l) => l.key.endsWith(':-500:0'))!;
    expect([shifted.state, shifted.act.k, shifted.included, shifted.why]).toEqual(['differs', 'link', true, 'Another line has the same day and yen, and this one’s balance moved: check which is which']);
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

  it('undone, then imported again: the recurring month it recorded is offered again and written over its deleted instance', () => {
    const ctx0 = ctxOf([e('mm')]);
    const run = importRun(accepted(file(), ctx0), 'sony', 'A', 1e12, ids, 'run-T', ctx0.all);
    const ctx = applied(ctx0, run);
    let seq = 0;
    const rows = run.flatMap((b) => b.ops.map((o) => ({ type: o.type, before: o.before ? JSON.stringify(o.before) : null, after: JSON.stringify(o.after), seq: seq++ })));
    const cur = (type: string, id: string) => ((type === 'fin_e' ? ctx.all.get(id) : ctx.bank.get(id)) as unknown as Record<string, unknown>) ?? null;
    const back = applied(ctx, [{ id: 'u', label: '', ops: inverseOps(logOps(rows), cur, 3e12).ops }]);
    expect(back.all.get('rent#2026-11')?.del).toBe(3e12);
    const again = accepted(file(), back);
    expect([by(again, 3).act, by(again, 3).why]).toEqual([{ k: 'recur', tpl: 'rent', month: '2026-11' }, 'Record again 家賃 for 2026-11']);
    const ops2 = importRun(again, 'sony', 'A', 4e12, ids, 'run-U', back.all).flatMap((b) => b.ops);
    const rent = ops2.find((o) => o.after.id === 'rent#2026-11')!;
    expect([rent.before?.del, rent.after.del]).toEqual([3e12, undefined]);
    expect(applied(back, [{ id: 'r', label: '', ops: ops2 }]).all.get('rent#2026-11')?.del).toBeUndefined();
  });
});

describe('prepared once', () => {
  it('kept per record read and file: the same context prepares nothing again; another bank read, anew', () => {
    const owner = {}, f = K(file()), ctx = ctxOf();
    const p = kept0(owner, f, ctx);
    expect(kept0(owner, f, { ...ctx })).toBe(p);
    expect(kept0(owner, f, { ...ctx, bank: new Map() })).not.toBe(p);
    expect(kept0({}, f, ctx)).not.toBe(p);
  });
});

describe('the memo and the import rules (the precedence: suggest.ts PRECEDENCE)', () => {
  const MONEY_IN = { id: 'in', match: [], dir: 'in' as const, set: { v: 'p' as const } };
  const rules = (more: FinRules['rules'] = []): FinRules => ({
    id: 'A:rules',
    rules: [
      { id: 'fm', match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' },
      { id: 'web', match: ['WEBSHOP'], set: { v: 'p' }, cat: '買い物' },
      { id: 'mart', match: ['MART'], set: { share: 5000 } },
      ...more
    ]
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
    expect([l.why, l.included, l.entry]).toEqual(['Like 2026-10-29 · shared 80 : 20', false, { desc: 'FRESHMART TOGOSHI', cat: '食費', ps: 8000 }]);
    const [on] = staged([line], ctx, new Map([[l.key, { included: true }]]));
    expect(on.entry.desc).toBe('FRESHMART TOGOSHI');
    expect(ops([on])[0].after).toMatchObject({ desc: 'FRESHMART TOGOSHI', ps: 8000, cat: '食費' });
    // (a person's edit is theirs)
    const ed = staged([line], ctx, new Map([[l.key, { included: true, desc: 'Dinner' }]]));
    expect(ed[0].entry.desc).toBe('Dinner');
  });

  it('a rule IS the default: shared at its split (ticked, its category), personal, money in’s default; romanized and Japanese aliases; the first match; the line keeps the rule’s id, never a note', () => {
    const ls = staged(f(), ctxOf([], [], [], { rules: rules([MONEY_IN]) }));
    expect(ls.map((l) => [l.included, l.included ? l.entry.ps : l.offAs, l.entry.cat, l.why, isOffer(l), l.rule?.id ?? null])).toEqual([
      [true, 8000, '食費', 'Rule: FRESHMART', false, 'fm'],
      [true, 8000, '食費', 'Rule: FRESHMART', false, 'fm'],
      [false, 'p', '買い物', 'Rule: WEBSHOP', false, 'web'],
      [false, 'p', '', 'Rule: money in', false, 'in'],
      [true, 5000, '', 'Rule: MART', false, 'mart'],
      [false, 'p', '', '', false, null]
    ]);
    expect(ls.slice(0, 2).map((l) => l.entry.desc)).toEqual(['FRESHMART TOGOSHI', 'フレッシュマート戸越店']);
    const o = ops(ls);
    expect(o.filter((x) => x.type === 'fin_e').map((x) => [x.after.desc, x.after.ps])).toEqual([['FRESHMART TOGOSHI', 8000], ['フレッシュマート戸越店', 8000], ['CITY MART', 5000]]);
    expect(o.filter((x) => x.type === 'fin_b').map((x) => [x.after.v ?? 'x', x.after.r ?? null, x.after.note ?? null])).toEqual([
      ['x', 'fm', null], ['x', 'fm', null], ['p', 'web', null], ['p', 'in', null], ['x', 'mart', null], ['p', null, null]
    ]);
    expect(o.filter((x) => x.type === 'fin_b').every((x) => finBankOf(x.after) !== null)).toBe(true);
    expect(stage(f(), ctxOf([], [], [], { rules: rules() })).sums.inc.n).toBe(3);
  });

  it('not-spending rules (salary, interest, cashback, own transfers) before the money-in default; never money out', () => {
    bal = 50_000;
    const lines = [L(2, '2026-11-25', 300_000, '給与振込 カブシキガイシャレイ'), L(3, '2026-11-26', 12, '決算利息'), L(4, '2026-11-27', 50, 'デビツトリヨウキヤツシユバツク'), L(5, '2026-11-28', 9000, '振込 ヤマダ タロウ'), L(6, '2026-11-29', 4000, '振込 タナカ'), L(7, '2026-11-30', -300, '利息手数料')];
    const r: FinRules = { id: 'A:rules', rules: [
      { id: 'pay', match: ['給与振込'], dir: 'in', set: { v: 'n' } }, { id: 'int', match: ['利息'], dir: 'in', set: { v: 'n' } },
      { id: 'cb', match: ['キヤツシユバツク'], dir: 'in', set: { v: 'n' } }, { id: 'own', match: ['ヤマダ タロウ'], dir: 'in', set: { v: 'n' } }, MONEY_IN
    ] };
    expect(staged(lines, ctxOf([], [], [], { rules: r })).map((l) => [l.offAs, l.rule?.id ?? null])).toEqual([['n', 'pay'], ['n', 'int'], ['n', 'cb'], ['n', 'own'], ['p', 'in'], ['p', null]]);
  });

  it('a shared rule on money in is a refund at that split (a negative entry), ticked', () => {
    bal = 50_000;
    const [l] = staged([L(2, '2026-11-10', 1200, 'FRESHMART TOGOSHI')], ctxOf([], [], [], { rules: rules() }));
    expect([l.included, l.rule?.id, l.entry.ps]).toEqual([true, 'fm', 8000]);
    expect(ops([l])[0].after).toMatchObject({ k: 'x', amt: -1200, ps: 8000, cat: '食費' });
  });

  it('a refund comes before a rule: a credit after its shared debit is that debit’s refund, the rule not applied', () => {
    bal = 50_000;
    const lines = [L(2, '2026-11-10', -2480, 'FRESHMART TOGOSHI', '222222'), L(8, '2026-11-12', 480, 'FRESHMART TOGOSHI', '222222')];
    const ls = staged(lines, ctxOf([], [], [], { rules: rules([MONEY_IN]) }));
    expect([ls[1].why, ls[1].suggestion?.kind, ls[1].rule, ls[1].entry.ps]).toEqual(['Refund of 2026-11-10', 'refund', null, 8000]);
    // (a refund of a personal debit: personal, the money-in rule not applied either)
    const off = staged(lines, ctxOf([], [], [], { rules: { id: 'A:rules', rules: [{ id: 'p', match: ['FRESHMART'], dir: 'out', set: { v: 'p' } }, MONEY_IN] } }));
    expect([off[1].offAs, off[1].why, off[1].rule]).toEqual(['p', 'Refund of 2026-11-10 (personal)', null]);
  });

  it('a recurring month comes before a rule (a rent payment a shop rule would name)', () => {
    bal = 200_000;
    const [l] = staged([L(3, '2026-11-02', -97_161, '口座振替 家賃')], ctxOf([], [], [tpl], { rules: { id: 'A:rules', rules: [{ id: 'kf', match: ['口座振替'], set: { v: 'p' } }] } }));
    expect([l.act, l.suggestion?.kind, l.rule, l.offAs]).toEqual([{ k: 'recur', tpl: 'rent', month: '2026-11' }, 'recurRecord', null, 'p']);
  });

  it('a person’s choice over a rule’s: unticked, another split (the rule gone from the line); a category edit keeps it', () => {
    const ctx = ctxOf([], [], [], { rules: rules() });
    const [a, b, c] = staged(f(), ctx);
    const ls = staged(f(), ctx, new Map<string, LineEdit>([[a.key, { included: false }], [b.key, { ps: 5000 }], [c.key, { cat: '日用品' }]]));
    expect([ls[0].included, ls[0].rule, ls[1].entry.ps, ls[1].rule, ls[2].entry.cat, ls[2].rule]).toEqual([false, null, 5000, null, '日用品', { id: 'web' }]);
    expect(ops(ls).filter((x) => x.type === 'fin_b').map((x) => x.after.r ?? null).slice(0, 3)).toEqual([null, null, 'web']);
  });

  it('a person’s own note stays (a rule never writes one)', () => {
    const lines = f();
    const ctx = ctxOf([], [kept(lines[0], { v: undefined, note: 'ask うめ' }), kept(lines[2], { v: undefined })], [], { rules: rules() });
    const o = ops(staged(lines, ctx)).filter((x) => x.type === 'fin_b');
    expect(o.slice(0, 3).map((x) => [x.after.note ?? null, x.after.r ?? null])).toEqual([['ask うめ', 'fm'], [null, 'fm'], [null, 'web']]);
  });

  it('a differs line keeps its decision: no rule applies to it', () => {
    const lines = f();
    const ctx = ctxOf([e('gone', { d: '2026-11-12', amt: 3200, del: 1 })], [kept(lines[2], { v: undefined, x: 'gone' })], [], { rules: rules() });
    const l = staged(lines, ctx)[2];
    expect([l.state, l.rule, l.why]).toEqual(['differs', null, 'Its entry was deleted']);
  });

  it('the specific links first (a look-alike, a settlement), the past decision after; a rule never overrides a decided line, a pending one’s it does', () => {
    const lines = f();
    const ctx = ctxOf([e('look', { d: '2026-11-09', amt: 2480, desc: 'Lunch' })], [kept(lines[2]), kept(lines[1], { v: undefined })], [], { rules: rules() });
    const ls = staged(lines, ctx);
    expect([ls[0].act, ls[0].included, isOffer(ls[0]), ls[0].rule]).toEqual([{ k: 'link', id: 'look' }, false, true, null]);
    expect([ls[1].state, ls[1].included, ls[1].why]).toEqual(['pending', true, 'Rule: FRESHMART']);
    expect([ls[2].state, ls[2].why]).toEqual(['decided', '']);
    // (a rule before the merchant's past decision: a shop once personal now shared by its rule)
    bal = 60_000;
    const old = L(2, '2026-10-29', -1500, 'CITY MART');
    const [m] = staged([L(2, '2026-11-14', -640, 'CITY MART')], ctxOf([], [kept(old)], [], { rules: rules() }));
    expect([m.included, m.why]).toEqual([true, 'Rule: MART']);
    // (money from the other member: a settlement to record, never the money-in rule)
    bal = 60_000;
    const [s] = staged([L(2, '2026-11-03', 20_000, '振込 ウメ')], ctxOf([], [], [], { rules: rules([MONEY_IN]) }));
    expect([s.act, s.why, s.rule]).toEqual([{ k: 'settle' }, 'Record settlement from うめ', null]);
  });
});

describe('the category hint (suggest.ts: the merchant’s last category when no step sets one)', () => {
  bal = 70_000;
  const old1 = L(2, '2026-10-20', -900, 'CAFE MOMO'), old2 = L(3, '2026-10-25', -1100, 'CAFE MOMO'), oldIn = L(4, '2026-10-26', 500, 'CAFE MOMO');
  const now = () => [L(2, '2026-11-20', -950, 'CAFE MOMO'), L(3, '2026-11-21', 300, 'CAFE MOMO')];
  const CATS = ['Groceries', 'Dining', 'Other'];
  /** The stored lines: an older shared expense (Groceries), then a personal one with no category, the newest personal
   *  of Dining; money in of the merchant personal with Other. (A format of no balances: no chain to follow.) */
  const base = () => ctxOf([e('m1', { d: '2026-10-20', amt: 900, cat: 'Groceries' })],
    [kept(old1, { v: undefined, x: 'm1' }), kept(old2, { cat: 'Dining' }), kept(oldIn, { cat: 'Other' })], [], { config: { split: { A: 5000, B: 5000 }, cats: CATS }, src: { balance: false, wholeDays: false } });

  it('pre-fills the merchant’s last category of the same sign, the line left out; a person’s edit over it', () => {
    const [out, inn] = staged(now(), base());
    expect([out.included, out.offAs, out.entry.cat]).toEqual([false, 'p', 'Dining']);
    expect([inn.included, inn.entry.cat]).toEqual([false, 'Other']);
    expect(ops([out]).find((o) => o.type === 'fin_b')?.after).toMatchObject({ v: 'p', cat: 'Dining' });
    expect(staged(now(), base(), new Map([[out.key, { cat: 'Groceries' }]]))[0].entry.cat).toBe('Groceries');
    // (the last with a category: a later decision with none leaves it)
    bal = 0;
    const later = kept(L(5, '2026-10-28', -700, 'CAFE MOMO'), { cat: undefined });
    const ctx = base();
    expect(staged(now(), { ...ctx, bank: new Map([...ctx.bank, [later.id, later]]) })[0].entry.cat).toBe('Dining');
  });

  it('rules > past: a rule’s category wins; a rule of none takes the hint; never a category Settings lacks', () => {
    const rule = (cat?: string): FinRules => ({ id: 'A:rules', rules: [{ id: 'cm', match: ['CAFE MOMO'], dir: 'out', set: { share: 5000 }, ...(cat ? { cat } : {}) }] });
    expect(staged(now(), { ...base(), rules: rule('Groceries') })[0].entry.cat).toBe('Groceries');
    expect(staged(now(), { ...base(), rules: rule() })[0]).toMatchObject({ included: true, entry: { cat: 'Dining' } });
    // (Settings without Dining: no hint, and a rule's old category none)
    const narrow = { ...base(), config: { split: { A: 5000, B: 5000 }, cats: ['Groceries'] } };
    expect(staged(now(), narrow)[0].entry.cat).toBe('');
    expect(staged(now(), { ...narrow, rules: rule('Shopping') })[0].entry.cat).toBe('');
    // (no Settings named: the CLI's, any)
    expect(staged(now(), { ...base(), config: { split: { A: 5000, B: 5000 } }, rules: rule('Shopping') })[0].entry.cat).toBe('Shopping');
  });
});

describe('Apply rules to pending (the Bank tab: rulesToPending)', () => {
  it('the pending lines a rule decides, as the import commits them (an entry at its split, personal, not spending; `r`), one group; a link found first, a decided line, no rules: none', () => {
    bal = 50_000;
    const ls = [L(2, '2026-11-10', -2480, 'FRESHMART TOGOSHI'), L(3, '2026-11-12', -3200, 'WEBSHOP.CO.JP'), L(4, '2026-11-13', 900, '振込 タナカ'), L(5, '2026-11-14', -640, 'CITY MART'), L(6, '2026-11-15', -700, 'カフェ'), L(7, '2026-11-16', -500, 'FRESHMART')];
    const rules: FinRules = { id: 'A:rules', rules: [{ id: 'fm', match: ['FRESHMART'], set: { share: 8000 }, cat: '食費' }, { id: 'web', match: ['WEBSHOP'], set: { v: 'p' } }, { id: 'atm', match: ['タナカ'], dir: 'in', set: { v: 'n' } }, { id: 'mart', match: ['MART'], set: { v: 'p' } }] };
    // (CITY MART's line has a look-alike: the link step first, so it stays pending; the last FRESHMART decided already)
    const ctx = ctxOf([e('look', { d: '2026-11-14', amt: 640 })], [...ls.slice(0, 5).map((l) => kept(l, { v: undefined })), kept(ls[5])], [], { rules });
    const r = rulesToPending(ctx, 9, () => 'nn', 'dkp-1');
    expect([r.shared, r.personal, r.notSpend, r.over]).toEqual([1, 1, 1, 0]);
    expect(r.batch!.id).toBe('dkp-1');
    expect(r.batch!.ops.map((o) => [o.type, o.after.id, o.after.x ?? o.after.v ?? o.after.ps, o.after.r ?? null])).toEqual([
      ['fin_e', 'nn', 8000, null], ['fin_b', ls[0] && kept(ls[0]).id, 'nn', 'fm'], ['fin_b', kept(ls[1]).id, 'p', 'web'], ['fin_b', kept(ls[2]).id, 'n', 'atm']
    ]);
    expect(rulesToPending({ ...ctx, rules: null }, 9, () => 'nn', 'dkp-2').batch).toBeNull();
  });
});

describe('the precedence as data (suggest.ts)', () => {
  it('one ordered list of named steps and one windows table', () => {
    expect(PRECEDENCE.map((s) => s.name)).toEqual(['settle', 'transfer', 'recurLink', 'recurRecord', 'lookAlike', 'refund', 'rule', 'past']);
    expect(WINDOWS).toEqual({ settle: 3, lookAlike: 3, recur: 5, refund: 60 });
  });
});
