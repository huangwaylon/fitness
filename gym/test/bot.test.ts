// The bot (src/bot.ts GymBot): a real Store and hacomono client over a fake Durable Object
// state (key-value storage and one alarm), the gym API answered by a stubbed fetch, LINE's push a mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  }
}));

import { GymBot, MAX_BACKOFF_MINUTES, chunksOf } from '../src/bot.ts';
import type { Env } from '../src/env.ts';
import { CheckFailed, HacomonoError, LESSONS_PATH, PROGRAMS, RateLimited } from '../src/hacomono.ts';
import { Line, LineError } from '../src/line.ts';
import * as messages from '../src/messages.ts';
import { ANY, SKIP, type Rule } from '../src/store.ts';
import { CHECKS_KEPT, CHECKS_MS, FAILURES_BEFORE_WARNING } from '../src/status.ts';
import { at, isoJst, type Day } from '../src/time.ts';
import { GROUP, NOON, NOW, fakeState, inDays, today } from './fakeBot.ts';
import { DAYS_TO_CHECK } from '../src/config.ts';
import { ASK_GAP_MS, CHECK_ACT_MS, CHECK_ASKS_MAX, DAYS_SHOWN } from '../../app/src/lib/gym/contract.ts';

const MIN = 60_000;
const INTERVAL = 15 * MIN;
const daysAhead = (n: number, clock: string): number => at(inDays(n), clock);
const tomorrowAt = (clock: string): number => daysAhead(1, clock);

/** A gym API response where only `starts` are reservable. Never empty (an empty one is an error). */
function schedule(...starts: number[]): object {
  const times = [{ start_at: isoJst(at(today(), '10:00')), is_reservable: false }];
  times.push(...starts.map((s) => ({ start_at: isoJst(s), is_reservable: true })));
  return { data: { reserve_schedule: { dates: [{ date: 'any', times }] } } };
}

/** The gym API: `responses[program key]` is a schedule, a Response, or an error to throw. */
let responses: Record<string, unknown>;
let ranges: [Day, Day][];
let lessonRanges: [Day, Day][];
const down = (error: unknown = new HacomonoError('HTTP 500')) => {
  for (const p of PROGRAMS) responses[p.key] = error;
};
const up = (s: { training?: object; pilates?: object } = {}) => {
  for (const p of PROGRAMS) responses[p.key] = s[p.key] ?? schedule();
};

let state: ReturnType<typeof fakeState>;
let gym: GymBot;
let slept: number[];
let push: ReturnType<typeof vi.fn<Line['push']>>;
let reply: ReturnType<typeof vi.fn<Line['reply']>>;
let quota: ReturnType<typeof vi.fn<Line['quota']>>;
let webhookEndpoint: ReturnType<typeof vi.fn<Line['webhook']>>;
const URL_ = 'https://gym.example';

/** A bot over `state` (a fresh one: as after an eviction), with LINE mocked and the request spacing recorded. */
async function start(env: Partial<Env> = {}): Promise<GymBot> {
  const b = new GymBot(state.ctx as never, { MODE: 'bot', LINE_GROUP_ID: GROUP, LINE_CHANNEL_TOKEN: 't', URL: URL_, ...env } as Env);
  await state.loaded();
  b.line = { push, reply, memberName: vi.fn(async () => 'Bob'), quota, quotaUsed: vi.fn(async () => 42), webhook: webhookEndpoint } as unknown as Line;
  vi.spyOn(b, 'sleep').mockImplementation(async (ms) => void slept.push(ms));
  return b;
}

const pushes = () => push.mock.calls.map((c) => c[1]);
const retryKeys = () => push.mock.calls.map((c) => c[2]);
const sentText = () => pushes().flat().join('\n');
const setRule = (day: Day, rule: Rule) => gym.store.setRule(day, rule, today());
const saved = () => state.kv.get('state') as Record<string, unknown>;
const starts = (slots: { start: number }[]) => slots.map((s) => s.start);
const failed = (p: Promise<unknown>) => p.then(() => { throw new Error('no CheckFailed'); }, (e: CheckFailed) => e);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  responses = {};
  ranges = [];
  lessonRanges = [];
  slept = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url);
    if (u.pathname === LESSONS_PATH) { // an away gym's lessons (responses.lessons)
      const q = JSON.parse(u.searchParams.get('query')!);
      lessonRanges.push([q.date_from, q.date_to]);
      const r = responses.lessons;
      if (r instanceof Error) throw r;
      return r instanceof Response ? r : Response.json(r);
    }
    const program = PROGRAMS.find((p) => String(p.id) === u.searchParams.get('program_id'))!;
    const query = JSON.parse(u.searchParams.get('query')!);
    ranges.push([query.date_from, query.date_to]);
    const r = responses[program.key];
    if (r instanceof Error) throw r;
    return r instanceof Response ? r : Response.json(r);
  }));
  push = vi.fn<Line['push']>(async () => {});
  reply = vi.fn<Line['reply']>(async () => {});
  quota = vi.fn<Line['quota']>(async () => 200);
  webhookEndpoint = vi.fn<Line['webhook']>(async () => ({ endpoint: `${URL_}/line/webhook`, active: true }));
  state = fakeState();
  gym = await start();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what gets checked', () => {
  it('alerts only on 12:00 and 12:30 for a day without a setting', async () => {
    const times = ['10:00', '11:30', '12:00', '12:30', '13:00', '21:30'].map(tomorrowAt);
    up({ training: schedule(...times) });
    expect(starts(await gym.runCheck())).toEqual([tomorrowAt('12:00'), tomorrowAt('12:30')]);
    expect(sentText()).toContain('12:00〜12:30');
    expect(sentText()).toContain('12:30〜13:00');
    expect(sentText()).not.toContain('13:00〜13:30'); // ends after 13:00
    expect(gym.lastCheck).toBe(NOW);
  });

  it('alerts on any time of day set to 🔔 終日', async () => {
    gym.store.setRule(inDays(1), ANY, today());
    up({ training: schedule(tomorrowAt('10:00'), tomorrowAt('21:30')) });
    expect(starts(await gym.runCheck())).toEqual([tomorrowAt('10:00'), tomorrowAt('21:30')]);
    expect(sentText()).toContain('10:00〜10:30');
    expect(sentText()).toContain('21:30〜22:00');
  });

  it('spaces out the requests', async () => {
    up();
    await gym.runCheck();
    expect(ranges).toHaveLength(2);
    expect(slept).toHaveLength(1);
    expect(slept[0]).toBeGreaterThanOrEqual(2000);
    expect(slept[0]).toBeLessThanOrEqual(5000);
  });

  it('checks only the next days by default', async () => {
    up({ training: schedule(daysAhead(DAYS_TO_CHECK, '12:00')) });
    expect(await gym.runCheck()).toEqual([]);
  });

  it('skips slots that already started', async () => {
    up({ training: schedule(NOW - 10 * MIN) });
    expect(await gym.runCheck()).toEqual([]);
  });

  it('skips a day set to 🔕', async () => {
    setRule(inDays(1), SKIP);
    up({ training: schedule(tomorrowAt('12:00')) });
    expect(await gym.runCheck()).toEqual([]);
  });

  it('limits a day to its time range', async () => {
    setRule(inDays(1), NOON);
    up({ training: schedule(tomorrowAt('10:00'), tomorrowAt('12:30'), tomorrowAt('15:00')) });
    expect(starts(await gym.runCheck())).toEqual([tomorrowAt('12:30')]);
  });

  it('extends the fetch to a range beyond the default days', async () => {
    const far = daysAhead(20, '18:00');
    setRule(inDays(20), ['18:00', '20:00']);
    up({ training: schedule(far, daysAhead(21, '18:00')) });
    expect(starts(await gym.runCheck())).toEqual([far]);
    expect(ranges[0]).toEqual([today(), inDays(20)]);
  });

  it('holds a day back until its check-from time, then alerts', async () => {
    const noon = tomorrowAt('12:00');
    gym.store.setCheckFrom(inDays(1), NOW + 60 * MIN, today());
    up({ training: schedule(noon) });
    expect(await gym.runCheck()).toEqual([]);
    vi.setSystemTime(NOW + 120 * MIN);
    expect(starts(await gym.runCheck())).toEqual([noon]);
    expect(gym.store.checkFrom(inDays(1))).toBeUndefined(); // passed, so forgotten
  });

  it('always fetches from today', async () => {
    for (let i = 0; i < DAYS_TO_CHECK; i++) setRule(inDays(i), SKIP);
    setRule(inDays(20), ANY);
    up();
    await gym.runCheck();
    expect(ranges[0]).toEqual([today(), inDays(20)]);
  });

  it('makes no requests with nothing to check', async () => {
    for (let i = 0; i < DAYS_TO_CHECK; i++) setRule(inDays(i), SKIP);
    expect(await gym.runCheck()).toEqual([]);
    expect(ranges).toEqual([]);
  });
});

describe('alerting', () => {
  it('announces each slot time once, ever', async () => {
    const noon = tomorrowAt('12:00');
    up({ training: schedule(noon) });
    await gym.runCheck();
    await gym.runCheck(); // still open
    expect(pushes()).toHaveLength(1);
    expect(pushes()[0][0]).toBe('🟢 空きが出ました！');
    expect(sentText()).toContain('パーソナルトレーニング');

    up(); // booked
    await gym.runCheck();
    up({ training: schedule(noon) }); // free again
    await gym.runCheck();
    expect(pushes()).toHaveLength(1);

    up({ training: schedule(noon, tomorrowAt('12:30')) }); // a new time on the same day
    await gym.runCheck();
    expect(pushes()).toHaveLength(2);
    expect(pushes()[1].at(-2)).toContain('12:30〜13:00');
  });

  it('announces once per time, not per program', async () => {
    const noon = tomorrowAt('12:00'), one = tomorrowAt('12:30');
    up({ training: schedule(noon, one), pilates: schedule(one) });
    await gym.runCheck(); // both open at 12:30 together: one line naming both
    expect(sentText()).toContain('12:30〜13:00　💪 パーソナルトレーニング・🧘 マシンピラティス');
    up({ training: schedule(noon, one), pilates: schedule(noon, one) }); // pilates at 12:00: that time was announced
    await gym.runCheck();
    expect(pushes()).toHaveLength(1);
  });

  it('does not re-alert when a failed program comes back', async () => {
    const noon = tomorrowAt('12:00');
    up({ training: schedule(noon), pilates: schedule(noon) });
    await gym.runCheck();
    responses.pilates = new HacomonoError('HTTP 500');
    const e = await failed(gym.runCheck());
    expect(e).toBeInstanceOf(CheckFailed);
    expect(e.allFailed).toBe(false);
    expect(starts(e.found)).toEqual([noon]);
    up({ training: schedule(noon), pilates: schedule(noon) });
    await gym.runCheck();
    expect(pushes()).toHaveLength(1);
  });

  it('still alerts on what a partial check got', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    responses.pilates = new HacomonoError('HTTP 500');
    expect(await failed(gym.runCheck())).toBeInstanceOf(CheckFailed);
    expect(pushes()).toHaveLength(1);
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(true);
  });

  it.each([[SKIP], [NOON]] as [Rule][])('does not re-alert after hiding then showing a day (%s)', async (hide) => {
    const three = tomorrowAt('15:00');
    up({ training: schedule(three) });
    await gym.runCheck();
    setRule(inDays(1), hide);
    await gym.runCheck();
    setRule(inDays(1), ANY);
    await gym.runCheck();
    expect(pushes()).toHaveLength(1);
  });

  it('alerts on a slot once the setting includes it', async () => {
    setRule(inDays(1), NOON);
    up({ training: schedule(tomorrowAt('15:00')) });
    await gym.runCheck();
    setRule(inDays(1), ANY);
    await gym.runCheck();
    expect(pushes()).toHaveLength(1);
    expect(sentText()).toContain('15:00〜15:30');
  });

  it('alerts again after a reset', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.runCheck();
    gym.store.reset(inDays(1));
    await gym.runCheck();
    expect(pushes()).toHaveLength(2);
  });

  it('forgets past alerts and saves, even when the fetch fails', async () => {
    const future = tomorrowAt('12:00');
    gym.store.markNotified([NOW - 60 * MIN, future]);
    down();
    const e = await failed(gym.runCheck());
    expect(e.allFailed).toBe(true);
    expect(gym.store.notified()).toEqual([future]);
    expect(saved().notified).toEqual([isoJst(future)]);
  });

  it('counts an empty schedule as a failure', async () => {
    down(Response.json({ data: { reserve_schedule: { dates: [] } } }));
    responses.pilates = Response.json({ data: { reserve_schedule: { dates: [] } } });
    expect((await failed(gym.runCheck())).allFailed).toBe(true);
  });
});

describe('when LINE fails', () => {
  it('retries a failed alert next check with the same retry key, kept across an eviction', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    push.mockRejectedValueOnce(new LineError('timeout')).mockRejectedValueOnce(new LineError('429'));
    expect(await gym.runCheck()).toHaveLength(1); // the check itself still succeeds
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(false);
    gym = await start(); // evicted: the retry key is in storage
    expect(await gym.runCheck()).toHaveLength(1);
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(false);
    await gym.runCheck();
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(true);
    expect(gym.retry).toBeNull();
    expect(retryKeys()[0]).toBeTruthy();
    expect(new Set(retryKeys()).size).toBe(1);
    up({ training: schedule(tomorrowAt('12:00'), tomorrowAt('12:30')) }); // a different alert: a new key
    await gym.runCheck();
    expect(retryKeys().at(-1)).not.toBe(retryKeys()[0]);
  });

  it('marks new times without pushing on a manual check', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    expect(await gym.runCheck(false)).toHaveLength(1);
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(true);
    await gym.runCheck();
    expect(pushes()).toEqual([]);
  });

  it('the app’s 🔎 peeks: lists, marks nothing, and the next alarm still alerts the group', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    const r = await gym.act({ a: 'check' }, 'A', 'r1');
    expect(r.status).toBe(200);
    expect((r.body as { slots: unknown[] }).slots).toHaveLength(1);
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(false);
    expect(gym.checks[0]).toMatchObject({ by: 'tap', web: true, open: 1, fresh: 0, push: 'none' }); // the app's strip reads it as 手動
    expect(pushes()).toEqual([]);
    vi.setSystemTime(NOW + 5 * MIN);
    await gym.alarm();
    expect(sentText()).toContain('12:00〜12:30');
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(true);
  });

  it('the app’s 🔎 shares LINE’s once-a-minute cooldown', async () => {
    await gym.handle({ type: 'postback', postback: { data: 'a=check' }, source: { groupId: GROUP, userId: 'U1' }, replyToken: 'r1' });
    const r = await gym.act({ a: 'check' }, 'B', 'r2');
    expect([r.status, r.retryAfter]).toEqual([429, 60]);
  });

  it('keeps the alert waiting without a group', async () => {
    gym = await start({ LINE_GROUP_ID: '' });
    gym.line = new Line('t') as never; // throws LINE_GROUP_ID isn't set before any request
    up({ training: schedule(tomorrowAt('12:00')) });
    expect(await gym.runCheck()).toHaveLength(1);
    expect(gym.store.isNotified(tomorrowAt('12:00'))).toBe(false);
  });

  it('does not report a failed push as the site being down', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    push.mockRejectedValue(new LineError('429'));
    for (let i = 0; i <= FAILURES_BEFORE_WARNING; i++) expect(await gym.pollOnce()).toBeLessThanOrEqual(INTERVAL * 1.15);
    expect(gym.failures).toBe(0);
    expect(gym.siteDownSent).toBe(false);
  });

  it('keeps a retried notice’s retry key', async () => {
    push.mockRejectedValueOnce(new LineError('timeout'));
    expect(await gym.notify(messages.SITE_DOWN)).toBe(false);
    expect(await gym.notify(messages.SITE_DOWN)).toBe(true);
    expect(await gym.notify(messages.SITE_DOWN)).toBe(true); // a later outage: a new key
    expect(retryKeys()[0]).toBe(retryKeys()[1]);
    expect(retryKeys()[2]).not.toBe(retryKeys()[0]);
  });
});

describe('polling', () => {
  const pollTimes = async (n: number) => {
    for (let i = 0; i < n; i++) await gym.pollOnce();
  };

  it('uses the chosen interval', async () => {
    gym.store.setInterval(60);
    up();
    const delay = await gym.pollOnce();
    expect(delay).toBeGreaterThanOrEqual(60 * MIN * 0.85);
    expect(delay).toBeLessThanOrEqual(60 * MIN * 1.15);
  });

  it('counts a partial failure as the site being up', async () => {
    down();
    await pollTimes(FAILURES_BEFORE_WARNING);
    expect(gym.failures).toBe(3);
    expect(gym.siteDownSent).toBe(true);
    up();
    responses.pilates = new HacomonoError('HTTP 500');
    expect(await gym.pollOnce()).toBeLessThanOrEqual(INTERVAL * 1.15);
    expect(gym.failures).toBe(0);
    expect(pushes()).toEqual([[messages.SITE_DOWN], [messages.SITE_BACK]]);
  });

  it('backs off doubling up to a cap, and honours Retry-After', async () => {
    down();
    const delays = [];
    for (let i = 0; i < 5; i++) delays.push(await gym.pollOnce());
    expect(delays.slice(0, 3).map((d) => Math.round(d / INTERVAL))).toEqual([1, 2, 4]);
    expect(delays.at(-1)).toBe(MAX_BACKOFF_MINUTES * MIN);
    down(new RateLimited(30 * 60));
    gym.failures = 0;
    expect(await gym.pollOnce()).toBe(30 * MIN); // longer than the first backoff
    down(new RateLimited(3 * 3600));
    expect(await gym.pollOnce()).toBe(MAX_BACKOFF_MINUTES * MIN); // capped
  });

  it('says nothing about the site with nothing to check', async () => {
    down();
    await pollTimes(FAILURES_BEFORE_WARNING);
    up();
    for (const day of gym.store.windows(Date.now()).keys()) setRule(day, SKIP);
    const asked = ranges.length;
    await gym.pollOnce();
    expect(pushes()).toEqual([[messages.SITE_DOWN]]);
    expect(gym.siteDownSent).toBe(true);
    expect(ranges).toHaveLength(asked);
  });

  it('warns once that the site is down, then says it is back', async () => {
    down();
    await pollTimes(FAILURES_BEFORE_WARNING + 2);
    expect(pushes()).toEqual([[messages.SITE_DOWN]]);
    up();
    await pollTimes(2);
    expect(pushes()).toEqual([[messages.SITE_DOWN], [messages.SITE_BACK]]);
    expect(gym.failures).toBe(0);
  });

  it('retries a failed warning', async () => {
    down();
    push.mockRejectedValue(new LineError('429'));
    await pollTimes(FAILURES_BEFORE_WARNING);
    expect(gym.siteDownSent).toBe(false);
    push.mockResolvedValue();
    await pollTimes(2); // still down: the warning goes out now, once
    expect(pushes().at(-1)).toEqual([messages.SITE_DOWN]);
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('sends no recovery notice if the warning never went out', async () => {
    down();
    push.mockRejectedValue(new LineError('429'));
    await pollTimes(FAILURES_BEFORE_WARNING);
    push.mockReset();
    up();
    await gym.pollOnce();
    expect(push).not.toHaveBeenCalled();
  });

  it('retries a failed recovery notice', async () => {
    down();
    await pollTimes(FAILURES_BEFORE_WARNING);
    up();
    push.mockRejectedValueOnce(new LineError('500'));
    await gym.pollOnce();
    expect(gym.siteDownSent).toBe(true);
    await gym.pollOnce();
    expect(pushes().at(-1)).toEqual([messages.SITE_BACK]);
    expect(gym.siteDownSent).toBe(false);
  });

  it('keeps the failures and the warning across an eviction', async () => {
    down();
    await pollTimes(FAILURES_BEFORE_WARNING);
    await gym.alarm();
    gym = await start();
    expect(gym.failures).toBe(FAILURES_BEFORE_WARNING + 1);
    expect(gym.siteDownSent).toBe(true);
  });
});

describe('the day’s counts (X-Bot-Day: the relay’s 03:00 backup line, 2026-11-24)', () => {
  it('checks, failures, pushes by Tokyo day; the day before’s said, kept across an eviction', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    push.mockRejectedValueOnce(new LineError('429'));
    await gym.runCheck();
    await gym.runCheck();
    down();
    await failed(gym.runCheck());
    expect(await gym.dayLine()).toBeNull();   // today's only
    const day = today();
    vi.setSystemTime(NOW + 24 * 60 * MIN);
    gym = await start();
    expect(JSON.parse((await gym.dayLine())!)).toEqual({ d: day, checks: 3, down: 1, push: 1, pushFail: 1 });
  });

  it('the config\'s reads: the app\'s sheet (views) and /gym from the LINE menu\'s link (pageViews), kept across an eviction', async () => {
    await gym.getConfig();
    await gym.getConfig();
    await gym.getConfig(true);
    const day = today();
    vi.setSystemTime(NOW + 24 * 60 * MIN);
    gym = await start();
    expect(JSON.parse((await gym.dayLine())!)).toEqual({ d: day, views: 2, pageViews: 1 });
  });
});

describe('いま空いている枠 (/gym/config open, 2026-11-24)', () => {
  it('the last check’s open slots a row a time, a whole failure keeping them, kept across an eviction, the started ones left out', async () => {
    const noon = tomorrowAt('12:00');
    up({ training: schedule(noon, tomorrowAt('15:00')), pilates: schedule(noon) }); // 15:00 is outside the usual window
    await gym.runCheck();
    const open = [{ day: inDays(1), start: '12:00', end: '12:30', programs: ['training', 'pilates'] }];
    expect(await gym.getConfig()).toMatchObject({ open, openAt: NOW });
    vi.setSystemTime(NOW + INTERVAL);
    down();
    await failed(gym.runCheck());
    gym = await start();
    expect(await gym.getConfig()).toMatchObject({ open, openAt: NOW });
    vi.setSystemTime(noon);
    expect((await gym.getConfig()).open).toEqual([]);
  });

  it('a check finding nothing empties them', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.runCheck();
    up();
    await gym.runCheck();
    expect(await gym.getConfig()).toMatchObject({ open: [], openAt: NOW });
  });
});

describe('the alarm', () => {
  it('runs a check and sets the next alarm an interval on', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.alarm();
    expect(pushes()).toHaveLength(1);
    expect(state.alarm()).toBeGreaterThanOrEqual(NOW + INTERVAL * 0.85);
    expect(state.alarm()).toBeLessThanOrEqual(NOW + INTERVAL * 1.15);
    expect(saved().notified).toEqual([isoJst(tomorrowAt('12:00'))]);
  });

  it('does nothing, and sets no next alarm, unless MODE is bot', async () => {
    gym = await start({ MODE: 'off' });
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.alarm();
    await gym.ensureAlarm();
    await gym.wake();
    expect(ranges).toEqual([]);
    expect(state.alarm()).toBeNull();
  });

  it('never checks while stopped', async () => {
    gym.store.setPaused(true);
    await gym.alarm();
    await gym.ensureAlarm();
    expect(ranges).toEqual([]);
    expect(state.alarm()).toBeNull();
    expect(await gym.nextCheck()).toBeNull();
  });

  it('survives unexpected errors, the next alarm at the usual interval', async () => {
    vi.spyOn(gym, 'pollOnce').mockRejectedValue(new Error('boom'));
    await gym.alarm();
    expect(state.alarm()).toBe(NOW + INTERVAL);
    expect(console.error).toHaveBeenCalledWith('unexpected error in poll loop', expect.any(Error));
  });

  it('sets no next alarm when stopped during the check', async () => {
    vi.spyOn(gym, 'pollOnce').mockImplementation(async () => {
      gym.store.setPaused(true);
      await gym.wake();
      return INTERVAL;
    });
    await gym.alarm();
    expect(state.alarm()).toBeNull();
  });

  it('counts a new interval chosen during the check from the last check', async () => {
    vi.spyOn(gym, 'pollOnce').mockImplementation(async () => {
      gym.lastCheck = NOW;
      gym.store.setInterval(60);
      await gym.wake();
      return INTERVAL;
    });
    await gym.alarm();
    expect(state.alarm()).toBe(NOW + 60 * MIN);
  });

  it('reads as running until the next alarm is set (LINE read after the check)', async () => {
    up();
    let seen: Awaited<ReturnType<GymBot['getStatus']>> | undefined;
    quota.mockImplementation(async () => {
      seen = await gym.getStatus(); // the alarm is unset here, mid-alarm
      await gym.ensureAlarm(); // the cron or a tap meanwhile: no "checking now"
      gym.lastCheck = NOW;
      gym.store.setInterval(60);
      await gym.wake(); // a new interval meanwhile: counted from the last check
      return 200;
    });
    await gym.alarm();
    expect(seen?.reasons).not.toContain('no_alarm');
    expect(console.log).not.toHaveBeenCalledWith('no next check was set: checking now');
    expect(state.alarm()).toBe(NOW + 60 * MIN);
    expect((await gym.getStatus()).reasons).not.toContain('no_alarm');
  });

  it('a state write that throws stays to write: the next save writes it (never a change in memory alone)', async () => {
    gym.store.dirty = true;
    const put = vi.spyOn(state.ctx.storage, 'put').mockRejectedValueOnce(new Error('storage'));
    await expect(gym.save()).rejects.toThrow('storage');
    expect(gym.store.dirty).toBe(true);
    await gym.save();
    expect(put.mock.calls.filter(([k]) => k === 'state')).toHaveLength(2);
    expect(gym.store.dirty).toBe(false);
  });

  it('is not left running if the alarm throws after the check', async () => {
    up();
    vi.spyOn(state.ctx.storage, 'setAlarm').mockRejectedValueOnce(new Error('storage'));
    await expect(gym.alarm()).rejects.toThrow('storage');
    await gym.ensureAlarm(); // the cron heals the chain
    expect(state.alarm()).toBe(NOW);
  });
});

describe('wake (the check settings changed)', () => {
  it('stopping deletes the alarm', async () => {
    await state.ctx.storage.setAlarm(NOW + INTERVAL);
    gym.store.setPaused(true);
    await gym.wake();
    expect(state.alarm()).toBeNull();
  });

  it('restarting checks right away', async () => {
    gym.lastCheck = NOW - MIN;
    await gym.wake();
    expect(state.alarm()).toBe(NOW);
  });

  it('a new interval counts from the last check, or now if that has passed', async () => {
    await state.ctx.storage.setAlarm(NOW + INTERVAL);
    gym.lastCheck = NOW - 5 * MIN;
    gym.store.setInterval(60);
    await gym.wake();
    expect(state.alarm()).toBe(NOW + 55 * MIN);
    gym.store.setInterval(10);
    gym.lastCheck = NOW - 20 * MIN;
    await gym.wake();
    expect(state.alarm()).toBe(NOW);
  });

  it('ensureAlarm starts the checks only when none is set', async () => {
    await gym.ensureAlarm();
    expect(state.alarm()).toBe(NOW);
    await state.ctx.storage.setAlarm(NOW + INTERVAL);
    await gym.ensureAlarm();
    expect(state.alarm()).toBe(NOW + INTERVAL);
    expect(await gym.nextCheck()).toBe(NOW + INTERVAL);
  });
});

describe('state', () => {
  it('writes the state after a check only when it changed', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.runCheck();
    expect(saved().notified).toEqual([isoJst(tomorrowAt('12:00'))]);
    expect(gym.store.dirty).toBe(false);
    state.kv.delete('state');
    await gym.runCheck(); // nothing changed
    expect(state.kv.has('state')).toBe(false);
  });

  it('loads the saved state', async () => {
    state = fakeState(new Map([['state', { version: 3, days: { [inDays(20)]: 'skip' } }]]));
    gym = await start();
    expect(gym.store.rule(inDays(20))).toBe(SKIP);
  });

  it('drops a saved ⏳ that leaves no slot (a 🔔 21:30+, saved before the rule), keeps the rest', async () => {
    const [d1, d2] = [inDays(5), inDays(6)];
    const checkFrom = { [d1]: isoJst(at(d1, '21:45')), [d2]: isoJst(at(inDays(2), '18:00')) };
    state = fakeState(new Map([['state', { version: 3, days: { [d1]: 'any', [d2]: 'any' }, check_from: checkFrom }]]));
    gym = await start();
    expect([gym.store.checkFrom(d1), gym.store.checkFrom(d2)]).toEqual([undefined, at(inDays(2), '18:00')]);
  });

  it.each([['not JSON'], [{ version: 2 }], [{ version: 3, days: { x: 'any' } }]])(
    'starts empty from a broken saved state, kept aside (%j)', async (broken) => {
      state = fakeState(new Map([['state', broken]]));
      gym = await start();
      expect(gym.store.rules()).toEqual([]);
      expect(state.kv.get('state.bad')).toEqual(broken);
      expect(console.error).toHaveBeenCalled();
    });

  it('imports a valid state (and starts the checks), refuses an invalid one', async () => {
    expect(await gym.putState({ version: 2 })).toEqual({ ok: false, error: 'unsupported state (version 5, 4 or 3 expected)' });
    const json = { version: 3, interval_minutes: 30, paused: false, days: { [inDays(20)]: 'skip' }, check_from: {}, notified: [] };
    expect(await gym.putState(json)).toEqual({ ok: true });
    expect(saved()).toEqual(json);
    expect(await gym.getState()).toEqual(json);
    expect(state.alarm()).toBe(NOW);
    // a version 5 backup (days at 千種店): restored as it was, an away gym's time kept
    const v5 = { ...json, version: 5, notified: [`chikusa@${isoJst(tomorrowAt('12:00'))}`], gyms: { [inDays(1)]: 'chikusa', [inDays(3)]: 'chikusa' } };
    expect(await gym.putState(v5)).toEqual({ ok: true });
    expect([saved(), await gym.getState(), gym.store.isNotified(tomorrowAt('12:00'), 'chikusa')]).toEqual([v5, v5, true]);
    // a version 4 one (v1's away period): its days' gyms, saved as version 5
    expect(await gym.putState({ ...json, version: 4, away: { gym: 'chikusa', from: inDays(1), to: inDays(2), kind: 'weight' } })).toEqual({ ok: true });
    expect(saved()).toEqual({ ...json, version: 4, gyms: { [inDays(1)]: 'chikusa', [inDays(2)]: 'chikusa' }, away: { gym: 'chikusa', from: inDays(1), to: inDays(2), kind: 'any' } });
    // none set: saved as version 3 again
    expect(await gym.putState({ ...json, version: 5, gyms: {} })).toEqual({ ok: true });
    expect(saved()).toEqual(json);
  });

  it('handles a webhook event: the menu, then saves and makes sure the alarm is set', async () => {
    await gym.handle({ type: 'message', message: { type: 'text', text: 'メニュー' }, source: { groupId: GROUP }, replyToken: 'r1' });
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply.mock.calls[0][0]).toBe('r1');
    expect(state.alarm()).toBe(NOW);
  });

  it('links the menu to the app’s gym page only with both APP_URL and LINK_KEY', async () => {
    expect((await start()).appLink).toBeNull();
    expect((await start({ APP_URL: 'https://app.example/' })).appLink).toBeNull();
    expect((await start({ LINK_KEY: 'k' })).appLink).toBeNull();
    expect((await start({ APP_URL: 'https://app.example/', LINK_KEY: ' k\n' })).appLink).toBe('https://app.example/gym#k');
  });

  it('keeps the app’s changes across an eviction, with NAME_A / NAME_B; LINE never names them', async () => {
    gym = await start({ NAME_A: 'ウェイ' });
    expect((await gym.act({ a: 'skip', d: inDays(3) }, 'A', 'r1')).status).toBe(200);
    expect((await gym.act({ a: 'pause' }, 'B', 'r2')).status).toBe(200);
    expect(state.alarm()).toBeNull(); // stopped: no alarm
    expect(saved()).toMatchObject({ paused: true, days: { [inDays(3)]: 'skip' } });
    gym = await start({ NAME_A: 'ウェイ' }); // evicted
    expect(gym.changes.map((c) => c.a)).toEqual(['pause', 'skip']);
    expect((await gym.getConfig()).changes.map((c) => c.who)).toEqual(['メンバーB', 'ウェイ']); // B unset
    await gym.handle({ type: 'postback', postback: { data: 'a=help' }, source: { groupId: GROUP, userId: 'U1' }, replyToken: 'r3' });
    expect(reply.mock.calls[0][1]).toHaveLength(1);
    expect((reply.mock.calls[0][1] as { text: string }[])[0].text).toBe(messages.HELP_TEXT);
  });

});

describe('/status', () => {
  const runtime = () => state.kv.get('runtime') as Record<string, unknown>;

  it('records each check, newest first: the trigger, the outcome per program, open and new, the push', async () => {
    up({ training: schedule(tomorrowAt('12:00')) });
    responses.pilates = new RateLimited(null);
    await failed(gym.runCheck());
    vi.setSystemTime(NOW + MIN);
    up({ training: schedule(tomorrowAt('12:00'), tomorrowAt('12:30')) });
    await gym.runCheck(false);
    expect(gym.checks).toEqual([
      { t: NOW + MIN, by: 'tap', ms: 0, r: { training: 'ok', pilates: 'ok' }, open: 2, fresh: 1, push: 'held' },
      { t: NOW, by: 'alarm', ms: 0, r: { training: 'ok', pilates: 'rate_limited' }, open: 1, fresh: 1, push: 'ok' },
    ]);
    expect(runtime().checks).toEqual(gym.checks); // saved with the check
    up({ training: schedule(daysAhead(2, '12:00')) });
    push.mockRejectedValueOnce(new LineError('429'));
    await gym.runCheck();
    expect(gym.checks[0]).toMatchObject({ open: 1, fresh: 1, push: 'failed' });
    await gym.runCheck();
    expect(gym.checks[0]).toMatchObject({ fresh: 1, push: 'ok' });
    await gym.runCheck();
    expect(gym.checks[0]).toMatchObject({ open: 1, fresh: 0, push: 'none' });
  });

  it('records an alarm with nothing to check as idle, and keeps the newest CHECKS_KEPT across an eviction', async () => {
    for (let i = 0; i < DAYS_TO_CHECK; i++) setRule(inDays(i), SKIP);
    for (let i = 0; i < CHECKS_KEPT + 3; i++) {
      vi.setSystemTime(NOW + i * MIN);
      await gym.alarm();
    }
    expect(ranges).toEqual([]);
    expect(gym.checks).toHaveLength(CHECKS_KEPT);
    expect(gym.checks[0]).toEqual({ t: NOW + (CHECKS_KEPT + 2) * MIN, by: 'alarm', ms: 0, idle: true, open: 0, fresh: 0, push: 'none' });
    gym = await start();
    expect(gym.checks).toHaveLength(CHECKS_KEPT);
    expect(gym.checks[0].t).toBe(NOW + (CHECKS_KEPT + 2) * MIN);
  });

  it('keeps a day of checks: one older than CHECKS_MS goes with the next check', async () => {
    for (let i = 0; i < DAYS_TO_CHECK; i++) setRule(inDays(i), SKIP);
    await gym.alarm();
    vi.setSystemTime(NOW + CHECKS_MS - MIN);
    await gym.alarm();
    expect(gym.checks).toHaveLength(2);
    vi.setSystemTime(NOW + CHECKS_MS + MIN);
    await gym.alarm();
    expect(gym.checks.map((c) => c.t)).toEqual([NOW + CHECKS_MS + MIN, NOW + CHECKS_MS - MIN]);
  });

  it('keeps the last good check and the last error', async () => {
    up();
    await gym.runCheck();
    expect([gym.lastOk, gym.lastError]).toEqual([NOW, null]);
    vi.setSystemTime(NOW + MIN);
    responses.pilates = new HacomonoError('HTTP 502');
    await failed(gym.runCheck());
    expect([gym.lastOk, gym.lastError]).toEqual([NOW, { t: NOW + MIN, code: 'http_5xx' }]);
    vi.setSystemTime(NOW + 2 * MIN);
    up({ training: schedule(tomorrowAt('12:00')) });
    push.mockRejectedValueOnce(new LineError('429'));
    await gym.runCheck();
    expect([gym.lastOk, gym.lastError]).toEqual([NOW + 2 * MIN, { t: NOW + 2 * MIN, code: 'push_failed' }]);
    gym = await start();
    expect([gym.lastOk, gym.lastError]).toEqual([NOW + 2 * MIN, { t: NOW + 2 * MIN, code: 'push_failed' }]);
  });

  it('reads LINE’s quota and webhook on the alarm after a push that went out, not after one that failed', async () => {
    await gym.alarm(); // the first read
    vi.setSystemTime(NOW + MIN);
    up({ training: schedule(tomorrowAt('12:00')) });
    push.mockRejectedValueOnce(new LineError('500'));
    await gym.alarm();
    expect(quota).toHaveBeenCalledTimes(1);
    quota.mockResolvedValue(null);
    webhookEndpoint.mockResolvedValue({ endpoint: 'https://elsewhere/line/webhook', active: true });
    await gym.alarm(); // the retried alert goes out
    expect(quota).toHaveBeenCalledTimes(2);
    expect(gym.lineFacts).toEqual({ used: 42, limit: null, webhookOk: false, asOf: NOW + MIN });
    expect(runtime().line).toEqual(gym.lineFacts);
    webhookEndpoint.mockResolvedValue({ endpoint: `${URL_}/line/webhook`, active: false });
    down();
    gym.failures = FAILURES_BEFORE_WARNING - 1;
    await gym.alarm(); // a notice goes out
    expect(pushes().at(-1)).toEqual([messages.SITE_DOWN]);
    expect(quota).toHaveBeenCalledTimes(3);
    expect(gym.lineFacts.webhookOk).toBe(false);
    await gym.alarm(); // no push
    expect(quota).toHaveBeenCalledTimes(3);
  });

  it('reads them on an alarm once they are an hour old; a failure keeps the old values', async () => {
    for (let i = 0; i < DAYS_TO_CHECK; i++) setRule(inDays(i), SKIP); // idle alarms: no push
    await gym.alarm();
    expect(quota).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + 60 * MIN);
    await gym.alarm();
    expect(quota).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + 61 * MIN);
    quota.mockRejectedValueOnce(new LineError('500'));
    await gym.alarm();
    expect(quota).toHaveBeenCalledTimes(2);
    expect(gym.lineFacts).toEqual({ used: 42, limit: 200, webhookOk: true, asOf: NOW });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("could not read LINE's quota"));
    await gym.alarm(); // still old: tried again
    expect(gym.lineFacts.asOf).toBe(NOW + 61 * MIN);
  });

  it('getStatus: the payload, from memory, never writing or setting an alarm', async () => {
    gym = await start({ COMMIT: 'abc1234' });
    up({ training: schedule(tomorrowAt('12:00')) });
    await gym.alarm();
    await state.ctx.storage.deleteAlarm();
    state.kv.clear();
    const s = await gym.getStatus();
    expect(s).toEqual({
      v: 1, now: NOW, mode: 'bot', sha: 'abc1234', verdict: 'broken', reasons: ['no_alarm'], intervalMin: 15,
      paused: false, nextCheck: null, lastCheck: NOW, lastOk: NOW, lastError: null, failures: 0, siteDownSent: false,
      retryPending: false, checks: gym.checks, line: { used: 42, limit: 200, webhookOk: true, asOf: NOW },
    });
    expect(state.kv.size).toBe(0);
    expect(state.alarm()).toBeNull();
    await state.ctx.storage.setAlarm(NOW + INTERVAL);
    expect(await gym.getStatus()).toMatchObject({ verdict: 'healthy', reasons: [], nextCheck: NOW + INTERVAL });
    const text = JSON.stringify(await gym.getStatus());
    expect(text).not.toContain(GROUP);
    expect(text).not.toContain(isoJst(tomorrowAt('12:00')));
  });

  it('getStatus: stopped and off', async () => {
    gym.store.setPaused(true);
    expect(await gym.getStatus()).toMatchObject({ verdict: 'stopped', paused: true, nextCheck: null });
    gym = await start({ MODE: 'off', LINE_GROUP_ID: '' });
    expect(await gym.getStatus()).toMatchObject({ verdict: 'off', reasons: ['mode_off', 'no_group'], mode: 'off' });
  });
});

// ---- a day's gym (千種店 Aブース, 12-14; v2: part of each day's setting): checked there only, by lessons calls ----

/** A lessons answer for Aブース: each lesson [start, program id] open (none booked), plus one booked lesson. */
function lessons(...open: [number, number][]): object {
  const item = (start: number, program: number, count: number) => ({ studio_room_id: 69, studio_room_space_id: 41, program_id: program,
    start_at: isoJst(start), end_at: isoJst(start + 30 * MIN), is_reservable: true, reservation_count: count, is_experience: false });
  return { data: { studio_lessons: { studio_room_spaces: [{ id: 41, studio_room_id: 69, space_num: 1 }],
    items: [item(at(today(), '10:00'), 152, 1), ...open.map(([t, p]) => item(t, p, 0))] } } };
}
const WEIGHT = 152, BOTH = 114, PILATES = 72;
const CHIKUSA_BOOK = 'https://element-gym.hacomono.jp/reserve/schedule/69/69/';
/** Days `from`..`to` (from today) at 千種店. */
const awayFor = (from: number, to: number) => { for (let i = from; i <= to; i++) gym.store.setGym(inDays(i), 'chikusa'); };

describe('the away gym', () => {
  it('checks the away days at the away gym only (one lessons call), the other days at home as ever', async () => {
    awayFor(1, 3); // Tue..Thu; today (Mon) at home
    up({ training: schedule(at(today(), '12:30'), tomorrowAt('12:00')) }); // home's tomorrow: an away day, never
    responses.lessons = lessons([tomorrowAt('12:00'), WEIGHT], [tomorrowAt('10:00'), WEIGHT], [daysAhead(2, '12:30'), BOTH]);
    const open = await gym.runCheck();
    expect(open.map((s) => [s.gym ?? 'togoshi', s.start])).toEqual([['togoshi', at(today(), '12:30')], ['chikusa', tomorrowAt('12:00')], ['chikusa', daysAhead(2, '12:30')]]);
    expect(ranges).toEqual([[today(), today()], [today(), today()]]); // home: through its last day (today)
    expect(lessonRanges).toEqual([[inDays(1), inDays(3)]]);
    expect(slept).toHaveLength(2); // the three requests spaced
    expect(push).toHaveBeenCalledTimes(1); // one push per check
    expect(pushes()[0]).toEqual([
      '🟢 空きが出ました！',
      messages.dayLabel(today()), '・12:30〜13:00　💪 パーソナルトレーニング', messages.BOOK_LINE,
      '📍千種店 Aブース', messages.dayLabel(inDays(1)), '・12:00〜12:30　💪 ウェイト', messages.dayLabel(inDays(2)), '・12:30〜13:00　💪🧘 ウェイト／ピラティス',
      `予約はこちら👉 ${CHIKUSA_BOOK}`
    ]);
    expect(gym.checks[0]!.r).toEqual({ training: 'ok', pilates: 'ok', lessons: 'ok' });
  });

  it('a day at the away gym only: no home request at all; announced once (with its gym), alerted again for nothing', async () => {
    awayFor(0, 3);
    responses.lessons = lessons([at(today(), '12:30'), WEIGHT]);
    await gym.runCheck();
    expect([ranges, lessonRanges, slept]).toEqual([[], [[today(), inDays(3)]], []]);
    expect(gym.store.isNotified(at(today(), '12:30'), 'chikusa')).toBe(true);
    expect(gym.store.isNotified(at(today(), '12:30'))).toBe(false);
    expect(saved().notified).toEqual([`chikusa@${isoJst(at(today(), '12:30'))}`]);
    await gym.runCheck();
    expect(push).toHaveBeenCalledTimes(1);
    expect(pushes()[0]).toEqual(['🟢 空きが出ました！', '📍千種店 Aブース', messages.dayLabel(today()), '・12:30〜13:00　💪 ウェイト', `予約はこちら👉 ${CHIKUSA_BOOK}`]);
  });

  it('a day at the away gym alerts on any open lesson, each naming its kind (その他 too, logged once)', async () => {
    const t = (c: string) => tomorrowAt(c);
    up();
    responses.lessons = lessons([t('12:00'), WEIGHT], [t('12:30'), BOTH], [t('15:00'), 999], [t('16:00'), PILATES]);
    awayFor(1, 1);
    setRule(inDays(1), ANY);
    expect((await gym.runCheck(false, true)).map((s) => s.gym && s.kind)).toEqual(['weight', 'both', 'other', 'pilates']);
    await gym.runCheck(false, true);
    expect(vi.mocked(console.warn).mock.calls.filter((c) => String(c[0]).startsWith('unknown_program')).length).toBe(1); // once
  });

  it('chunksOf: an away gym\'s days as lessons calls, each its first day to the last within 7 days of it, home days between left out', () => {
    const days = Array.from({ length: 25 }, (_, i) => inDays(i));
    const at10 = new Set([inDays(8)]);
    const chunks = chunksOf(days, (d) => (d === inDays(0) || at10.has(d) ? 'togoshi' : 'chikusa'));
    expect(chunks).toEqual([['chikusa', inDays(1), inDays(7)], ['chikusa', inDays(9), inDays(15)], ['chikusa', inDays(16), inDays(22)], ['chikusa', inDays(23), inDays(24)]]);
    expect(chunksOf(days, () => 'togoshi')).toEqual([]);
  });

  it('away days past LESSON_DAYS: one lessons call per 7 days (spaced), a lesson in the second alerted', async () => {
    awayFor(1, 10);
    for (let i = 1; i <= 10; i++) setRule(inDays(i), ANY);
    responses.lessons = lessons([daysAhead(9, '15:00'), WEIGHT]);
    up();
    const open = await gym.runCheck();
    expect(lessonRanges).toEqual([[inDays(1), inDays(7)], [inDays(8), inDays(10)]]);
    expect(slept).toHaveLength(3); // home's two, then two lessons calls: each spaced
    expect(open.map((s) => [s.gym, s.start])).toEqual([['chikusa', daysAhead(9, '15:00')]]);
    expect(gym.checks[0]!.r).toEqual({ training: 'ok', pilates: 'ok', lessons: 'ok' });
  });

  it('the app’s 今すぐ確認 at its most (a home day, then 名古屋 to the last day shown: CHECK_ASKS_MAX requests): spaced 1 s at least, its sleeps and requests inside the app’s wait for it', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    up();
    responses.lessons = lessons();
    setRule(today(), ANY);
    awayFor(1, DAYS_SHOWN - 1);
    for (let i = 1; i < DAYS_SHOWN; i++) setRule(inDays(i), ANY);
    const r = await gym.act({ a: 'check' }, 'A', 'r1');
    expect(r.status).toBe(200);
    expect(ranges.length + lessonRanges.length).toBe(CHECK_ASKS_MAX);
    expect(Math.min(...slept)).toBeGreaterThanOrEqual(1000);
    // (each request its typical few seconds on top: the app's wait never shorter than all of it)
    expect(slept.reduce((x, y) => x + y, 0) + CHECK_ASKS_MAX * 3000).toBeLessThanOrEqual(CHECK_ACT_MS);
    expect(CHECK_ACT_MS).toBeGreaterThanOrEqual(30_000);
  });

  it('LINE’s 🔎 is spaced as the app’s (someone waits on the reply token), the alarm’s check as the alarm', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    up();
    setRule(today(), ANY);
    await gym.handle({ type: 'postback', postback: { data: 'a=check' }, source: { groupId: GROUP, userId: 'U1' }, replyToken: 'r1' });
    expect(slept.length).toBeGreaterThan(0);
    expect(Math.max(...slept)).toBeLessThanOrEqual(ASK_GAP_MS.app[1]);
    slept.length = 0;
    await gym.runCheck();
    expect(Math.min(...slept)).toBeGreaterThanOrEqual(ASK_GAP_MS.alarm[0]);
  });

  it('one of the lessons calls failing: the check is partial (lessons failed), the other\'s lessons kept', async () => {
    awayFor(0, 10);
    for (let i = 0; i <= 10; i++) setRule(inDays(i), ANY);
    let n = 0;
    vi.mocked(fetch).mockImplementation(async (url) => {
      const q = JSON.parse(new URL(String(url)).searchParams.get('query')!);
      lessonRanges.push([q.date_from, q.date_to]);
      return n++ ? new Response('{}', { status: 500 }) : Response.json(lessons([daysAhead(2, '15:00'), WEIGHT]));
    });
    const e = await failed(gym.runCheck());
    expect([e.allFailed, e.found.length, lessonRanges.length, gym.checks[0]!.r]).toEqual([false, 1, 2, { lessons: 'http_5xx' }]);
  });

  it('config\'s open slots: a day moved to another gym since the check shows none of its old gym\'s (V2-05)', async () => {
    awayFor(1, 1);
    setRule(inDays(1), ANY);
    up({ training: schedule(at(today(), '12:30')) });
    responses.lessons = lessons([tomorrowAt('12:00'), WEIGHT]);
    await gym.runCheck(false, true);
    const open = async () => (((await gym.getConfig()) as unknown as { open: { day: Day; gym?: string }[] }).open).map((x) => [x.day, x.gym ?? 'togoshi']);
    expect(await open()).toEqual([[today(), 'togoshi'], [inDays(1), 'chikusa']]);
    gym.store.setGym(inDays(1), 'togoshi');
    expect(await open()).toEqual([[today(), 'togoshi']]);
  });

  it('a cleared day\'s announced time at the away gym isn\'t shown on it once it\'s at home again', async () => {
    gym.store.setGym(inDays(1), 'chikusa');
    gym.store.markNotified([tomorrowAt('12:00')], 'chikusa');
    expect(((await gym.getConfig()) as unknown as Record<string, any>).rows[1].announced).toEqual(['12:00']);
    gym.store.setGym(inDays(1), 'togoshi');
    expect(((await gym.getConfig()) as unknown as Record<string, any>).rows[1].announced).toEqual([]);
  });

  it('the lessons failing: a partial check (home\'s found); the away days alone failing: the site down', async () => {
    awayFor(1, 3);
    up({ training: schedule(at(today(), '12:30')) });
    responses.lessons = new HacomonoError('HTTP 500');
    const e = await failed(gym.runCheck());
    expect([e.allFailed, starts(e.found)]).toEqual([false, [at(today(), '12:30')]]);
    expect(gym.checks[0]!.r).toEqual({ training: 'ok', pilates: 'ok', lessons: 'http_5xx' });
    awayFor(0, 3);
    lessonRanges = [];
    const e2 = await failed(gym.runCheck());
    expect([e2.allFailed, ranges.length, lessonRanges.length]).toEqual([true, 2, 1]);
  });

  it('a passed day\'s gym is dropped (a check\'s purge, and config at once: a paused bot runs none)', async () => {
    gym.store.setGym(inDays(-1), 'chikusa');
    gym.store.setPaused(true);
    const cfg = (await gym.getConfig()) as unknown as Record<string, any>;
    expect([gym.store.gyms(), saved().version, cfg.away]).toEqual([[], 3, null]);
  });

  it('a ⏳ that has passed is cleared by config too, as by a check (a paused bot runs none): the calendar\'s ⏳ gone as the editor\'s, the day\'s base as after a check', async () => {
    const d = inDays(1), from = daysAhead(1, '10:30');
    setRule(d, ANY);
    gym.store.setCheckFrom(d, from, today());
    gym.store.setPaused(true);
    const rowOf = async () => ((await gym.getConfig()) as unknown as { rows: { day: Day; from: number | null; base: string }[] }).rows.find((r) => r.day === d)!;
    expect((await rowOf()).from).toBe(from);
    vi.setSystemTime(at(d, '11:00'));
    const row = await rowOf();
    expect(row.from).toBeNull();
    gym.store.purge(Date.now());
    expect((await rowOf()).base).toBe(row.base);
  });

  it('the gym act: a day or many, its base (stale), fill sets 🔔 終日 on the days with no saved rule only (filled), unset + the gym back undoes it', async () => {
    const act = async (body: object, by: 'A' | 'B' = 'A') => (await gym.act(body, by, 'r1'));
    const rowsOf = async () => ((await gym.getConfig()) as unknown as { rows: { day: Day; gym: string; rule: unknown; base: string; weekend: boolean }[] }).rows;
    // today Mon 10-12: +1 Tue (default day, unset), +4 Fri (past the default days, unset), +5 Sat (an unset weekend),
    // +6 Sun with an explicit... weekend オフ is never saved; +7 Mon with an explicit 通知オフ, +8 with ⏰ 18:00〜20:00
    setRule(inDays(7), SKIP);
    setRule(inDays(8), ['18:00', '20:00']);
    let rows = await rowsOf();
    const days = [1, 4, 5, 7, 8].map((n) => ({ d: inDays(n), base: rows.find((r) => r.day === inDays(n))!.base }));
    const r = await act({ a: 'gym', days, gym: 'chikusa', fill: true });
    const body = r.body as Record<string, any>;
    expect([r.status, body.ok, body.changed, body.filled]).toEqual([200, true, true, [inDays(1), inDays(4), inDays(5)]]);
    expect([1, 4, 5, 7, 8].map((n) => [gym.store.gymOn(inDays(n)), gym.store.rule(inDays(n))]))
      .toEqual([['chikusa', ANY], ['chikusa', ANY], ['chikusa', ANY], ['chikusa', SKIP], ['chikusa', ['18:00', '20:00']]]);
    expect(body.config.rows.filter((x: { gym: string }) => x.gym === 'chikusa').length).toBe(5);
    expect(body.config.changes.filter((c: { a: string }) => c.a === 'gym').map((c: { d: Day; filled?: true; g: string }) => [c.d, c.g, c.filled ?? false]).sort())
      .toEqual([[inDays(1), 'chikusa', true], [inDays(4), 'chikusa', true], [inDays(5), 'chikusa', true], [inDays(7), 'chikusa', false], [inDays(8), 'chikusa', false]]);
    expect(body.config.text).toContain(`・${messages.dayLabel(inDays(1))}　${messages.ANY_LABEL}　📍千種店 Aブース`);
    expect(body.reply.split('\n')[0]).toBe(`👍 ${messages.dayLabel(inDays(1))}を ${messages.ANY_LABEL}　📍千種店 Aブース にしました。`);
    // a stale base: nothing applied
    const stale = await act({ a: 'gym', days: [days[3]!], gym: 'togoshi' }, 'B');
    expect([stale.status, (stale.body as { error: string }).error, gym.store.gymOn(inDays(7))]).toEqual([409, 'stale', 'chikusa']);
    // the undo: unset the filled days, the gym back; the explicit オフ and ⏰ days keep their rules
    await act({ a: 'unset', days: body.filled.map((d: Day) => ({ d })) });
    await act({ a: 'gym', days: [1, 4, 5, 7, 8].map((n) => ({ d: inDays(n) })), gym: 'togoshi' });
    expect([1, 4, 5, 7, 8].map((n) => [gym.store.gymOn(inDays(n)), gym.store.rule(inDays(n)) ?? null]))
      .toEqual([['togoshi', null], ['togoshi', null], ['togoshi', null], ['togoshi', SKIP], ['togoshi', ['18:00', '20:00']]]);
    expect(saved().version).toBe(3);
    // no fill for home, nothing to change: unchanged
    const again = await act({ a: 'gym', d: inDays(1), gym: 'togoshi' });
    expect([(again.body as { changed: boolean }).changed, (again.body as { filled: Day[] }).filled]).toEqual([false, []]);
  });

  it('a day act carries the gym too (one act, one base); 🧹 keeps the gym and its reply names it', async () => {
    const d = inDays(2);
    const r = await gym.act({ a: 'range', d, s: '12:00', e: '14:00', gym: 'chikusa' }, 'A', 'r1');
    expect([r.status, gym.store.gymOn(d), gym.store.rule(d)]).toEqual([200, 'chikusa', ['12:00', '14:00']]);
    const reset = await gym.act({ a: 'reset', d }, 'A', 'r2');
    expect([gym.store.gymOn(d), gym.store.rule(d), (reset.body as { reply: string }).reply])
      .toEqual(['chikusa', undefined, `👍 ${messages.dayLabel(d)}の設定をリセットしました。いまは ⏰ 12:00〜13:00（ふだん）　📍千種店 Aブース です。`]);
    expect((await gym.act({ a: 'any', d }, 'A', 'r3')).status).toBe(200);
    expect(gym.store.gymOn(d)).toBe('chikusa'); // absent: kept
  });

  it('an older page\'s away act: its days\' gym (today..to, no fill), cleared: home on every away day; its base the days\' gyms', async () => {
    const cfg = (await gym.getConfig()) as unknown as Record<string, any>;
    const set = await gym.act({ a: 'away', gym: 'chikusa', from: inDays(-2), to: inDays(3), kind: 'weight', base: cfg.awayBase }, 'A', 'r1');
    expect([set.status, gym.store.gyms().map(([d]) => d), gym.store.rule(inDays(3))]).toEqual([200, [0, 1, 2, 3].map(inDays), undefined]);
    expect((set.body as { config: { away: null } }).config.away).toBeNull();
    const stale = await gym.act({ a: 'away', clear: true, base: cfg.awayBase }, 'B', 'r2');
    expect([stale.status, gym.store.gyms().length]).toEqual([409, 4]);
    const fresh = ((await gym.getConfig()) as unknown as Record<string, any>).awayBase;
    expect((await gym.act({ a: 'away', clear: true, base: fresh }, 'A', 'r3')).status).toBe(200);
    expect(gym.store.gyms()).toEqual([]);
    expect([(await gym.act({ a: 'away', gym: 'chikusa', from: inDays(3), to: inDays(1), kind: 'any' }, 'A', 'r4')).status,
      (await gym.act({ a: 'away', gym: 'chikusa', from: inDays(-3), to: inDays(-1), kind: 'any' }, 'A', 'r5')).status]).toEqual([422, 422]);
    expect((await gym.act({ a: 'away', clear: true }, 'A', 'r6')).body).toMatchObject({ ok: true, changed: false });
  });

  it('none set: config\'s rows all at home, 📋 as it was (no 📍), saved as version 3', async () => {
    const cfg = (await gym.getConfig()) as unknown as Record<string, any>;
    expect(cfg.rows.every((x: { gym: string }) => x.gym === 'togoshi')).toBe(true);
    expect([cfg.text.includes('📍'), cfg.away, saved()?.version ?? 3]).toEqual([false, null, 3]);
  });
});
