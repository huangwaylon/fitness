// The gym bot's contract (contract.ts), shared by the Worker (gym/src) and ボット → ジム: the body POST /gym/act takes
// (each form, and what isn't one), each refusal's status, and Tokyo's days and times (gym/test checks the rules
// themselves).
import { describe, expect, it } from 'vitest';
import { ACT_STATUS, AWAY_MAX_NIGHTS, fillsOn, GYMS, addDays, at, awayRefusal, clockFrom, clockAt, gymOn, isClock, kindMatches, localDateAt, DAYS_SHOWN, isDay, isSlotClock, minutesOf, parseActInput, weekday, type Away } from './contract.ts';

describe('parseActInput', () => {
  it.each([
    [{ a: 'any', d: '2026-11-14' }],
    [{ a: 'skip', d: '2026-11-14', base: 'k3j9a' }],
    [{ a: 'range', d: '2026-11-14', s: '18:00', e: '22:00' }],
    [{ a: 'from', d: '2026-11-14', at: '09:15' }],
    [{ a: 'from', d: '2026-11-14', at: 1_789_000_000_000 }],
    [{ a: 'interval', m: 60 }],
    [{ a: 'pause' }], [{ a: 'resume' }], [{ a: 'check' }],
    [{ a: 'reset', days: [{ d: '2026-11-14', base: 'a1' }, { d: '2026-11-15' }] }],
    [{ a: 'range', s: '12:00', e: '13:00', days: [{ d: '2026-11-14' }] }],
  ])('reads %j as it is', (x) => {
    expect(parseActInput(x)).toEqual(x);
  });

  it('ignores keys it doesn’t know', () => {
    expect(parseActInput({ a: 'check', d: 'x', extra: 1 })).toEqual({ a: 'check' });
  });

  it.each([
    [null], ['any'], [[]], [{}], [{ a: 'later' }], [{ a: 'any' }], [{ a: 'any', d: '2026-11-31' }], [{ a: 'any', d: '2026-1-4' }],
    [{ a: 'any', d: '2026-11-14', base: 'Ab!' }], [{ a: 'interval', m: 20 }], [{ a: 'interval', m: '15' }],
    [{ a: 'range', d: '2026-11-14', s: '12:10', e: '13:00' }], [{ a: 'range', d: '2026-11-14', s: '12:00' }], [{ a: 'range', d: '2026-11-14', s: '23:00', e: '24:00' }],
    [{ a: 'from', d: '2026-11-14', at: '9:00' }], [{ a: 'from', d: '2026-11-14', at: Infinity }], [{ a: 'from', days: [{ d: '2026-11-14' }], at: '09:00' }],
    [{ a: 'any', days: [] }], [{ a: 'any', days: ['2026-11-14'] }], [{ a: 'any', days: [{ d: '2026-11-14' }, { d: '2026-11-14' }] }],
    [{ a: 'any', days: Array.from({ length: DAYS_SHOWN + 1 }, (_, i) => ({ d: addDays('2026-11-14', i) })) }],
  ])('refuses %j', (x) => {
    expect(parseActInput(x)).toBeNull();
  });
});

describe('the rest', () => {
  it('gives each refusal its status', () => {
    expect([ACT_STATUS.bad_action, ACT_STATUS.day_passed, ACT_STATUS.stale, ACT_STATUS.cooldown, ACT_STATUS.site_failed, ACT_STATUS.too_large]).toEqual([400, 422, 409, 429, 502, 413]);
  });

  it('counts Tokyo’s days and times', () => {
    const t = at('2026-11-14', '00:30');
    expect([localDateAt(t), clockAt(t), localDateAt(t - 3_600_000)]).toEqual(['2026-11-14', '00:30', '2026-11-13']);
    expect([addDays('2026-11-30', 1), weekday('2026-11-16'), weekday('2026-11-15')]).toEqual(['2026-12-01', 0, 6]);
    expect([minutesOf('21:30'), clockFrom(22 * 60), clockFrom(99 * 60)]).toEqual([1290, '22:00', '23:59']);
    expect([isDay('2026-02-29'), isDay('2028-02-29'), isSlotClock('22:00'), isSlotClock('21:45')]).toEqual([false, true, true, false]);
  });
});

describe('the away period (contract: an away gym for some days)', () => {
  const away: Away = { gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'any' };
  it('the away act: set (gym, from, to, kind, base?) or cleared; anything else is no act', () => {
    expect(parseActInput({ a: 'away', gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'weight', base: 'x1' }))
      .toEqual({ a: 'away', gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'weight', base: 'x1' });
    expect(parseActInput({ a: 'away', clear: true })).toEqual({ a: 'away', clear: true });
    for (const bad of [{ a: 'away', gym: 'togoshi', from: '2026-12-19', to: '2026-12-27', kind: 'any' }, { a: 'away', gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'both' },
      { a: 'away', gym: 'chikusa', from: '2026-12-32', to: '2026-12-27', kind: 'any' }, { a: 'away', clear: 1 }, { a: 'away', clear: true, base: 'BAD!' }])
      expect(parseActInput(bad), JSON.stringify(bad)).toBeNull();
    expect(ACT_STATUS.bad_away).toBe(422);
  });
  it('its bounds: ended, backwards, over AWAY_MAX_NIGHTS, past the days shown; under way is fine', () => {
    const today = '2026-12-14';
    expect(awayRefusal('2026-12-19', '2026-12-27', today)).toBeNull();
    expect(awayRefusal('2026-12-10', '2026-12-14', today)).toBeNull();
    expect(awayRefusal('2026-12-10', '2026-12-13', today)).toBe('day_passed');
    expect(awayRefusal('2026-12-20', '2026-12-19', today)).toBe('bad_away');
    expect(awayRefusal('2026-12-15', addDays('2026-12-15', AWAY_MAX_NIGHTS), today)).toBeNull();
    expect(awayRefusal('2026-12-15', addDays('2026-12-15', AWAY_MAX_NIGHTS + 1), today)).toBe('bad_away');
    expect(awayRefusal('2027-01-05', addDays(today, DAYS_SHOWN), today)).toBe('day_too_far');
  });
  it('a day\'s gym, a lesson kind against the choice, the gyms\' pages, a quarter-hour clock', () => {
    expect([gymOn(away, '2026-12-18'), gymOn(away, '2026-12-19'), gymOn(away, '2026-12-27'), gymOn(away, '2026-12-28'), gymOn(null, '2026-12-20')])
      .toEqual(['togoshi', 'chikusa', 'chikusa', 'togoshi', 'togoshi']);
    expect((['weight', 'pilates', 'both', 'other'] as const).map((k) => [kindMatches('any', k), kindMatches('weight', k), kindMatches('pilates', k)]))
      .toEqual([[true, true, false], [true, false, true], [true, true, true], [true, false, false]]);
    expect(GYMS.chikusa.book).toBe('https://element-gym.hacomono.jp/reserve/schedule/69/69/');
    expect([isClock('10:15'), isClock('21:45'), isClock('24:00'), isSlotClock('10:15')]).toEqual([true, true, false, false]);
  });
});

describe('the day\'s gym (v2: part of each day\'s setting)', () => {
  it('a day act may carry the day\'s gym (absent keeps it), single or bulk; the gym alone is `gym`', () => {
    expect(parseActInput({ a: 'any', d: '2026-12-19', gym: 'chikusa', base: 'k1' })).toEqual({ a: 'any', d: '2026-12-19', gym: 'chikusa', base: 'k1' });
    expect(parseActInput({ a: 'range', d: '2026-12-19', s: '12:00', e: '13:00', gym: 'togoshi' })).toEqual({ a: 'range', d: '2026-12-19', s: '12:00', e: '13:00', gym: 'togoshi' });
    expect(parseActInput({ a: 'from', d: '2026-12-19', at: '09:00', gym: 'chikusa' })).toEqual({ a: 'from', d: '2026-12-19', at: '09:00', gym: 'chikusa' });
    expect(parseActInput({ a: 'skip', days: [{ d: '2026-12-19' }, { d: '2026-12-20', base: 'b' }], gym: 'chikusa' }))
      .toEqual({ a: 'skip', days: [{ d: '2026-12-19' }, { d: '2026-12-20', base: 'b' }], gym: 'chikusa' });
    expect(parseActInput({ a: 'any', d: '2026-12-19' })).toEqual({ a: 'any', d: '2026-12-19' });
    expect(parseActInput({ a: 'gym', d: '2026-12-19', gym: 'chikusa', base: 'x' })).toEqual({ a: 'gym', d: '2026-12-19', gym: 'chikusa', base: 'x' });
    expect(parseActInput({ a: 'gym', days: [{ d: '2026-12-19' }], gym: 'togoshi' })).toEqual({ a: 'gym', days: [{ d: '2026-12-19' }], gym: 'togoshi' });
    expect(parseActInput({ a: 'gym', days: [{ d: '2026-12-19' }], gym: 'chikusa', fill: true })).toEqual({ a: 'gym', days: [{ d: '2026-12-19' }], gym: 'chikusa', fill: true });
    expect(parseActInput({ a: 'gym', d: '2026-12-19', gym: 'chikusa', fill: 1 })).toEqual({ a: 'gym', d: '2026-12-19', gym: 'chikusa' }); // only true
    // (a kind, the draft's, is no part of it: ignored as any unknown key)
    expect(parseActInput({ a: 'gym', d: '2026-12-19', gym: 'chikusa', kind: 'weight' })).toEqual({ a: 'gym', d: '2026-12-19', gym: 'chikusa' });
    for (const bad of [{ a: 'gym', d: '2026-12-19' }, { a: 'gym', d: '2026-12-19', gym: 'osaka' }, { a: 'any', d: '2026-12-19', gym: 3 }, { a: 'gym', days: [], gym: 'chikusa' }])
      expect(parseActInput(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('fill and its undo', () => {
  it('fillsOn: a day with no saved rule (an unset weekend\'s skip is its usual one), never a saved rule', () => {
    expect([fillsOn({ rule: null, weekend: false }), fillsOn({ rule: 'skip', weekend: true }), fillsOn({ rule: 'skip', weekend: false }),
      fillsOn({ rule: 'any', weekend: true }), fillsOn({ rule: ['12:00', '13:00'], weekend: false })]).toEqual([true, true, false, false, false]);
    expect(parseActInput({ a: 'unset', days: [{ d: '2026-12-19' }] })).toEqual({ a: 'unset', days: [{ d: '2026-12-19' }] });
  });
});
