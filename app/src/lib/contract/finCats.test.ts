import { describe, expect, it } from 'vitest';
import { catsNamed, unknownCat } from './finCats.ts';

const CATS = ['Groceries', 'Dining', 'Rent'];
const entry = (cat: string) => ({ id: 'e1', k: 'x', d: '2026-12-01', amt: 1000, payer: 'A', ps: 5000, desc: '', cat });

describe('categories from Settings alone (finCats.ts)', () => {
  it('the categories each type names: an entry’s, a cost’s, a personal line’s, each rule’s', () => {
    expect(catsNamed('fin_e', entry('Dining'))).toEqual(['Dining']);
    expect(catsNamed('fin_e', entry(''))).toEqual([]);
    expect(catsNamed('fin_t', { cat: 'Rent' })).toEqual(['Rent']);
    expect(catsNamed('fin_b', { v: 'p', cat: 'Dining' })).toEqual(['Dining']);
    expect(catsNamed('fin_b', { v: 'n', cat: 'Dining' })).toEqual([]);
    expect(catsNamed('fin_r', { rules: [{ cat: 'Dining' }, {}, 'junk', { cat: 'Gym' }] })).toEqual(['Dining', 'Gym']);
    expect(catsNamed('fin_c', { cats: ['x'] })).toEqual([]);
    expect(catsNamed('fin_e', null)).toEqual([]);
  });

  it('a new row or a change to a category Settings lacks is refused; the row’s own unchanged kept', () => {
    expect(unknownCat('fin_e', entry('Shopping'), null, CATS)).toBe('Shopping');
    expect(unknownCat('fin_e', entry('Dining'), null, CATS)).toBeNull();
    expect(unknownCat('fin_e', entry(''), null, CATS)).toBeNull();
    expect(unknownCat('fin_e', { ...entry('Shopping'), amt: 2000 }, entry('Shopping'), CATS)).toBeNull();
    expect(unknownCat('fin_e', entry('Transport'), entry('Shopping'), CATS)).toBe('Transport');
    expect(unknownCat('fin_r', { rules: [{ cat: 'Shopping' }, { cat: 'Gym' }] }, { rules: [{ cat: 'Shopping' }] }, CATS)).toBe('Gym');
    expect(unknownCat('fin_b', { v: 'p', cat: 'Shopping' }, { v: 'p', cat: 'Shopping' }, CATS)).toBeNull();
  });
});
