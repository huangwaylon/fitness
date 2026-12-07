// A member's import rules (contract/finRules.ts): the shape the record keeps, its limits, and the rule a line gets
// (aliases folded, first match, money in's default). Made-up shops only.
import { describe, expect, it } from 'vitest';
import { memoParts } from './bankMemo.ts';
import { actionText, describeRule, finRulesOf, patternsOf, ruleFor, ruleOf, rulesWith, RULE_PATTERN_MAX, RULE_PATTERNS_MAX, RULES_MAX, type FinRules } from './finRules.ts';
import { validEvent } from './shopCheck.ts';

const rules = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'A:rules',
  rules: [
    { match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' },
    { match: ['WEBSHOP'], set: { v: 'p' }, cat: '買い物' },
    { match: ['MART'], set: { share: 5000 } },
    { match: ['ATM'], set: { v: 'n' } }
  ],
  ...o
});
const R = (o?: Record<string, unknown>): FinRules => finRulesOf(rules(o))!;
const hit = (r: FinRules | null, memo: string, yen = -1000) => ruleFor(r, { shop: memoParts(memo).shop, yen });

describe('finRulesOf', () => {
  it('reads a member’s rules: shared at a split, personal, not spending, a category, money in’s default; the record’s check too', () => {
    expect(finRulesOf(rules())).toEqual(rules());
    expect(finRulesOf(rules({ credit: 'p' }))).toMatchObject({ credit: 'p' });
    expect(finRulesOf({ id: 'B:rules', rules: [] })).toEqual({ id: 'B:rules', rules: [] });
    expect(validEvent('fin_r', rules(), Date.now())).toBe(true);
    expect(validEvent('fin_r', rules({ id: 'G:rules' }), Date.now())).toBe(false);
  });

  it('refuses another id, unknown keys, a bad set, an empty or blank or long pattern, too many, repeats, an unclean category', () => {
    const one = (r: Record<string, unknown>) => rules({ rules: [r] });
    const bad = [
      rules({ id: 'A:other' }), rules({ id: 'rules' }), rules({ extra: 1 }), rules({ credit: 'x' }), rules({ rules: 'x' }),
      one({ match: [], set: { v: 'p' } }), one({ match: ['A'], set: { v: 'x' } }), one({ match: ['A'], set: { share: 10_001 } }),
      one({ match: ['A'], set: { share: 5000, v: 'p' } }), one({ match: ['A'], set: { v: 'p' }, extra: 1 }), one({ match: [''], set: { v: 'p' } }),
      one({ match: [' A'], set: { v: 'p' } }), one({ match: ['・・'], set: { v: 'p' } }), one({ match: ['A', 'A'], set: { v: 'p' } }),
      one({ match: ['x'.repeat(RULE_PATTERN_MAX + 1)], set: { v: 'p' } }), one({ match: Array.from({ length: RULE_PATTERNS_MAX + 1 }, (_, i) => `P${i}`), set: { v: 'p' } }),
      one({ match: ['A'], set: { v: 'p' }, cat: '' }), one({ match: ['A'], set: { v: 'p' }, cat: 'a\nb' }), one({ match: [1], set: { v: 'p' } }),
      rules({ rules: Array.from({ length: RULES_MAX + 1 }, (_, i) => ({ match: [`S${i}`], set: { v: 'p' } })) })
    ];
    for (const d of bad) expect(finRulesOf(d), JSON.stringify(d).slice(0, 120)).toBeNull();
    expect(finRulesOf(rules({ rules: Array.from({ length: RULES_MAX }, (_, i) => ({ match: [`S${i}`], set: { v: 'p' } })) }))).not.toBeNull();
  });
});

describe('ruleFor', () => {
  it('matches the shop folded: romanized and Japanese aliases, any case or width, inside a Visa debit’s memo', () => {
    for (const memo of ['Visaデビット 12 123456 FRESHMART TOGOSHI', 'Visaデビット 12 freshmart', 'ＦＲＥＳＨ　ＭＡＲＴ', 'フレッシュマート戸越店/NFC', 'ふれっしゅまーと'])
      expect(hit(R(), memo), memo).toEqual({ i: 0, set: { share: 8000 }, cat: '食費', why: 'Rule: FRESHMART' });
    expect(hit(R(), 'Visaデビット 12 123456 WEBSHOP.CO.JP')).toEqual({ i: 1, set: { v: 'p' }, cat: '買い物', why: 'Rule: WEBSHOP' });
    expect(hit(R(), 'カフェ')).toBeNull();
    expect(hit(null, 'FRESHMART')).toBeNull();
  });

  it('the first match wins (FRESHMART before MART); the approval number and 参考情報 never match', () => {
    expect(hit(R(), 'FRESHMART')?.why).toBe('Rule: FRESHMART');
    expect(hit(R(), 'CITY MART')?.set).toEqual({ share: 5000 });
    const moved = R({ rules: [...(rules().rules as unknown[])].reverse() });
    expect(hit(moved, 'FRESHMART')?.why).toBe('Rule: MART');
    expect(hit(R(), 'Visaデビット 12 123456 カフェ · ATM')).toBeNull();
  });

  it('money in: a rule if one matches, else the credit default; money out never takes the default', () => {
    expect(hit(R({ credit: 'p' }), '振込 タナカ', 5000)).toEqual({ i: -1, set: { v: 'p' }, cat: '', why: 'Rule: money in' });
    expect(hit(R({ credit: 'n' }), 'FRESHMART', 500)?.why).toBe('Rule: FRESHMART');
    expect(hit(R({ credit: 'p' }), '振込 タナカ', -5000)).toBeNull();
    expect(hit(R(), '振込 タナカ', 5000)).toBeNull();
  });
});

describe('made, said, changed', () => {
  it('ruleOf: patterns typed or listed (either comma, once each), a set, a category; why not in words', () => {
    expect(ruleOf(' FRESHMART, フレッシュマート、FRESHMART ', { share: 8000 }, ' 食費 ')).toEqual(R().rules[0]);
    expect(ruleOf(['WEBSHOP'], { v: 'p' }, '買い物')).toEqual(R().rules[1]);
    expect(patternsOf('a,, b ，c、a')).toEqual(['a', 'b', 'c']);
    expect(ruleOf(' , ', { v: 'p' })).toEqual({ error: 'Name a shop: one or more patterns, comma-separated' });
    expect(ruleOf('・', { v: 'p' })).toEqual({ error: 'A pattern needs letters or digits' });
    expect(ruleOf('A', { share: 10_001 })).toEqual({ error: 'A split is the payer’s %: 0 to 100' });
    // (whatever ruleOf makes, the record keeps)
    const r = ruleOf('CITY MART, シティマート', { v: 'n' });
    expect(finRulesOf({ id: 'A:rules', rules: [r] })).not.toBeNull();
  });

  it('describeRule and actionText: one line a rule', () => {
    expect(R().rules.map(describeRule)).toEqual(['FRESHMART, フレッシュマート → Shared 80 : 20 · 食費', 'WEBSHOP → Personal · 買い物', 'MART → Shared 50 : 50', 'ATM → Not spending']);
    expect(actionText({ v: 'n' })).toBe('Not spending');
  });

  it('rulesWith: added last or first, replaced, deleted, moved, money in set and cleared; out of range or over the limit null', () => {
    const add = { match: ['BAKERY'], set: { v: 'p' as const } };
    expect(rulesWith(null, 'B', { rule: add })).toEqual({ id: 'B:rules', rules: [add] });
    expect(rulesWith(R(), 'A', { rule: add, first: true })!.rules[0]).toEqual(add);
    expect(rulesWith(R(), 'A', { rule: add })!.rules.at(-1)).toEqual(add);
    expect(rulesWith(R(), 'A', { at: 3, rule: add })!.rules.at(-1)).toEqual(add);
    expect(rulesWith(R(), 'A', { at: 0, rule: null })!.rules.map((x) => x.match[0])).toEqual(['WEBSHOP', 'MART', 'ATM']);
    expect(rulesWith(R(), 'A', { move: [0, 1] })!.rules.map((x) => x.match[0])).toEqual(['WEBSHOP', 'FRESHMART', 'MART', 'ATM']);
    expect(rulesWith(R(), 'A', { credit: 'n' })!.credit).toBe('n');
    expect(rulesWith(R({ credit: 'p' }), 'A', { credit: null })!.credit).toBeUndefined();
    for (const ch of [{ at: 9, rule: null }, { at: -1, rule: add }, { move: [3, 4] as [number, number] }, { rule: null }]) expect(rulesWith(R(), 'A', ch), JSON.stringify(ch)).toBeNull();
    const full = finRulesOf({ id: 'A:rules', rules: Array.from({ length: RULES_MAX }, (_, i) => ({ match: [`S${i}`], set: { v: 'p' } })) });
    expect(rulesWith(full, 'A', { rule: add })).toBeNull();
  });
});
