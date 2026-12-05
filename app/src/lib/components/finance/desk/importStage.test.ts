// The desk's 取り込み, staging (importStage.ts): each row's group (new / excluded before / imported / money in / needs
// review) and Include (off by default; a rule pre-sets it; a look-alike never), the split presets, the reconciliation
// to the yen with the split of what's included, and the commit: the included as entries, ≤ BATCH_MAX ops a batch
// (`dki…`). A re-import is 0 new.
// Synthetic rows.
import { describe, expect, it } from 'vitest';
import type { FinEntry, FinRule } from '#lib/contract/finance.ts';
import { ledgerOf } from '#lib/finance/ledger.ts';
import { parseTable } from '#lib/contract/statement.ts';
import { srcRows } from './importFormats.ts';
import { entryOfStaged, fingerprint, IMPORT_SPLIT, importBatches, importOps, inView, LIKE_DAYS, reconcile, SPLIT_PRESETS, stage, type Edit, type Staged, type StageOptions, type View } from './importStage.ts';
import { BATCH_MAX, type Batch } from './batches.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const RULES: FinRule[] = [{ p: 'ドラッグ', m: 'own', cat: 'Household' }, { p: '振込 ハナコ', m: 'settle' }, { p: 'ATM', m: 'skip' }];
const OPTS: StageOptions = { format: 'bank', payer: 'A', share: IMPORT_SPLIT, rules: [], useRules: true };
const LINES = [
  bank('2026年9月1日', 'ミドリ商店', 1500, 98500), bank('2026年9月2日', 'ドラッグ アオバ', 800, 97700), bank('2026年9月3日', '振込 ハナコ', 20000, 77700),
  bank('2026年9月4日', 'ATM', 10000, 67700), bank('2026年9月5日', 'サクラ食堂', 1200, 66500), bank('2026年9月31日', 'ミドリ商店', 300, 66200),
  bank('2026年9月6日', '給与', '', 266200, 200000)
];
const src = (lines = LINES) => srcRows('bank', parseTable(lines.join('\n')), { names }).rows;
const none = new Map<string, FinEntry>();
const groups = (s: Staged[]) => s.map((r) => [r.group, r.inc]);
/** The record after a commit's batches (entries and marks), over `before`. */
function after(batches: Batch[], before: { type: string; d: Record<string, unknown> }[] = []) {
  return ledgerOf([...before, ...batches.flatMap((b) => b.ops.map((o) => ({ type: o.type, d: o.after })))]);
}

describe('staging a bank statement', () => {
  it('nothing included by default, every debit at 80 : 20 paid by the viewer; money in apart; a bad date to review', () => {
    const s = stage(src(), OPTS, new Map(), none);
    expect(groups(s)).toEqual([['new', false], ['new', false], ['new', false], ['new', false], ['new', false], ['bad', false], ['credit', false]]);
    expect(s.slice(0, 5).every((r) => r.e.ps === 8000 && r.e.payer === 'A' && r.e.k === 'x')).toBe(true);
    expect(s[5].why).toMatch(/Date unreadable/);
    expect(s[6].why).toMatch(/Money in/);
    expect(SPLIT_PRESETS).toEqual([8000, 10000, 5000]);
  });

  it('a rule pre-sets a row (included at its split and category, or excluded), and stays overridable', () => {
    const s = stage(src(), { ...OPTS, rules: RULES }, new Map(), none);
    expect(s.slice(0, 5).map((r) => [r.inc, r.e.k, r.e.ps, r.e.cat, r.why])).toEqual([
      [false, 'x', 8000, '', ''], [true, 'x', 10000, 'Household', 'Rule “ドラッグ”'], [true, 's', 0, '', 'Rule “振込 ハナコ”'], [false, 'x', 8000, '', 'Rule “ATM”: skip'], [false, 'x', 8000, '', '']
    ]);
    const o = stage(src(), { ...OPTS, rules: RULES }, new Map<number, Edit>([[1, { inc: false }], [3, { inc: true }]]), none);
    expect([o[1].inc, o[3].inc]).toEqual([false, true]);
  });

  it('edits: Include, a preset, the payer, a category; the date fixed leaves review; money in never includable', () => {
    const edits = new Map<number, Edit>([[0, { inc: true, ps: 5000 }], [1, { inc: false, payer: 'B', cat: 'Food' }], [5, { d: '2026-09-30' }], [6, { inc: true }]]);
    const s = stage(src(), OPTS, edits, none);
    expect(s[0]).toMatchObject({ inc: true, e: { ps: 5000 } });
    expect(s[1]).toMatchObject({ inc: false, e: { payer: 'B', ps: 8000, cat: 'Food' } });
    expect(s[5]).toMatchObject({ group: 'new', inc: false, e: { d: '2026-09-30' } });
    expect(s[6]).toMatchObject({ group: 'credit', inc: false });
    expect(stage(src(), OPTS, new Map([[5, { d: '2026-13-01' }]]), none)[5]).toMatchObject({ group: 'bad', why: 'Date as YYYY-MM-DD' });
  });

  it('the views: New, Included and the groups apart', () => {
    const s = stage(src(), OPTS, new Map<number, Edit>([[0, { inc: true }], [1, { inc: false }]]), none);
    const n = (v: View) => s.filter((r) => inView(r, v)).length;
    expect((['new', 'in', 'before', 'dup', 'credit', 'bad'] as View[]).map(n)).toEqual([5, 1, 0, 0, 1, 1]);
  });

  it('a look-alike (same day, yen and memo, folded) flagged with its entry, never pre-set; the same row twice in a file', () => {
    const typed: FinEntry = { id: 'phone-1', k: 'x', d: '2026-09-05', amt: 1200, payer: 'B', ps: 5000, desc: 'さくら食堂', cat: '' };
    expect(fingerprint('2026-09-05', 1200, 'サクラ 食堂')).toBe(fingerprint(typed.d, typed.amt, typed.desc));
    const s = stage(src(), { ...OPTS, rules: [{ p: 'サクラ', m: 'share' }] }, new Map(), new Map([['phone-1', typed]]));
    expect(s[4]).toMatchObject({ group: 'new', inc: false, like: 'phone-1', why: 'Rule “サクラ”' });
    const twice = srcRows('export', parseTable('日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID\n2026-09-01,a,F,ウェイ,100,0,1,支出,,0,x\n2026-09-02,b,F,ウェイ,100,0,2,支出,,0,x'), { names }).rows;
    expect(stage(twice, { ...OPTS, format: 'export', useRules: false }, new Map(), none).map((r) => [r.group, r.why])).toEqual([['new', ''], ['dup', 'The same row twice in the file']]);
  });

  it('a look-alike typed by hand: the same yen within LIKE_DAYS, any memo (the nearest); never a bank row, a deleted one or another yen', () => {
    const hand = (id: string, d: string, amt = 1200, o: Partial<FinEntry> = {}): [string, FinEntry] => [id, { id, k: 'x', d, amt, payer: 'B', ps: 5000, desc: 'lunch', cat: '', ...o }];
    const like = (...es: [string, FinEntry][]) => stage(src(), { ...OPTS, rules: [{ p: 'サクラ', m: 'share' }] }, new Map(), new Map(es))[4];
    expect(LIKE_DAYS).toBe(3);
    // (サクラ食堂 ¥1,200 on 2026-09-05)
    expect(like(hand('far', '2026-09-01'), hand('near', '2026-09-07'), hand('nearer', '2026-09-04'))).toMatchObject({ like: 'nearer', inc: false });
    expect(like(hand('edge', '2026-09-08')).like).toBe('edge');
    expect(like(hand('late', '2026-09-09'), hand('yen', '2026-09-05', 1201), hand('gone', '2026-09-05', 1200, { del: 1 }), hand('886313e1-3b8a-5372-9b90-0c9aee199e5d', '2026-09-05')))
      .toMatchObject({ like: null, inc: true });
    expect(like(hand('next-month', '2026-10-05')).like).toBeNull();
  });
});

describe('the reconciliation', () => {
  it('debits = included + excluded + excluded before + imported to the yen; the split of what is included, the balance after', () => {
    const edits = new Map<number, Edit>([[0, { inc: true }], [2, { inc: true, ps: 10000 }], [4, { inc: true, ps: 5000 }]]);
    const r = reconcile(stage(src(), OPTS, edits, none), [], 'A');
    expect(r.debits).toEqual({ n: 6, yen: 33800, unknown: 0 });
    expect([r.inc, r.out, r.before, r.dup, r.bad, r.credits]).toEqual([{ n: 3, yen: 22700 }, { n: 2, yen: 10800 }, { n: 0, yen: 0 }, { n: 0, yen: 0 }, { n: 1, yen: 300 }, { n: 1, yen: 200000 }]);
    expect(r.balanced).toBe(false);
    // 1,500 at 80 : 20 (A 1,200, B 300), 20,000 at 100 : 0, 1,200 at 50 : 50
    expect([r.mine, r.theirs, r.netAfter]).toEqual([1200 + 20000 + 600, 300 + 600, 900]);
    // (B's view: the same split, the other way round)
    expect([reconcile(stage(src(), OPTS, edits, none), [], 'B').mine]).toEqual([900]);
    expect(reconcile(stage(src(), OPTS, new Map([[5, { d: '2026-09-30' }]]), none), [], 'A').balanced).toBe(true);
    // an amount edited off the statement's: no longer balanced
    expect(reconcile(stage(src(), OPTS, new Map([[5, { d: '2026-09-30' }], [0, { amt: 1600 }]]), none), [], 'A').balanced).toBe(false);
    // an amount unread (a fraction) and fixed by hand: the statement's debit is the one typed
    const frac = srcRows('bank', parseTable(bank('2026年9月1日', 'ミドリ商店', '1500.5', 1)), { names }).rows;
    const f = stage(frac, OPTS, new Map(), none);
    expect([f[0].group, reconcile(f, [], 'A').debits.unknown]).toEqual(['bad', 1]);
    const ff = stage(frac, OPTS, new Map([[0, { amt: 1500 }]]), none);
    expect([ff[0].group, reconcile(ff, [], 'A').balanced]).toEqual(['new', true]);
  });
});

describe('the commit and the next statement', () => {
  const fixed = new Map<number, Edit>([[5, { d: '2026-09-30' }]]);
  it('the included as entries; the same statement again: the imported rows dup, 0 to write', () => {
    const s = stage(src(), OPTS, new Map<number, Edit>([...fixed, [0, { inc: true }], [4, { inc: true }]]), none);
    expect(importOps(s).map((o) => o.type)).toEqual(['fin_e', 'fin_e']);
    const rec = after(importBatches(s, () => 'dki1'));
    const again = stage(src(), OPTS, new Map(), rec.all);
    expect([again[0].group, again[4].group]).toEqual(['dup', 'dup']);
    expect(importOps(again)).toEqual([]);
  });

  it('≤ BATCH_MAX ops a batch, `dki…` ids, labels naming the part and the entries', () => {
    const lines = Array.from({ length: BATCH_MAX + 4 }, (_, i) => bank('2026年9月1日', `ミドリ商店${i}`, 100 + i, 10_000 - i));
    const rows = srcRows('bank', parseTable(lines.join('\n')), { names }).rows;
    const s = stage(rows, OPTS, new Map(rows.map((_, i) => [i, { inc: i !== 0 }])), none);
    let k = 0;
    const b = importBatches(s, () => `dki${k++}`);
    expect(b.map((x) => [x.id, x.label, x.ops.length])).toEqual([['dki0', `Import 1/2 (${BATCH_MAX})`, BATCH_MAX], ['dki1', 'Import 2/2 (3)', 3]]);
    expect(b[0].ops[0]).toMatchObject({ type: 'fin_e', before: null, after: { desc: 'ミドリ商店1', amt: 101, payer: 'A', ps: 8000, cat: '', k: 'x' } });
    expect(entryOfStaged(s[1])).toEqual(b[0].ops[0].after);
  });
});
