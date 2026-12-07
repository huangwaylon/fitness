// The owner's import-rules tool's pure parts (scripts/fin/rules.ts): a rules file read, the diff shown before a write,
// add / remove from the command line, the preview's counts (each rule's lines, the defaults changed, the pending lines
// no rule matches by merchant). Made-up rules and shops only.
import { describe, expect, it } from 'vitest';
import { rulesWith, type FinRules } from '../../app/src/lib/contract/finRules.ts';
import type { FinBank } from '../../app/src/lib/contract/finBank.ts';
import { changeOf, preview, rulesDiff, rulesFile } from '../scripts/fin/rules.ts';
import type { KeyedLine } from '../scripts/fin/sources.ts';

const R: FinRules = {
  id: 'A:rules',
  rules: [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { match: ['WEBSHOP'], set: { v: 'p' } }],
  credit: 'p'
};
let n = 0;
const line = (memo: string, yen: number, d = '2026-11-10'): KeyedLine => ({ row: ++n, d, yen, bal: null, memo, bad: [], key: `A:sony:${d}:${yen}:${n}`, owner: 'A', acct: 'sony' });
const held = (l: KeyedLine, o: Partial<FinBank>): FinBank => ({ id: l.key, acct: 'sony', d: l.d!, yen: l.yen!, bal: null, memo: l.memo, ...o });

describe('a rules file', () => {
  it('reads the export\'s shape (no id, or another\'s: the owner\'s always) as the record keeps it; refuses the rest', () => {
    expect(rulesFile({ rules: R.rules, credit: 'p' }, 'A')).toEqual(R);
    expect(rulesFile({ id: 'B:rules', rules: [] }, 'A')).toEqual({ id: 'A:rules', rules: [] });
    for (const v of [[], 'x', { rules: [{ match: [], set: { v: 'p' } }] }, { rules: R.rules, extra: 1 }]) expect(rulesFile(v, 'A'), JSON.stringify(v)).toHaveProperty('error');
  });
});

describe('the diff before a write', () => {
  it('a rule added, one gone, the order, money in; nothing for the same', () => {
    const add = rulesWith(R, 'A', { rule: { match: ['CITY MART'], set: { v: 'n' } }, first: true })!;
    expect(rulesDiff(R, add)).toEqual(['+ [1] CITY MART → Not spending']);
    expect(rulesDiff(R, rulesWith(R, 'A', { at: 1, rule: null })!)).toEqual(['- [2] WEBSHOP → Personal']);
    expect(rulesDiff(R, rulesWith(R, 'A', { move: [0, 1] })!)).toEqual(['~ the order changed (the first match wins)']);
    expect(rulesDiff(R, rulesWith(R, 'A', { credit: null })!)).toEqual(['~ money in: Personal → none']);
    expect(rulesDiff(null, R)).toEqual(['+ [1] FRESHMART, フレッシュマート → Shared 80 : 20 · 食費', '+ [2] WEBSHOP → Personal', '~ money in: none → Personal']);
    expect(rulesDiff(R, { ...R })).toEqual([]);
  });
});

describe('add and remove from the command line', () => {
  it('add: one action, the patterns comma-separated, a category, first; why not otherwise', () => {
    expect(changeOf('add', { match: 'CITY MART, シティマート', shared: '5000', cat: '食費' }, R)).toEqual({ rule: { match: ['CITY MART', 'シティマート'], set: { share: 5000 }, cat: '食費' }, first: false });
    expect(changeOf('add', { match: 'BAKERY', personal: true, first: true }, R)).toEqual({ rule: { match: ['BAKERY'], set: { v: 'p' } }, first: true });
    expect(changeOf('add', { match: 'ATM', notSpending: true }, null)).toEqual({ rule: { match: ['ATM'], set: { v: 'n' } }, first: false });
    for (const o of [{ match: 'A' }, { match: 'A', personal: true, notSpending: true }, { match: 'A', shared: '80%' }, { match: 'A', shared: '20000' }, { match: ' ', personal: true }]) expect(changeOf('add', o, R), JSON.stringify(o)).toHaveProperty('error');
  });

  it('remove: by list\'s number (1-based) or any pattern, folded; none named', () => {
    expect(changeOf('remove', { which: '2' }, R)).toEqual({ at: 1, rule: null });
    expect(changeOf('remove', { which: 'ふれっしゅまーと' }, R)).toEqual({ at: 0, rule: null });
    for (const which of ['3', '0', 'NOPE', '']) expect(changeOf('remove', { which }, R), which).toHaveProperty('error');
  });
});

describe('the preview', () => {
  it('each rule\'s lines decided and pending (decided otherwise counted), money in\'s default; pending lines no rule names by merchant, most first', () => {
    const ls = [
      line('Visaデビット 01 111111 FRESHMART TOGOSHI', -2480), line('フレッシュマート戸越店', -1980), line('Visaデビット 01 222222 FRESHMART', -900),
      line('Visaデビット 01 333333 WEBSHOP.CO.JP', -3200), line('振込 タナカ', 5000),
      line('Visaデビット 01 444444 KAEDE BOOKS 2', -1800), line('Visaデビット 01 444445 KAEDE BOOKS 3', -700), line('カフェ', -500),
      { ...line('bad', -1), bad: ['no date'] }
    ];
    const bank = new Map([held(ls[0], { x: 'e1' }), held(ls[2], { v: 'p' }), held(ls[3], {})].map((b) => [b.id, b]));
    const p = preview(ls, bank, R);
    expect([p.lines, p.decided, p.pending, p.changed]).toEqual([8, 2, 6, 3]);
    expect(p.rules).toEqual([
      { i: 0, text: 'FRESHMART, フレッシュマート → Shared 80 : 20 · 食費', decided: 2, pending: 1, differs: 1 },
      { i: 1, text: 'WEBSHOP → Personal', decided: 0, pending: 1, differs: 0 },
      { i: -1, text: 'money in → Personal', decided: 0, pending: 1, differs: 0 }
    ]);
    expect(p.unmatched).toEqual([{ merchant: 'kaedebooks', shop: 'KAEDE BOOKS 2', n: 2, out: 2, in: 0 }, { merchant: 'カフエ', shop: 'カフェ', n: 1, out: 1, in: 0 }]);
    // a proposed rule for KAEDE BOOKS: its lines' defaults change, and they're named no more
    const next = rulesWith(R, 'A', { rule: { match: ['KAEDE BOOKS'], set: { v: 'p' } } })!;
    const q = preview(ls, bank, next, R);
    expect([q.changed, q.unmatched.map((u) => u.merchant)]).toEqual([2, ['カフエ']]);
    expect(preview(ls, bank, null).rules).toEqual([]);
  });
});
