// A member's import rules (contract/finRules.ts): the shape the record keeps, its limits, and the rule a line gets
// (aliases folded, first match, money in's default). Made-up shops only.
import { describe, expect, it } from 'vitest';
import { memoParts } from './bankMemo.ts';
import { finRulesOf, ruleFor, RULE_PATTERN_MAX, RULE_PATTERNS_MAX, RULES_MAX, type FinRules } from './finRules.ts';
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
      expect(hit(R(), memo), memo).toEqual({ set: { share: 8000 }, cat: '食費', why: 'Rule: FRESHMART' });
    expect(hit(R(), 'Visaデビット 12 123456 WEBSHOP.CO.JP')).toEqual({ set: { v: 'p' }, cat: '買い物', why: 'Rule: WEBSHOP' });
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
    expect(hit(R({ credit: 'p' }), '振込 タナカ', 5000)).toEqual({ set: { v: 'p' }, cat: '', why: 'Rule: money in' });
    expect(hit(R({ credit: 'n' }), 'FRESHMART', 500)?.why).toBe('Rule: FRESHMART');
    expect(hit(R({ credit: 'p' }), '振込 タナカ', -5000)).toBeNull();
    expect(hit(R(), '振込 タナカ', 5000)).toBeNull();
  });
});
