// The desk's 取り込み, reading (contract/statement.ts, importFormats.ts, importRules.ts): bytes to text (UTF-8, Shift_JIS, or
// refused), CSV and TSV cells, dates and yen as statements print them, the formats told apart, a generic table's
// mapping guessed, each format's rows, the ids (the old bank script's UUID v5: the same row, the same id), the rules'
// folding and order. Synthetic rows only: made-up shops and amounts.
import { describe, expect, it } from 'vitest';
import { decodeBytes, delimOf, parseTable, readDate, readYen } from '#lib/contract/statement.ts';
import { detectFormat, guessMapping, mapKey, srcRows, uuid5 } from './importFormats.ts';
import { loose, matchRule, ruleOutcome, rulesOk, ruleWith } from './importRules.ts';
import { exportTable, toCsv } from './exportRows.ts';
import type { FinRule } from '#lib/contract/finance.ts';

const names = { A: 'ウェイ', B: 'うめ' };
/** A line of the bank's export: date, shop, JPY, in, out, balance, note. */
const bank = (d: string, shop: string, out: string | number, bal: string | number, note = '', inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal), note].join('\t');

describe('bytes to text', () => {
  it('UTF-8 (its BOM dropped), Shift_JIS converted, anything else refused with why', () => {
    expect(decodeBytes(new TextEncoder().encode('﻿日付,メモ'))).toEqual({ text: '日付,メモ', enc: 'utf-8' });
    // 「日付,ミドリ商店」 in Shift_JIS
    const sjis = Uint8Array.from([0x93, 0xfa, 0x95, 0x74, 0x2c, 0x83, 0x7e, 0x83, 0x68, 0x83, 0x8a, 0x8f, 0xa4, 0x93, 0x58]);
    expect(decodeBytes(sjis)).toEqual({ text: '日付,ミドリ商店', enc: 'shift_jis' });
    const junk = decodeBytes(Uint8Array.from([0xff, 0xff, 0xfd, 0x80]));
    expect('error' in junk && junk.error).toMatch(/UTF-8 or Shift_JIS/);
  });
});

describe('cells', () => {
  it('CSV: quotes, doubled quotes, commas and line breaks in a cell, CRLF, blank lines dropped', () => {
    expect(parseTable('a,"b, c","say ""hi""",\r\n\r\n"two\nlines",x,,\n')).toEqual([['a', 'b, c', 'say "hi"', ''], ['two\nlines', 'x', '', '']]);
  });
  it('TSV, and the bank export with its tabs as four spaces (eight: an empty cell between)', () => {
    expect(delimOf('a\tb\nc\td')).toBe('\t');
    expect(parseTable('a\t"b\tc"\t\nd\te\tf')).toEqual([['a', 'b\tc', ''], ['d', 'e', 'f']]);
    expect(delimOf('2026年9月1日    ミドリ商店    JPY        1500    98500')).toBe('spaces');
    expect(parseTable('2026年9月1日    ミドリ商店    JPY        1500    98500')).toEqual([['2026年9月1日', 'ミドリ商店', 'JPY', '', '1500', '98500']]);
  });
  it('dates as written: ISO, slashes, dots, 年月日, compact, full-width, with a time; never off the calendar', () => {
    for (const s of ['2026-09-01', '2026/9/1', '2026.09.01', '2026年9月1日', '20260901', '２０２６年９月１日', '2026-09-01 12:30', '2026-09-01T03:00:00Z'])
      expect(readDate(s), s).toBe('2026-09-01');
    for (const s of ['2026年9月31日', '2026-02-29', '9/1', 'soon', '']) expect(readDate(s), s).toBeNull();
  });
  it('yen as printed: ¥, 円, commas, full-width, the bank\'s zero decimals; negatives; a real fraction or junk refused', () => {
    expect(readYen('1,200')).toEqual({ yen: 1200, neg: false });
    expect(readYen('￥１，２００')).toEqual({ yen: 1200, neg: false });
    expect(readYen('1200円')).toEqual({ yen: 1200, neg: false });
    expect(readYen('1480.000000')).toEqual({ yen: 1480, neg: false });
    for (const s of ['-500', '−500', '△500', '▲500', '(500)', '¥-500']) expect(readYen(s), s).toEqual({ yen: 500, neg: true });
    expect(readYen('')).toBeNull();
    expect(readYen('12.50')).toMatchObject({ error: expect.stringMatching(/fraction/) });
    expect(readYen('1,20')).toMatchObject({ error: expect.stringMatching(/unreadable/) });
    expect(readYen('USD 5')).toMatchObject({ error: expect.any(String) });
    // another currency is 要確認, never yen
    for (const c of ['$1,200', '€30', '£5', 'US$12', '₩5000', '1200 EUR']) expect(readYen(c), c).toEqual({ error: `Amount in another currency (${c})` });
    expect(readYen('JPY 1,200')).toEqual({ yen: 1200, neg: false });
  });
});

describe('formats', () => {
  it('tells apart the export, a bank export, anything else (a date / description / amount table, with its header or without, generic)', () => {
    expect(detectFormat(parseTable('日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID'))).toBe('export');
    expect(detectFormat(parseTable('date\tdescription\tamount\tcategory\tpayer_share\tdeleted_at\tid'))).toBe('generic');
    expect(detectFormat(parseTable('2026-09-01\tパン\t300\tFood\t0.8\t\tabc-1'))).toBe('generic');
    expect(detectFormat(parseTable(['取引明細', bank('2026年9月1日', 'ミドリ商店', 1500, 98500)].join('\n')))).toBe('bank');
    expect(detectFormat(parseTable('取引日,摘要,お支払金額,お預り金額,残高\n2026/09/01,ミドリ商店,1500,,98500'))).toBe('generic');
  });

  it('a generic table\'s mapping from its names (出金 before 金額, 入金 apart); none named: date, memo, amount', () => {
    const t = parseTable('取引日,摘要,お支払金額,お預り金額,残高');
    expect(guessMapping(t)).toEqual({ header: true, map: { d: 0, desc: 1, amt: 2, credit: 3, bal: 4, cat: -1, payer: -1, ps: -1, id: -1 } });
    expect(guessMapping(parseTable('2026/09/01,パン,300'))).toMatchObject({ header: false, map: { d: 0, desc: 1, amt: 2 } });
    expect(mapKey(t, true)).toBe(['取引日', '摘要', 'お支払金額', 'お預り金額', '残高'].join('\u001f'));
    // a headerless table's first row is money: never a key kept on the device
    expect(mapKey(parseTable('2026-11-01,スーパー,3200'), false)).toBeNull();
  });

  it('the bank export (the old script\'s parse_line): debits, a credit, JPY only, the bank\'s decimals, a fraction refused, the note', () => {
    const t = parseTable([
      '入出金明細', bank('2026年9月1日', 'Visa デビット 1234 5678 ミドリ商店', 1500, 98500), bank('2026年9月2日', 'サクラ食堂', '1400.000000', 97100, '昼'),
      bank('2026年9月3日', '給与', '', 297100, '', 200000), ['2026年9月4日', 'Example Mart', 'USD', '', '12', '100'].join('\t'), bank('2026年9月5日', 'カフェ', '480.5', 96000)
    ].join('\n'));
    const { rows, other } = srcRows('bank', t, { names });
    expect(other).toBe(1);
    expect(rows.map((r) => [r.n, r.d, r.desc, r.amt, r.credit, r.bad.length])).toEqual([
      [2, '2026-09-01', 'ミドリ商店', 1500, false, 0], [3, '2026-09-02', 'サクラ食堂 · 昼', 1400, false, 0], [4, '2026-09-03', '給与', 200000, true, 0],
      [5, '2026-09-04', 'Example Mart', 12, false, 1], [6, '2026-09-05', 'カフェ', null, false, 1]
    ]);
    expect(rows[3].bad[0]).toMatch(/Amount in USD, not yen/);
    expect(rows[4].bad[0]).toMatch(/fraction/);
    expect(rows[1].text).toBe('サクラ食堂 昼');
  });

  it('the bank\'s own CSV (取引日, 摘要, 参考情報, 通貨, 預入額, 引出額, 差引残高), and the same rows pasted from a sheet with Notes and Balance after: the same ids, the note kept, a balance never in the memo', () => {
    const head = '"取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"';
    const csv = [head, '"2026年9月1日","Visa デビット 1234 ミドリ商店","ﾐﾄﾞﾘ","JPY","","1,500","98,500"', '"2026年9月2日","利息","","JPY","12","","98,512"'].join('\r\n');
    const a = srcRows('bank', parseTable(csv), { names });
    expect(detectFormat(parseTable(csv))).toBe('bank');
    expect([a.other, a.rows.map((r) => [r.d, r.desc, r.amt, r.credit, r.bad.length])]).toEqual([1, [['2026-09-01', 'ミドリ商店 ミドリ', 1500, false, 0], ['2026-09-02', '利息', 12, true, 0]]]);
    const sheet = [`${head},"Notes","Balance"`, '"2026年9月1日","Visa デビット 1234 ミドリ商店","ﾐﾄﾞﾘ","JPY","","1,500","98,500","groceries","-300"', '"2026年9月2日","利息","","JPY","12","","98,512","","-300"'].join('\n');
    const b = srcRows('bank', parseTable(sheet), { names });
    expect(b.rows.map((r) => r.id)).toEqual(a.rows.map((r) => r.id));
    expect(b.rows.map((r) => [r.desc, r.amt, r.bad.length])).toEqual([['ミドリ商店 ミドリ · groceries', 1500, 0], ['利息', 12, 0]]);
  });

  it('ids: the old script\'s UUID v5 of date|description|debit|balance|n, the same on every read; repeats counted', () => {
    // (Python: uuid.uuid5(uuid.UUID('6ba7b810-9dad-11d1-80b4-00c04fd430c8'), 'python.org'), the RFC's namespace example)
    expect(uuid5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    const text = [bank('2026年9月1日', 'ミドリ商店', 300, 1000), bank('2026年9月1日', 'ミドリ商店', 300, 1000), bank('2026年9月1日', 'ミドリ商店', 300, 700)].join('\n');
    const ids = srcRows('bank', parseTable(text), { names }).rows.map((r) => r.id);
    expect(ids[0]).toBe(uuid5('2026-09-01|ミドリ商店|300|1000|1'));
    expect(ids[1]).toBe(uuid5('2026-09-01|ミドリ商店|300|1000|2'));
    expect(new Set(ids).size).toBe(3);
    expect(srcRows('bank', parseTable(text), { names }).rows.map((r) => r.id)).toEqual(ids);
  });

  it('the export round trip: the payer by name, A\'s percent as the payer\'s share, 精算, 削除, the id', () => {
    const t = parseTable([
      '﻿日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID', '2026-09-01,パン,Food,うめ,30,70,300,支出,,0,e-1',
      '2026-09-02,精算,,ウェイ,0,100,5000,精算,,0,e-2', '2026-09-03,"a, b",Food,ウェイ,50,50,"1,000",支出,削除,0,e-3'
    ].join('\r\n').replace(/^﻿/, ''));
    const { rows } = srcRows('export', t, { names });
    expect(rows.map((r) => [r.n, r.payer, r.ps, r.k, r.del, r.id, r.amt, r.desc])).toEqual([
      [2, 'B', 7000, 'x', false, 'e-1', 300, 'パン'], [3, 'A', 0, 's', false, 'e-2', 5000, '精算'], [4, 'A', 5000, 'x', true, 'e-3', 1000, 'a, b']
    ]);
  });

  it('the English export (the desk\'s now) round trips the same: a settlement, a deleted row, the share', () => {
    const settled = { id: 'e-2', d: '2026-09-02', desc: 'Settle', cat: '', payer: 'A' as const, ps: 0, amt: 5000, k: 's' as const };
    const gone = { id: 'e-3', d: '2026-09-03', desc: 'a, b', cat: 'Food', payer: 'B' as const, ps: 7000, amt: 1000, k: 'x' as const, del: 5 };
    const t = parseTable(toCsv(exportTable([settled, gone], names, new Map())).replace(/^﻿/, ''));
    expect(t[0].slice(0, 4)).toEqual(['Date', 'Memo', 'Category', 'Paid by']);
    expect(detectFormat(t)).toBe('export');
    const { rows } = srcRows('export', t, { names });
    expect(rows.map((r) => [r.payer, r.ps, r.k, r.del, r.id, r.amt, r.desc, r.cat])).toEqual([['A', 0, 's', false, 'e-2', 5000, 'Settle', ''], ['B', 7000, 'x', true, 'e-3', 1000, 'a, b', 'Food']]);
  });

  it('the export read back keeps a formula-like memo or category as it was (the export\'s leading \' dropped)', () => {
    const e = { id: 'e-9', d: '2026-09-04', desc: '=SUM(A1)', cat: '-返金', payer: 'A' as const, ps: 5000, amt: 400, k: 'x' as const };
    const csv = toCsv(exportTable([e], names, new Map([['e-9', -200]])));
    expect(csv).toContain("'=SUM(A1)");
    const { rows } = srcRows('export', parseTable(csv.replace(/^\ufeff/, '')), { names });
    expect(rows.map((r) => [r.desc, r.cat, r.amt, r.ps, r.id])).toEqual([['=SUM(A1)', '-返金', 400, 5000, 'e-9']]);
  });

  it('a generic table by its mapping: money out and money in apart, a negative amount money in, full-width', () => {
    const t = parseTable('取引日,摘要,お支払金額,お預り金額,残高\n2026/09/01,ミドリ商店,"1,500",,98500\n2026/09/02,返金,,500,99000\n２０２６/９/３,パン,-300,,98700');
    const { map, header } = guessMapping(t);
    const { rows } = srcRows('generic', t, { names, map, header });
    expect(rows.map((r) => [r.n, r.d, r.amt, r.credit, r.bad])).toEqual([[2, '2026-09-01', 1500, false, []], [3, '2026-09-02', 500, true, []], [4, '2026-09-03', 300, true, []]]);
  });
});

describe('rules', () => {
  const R = (p: string, m: FinRule['m'], o: Partial<FinRule> = {}): FinRule => ({ p, m, ...o });
  it('fold: width, case, hiragana and small kana, dashes kept apart from nothing, spaces and dots gone', () => {
    expect(loose('ﾐﾄﾞﾘ ｼｮｳﾃﾝ')).toBe(loose('みどり　しょうてん'));
    expect(loose('example mart')).toBe('EXAMPLEMART');
    expect(loose('オーケー')).not.toBe(loose('オケ'));
    expect(loose('ｷｯﾃ')).toBe(loose('キツテ'));
  });
  it('first match wins, a range narrows a rule, an amount unread meets no range', () => {
    const rules = [R('ミドリ', 'own', { min: 10_000 }), R('ミドリ', 'share', { cat: 'Food' }), R('ATM', 'skip')];
    expect(matchRule(rules, 'ﾐﾄﾞﾘ商店', 500)).toBe(1);
    expect(matchRule(rules, 'みどり商店', 12_000)).toBe(0);
    expect(matchRule(rules, 'ミドリ商店', null)).toBe(1);
    expect(matchRule(rules, '引出 atm', 1)).toBe(2);
    expect(matchRule(rules, 'サクラ食堂', 1)).toBe(-1);
  });
  it('what a rule makes: own 100 %, shared at its share or the default, settle 0, skip; none: shared 未分類', () => {
    const share = (p: 'A' | 'B') => (p === 'A' ? 8000 : 5000);
    expect(ruleOutcome(R('x', 'own', { cat: 'Food' }), 'A', share)).toEqual({ kind: 'x', payer: 'A', ps: 10000, cat: 'Food' });
    expect(ruleOutcome(R('x', 'share', { payer: 'B' }), 'A', share)).toEqual({ kind: 'x', payer: 'B', ps: 5000, cat: '' });
    expect(ruleOutcome(R('x', 'share', { ps: 6000 }), 'A', share)).toMatchObject({ ps: 6000 });
    expect(ruleOutcome(R('x', 'settle'), 'A', share)).toMatchObject({ kind: 's', ps: 0, cat: '' });
    expect(ruleOutcome(R('x', 'skip'), 'A', share).kind).toBe('skip');
    expect(ruleOutcome(undefined, 'A', share)).toEqual({ kind: 'x', payer: 'A', ps: 8000, cat: '' });
  });
  it('the form\'s edit of a rule: unset and blank fields dropped (a blank pattern kept, to be refused), a share on a shared rule only, an exact one kept', () => {
    expect(ruleWith(R('x', 'share', { cat: 'Food' }), { cat: undefined, ps: 3333 })).toEqual({ p: 'x', m: 'share', ps: 3333 });
    expect(ruleWith(R('x', 'share', { ps: 3333, min: 5 }), { m: 'own', min: undefined })).toEqual({ p: 'x', m: 'own' });
    expect(ruleWith(R('x', 'own'), { p: '' })).toEqual({ p: '', m: 'own' });
    expect(rulesOk([R('x', 'own'), R('y', 'skip', { min: 5, max: 5 })])).toBe(true);
    expect(rulesOk([R('  ', 'own')])).toBe(false);
    expect(rulesOk([R('x', 'own', { min: 6, max: 5 })])).toBe(false);
  });
});
