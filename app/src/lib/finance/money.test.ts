// The money readers (finance/money.ts, ported from the shared-expense app's money tests): what a person types read as
// whole yen, a share as a fraction and as basis points (exact or reported), yen shown and summed (the split itself:
// contract/finance.test.ts).
import { describe, expect, it } from 'vitest';
import { formatYen, parseDay, parseShare, parseYen, percentBp, sumYen } from './money.ts';

describe('parseYen: what a person actually types', () => {
  it('reads plain integers', () => {
    expect([parseYen('1250'), parseYen('0'), parseYen('1')]).toEqual([1250, 0, 1]);
  });

  it('rounds a typed decimal half up on its first digit', () => {
    expect(parseYen('1250.4')).toBe(1250);
    expect(parseYen('1250.5')).toBe(1251);
    expect(parseYen('1250.49')).toBe(1250);
    expect(parseYen('0.49')).toBe(0);
    expect(parseYen('0.5')).toBe(1);
  });

  it('reads a bank export’s six-decimal amounts, and a keyboard’s sloppy shapes', () => {
    expect(parseYen('1400.000000')).toBe(1400);
    expect(parseYen('.5')).toBe(1);
    expect(parseYen('.4')).toBe(0);
    expect(parseYen('1250.')).toBe(1250);
  });

  it('strips spaces and currency signs, the fullwidth yen too', () => {
    for (const s of [' ¥1250 ', '￥1250', '$1250', '1250 ¥', '1 250', '1 250']) expect(parseYen(s), s).toBe(1250);
  });

  it('reads a comma before one or two digits as decimal, before three as grouping', () => {
    expect(parseYen('42,10')).toBe(42);
    expect(parseYen('42,50')).toBe(43);
    expect(parseYen(',5')).toBe(1);
    expect(parseYen('1,234')).toBe(1234);
    expect(parseYen('1,234,567')).toBe(1234567);
  });

  it('takes the last separator as the decimal one when both kinds appear', () => {
    expect(parseYen('1,234.56')).toBe(1235);
    expect(parseYen('1.234,56')).toBe(1235);
    expect(parseYen('1.234,49')).toBe(1234);
  });

  it('answers null for malformed grouping, junk, negatives, exponents and too many digits', () => {
    for (const bad of ['12,34,567', '1,2345,678', ',,5', '', '   ', 'abc', '12a5', '.', null, undefined, {}, [], '-1250', '−1250', -1250, 1e21, 1e-7, NaN, Infinity, '99999999999999']) {
      expect(parseYen(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(parseYen(1250.5)).toBe(1251);
    expect(parseYen('9999999999999')).toBe(9999999999999);
    expect(parseYen('0000000000000001')).toBe(1);
  });
});

describe('what a Japanese keyboard types (its default: full-width digits, ￥, ，, ．, ％)', () => {
  it('reads an amount as its ASCII would read', () => {
    for (const [typed, yen] of [['１２００', 1200], ['￥１，２００', 1200], ['１２００．５', 1201], ['　１２００　', 1200], ['１,２００', 1200]] as const) expect(parseYen(typed), typed).toBe(yen);
    for (const bad of ['－１２００', '１２ｏ００', '１ｅ３']) expect(parseYen(bad), bad).toBeNull();
  });
  it('reads a share as its ASCII would read', () => {
    expect([parseShare('８０'), parseShare('８０％'), parseShare('０．５'), parseShare('３０％')]).toEqual([0.8, 0.8, 0.5, 0.3]);
    expect(parseShare('０，５')).toBeNull();
  });
  it('a share typed (percentBp: a percent to two decimals, or the split as the desk shows it) and a day of the month 1–31', () => {
    expect(['３０', ' 30 ', '30%', '３０％', '0', '100', '33.33', '60 : 40', '６０：４０', '33.33 : 66.67', '60%:40%'].map(percentBp)).toEqual([3000, 3000, 3000, 3000, 0, 10_000, 3333, 6000, 6000, 3333, 6000]);
    for (const bad of ['', '101', '-1', '50.555', '1e2', 'x', '0x10', '1000', '%', '60 :', ': 40', '60 : x', '100.01']) expect(percentBp(bad), bad).toBeNull();
    expect([parseDay('１'), parseDay('31'), parseDay(' ２７ ')]).toEqual([1, 31, 27]);
    for (const bad of ['', '0', '32', '1.5', '１日', '-1', '001']) expect(parseDay(bad), bad).toBeNull();
  });
});

describe('parseShare', () => {
  it('reads a fraction as a fraction, above 1 or with a % as a percentage', () => {
    expect([parseShare('0.5'), parseShare(0.8), parseShare('80'), parseShare('1'), parseShare('0'), parseShare('80%')]).toEqual([0.5, 0.8, 0.8, 1, 0, 0.8]);
    expect([parseShare('1%'), parseShare('0.5%'), parseShare('100%'), parseShare(2)]).toEqual([0.01, 0.005, 1, 0.02]);
  });

  it('clamps past 100 %, tolerates a cell’s spaces', () => {
    expect([parseShare('150'), parseShare('150%'), parseShare(' 0.5 '), parseShare(' 80 ')]).toEqual([1, 1, 0.5, 0.8]);
  });

  it('refuses what it can’t read whole, rather than reading part of it', () => {
    for (const bad of ['0,5', '0.5x', '0b1', '1e3', 'half', '', ' ', '-0.5', null, undefined, {}, NaN, -1]) expect(parseShare(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('formatYen', () => {
  it('groups, never shows a fraction, follows the locale asked for', () => {
    expect(formatYen(1250, 'en')).toContain('1,250');
    expect(formatYen(1250, 'en')).not.toMatch(/[.,]\d{2}$/);
    expect(formatYen(1250)).toContain('1,250');
    expect(formatYen(1250)).toBe('¥1,250'); // (one sign: never ICU's full-width ￥)
    expect(formatYen(1234567, 'de-DE')).toContain('1.234.567');
    expect(formatYen(-1250, 'en')).toMatch(/-|\(/);
  });

  it('throws on anything but whole yen', () => {
    for (const bad of [NaN, 1.5, '1250', undefined]) expect(() => formatYen(bad as number)).toThrow(TypeError);
  });
});

describe('sumYen', () => {
  it('sums integers, 0 for none, and throws rather than answer NaN', () => {
    expect([sumYen([]), sumYen([1, 2, 3]), sumYen([4210, -4210])]).toEqual([0, 6, 0]);
    for (const bad of [[1, '2'], [1, NaN], [1, undefined], [1, 2.5]]) expect(() => sumYen(bad as number[])).toThrow(TypeError);
    expect(() => sumYen([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });
});

