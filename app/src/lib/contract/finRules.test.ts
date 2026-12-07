// A member's import rules (contract/finRules.ts): the shape the record keeps (ids, a direction, an account, no
// category on not spending; the old shape read, never written), its limits, the rule a line gets (aliases folded, first
// match, a direction's default), the changes and their diff rule by rule. Made-up shops only.
import { describe, expect, it } from 'vitest';
import { memoParts } from './bankMemo.ts';
import { actionText, describeRule, finRulesOf, finRulesRead, newRuleId, patternsOf, ruleFor, ruleOf, rulesDiff, rulesWith, RULE_PATTERN_MAX, RULE_PATTERNS_MAX, RULES_MAX, type FinRules } from './finRules.ts';
import { validEvent } from './shopCheck.ts';

const rules = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'A:rules',
  rules: [
    { id: 'r1', match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' },
    { id: 'r2', match: ['WEBSHOP'], set: { v: 'p' }, cat: '買い物' },
    { id: 'r3', match: ['MART'], set: { share: 5000 } },
    { id: 'r4', match: ['ATM'], set: { v: 'n' } }
  ],
  ...o
});
const R = (o?: Record<string, unknown>): FinRules => finRulesOf(rules(o))!;
const hit = (r: FinRules | null, memo: string, yen = -1000) => ruleFor(r, { shop: memoParts(memo).shop, yen, acct: 'sony' });

describe('finRulesOf', () => {
  it('reads a member’s rules: ids, shared at a split, personal, not spending, a category, a direction, an account; the record’s check too', () => {
    expect(finRulesOf(rules())).toEqual(rules());
    const dirs = rules({ rules: [{ id: 'x1', match: ['給与振込'], dir: 'in', set: { v: 'n' } }, { id: 'x2', match: [], dir: 'in', acct: 'sony', set: { v: 'p' } }] });
    expect(finRulesOf(dirs)).toEqual(dirs);
    expect(finRulesOf({ id: 'B:rules', rules: [] })).toEqual({ id: 'B:rules', rules: [] });
    expect(validEvent('fin_r', rules(), Date.now())).toBe(true);
    expect(validEvent('fin_r', rules({ id: 'G:rules' }), Date.now())).toBe(false);
  });

  it('refuses another id, unknown keys, the old shape (credit, no ids), repeated ids, a bad set, patterns none without a direction, blank, long, too many, repeats; a category on not spending', () => {
    const one = (r: Record<string, unknown>) => rules({ rules: [{ id: 'r1', ...r }] });
    const bad = [
      rules({ id: 'A:other' }), rules({ id: 'rules' }), rules({ extra: 1 }), rules({ credit: 'p' }), rules({ rules: 'x' }),
      rules({ rules: [{ match: ['A'], set: { v: 'p' } }] }), rules({ rules: [{ id: 'r1', match: ['A'], set: { v: 'p' } }, { id: 'r1', match: ['B'], set: { v: 'p' } }] }),
      one({ id: 'r 1', match: ['A'], set: { v: 'p' } }), one({ match: [], set: { v: 'p' } }), one({ match: ['A'], dir: 'both', set: { v: 'p' } }), one({ match: ['A'], acct: 'visa', set: { v: 'p' } }),
      one({ match: ['A'], set: { v: 'x' } }), one({ match: ['A'], set: { share: 10_001 } }),
      one({ match: ['A'], set: { share: 5000, v: 'p' } }), one({ match: ['A'], set: { v: 'p' }, extra: 1 }), one({ match: [''], set: { v: 'p' } }),
      one({ match: [' A'], set: { v: 'p' } }), one({ match: ['・・'], set: { v: 'p' } }), one({ match: ['A', 'A'], set: { v: 'p' } }),
      one({ match: ['x'.repeat(RULE_PATTERN_MAX + 1)], set: { v: 'p' } }), one({ match: Array.from({ length: RULE_PATTERNS_MAX + 1 }, (_, i) => `P${i}`), set: { v: 'p' } }),
      one({ match: ['A'], set: { v: 'p' }, cat: '' }), one({ match: ['A'], set: { v: 'p' }, cat: 'a\nb' }), one({ match: [1], set: { v: 'p' } }), one({ match: ['A'], set: { v: 'n' }, cat: '食費' }),
      rules({ rules: Array.from({ length: RULES_MAX + 1 }, (_, i) => ({ id: `r${i}`, match: [`S${i}`], set: { v: 'p' } })) })
    ];
    for (const d of bad) expect(finRulesOf(d), JSON.stringify(d).slice(0, 120)).toBeNull();
    expect(finRulesOf(rules({ rules: Array.from({ length: RULES_MAX }, (_, i) => ({ id: `r${i}`, match: [`S${i}`], set: { v: 'p' } })) }))).not.toBeNull();
  });

  it('finRulesRead: this shape as it is; the old one (credit, no ids) as this one: ids r1…, credit a last money-in rule, a not-spending category dropped', () => {
    expect(finRulesRead(rules())).toEqual(rules());
    const old = { id: 'A:rules', rules: [{ match: ['FRESHMART'], set: { share: 8000 }, cat: '食費' }, { match: ['ATM'], set: { v: 'n' }, cat: 'x' }], credit: 'p' };
    expect(finRulesRead(old)).toEqual({ id: 'A:rules', rules: [{ id: 'r1', match: ['FRESHMART'], set: { share: 8000 }, cat: '食費' }, { id: 'r2', match: ['ATM'], set: { v: 'n' } }, { id: 'r3', match: [], dir: 'in', set: { v: 'p' } }] });
    expect(finRulesRead({ id: 'A:rules', rules: [] , credit: 'n' })!.rules).toEqual([{ id: 'r1', match: [], dir: 'in', set: { v: 'n' } }]);
    expect(finRulesOf(finRulesRead(old)! as unknown as Record<string, unknown>)).not.toBeNull();
    for (const d of [{ ...old, credit: 'x' }, { ...old, id: 'G:rules' }, { id: 'A:rules', rules: [{ match: [], set: { v: 'p' } }] }]) expect(finRulesRead(d), JSON.stringify(d)).toBeNull();
  });
});

describe('ruleFor', () => {
  it('matches the shop folded: romanized and Japanese aliases, any case or width, inside a Visa debit’s memo', () => {
    for (const memo of ['Visaデビット 12 123456 FRESHMART TOGOSHI', 'Visaデビット 12 freshmart', 'ＦＲＥＳＨ　ＭＡＲＴ', 'フレッシュマート戸越店/NFC', 'ふれっしゅまーと'])
      expect(hit(R(), memo), memo).toEqual({ id: 'r1', i: 0, set: { share: 8000 }, cat: '食費', why: 'Rule: FRESHMART' });
    expect(hit(R(), 'Visaデビット 12 123456 WEBSHOP.CO.JP')).toEqual({ id: 'r2', i: 1, set: { v: 'p' }, cat: '買い物', why: 'Rule: WEBSHOP' });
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

  it('a direction names money in or out alone; no patterns: every line of it (the money-in default, after the rules before it); an account its own', () => {
    const r = finRulesOf({ id: 'A:rules', rules: [
      { id: 'pay', match: ['給与振込'], dir: 'in', set: { v: 'n' } },
      { id: 'shop', match: ['FRESHMART'], set: { share: 8000 } },
      { id: 'in', match: [], dir: 'in', set: { v: 'p' } },
      { id: 'other', match: ['ATM'], acct: 'sony', set: { v: 'n' } }
    ] })!;
    expect(hit(r, '給与振込 カブシキガイシャレイ', 300_000)).toMatchObject({ id: 'pay', why: 'Rule: 給与振込' });
    expect(hit(r, '給与振込 カブシキガイシャレイ', -300)).toBeNull();
    expect(hit(r, 'FRESHMART', 500)).toMatchObject({ id: 'shop' });
    expect(hit(r, '振込 タナカ', 5000)).toEqual({ id: 'in', i: 2, set: { v: 'p' }, cat: '', why: 'Rule: money in' });
    expect(hit(r, '振込 タナカ', -5000)).toBeNull();
    expect(hit(r, 'ATM')).toMatchObject({ id: 'other' });
  });
});

describe('made, said, changed', () => {
  it('ruleOf: patterns typed or listed (either comma, once each), a set, a category, a direction; why not in words', () => {
    const { id: _a, ...r1 } = R().rules[0], { id: _b, ...r2 } = R().rules[1];
    expect(ruleOf(' FRESHMART, フレッシュマート、FRESHMART ', { share: 8000 }, ' 食費 ')).toEqual(r1);
    expect(ruleOf(['WEBSHOP'], { v: 'p' }, '買い物')).toEqual(r2);
    expect(ruleOf('', { v: 'p' }, '', { dir: 'in' })).toEqual({ match: [], dir: 'in', set: { v: 'p' } });
    expect(patternsOf('a,, b ，c、a')).toEqual(['a', 'b', 'c']);
    expect(ruleOf(' , ', { v: 'p' })).toHaveProperty('error', expect.stringMatching(/^Name a shop/));
    expect(ruleOf('・', { v: 'p' })).toEqual({ error: 'A pattern needs letters or digits' });
    expect(ruleOf('A', { share: 10_001 })).toEqual({ error: 'A split is the payer’s %: 0 to 100' });
    expect(ruleOf('ATM', { v: 'n' }, '食費')).toEqual({ error: 'Not spending has no category' });
    // (whatever ruleOf makes, the record keeps once rulesWith gives it an id)
    const r = ruleOf('CITY MART, シティマート', { v: 'n' }) as Exclude<ReturnType<typeof ruleOf>, { error: string }>;
    expect(rulesWith(null, 'A', { rule: r })).not.toBeNull();
  });

  it('describeRule and actionText: one line a rule', () => {
    expect(R().rules.map(describeRule)).toEqual(['FRESHMART, フレッシュマート → Shared 80 : 20 · 食費', 'WEBSHOP → Personal · 買い物', 'MART → Shared 50 : 50', 'ATM → Not spending']);
    expect(describeRule({ match: ['給与振込'], dir: 'in', set: { v: 'n' } })).toBe('Money in: 給与振込 → Not spending');
    expect(describeRule({ match: [], dir: 'in', acct: 'sony', set: { v: 'p' } })).toBe('Any money in (sony) → Personal');
    expect(actionText({ v: 'n' })).toBe('Not spending');
  });

  it('rulesWith: added last or first (a new id), replaced (its id kept), deleted, moved; out of range or over the limit null', () => {
    const add = { match: ['BAKERY'], set: { v: 'p' as const } };
    expect(newRuleId(R().rules)).toBe('r5');
    expect(newRuleId([{ id: 'pay' }])).toBe('r1');
    expect(rulesWith(null, 'B', { rule: add })).toEqual({ id: 'B:rules', rules: [{ id: 'r1', ...add }] });
    expect(rulesWith(R(), 'A', { rule: add, first: true })!.rules[0]).toEqual({ id: 'r5', ...add });
    expect(rulesWith(R(), 'A', { rule: add })!.rules.at(-1)).toEqual({ id: 'r5', ...add });
    expect(rulesWith(R(), 'A', { at: 3, rule: add })!.rules.at(-1)).toEqual({ id: 'r4', ...add });
    expect(rulesWith(R(), 'A', { at: 0, rule: null })!.rules.map((x) => x.match[0])).toEqual(['WEBSHOP', 'MART', 'ATM']);
    expect(rulesWith(R(), 'A', { move: [0, 1] })!.rules.map((x) => x.id)).toEqual(['r2', 'r1', 'r3', 'r4']);
    for (const ch of [{ at: 9, rule: null }, { at: -1, rule: add }, { move: [3, 4] as [number, number] }, { rule: null }]) expect(rulesWith(R(), 'A', ch), JSON.stringify(ch)).toBeNull();
    const full = finRulesOf({ id: 'A:rules', rules: Array.from({ length: RULES_MAX }, (_, i) => ({ id: `r${i}`, match: [`S${i}`], set: { v: 'p' } })) });
    expect(rulesWith(full, 'A', { rule: add })).toBeNull();
  });

  it('rulesDiff: rule by rule by id (added, gone, changed), then the order; nothing for the same', () => {
    expect(rulesDiff(R(), rulesWith(R(), 'A', { rule: { match: ['CITY MART'], set: { v: 'n' } }, first: true }))).toEqual(['+ [1] CITY MART → Not spending']);
    expect(rulesDiff(R(), rulesWith(R(), 'A', { at: 1, rule: null }))).toEqual(['- [2] WEBSHOP → Personal · 買い物']);
    expect(rulesDiff(R(), rulesWith(R(), 'A', { at: 3, rule: { match: ['ATM'], dir: 'out', set: { v: 'n' } } }))).toEqual(['~ [4] ATM → Not spending → Money out: ATM → Not spending']);
    expect(rulesDiff(R(), rulesWith(R(), 'A', { move: [0, 1] }))).toEqual(['~ the order changed (the first match wins)']);
    expect(rulesDiff(null, { id: 'A:rules', rules: [R().rules[3]] })).toEqual(['+ [1] ATM → Not spending']);
    expect(rulesDiff(R(), { ...R() })).toEqual([]);
  });
});
