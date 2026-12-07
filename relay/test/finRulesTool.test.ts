// The owner's import-rules tool's pure parts (scripts/fin/rules.ts): a rules file read (the old shape too), add /
// remove from the command line, the preview: a statement staged as the desk stages it, counted by where each line's
// default comes from, each rule's lines, the defaults a proposed file changes, the pending lines no rule names by
// merchant. Made-up rules and shops only.
import { describe, expect, it } from 'vitest';
import { rulesWith, type FinRules } from '../../app/src/lib/contract/finRules.ts';
import type { FinBank } from '../../app/src/lib/contract/finBank.ts';
import type { FinEntry } from '../../app/src/lib/contract/finance.ts';
import { keyStatement, type Statement } from '../../app/src/lib/contract/statement.ts';
import { sonyFutsu, type SourceLine } from '../../app/src/lib/contract/sources/index.ts';
import { changeOf, preview, rulesFile, type PreviewCtx } from '../scripts/fin/rules.ts';

const R: FinRules = {
  id: 'A:rules',
  rules: [{ id: 'r1', match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { id: 'r2', match: ['WEBSHOP'], set: { v: 'p' } }, { id: 'r3', match: [], dir: 'in', set: { v: 'p' } }]
};

describe('a rules file', () => {
  it('reads the export\'s shape (no id, or another\'s: the owner\'s always) as the record keeps it; the old shape (credit) as this one; refuses the rest', () => {
    expect(rulesFile({ rules: R.rules }, 'A')).toEqual(R);
    expect(rulesFile({ id: 'B:rules', rules: [] }, 'A')).toEqual({ id: 'A:rules', rules: [] });
    expect(rulesFile({ rules: [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { match: ['WEBSHOP'], set: { v: 'p' } }], credit: 'p' }, 'A')).toEqual(R);
    for (const v of [[], 'x', { rules: [{ id: 'a', match: [], set: { v: 'p' } }] }, { rules: R.rules, extra: 1 }]) expect(rulesFile(v, 'A'), JSON.stringify(v)).toHaveProperty('error');
  });
});

describe('add and remove from the command line', () => {
  it('add: one action, the patterns comma-separated, a direction, an account, a category, first; why not otherwise', () => {
    expect(changeOf('add', { match: 'CITY MART, シティマート', shared: '5000', cat: '食費' }, R)).toEqual({ rule: { match: ['CITY MART', 'シティマート'], set: { share: 5000 }, cat: '食費' }, first: false });
    expect(changeOf('add', { match: 'BAKERY', personal: true, first: true }, R)).toEqual({ rule: { match: ['BAKERY'], set: { v: 'p' } }, first: true });
    expect(changeOf('add', { match: '給与振込', notSpending: true, in: true, acct: 'sony', first: true }, null)).toEqual({ rule: { match: ['給与振込'], dir: 'in', acct: 'sony', set: { v: 'n' } }, first: true });
    expect(changeOf('add', { in: true, personal: true }, null)).toEqual({ rule: { match: [], dir: 'in', set: { v: 'p' } }, first: false });
    for (const o of [{ match: 'A' }, { match: 'A', personal: true, notSpending: true }, { match: 'A', shared: '80%' }, { match: 'A', shared: '20000' }, { match: ' ', personal: true }, { match: 'A', personal: true, in: true, out: true }, { match: 'A', personal: true, acct: 'visa' }, { match: 'ATM', notSpending: true, cat: '食費' }])
      expect(changeOf('add', o, R), JSON.stringify(o)).toHaveProperty('error');
  });

  it('remove: by list\'s number (1-based), an id, or any pattern, folded; none named', () => {
    expect(changeOf('remove', { which: '2' }, R)).toEqual({ at: 1, rule: null });
    expect(changeOf('remove', { which: 'r3' }, R)).toEqual({ at: 2, rule: null });
    expect(changeOf('remove', { which: 'ふれっしゅまーと' }, R)).toEqual({ at: 0, rule: null });
    for (const which of ['4', '0', 'NOPE', '']) expect(changeOf('remove', { which }, R), which).toHaveProperty('error');
  });
});

describe('the preview', () => {
  let bal = 100_000;
  const L = (row: number, memo: string, yen: number, d = '2026-11-10'): SourceLine => ((bal += yen), { row, d, yen, bal, memo, bad: [] });
  const rows = [
    L(2, 'Visaデビット 01 111111 FRESHMART TOGOSHI', -2480), L(3, 'フレッシュマート戸越店', -1980), L(4, 'Visaデビット 01 222222 FRESHMART', -900),
    L(5, 'Visaデビット 01 333333 WEBSHOP.CO.JP', -3200), L(6, '振込 タナカ', 5000),
    L(7, 'Visaデビット 01 444444 KAEDE BOOKS 2', -1800), L(8, 'Visaデビット 01 444445 KAEDE BOOKS 3', -700), L(9, 'カフェ', -500, '2026-11-11'),
    { row: 10, d: null, yen: null, bal: null, memo: 'bad', bad: ['no date'] }
  ];
  const lines = keyStatement(sonyFutsu, 'A', 'sony', rows);
  const st: Statement = { src: sonyFutsu, acct: 'sony', owner: 'A', lines, other: 0, enc: 'text' };
  const held = (i: number, o: Partial<FinBank>): FinBank => ({ id: lines[i].key!, acct: 'sony', d: lines[i].d!, yen: lines[i].yen!, bal: lines[i].bal, memo: lines[i].memo, ...o });
  const e1: FinEntry = { id: 'e1', k: 'x', d: '2026-11-10', amt: 2480, payer: 'A', ps: 8000, desc: 'FRESHMART', cat: '食費' };
  // a look-alike for the café: the link step (5) before any rule
  const look: FinEntry = { id: 'look', k: 'x', d: '2026-11-11', amt: 500, payer: 'A', ps: 5000, desc: 'Lunch', cat: '' };
  const ctx: PreviewCtx = {
    bank: new Map([held(0, { x: 'e1' }), held(2, { v: 'p' }), held(3, {})].map((b) => [b.id, b])), all: new Map([[e1.id, e1], [look.id, look]]),
    templates: [], config: { split: { A: 5000, B: 5000 } }, names: { A: 'ウェイ', B: 'うめ' }
  };
  it('the stage\'s counts: decided and pending, where each default comes from, each rule\'s lines (decided otherwise counted), the pending no rule names by merchant', () => {
    const p = preview(st, ctx, R);
    expect([p.lines, p.decided, p.pending, p.changed]).toEqual([8, 2, 6, 3]);
    expect(p.from).toEqual({ link: 1, rule: 3, past: 0, default: 2 });
    expect(p.steps).toEqual({ lookAlike: 1, rule: 3 });
    expect(p.rules).toEqual([
      { id: 'r1', text: 'FRESHMART, フレッシュマート → Shared 80 : 20 · 食費', decided: 2, pending: 1, differs: 1 },
      { id: 'r2', text: 'WEBSHOP → Personal', decided: 0, pending: 1, differs: 0 },
      { id: 'r3', text: 'Any money in → Personal', decided: 0, pending: 1, differs: 0 }
    ]);
    expect(p.unmatched).toEqual([{ merchant: 'kaedebooks', shop: 'KAEDE BOOKS 2', n: 2, out: 2, in: 0 }]);
  });

  it('a proposed rule: the pending lines it changes, named no more; no rules: every pending line\'s default its own', () => {
    const next = rulesWith(R, 'A', { rule: { match: ['KAEDE BOOKS'], set: { share: 5000 } } })!;
    const q = preview(st, ctx, next, R);
    expect([q.changed, q.unmatched]).toEqual([2, []]);
    const none = preview(st, ctx, null);
    expect([none.rules, none.from]).toEqual([[], { link: 1, rule: 0, past: 0, default: 5 }]);
  });
});
