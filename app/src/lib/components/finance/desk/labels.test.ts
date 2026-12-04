import { afterEach, describe, expect, it } from 'vitest';
import { applyLocale } from '#lib/i18n/state.svelte.ts';
import { abText, entryTitle, fieldLabel, fieldValue, monthWord } from './labels.ts';

const names = { A: 'ウェイ', B: 'うめ' };

afterEach(() => applyLocale('ja'));

describe('the desk’s words', () => {
  it('a share exact, never rounded (the old app’s thirds), under the glossary’s 支払った人', () => {
    expect(fieldValue('ps', 3333, names)).toBe('支払った人 33.33%');
    expect(fieldValue('ps', 6000, names)).toBe('支払った人 60%');
    expect(fieldValue('split', { A: 3333, B: 5000 }, names)).toBe('ウェイ 33.33% · うめ 50%');
    expect(abText({ payer: 'A', ps: 3333 })).toBe('33.33 : 66.67');
    expect(abText({ payer: 'B', ps: 3333 })).toBe('66.67 : 33.33');
    expect(abText({ payer: 'A', ps: 6000 })).toBe('60 : 40');
  });
  it('an entry by its date and memo (the desk’s English); the table’s column titles in the app’s language', () => {
    expect(entryTitle({ d: '2026-11-01', desc: 'カフェ' })).toBe('2026-11-01 カフェ');
    expect(entryTitle({ d: '2026-11-01', desc: '' })).toBe('2026-11-01 (no memo)');
    const cols = ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'k', 'del', 'bal'];
    expect(cols.map(fieldLabel)).toEqual(['日付', 'メモ', 'カテゴリー', '支払った人', '分担', '金額', '種別', '状態', '残高']);
    applyLocale('en');
    expect(cols.map(fieldLabel)).toEqual(['Date', 'Memo', 'Category', 'Paid by', 'Share', 'Amount', 'Type', 'Status', 'Balance']);
  });
  it('the desk’s values in English: the share, the kind, the state, months', () => {
    applyLocale('en');
    expect(fieldValue('ps', 3333, names)).toBe('Payer 33.33%');
    expect(fieldValue('k', 's', names)).toBe('Settlement');
    expect(fieldValue('del', null, names)).toBe('Active');
    expect(fieldValue('del', 1, names)).toBe('Deleted');
    expect(fieldValue('months', [3, 9], names)).toBe('Mar · Sep');
    expect(fieldValue('months', [], names)).toBe('Every month');
    expect(fieldValue('amt', null, names)).toBe('Varies');
    expect(monthWord(12)).toBe('Dec');
    applyLocale('ja');
    expect(fieldValue('months', [3, 9], names)).toBe('3月・9月');
  });
});
