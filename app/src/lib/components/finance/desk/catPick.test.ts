import { describe, expect, it } from 'vitest';
import { catChoices, catOf, notACat } from './catPick.ts';

const CATS = ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Gym', 'Wedding', 'Health', 'Other'];

describe('the category picker (catPick.ts)', () => {
  it('a text names Settings’ category as Settings spells it, none, or the row’s own; anything else is no category', () => {
    expect(['Groceries', ' groceries ', 'ＧＲＯＣＥＲＩＥＳ'].map((t) => catOf(t, CATS))).toEqual(['Groceries', 'Groceries', 'Groceries']);
    expect(['', '  ', 'Uncategorized', 'uncategorized', '未分類'].map((t) => catOf(t, CATS))).toEqual(['', '', '', '', '']);
    expect(catOf('Shopping', CATS)).toBeNull();
    expect(catOf('Groc', CATS)).toBeNull();
    // (the row's own, dropped from Settings since: kept unchanged)
    expect(catOf('Shopping', CATS, 'Shopping')).toBe('Shopping');
    expect(catOf('Transport', CATS, 'Shopping')).toBeNull();
    expect(notACat('Shopping')).toBe('Not a category in Settings: Shopping');
  });

  it('the list: every choice while the text is one (or empty), else those containing it, those starting with it first', () => {
    expect(catChoices('', CATS)).toEqual(['', ...CATS]);
    expect(catChoices('Rent', CATS)).toEqual(['', ...CATS]);
    expect(catChoices('he', CATS)).toEqual(['Health', 'Other']);
    expect(catChoices('ｇｙ', CATS)).toEqual(['Gym']);
    expect(catChoices('zz', CATS)).toEqual([]);
    expect(catChoices('unc', CATS)).toEqual(['']);
    // the row's own a choice; none left out when asked
    expect(catChoices('', CATS, 'Shopping', false)).toEqual([...CATS, 'Shopping']);
  });
});
