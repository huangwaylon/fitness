// The desk's import rules as edited (rules.ts): a form's draft read (patterns comma-separated, the limits), back, and
// the member's rules changed (added, first, replaced, moved, deleted, money in's default). Made-up shops only.
import { describe, expect, it } from 'vitest';
import type { FinRules } from '#lib/contract/finRules.ts';
import { actText, draftOf, ruleOfDraft, rulesWith } from './rules.ts';

const R: FinRules = { id: 'A:rules', rules: [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { match: ['WEBSHOP'], set: { v: 'p' } }] };

describe('a rule’s draft', () => {
  it('reads patterns split on either comma, trimmed and once each; shared at a %, personal, not spending; a category', () => {
    expect(ruleOfDraft({ pats: ' FRESHMART, フレッシュマート、FRESHMART ', act: 'share', pct: '80', cat: ' 食費 ' })).toEqual(R.rules[0]);
    expect(ruleOfDraft({ pats: 'WEBSHOP', act: 'p', pct: '', cat: '' })).toEqual(R.rules[1]);
    expect(ruleOfDraft({ pats: 'ATM', act: 'n', pct: '80', cat: '' })).toEqual({ match: ['ATM'], set: { v: 'n' } });
    for (const r of R.rules) expect(ruleOfDraft(draftOf(r))).toEqual(r);
    expect(R.rules.map(actText)).toEqual(['Shared 80 : 20', 'Personal']);
  });

  it('says why not: no pattern, too many or too long, nothing to match, a split out of range', () => {
    const err = (pats: string, pct = '80') => (ruleOfDraft({ pats, act: 'share', pct, cat: '' }) as { error?: string }).error;
    expect(err(' , ')).toMatch(/^Name a shop/);
    expect(err(Array.from({ length: 11 }, (_, i) => `S${i}`).join(','))).toMatch(/^10 patterns/);
    expect(err('x'.repeat(41))).toMatch(/^A pattern is 40 characters/);
    expect(err('・')).toBe('A pattern needs letters or digits');
    expect(err('OK', '120')).toMatch(/^A split/);
  });
});

describe('the member’s rules changed', () => {
  const add = { match: ['CITY MART'], set: { share: 5000 } };
  it('added last or first, replaced, moved, deleted; money in’s default set and cleared; none to start', () => {
    expect(rulesWith(null, 'A', { rule: add })).toEqual({ id: 'A:rules', rules: [add] });
    expect(rulesWith(R, 'A', { rule: add, first: true })!.rules[0]).toEqual(add);
    expect(rulesWith(R, 'A', { rule: add })!.rules.at(-1)).toEqual(add);
    expect(rulesWith(R, 'A', { at: 1, rule: add })!.rules).toEqual([R.rules[0], add]);
    expect(rulesWith(R, 'A', { at: 0, rule: null })!.rules).toEqual([R.rules[1]]);
    expect(rulesWith(R, 'A', { move: [0, 1] })!.rules).toEqual([R.rules[1], R.rules[0]]);
    expect(rulesWith(R, 'A', { move: [1, 2] })).toBeNull();
    expect(rulesWith(R, 'A', { credit: 'p' })).toEqual({ ...R, credit: 'p' });
    expect(rulesWith({ ...R, credit: 'p' }, 'A', { credit: null })).toEqual(R);
    expect(rulesWith(null, 'B', { credit: 'n' })).toEqual({ id: 'B:rules', rules: [], credit: 'n' });
  });

  it('past 200 rules: null (nothing sent)', () => {
    const full: FinRules = { id: 'A:rules', rules: Array.from({ length: 200 }, (_, i) => ({ match: [`S${i}`], set: { v: 'p' as const } })) };
    expect(rulesWith(full, 'A', { rule: add })).toBeNull();
  });
});
