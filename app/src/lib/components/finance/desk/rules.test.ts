// The desk's import rules as edited (rules.ts: a form's draft read, patterns comma-separated, a direction, the limits;
// and back) and Make a rule's draft from a staged line (draftFromLine: an included recurring month is a shared rule).
// Made-up shops only.
import { describe, expect, it } from 'vitest';
import type { RuleBody } from '#lib/contract/finRules.ts';
import { actionText } from '#lib/contract/finRules.ts';
import type { StagedLine } from '#lib/finance/import/types.ts';
import { changeRows, draftFromLine, draftOf, ruleOfDraft } from './rules.ts';

describe('History of the rules (changeRows)', () => {
  const c = (before: object | null, after: object) => ({ seq: 1, at: '', who: 'A', type: 'fin_r' as const, id: 'A:rules', g: null, kind: 'edit' as const, before: before as Record<string, unknown> | null, after: after as Record<string, unknown>, fields: [], net: 0 });
  it('rule by rule: added, changed', () => {
    const old = { id: 'A:rules', rules: [{ id: 'r1', match: ['WEBSHOP'], set: { v: 'p' } }, { id: 'r2', match: [], dir: 'in', set: { v: 'p' } }] };
    const now = { id: 'A:rules', rules: [{ id: 'r3', match: ['給与振込'], dir: 'in', set: { v: 'n' } }, { id: 'r1', match: ['WEBSHOP'], set: { v: 'p' }, cat: '買い物' }, { id: 'r2', match: [], dir: 'in', set: { v: 'p' } }] };
    expect(changeRows(c(old, now), { A: 'ウェイ', B: 'うめ' }).map((r) => [r.label, r.now])).toEqual([
      ['Added', '[1] Money in: 給与振込 → Not spending'], ['Changed', '[2] WEBSHOP → Personal → WEBSHOP → Personal · 買い物']
    ]);
  });
});

const R: RuleBody[] = [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: '食費' }, { match: ['WEBSHOP'], set: { v: 'p' } }];

describe('a rule’s draft', () => {
  it('reads patterns split on either comma, trimmed and once each; shared at a %, personal, not spending; a category; a direction', () => {
    expect(ruleOfDraft({ pats: ' FRESHMART, フレッシュマート、FRESHMART ', dir: '', act: 'share', pct: '80', cat: ' 食費 ' })).toEqual(R[0]);
    expect(ruleOfDraft({ pats: 'WEBSHOP', dir: '', act: 'p', pct: '', cat: '' })).toEqual(R[1]);
    expect(ruleOfDraft({ pats: 'ATM', dir: '', act: 'n', pct: '80', cat: '食費' })).toEqual({ match: ['ATM'], set: { v: 'n' } });
    expect(ruleOfDraft({ pats: '', dir: 'in', act: 'p', pct: '80', cat: '' })).toEqual({ match: [], dir: 'in', set: { v: 'p' } });
    for (const r of [...R, { match: ['給与振込'], dir: 'in' as const, set: { v: 'n' as const } }]) expect(ruleOfDraft(draftOf(r))).toEqual(r);
    expect(R.map((r) => actionText(r.set))).toEqual(['Shared 80 : 20', 'Personal']);
  });

  it('says why not: no pattern (and no direction), too many or too long, nothing to match, a split out of range', () => {
    const err = (pats: string, pct = '80') => (ruleOfDraft({ pats, dir: '', act: 'share', pct, cat: '' }) as { error?: string }).error;
    expect(err(' , ')).toMatch(/^Name a shop/);
    expect(err(Array.from({ length: 11 }, (_, i) => `S${i}`).join(','))).toMatch(/^10 patterns/);
    expect(err('x'.repeat(41))).toMatch(/^A pattern is 40 characters/);
    expect(err('・')).toBe('A pattern needs letters or digits');
    expect(err('OK', '120')).toMatch(/^A split/);
  });
});

describe('Make a rule (draftFromLine)', () => {
  const line = (o: Partial<StagedLine>): Pick<StagedLine, 'memo' | 'yen' | 'state' | 'included' | 'act' | 'offAs' | 'entry'> =>
    ({ memo: 'Visaデビット 12 123456 FRESHMART', yen: -1200, state: 'new', included: false, act: { k: 'new' }, offAs: 'p', entry: { desc: 'FRESHMART', cat: '食費', ps: 6000 }, ...o });
  it('an included new entry, or an included recurring month (the bug: it made a personal rule), is shared at its split', () => {
    expect(draftFromLine(line({ included: true }), 8000)).toEqual({ pats: 'FRESHMART', dir: '', act: 'share', pct: '60', cat: '食費' });
    expect(draftFromLine(line({ memo: '口座振替 家賃', included: true, act: { k: 'recur', tpl: 'rent', month: '2026-11' } }), 8000)).toEqual({ pats: '口座振替 家賃', dir: '', act: 'share', pct: '60', cat: '食費' });
  });
  it('left out: personal with its category, not spending without; money in names money in alone', () => {
    expect(draftFromLine(line({}), 8000)).toEqual({ pats: 'FRESHMART', dir: '', act: 'p', pct: '80', cat: '食費' });
    expect(draftFromLine(line({ memo: '給与振込 カブシキガイシャレイ', yen: 300_000, offAs: 'n' }), 8000)).toEqual({ pats: '給与振込 カブシキガイシャレイ', dir: 'in', act: 'n', pct: '80', cat: '' });
    // (a pending line counts as included only while reviewable)
    expect(draftFromLine(line({ included: true, state: 'decided' }), 8000).act).toBe('p');
  });
});
