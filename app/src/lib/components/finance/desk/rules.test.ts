// The desk's import rules as edited (rules.ts: a form's draft read, patterns comma-separated, the limits; and back)
// and the member's rules changed through the contract (contract/finRules.ts rulesWith). Made-up shops only.
import { describe, expect, it } from 'vitest';
import type { FinRules } from '#lib/contract/finRules.ts';
import { actionText } from '#lib/contract/finRules.ts';
import { draftOf, ruleOfDraft } from './rules.ts';

const R: FinRules = { id: 'A:rules', rules: [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { match: ['WEBSHOP'], set: { v: 'p' } }] };

describe('a rule’s draft', () => {
  it('reads patterns split on either comma, trimmed and once each; shared at a %, personal, not spending; a category', () => {
    expect(ruleOfDraft({ pats: ' FRESHMART, フレッシュマート、FRESHMART ', act: 'share', pct: '80', cat: ' 食費 ' })).toEqual(R.rules[0]);
    expect(ruleOfDraft({ pats: 'WEBSHOP', act: 'p', pct: '', cat: '' })).toEqual(R.rules[1]);
    expect(ruleOfDraft({ pats: 'ATM', act: 'n', pct: '80', cat: '' })).toEqual({ match: ['ATM'], set: { v: 'n' } });
    for (const r of R.rules) expect(ruleOfDraft(draftOf(r))).toEqual(r);
    expect(R.rules.map((r) => actionText(r.set))).toEqual(['Shared 80 : 20', 'Personal']);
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
