// Tests for the gym API client and slot matching (src/hacomono.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BASE_URL, CheckFailed, HacomonoError, LESSONS_PATH, PROGRAMS, RateLimited, SCHEDULE_PATH, fetchOpenLessons, fetchOpenSlots, matches,
  openLessons, slotEnd, type Slot,
} from '../src/hacomono.ts';
import type { Window } from '../src/store.ts';
import { at, isoJst } from '../src/time.ts';

const TODAY = '2026-10-03';
const TRAINING = PROGRAMS[0]!;
const NOON: Window = ['12:00', '13:00'];
const oct = (day: number, clock: string): number => at(`2026-10-${String(day).padStart(2, '0')}`, clock);

/** A gym API response where only `starts` are reservable. Never empty (an empty one is an error). */
function schedule(starts: number[], booked: number[] = [oct(3, '10:00')]): object {
  const times = [
    ...booked.map((s) => ({ start_at: isoJst(s), is_reservable: false })),
    ...starts.map((s) => ({ start_at: isoJst(s), is_reservable: true })),
  ];
  return { data: { reserve_schedule: { dates: [{ date: 'any', times }] } } };
}

function answer(status: number, body: unknown = {}, headers: Record<string, string> = {}) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status, headers }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const fetchTraining = () => fetchOpenSlots(TRAINING, TODAY, '2026-10-06');

afterEach(() => vi.unstubAllGlobals());

describe('fetchOpenSlots', () => {
  it('asks for the dates with no trainer preference', async () => {
    const fetch = answer(200, schedule([oct(3, '12:00')]));
    await fetchOpenSlots(PROGRAMS[1]!, TODAY, '2026-10-06');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(BASE_URL + SCHEDULE_PATH);
    expect(u.searchParams.get('studio_room_id')).toBe('44');
    expect(u.searchParams.get('program_id')).toBe('46');
    const query = JSON.parse(u.searchParams.get('query')!);
    expect(query.instructor_ids).toEqual([null]);
    expect([query.date_from, query.date_to]).toEqual(['2026-10-03', '2026-10-06']);
    expect(u.searchParams.get('query')).toBe(
      '{"page":1,"is_all":false,"is_flat":false,"is_fast":false,"instructor_ids":[null],'
        + '"date_from":"2026-10-03","date_to":"2026-10-06"}',
    );
    const headers = init.headers as Record<string, string>;
    expect(headers['User-Agent']).toContain('Mozilla');
    expect(headers.Referer).toBe('https://element-gym.hacomono.jp/reserve/schedule/56/44/');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns only reservable slots', async () => {
    answer(200, schedule([oct(3, '10:00'), oct(4, '21:30')], [oct(3, '12:30')]));
    expect(await fetchTraining()).toEqual([
      { program: TRAINING, start: oct(3, '10:00') },
      { program: TRAINING, start: oct(4, '21:30') },
    ]);
  });

  it.each([
    [500, {}, 'HTTP 500'],
    [200, { errors: ['bad query'] }, 'API errors'],
    [200, { data: { reserve_schedule: { dates: [] } } }, 'empty schedule'],
  ])('fails on %s %j', async (status, body, error) => {
    answer(status, body);
    const e = await fetchTraining().catch((err: unknown) => err);
    expect(e).toBeInstanceOf(HacomonoError);
    expect((e as Error).message).toContain(error);
  });

  it.each([
    [{ 'Retry-After': '120' }, 120],
    [{ 'Retry-After': 'soon' }, null],
    [{}, null],
  ])('reports rate limits (%j)', async (headers, retryAfter) => {
    answer(429, {}, headers);
    const e = await fetchTraining().catch((err: unknown) => err);
    expect(e).toBeInstanceOf(RateLimited);
    expect(e).toBeInstanceOf(HacomonoError);
    expect((e as RateLimited).retryAfter).toBe(retryAfter);
  });
});

describe('slots', () => {
  it.each([
    ['12:00', null, true],
    ['21:30', null, true],
    ['12:00', NOON, true],
    ['12:30', NOON, true], // ends exactly at 13:00
    ['13:00', NOON, false],
    ['11:30', NOON, false],
  ] as [string, Window, boolean][])('matches %s in %j: %s', (start, window, expected) => {
    expect(matches({ program: TRAINING, start: oct(3, start) }, window)).toBe(expected);
  });

  it('ends after the program', () => {
    const slot: Slot = { program: TRAINING, start: oct(3, '21:30') };
    expect(slotEnd(slot)).toBe(oct(3, '22:00'));
  });

  it('names the errors of a failed check', () => {
    const e = new CheckFailed([new HacomonoError('HTTP 500'), new RateLimited(60)], [], true);
    expect(e.message).toBe('HacomonoError: HTTP 500; RateLimited: rate limited (retry after 60s)');
    expect(e.allFailed).toBe(true);
  });
});

// ---- an away gym's lessons (千種店 Aブース): the recorded answer of 12-14's probe, trimmed (test/fixtures) ----

describe('openLessons / fetchOpenLessons (千種店 Aブース)', () => {
  const recorded = JSON.parse(readFileSync(`${import.meta.dirname}/fixtures/chikusa-lessons.json`, 'utf8')) as {
    data: { studio_lessons: { items: Record<string, unknown>[]; studio_room_spaces: unknown[]; programs: unknown[] } }; errors: unknown[];
  };
  const withItems = (items: Record<string, unknown>[]) => ({ ...recorded, data: { studio_lessons: { ...recorded.data.studio_lessons, items } } });
  const lesson = (o: Record<string, unknown> = {}) => ({ studio_room_id: 69, studio_room_space_id: 41, program_id: 152, start_at: '2026-12-19T10:00:00+09:00',
    end_at: '2026-12-19T10:30:00+09:00', is_reservable: true, reservation_count: 0, is_experience: false, ...o });

  it('the recorded week: Aブース only, open = reservable with its one place free, not a trial; the kinds by program', () => {
    const unknown = new Set<number>();
    const open = openLessons('chikusa', recorded, unknown);
    expect(open.length).toBe(87);
    expect(open.every((x) => x.gym === 'chikusa')).toBe(true);
    const kinds = open.reduce<Record<string, number>>((m, x) => ((m[x.kind] = (m[x.kind] ?? 0) + 1), m), {});
    expect(kinds).toEqual({ both: 57, weight: 30 });
    expect(unknown.size).toBe(0);
    // (Bブース's 23 pilates lessons, room 70, never; the trial, 151, never)
    expect(open.map((x) => x.start)).toEqual([...open.map((x) => x.start)].sort((a, b) => a - b));
    expect(open.every((x) => x.end > x.start)).toBe(true);
  });

  it('a lesson is open only when reservable, a place is left, and it is no trial; its kind, its own end', () => {
    const one = (o: Record<string, unknown>) => openLessons('chikusa', withItems([lesson(o)]));
    expect(one({})).toEqual([{ gym: 'chikusa', kind: 'weight', start: Date.parse('2026-12-19T10:00:00+09:00'), end: Date.parse('2026-12-19T10:30:00+09:00') }]);
    expect(one({ reservation_count: 1 })).toEqual([]);
    expect(one({ is_reservable: false })).toEqual([]);
    expect(one({ is_experience: true })).toEqual([]);
    expect(one({ program_id: 151 })).toEqual([]);
    expect(one({ program_id: 72, end_at: '2026-12-19T10:50:00+09:00' }).map((x) => [x.kind, (x.end - x.start) / 60_000])).toEqual([['pilates', 50]]);
    expect(one({ program_id: 114 })[0]!.kind).toBe('both');
    expect(openLessons('chikusa', withItems([lesson(), lesson({ studio_room_id: 70, studio_room_space_id: 42 })]))).toHaveLength(1);
    expect(() => one({ studio_room_space_id: 99 })).toThrow('no capacity'); // no capacity known: never read as all full
  });

  it('an unknown program in the booth: その他, its id noted (logged once by the bot)', () => {
    const unknown = new Set<number>();
    expect(openLessons('chikusa', withItems([lesson({ program_id: 999 })]), unknown).map((x) => x.kind)).toEqual(['other']);
    expect([...unknown]).toEqual([999]);
  });

  it('errors, no list, nothing in the booth from today, no capacity: an error, never "nothing open"', () => {
    expect(() => openLessons('chikusa', { data: null, errors: [{ code: 'RSV_000306' }] })).toThrow(HacomonoError);
    expect(() => openLessons('chikusa', { data: {} })).toThrow('no lessons');
    expect(() => openLessons('chikusa', withItems([lesson({ studio_room_id: 70 })]))).toThrow('empty schedule');
    const { studio_room_spaces: _spaces, ...noSpaces } = recorded.data.studio_lessons;
    expect(() => openLessons('chikusa', { ...recorded, data: { studio_lessons: noSpaces } })).toThrow('no capacity');
  });

  it('a range wholly ahead with nothing published yet (12-14\'s probe: nothing after 12/27): none open, no error', () => {
    expect(openLessons('chikusa', withItems([]), new Set(), true)).toEqual([]);
    expect(openLessons('chikusa', withItems([lesson({ studio_room_id: 70 })]), new Set(), true)).toEqual([]);
    expect(() => openLessons('chikusa', withItems([]), new Set(), false)).toThrow('empty schedule');
  });

  it('asks for one booth\'s lessons between two days, one request, its booking page the Referer; keeps those days only', async () => {
    const fetch = answer(200, withItems([lesson(), lesson({ start_at: '2026-12-26T10:00:00+09:00', end_at: '2026-12-26T10:30:00+09:00' })]));
    const got = await fetchOpenLessons('chikusa', '2026-12-19', '2026-12-25');
    expect(got).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(BASE_URL + LESSONS_PATH);
    expect(JSON.parse(u.searchParams.get('query')!)).toEqual({ studio_id: 69, studio_room_id: 69, date_from: '2026-12-19', date_to: '2026-12-25', page: 1 });
    expect((init.headers as Record<string, string>).Referer).toBe('https://element-gym.hacomono.jp/reserve/schedule/69/69/');
  });

  it('a 429 is RateLimited with its Retry-After, another status an error', async () => {
    answer(429, {}, { 'Retry-After': '30' });
    await expect(fetchOpenLessons('chikusa', '2026-12-19', '2026-12-25')).rejects.toMatchObject({ name: 'RateLimited', retryAfter: 30 });
    answer(400, {});
    await expect(fetchOpenLessons('chikusa', '2026-12-19', '2026-12-25')).rejects.toThrow('HTTP 400');
  });
});
