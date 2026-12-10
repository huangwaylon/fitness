import { describe, expect, it } from 'vitest';
import { shaOf, stampOf } from './appVersion.ts';

describe('appVersion', () => {
  it('stampOf: the instant in Tokyo, month/day and a 24 h time', () => {
    expect(stampOf(Date.parse('2026-12-10T05:03:00Z'))).toBe('12/10 14:03');
    // (past Tokyo's midnight: the next day there, minutes padded)
    expect(stampOf(Date.parse('2026-12-31T15:07:59Z'))).toBe('1/1 00:07');
  });
  it('shaOf: the commit after the date', () => {
    expect(shaOf('2026-12-10.9c9b67b')).toBe('9c9b67b');
    expect(shaOf('dev')).toBe('dev');
  });
});
