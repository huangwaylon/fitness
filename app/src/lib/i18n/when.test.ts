// The bots' times and durations (when.ts): durationOf's three forms, neverOr's まだ, timeOn's day.
import { describe, expect, it } from 'vitest';
import './bots.ts';
import { durationOf, neverOr, timeOn } from './when.ts';

const jst = (s: string) => Date.parse(`${s}+09:00`);

describe('the bots’ times', () => {
  it('words durations: seconds under a minute, else minutes (0分 without seconds), hours and minutes', () => {
    expect([durationOf(40_000), durationOf(12 * 60_000), durationOf(130 * 60_000)]).toEqual(['40秒', '12分', '2時間10分']);
    expect([durationOf(20_000, false), durationOf(38 * 60_000, false)]).toEqual(['0分', '38分']);
  });
  it('neverOr: no time is まだ, else timeOf (the clock on now’s day, the day before it)', () => {
    const now = jst('2026-11-13T12:00:00');
    expect([neverOr(null, now), neverOr(undefined, now)]).toEqual(['まだ', 'まだ']);
    expect(neverOr(jst('2026-11-13T08:05:00'), now)).toBe('8:05');
    expect(neverOr(jst('2026-11-12T08:05:00'), now)).toBe('11/12（木）8:05');
  });
  it('timeOn: neverOr on a Tokyo day (the clock that day, else the day; none まだ)', () => {
    expect(timeOn(null, '2026-11-13')).toBe('まだ');
    expect(timeOn(jst('2026-11-13T00:05:00'), '2026-11-13')).toBe('0:05');
    expect(timeOn(jst('2026-11-13T23:59:00'), '2026-11-13')).toBe('23:59');
    expect(timeOn(jst('2026-11-12T23:59:00'), '2026-11-13')).toBe('11/12（木）23:59');
  });
});
