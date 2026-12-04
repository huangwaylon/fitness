// The desk's 取り込み, staging (importStage.ts): each row's status (OK / 要確認 / 重複 / スキップ) from the file, the rules
// and the edits; duplicates by id, inside the file and by fingerprint (taken anyway on asking); a re-import all 重複;
// the reconciliation to the yen and the balance after; the commit's batches (≤ BATCH_MAX each, `dki…`). Synthetic rows.
import { describe, expect, it } from 'vitest';
import type { FinEntry, FinRule } from '#lib/contract/finance.ts';
import { parseTable } from './importParse.ts';
import { srcRows } from './importFormats.ts';
import { entryOfStaged, fingerprint, importBatches, reconcile, stage, type Edit, type StageOptions } from './importStage.ts';
import { BATCH_MAX } from './batches.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const RULES: FinRule[] = [{ p: 'ミドリ', m: 'share', cat: 'Food' }, { p: 'ドラッグ', m: 'own', cat: 'Household' }, { p: '振込 ハナコ', m: 'settle' }, { p: 'ATM', m: 'skip' }];
const OPTS: StageOptions = { format: 'bank', payer: 'A', share: (p) => (p === 'A' ? 8000 : 5000), rules: RULES, useRules: true };
const STATEMENT = [
  bank('2026年9月1日', 'ミドリ商店', 1500, 98500), bank('2026年9月2日', 'ドラッグ アオバ', 800, 97700), bank('2026年9月3日', '振込 ハナコ', 20000, 77700),
  bank('2026年9月4日', 'ATM', 10000, 67700), bank('2026年9月5日', 'サクラ食堂', 1200, 66500), bank('2026年9月31日', 'ミドリ商店', 300, 66200),
  bank('2026年9月6日', '給与', '', 266200, 200000)
].join('\n');
const src = () => srcRows('bank', parseTable(STATEMENT), { names }).rows;
const none = new Map<string, FinEntry>();

describe('staging a bank statement', () => {
  it('the rules decide each debit; no rule: shared 未分類 at the default, flagged; a credit and a skip rule skipped; a bad date 要確認', () => {
    const s = stage(src(), OPTS, new Map(), none);
    expect(s.map((r) => [r.status, r.kind, r.e.ps, r.e.cat, r.rule])).toEqual([
      ['ok', 'x', 8000, 'Food', 0], ['ok', 'x', 10000, 'Household', 1], ['ok', 's', 0, '', 2], ['skip', 'skip', 8000, '', 3],
      ['ok', 'x', 8000, '', -1], ['bad', 'x', 8000, 'Food', 0], ['skip', 'skip', 8000, '', null]
    ]);
    expect(s[4].why).toBe('No rule: shared');
    expect(s[5].why).toMatch(/Date unreadable/);
    expect(s[6].why).toMatch(/Money in/);
  });

  it('edits: the date fixed makes it OK; kind, payer, share, category set by hand; スキップ by hand', () => {
    const edits = new Map<number, Edit>([[5, { d: '2026-09-30' }], [4, { kind: 'skip' }], [0, { payer: 'B' }], [1, { ps: 5000, cat: 'Food' }], [2, { kind: 'x' }]]);
    const s = stage(src(), OPTS, edits, none);
    expect(s[5]).toMatchObject({ status: 'ok', e: { d: '2026-09-30' } });
    expect(s[4]).toMatchObject({ status: 'skip', why: 'Skipped by hand' });
    // (B paid: the shared rule's default, B's own)
    expect(s[0].e).toMatchObject({ payer: 'B', ps: 5000 });
    expect(s[1].e).toMatchObject({ ps: 5000, cat: 'Food' });
    expect(s[2]).toMatchObject({ kind: 'x', e: { k: 'x', ps: 8000 } });
    expect(stage(src(), OPTS, new Map([[5, { d: '2026-13-01' }]]), none)[5]).toMatchObject({ status: 'bad', why: 'Date as YYYY-MM-DD' });
    // money in stays out, whatever 種別 a person (or a bulk set over a selection) gives it: never an OK row the
    // reconciliation leaves uncounted
    const credit = stage(src(), OPTS, new Map([[6, { kind: 'x' }]]), none);
    expect(credit[6]).toMatchObject({ status: 'skip', kind: 'skip', why: 'Money in (not imported)' });
    expect(importBatches(credit, () => 'dki').flatMap((b) => b.ops.map((o) => o.after.id))).not.toContain(credit[6].e.id);
  });

  it('a re-import: every row committed is 重複 by its id (deleted ones too), nothing OK; skips stay skips', () => {
    const first = stage(src(), OPTS, new Map([[5, { d: '2026-09-30' }]]), none);
    const all = new Map(first.filter((r) => r.status === 'ok').map((r) => [r.e.id, entryOfStaged(r)]));
    all.set(first[0].e.id, { ...entryOfStaged(first[0]), del: 1e12 });
    const again = stage(src(), OPTS, new Map(), all);
    expect(again.map((r) => r.status)).toEqual(['dup', 'dup', 'dup', 'skip', 'dup', 'dup', 'skip']);
    expect(again[0].why).toBe('Same ID already recorded (deleted)');
    expect(again.filter((r) => r.status === 'ok')).toHaveLength(0);
  });

  it('a fingerprint duplicate (same day, yen and memo, folded) taken only on asking; the same id twice in a file', () => {
    const typed: FinEntry = { id: 'phone-1', k: 'x', d: '2026-09-05', amt: 1200, payer: 'B', ps: 5000, desc: 'さくら食堂', cat: '' };
    expect(fingerprint('2026-09-05', 1200, 'サクラ 食堂')).toBe(fingerprint(typed.d, typed.amt, typed.desc));
    const s = stage(src(), OPTS, new Map(), new Map([['phone-1', { ...typed, desc: 'サクラ食堂' }]]));
    expect(s[4]).toMatchObject({ status: 'dup', forcible: true, why: 'An entry with the same date, amount and memo exists' });
    expect(stage(src(), OPTS, new Map([[4, { force: true }]]), new Map([['phone-1', { ...typed, desc: 'サクラ食堂' }]]))[4].status).toBe('ok');
    const twice = srcRows('export', parseTable('日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID\n2026-09-01,a,F,ウェイ,100,0,1,支出,,0,x\n2026-09-02,b,F,ウェイ,100,0,2,支出,,0,x'), { names }).rows;
    expect(stage(twice, { ...OPTS, format: 'export', useRules: false }, new Map(), none).map((r) => [r.status, r.why])).toEqual([['ok', ''], ['dup', 'Same ID twice in the file']]);
  });
});

describe('the reconciliation', () => {
  it('debits = OK + スキップ + 重複 to the yen, 要確認 unaccounted; credits apart; the balance after', () => {
    const s = stage(src(), OPTS, new Map(), none);
    const r = reconcile(s, []);
    expect(r.debits).toEqual({ n: 6, yen: 33800, unknown: 0 });
    expect([r.ok, r.skip, r.dup, r.bad, r.credits]).toEqual([{ n: 4, yen: 23500 }, { n: 1, yen: 10000 }, { n: 0, yen: 0 }, { n: 1, yen: 300 }, { n: 1, yen: 200000 }]);
    expect(r.balanced).toBe(false);
    const fixed = reconcile(stage(src(), OPTS, new Map([[5, { d: '2026-09-30' }]]), none), []);
    expect(fixed.balanced).toBe(true);
    // B owes A: 20 % of 1,500 (300), 20 % of 1,200 (240), 20 % of 300 (60); A's settlement of 20,000 to B: B owes 20,000 more
    expect([fixed.netNow, fixed.netAfter]).toEqual([0, 300 + 0 + 20000 + 240 + 60]);
    // an amount edited off the statement's: no longer balanced
    expect(reconcile(stage(src(), OPTS, new Map([[5, { d: '2026-09-30' }], [0, { amt: 1600 }]]), none), []).balanced).toBe(false);
    // an amount unread (a fraction) and fixed by hand: the statement's debit is the one typed
    const frac = srcRows('bank', parseTable(bank('2026年9月1日', 'ミドリ商店', '1500.5', 1)), { names }).rows;
    const f = stage(frac, OPTS, new Map(), none);
    expect([f[0].status, reconcile(f, []).debits.unknown]).toEqual(['bad', 1]);
    const ff = stage(frac, OPTS, new Map([[0, { amt: 1500 }]]), none);
    expect([ff[0].status, reconcile(ff, []).balanced]).toEqual(['ok', true]);
  });
});

describe('the commit', () => {
  it('OK rows only, ≤ BATCH_MAX a batch, `dki…` ids, labels naming the part', () => {
    const lines = Array.from({ length: BATCH_MAX + 4 }, (_, i) => bank('2026年9月1日', `ミドリ商店${i}`, 100 + i, 10_000 - i));
    const s = stage(srcRows('bank', parseTable(lines.join('\n')), { names }).rows, OPTS, new Map([[0, { kind: 'skip' }]]), none);
    let k = 0;
    const b = importBatches(s, () => `dki${k++}`);
    expect(b.map((x) => [x.id, x.label, x.ops.length])).toEqual([['dki0', `Import 1/2 (${BATCH_MAX})`, BATCH_MAX], ['dki1', 'Import 2/2 (3)', 3]]);
    expect(b[0].ops[0]).toMatchObject({ type: 'fin_e', before: null, after: { desc: 'ミドリ商店1', amt: 101, payer: 'A', ps: 8000, cat: 'Food', k: 'x' } });
    expect(importBatches(s.slice(0, 3), () => 'dkiX').map((x) => x.label)).toEqual(['Import (2)']);
  });
});
