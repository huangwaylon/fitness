import { describe, expect, it } from 'vitest';
import { abText, entryTitle, fieldLabel, fieldValue } from './labels.ts';

const names = { A: 'ウェイ', B: 'うめ' };

describe('the desk’s words', () => {
  it('a share exact, never rounded (the old app’s thirds), under the glossary’s 支払った人', () => {
    expect(fieldValue('ps', 3333, names)).toBe('支払った人 33.33%');
    expect(fieldValue('ps', 6000, names)).toBe('支払った人 60%');
    expect(fieldValue('split', { A: 3333, B: 5000 }, names)).toBe('ウェイ 33.33% · うめ 50%');
    expect(abText({ payer: 'A', ps: 3333 })).toBe('33.33 : 66.67');
    expect(abText({ payer: 'B', ps: 3333 })).toBe('66.67 : 33.33');
    expect(abText({ payer: 'A', ps: 6000 })).toBe('60 : 40');
  });
  it('an entry by its date and memo; the table’s column titles', () => {
    expect(entryTitle({ d: '2026-11-01', desc: 'カフェ' })).toBe('2026-11-01 カフェ');
    expect(entryTitle({ d: '2026-11-01', desc: '' })).toBe('2026-11-01 （メモなし）');
    expect(['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'k', 'del', 'bal'].map(fieldLabel)).toEqual(['日付', 'メモ', 'カテゴリー', '支払った人', '分担', '金額', '種別', '状態', '残高']);
  });
});
