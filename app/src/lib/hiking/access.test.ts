import { describe, expect, it } from 'vitest';
import { ACCESS, accessOf } from './access.ts';
import { TRAIL_SLUGS } from './slugs.ts';

describe('the trails\' access from Tokyo', () => {
  it('has an entry, in both languages, for every guide trail and none else', () => {
    expect(Object.keys(ACCESS).sort()).toEqual([...TRAIL_SLUGS].sort());
    for (const slug of TRAIL_SLUGS) {
      const a = accessOf(slug)!;
      expect(a.modes.length, slug).toBeGreaterThan(0);
      for (const l of [a.route, ...(a.note ? [a.note] : [])]) expect(l.en && l.ja, slug).toBeTruthy();
      // Washington: a flight, no door time; Japan: a door time, no flight
      expect(a.modes.includes('flight'), slug).toBe(a.minutes === null);
    }
    expect(accessOf('nope')).toBeUndefined();
  });
});
