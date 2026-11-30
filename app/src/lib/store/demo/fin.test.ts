// The demo's made-up ledger (store/demo/fin.ts): never a row after `now` — today's entries at 21:00 seen from a morning
// put the record's newest row in the future, and the island read its week from it (Sunday's harvest over the HUD).
import { describe, expect, it } from 'vitest';
import { demoFinRows } from './fin.ts';
import { jstMs } from '#lib/time/dates.ts';

describe('demoFinRows', () => {
  it('holds no row stamped after now, at any hour of a day', () => {
    for (const day of ['2026-11-01', '2026-11-04', '2026-11-30', '2026-12-01']) {
      for (const h of [0, 7, 12, 20, 21, 23]) {
        const now = jstMs(day, h, 0);
        const rows = demoFinRows(now);
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) expect(Date.parse(r[0]), `${day} ${h}:00 ${r[2]}`).toBeLessThanOrEqual(now);
      }
    }
  });
  it('by the evening, today’s entries are in', () => {
    const morning = demoFinRows(jstMs('2026-11-20', 8, 0)), night = demoFinRows(jstMs('2026-11-20', 23, 0));
    expect(night.length).toBeGreaterThanOrEqual(morning.length);
  });
});
