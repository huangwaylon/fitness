import { describe, expect, it } from 'vitest';
import { bulkOver, isLocalDate } from './api.ts';

describe('bulkOver', () => {
  it('warns when ops × ROWS_PER_OP would take the day past the guard\'s share; never when not known', () => {
    const r = { n: 70_000, cap: 100_000, shedPct: 80 };
    expect(bulkOver(r, 800)).toBe(false); // 79,600
    expect(bulkOver(r, 900)).toBe(true); // 80,800
    expect(bulkOver(null, 10_000)).toBe(false);
  });
});

describe('isLocalDate', () => {
  it('takes exactly the real calendar dates, as Date reads them (leap years, month ends, years 0000–9999)', () => {
    const byDate = (v: string) => {
      const ms = Date.parse(`${v}T00:00:00Z`);
      return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
    };
    for (const y of [0, 4, 100, 400, 1900, 2000, 2024, 2026, 2100, 9999]) {
      for (let m = 0; m <= 13; m++) {
        for (let d = 0; d <= 32; d++) {
          const v = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          expect(isLocalDate(v), v).toBe(byDate(v));
        }
      }
    }
    for (const v of ['2026-2-01', '2026-02-01T00:00', ' 2026-02-01', 20260201, null]) expect(isLocalDate(v)).toBe(false);
  });
});
