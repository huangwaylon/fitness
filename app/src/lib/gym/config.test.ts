// ボット's ジム tab's calls (config.ts): GET /gym/config checked (garbled → null, an older Worker's hides the section),
// what the section shows after each outcome, and POST /gym/act (its body and headers, the answer's config, the
// refusals with the bot's hint, a 409's config, a 429's Retry-After, offline; each failure logged as gym.fail).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRan, fetchConfig, openAt, parseConfig, postAct, settle, type ConfigReply, type GymConfig } from './config.ts';
import { CHECK_ACT_MS, addDays, type DayRow } from './contract.ts';
import { takeLinkKey } from './linkKey.ts';

const logs = vi.hoisted(() => [] as unknown[][]);
vi.mock('#lib/sync/log.ts', () => ({ log: (...a: unknown[]) => void logs.push(a) }));

const NOW = Date.parse('2026-10-03T12:00:00+09:00');
const KEY = 'a'.repeat(64);
const URL_ = 'https://gym.example';

const row = (i: number, patch: Partial<DayRow> = {}): DayRow =>
  ({ day: addDays('2026-10-03', i), rule: null, usual: i < 4, weekend: false, from: null, announced: [], resettable: false, base: `b${i}`, ...patch });

/** GET /gym/config's answer (gym/src/actions.ts config): 📋's parts, the 25 rows and the rest. */
function wire(): GymConfig {
  const days = [
    { day: '2026-10-03', date: '10/3（土）', rule: '⏰ 12:00〜13:00（ふだん）', from: null, soft: false },
    { day: '2026-10-04', date: '10/4（日）', rule: '🔕 通知オフ', from: null, soft: true }
  ];
  const rows = Array.from({ length: 25 }, (_, i) => row(i));
  rows[1] = row(1, { rule: 'skip', resettable: true });
  rows[2] = row(2, { rule: ['18:00', '20:00'], from: NOW + 3_600_000, announced: ['18:30'], resettable: true });
  return {
    v: 1, now: NOW, title: '📋 日ごとの設定', days, notice: null, check: '15分ごとにチェック・前回 11:45・次回 12:15', text: '📋 …', paused: false,
    intervalMin: 15, lastCheck: NOW - 900_000, nextCheck: NOW + 900_000, rows, defaultDays: 4, intervals: [10, 15, 30, 60], checkReadyAt: null, checking: false,
    changes: [{ t: NOW - 60_000, by: 'A', who: 'ウェイ', a: 'skip', d: '2026-10-04', text: '10/4（日）🔕 通知オフ（ウェイ）' }],
    open: [{ day: '2026-10-04', start: '12:00', end: '12:30', programs: ['training', 'pilates'] }], openAt: NOW - 900_000
  };
}

describe('parseConfig', () => {
  it('each day\'s gym, the 名古屋 lessons at any clock with their kind; a gym change\'s g and filled', () => {
    const w = wire();
    const x = { ...w, rows: w.rows.map((r) => ({ ...r, gym: r.day >= '2026-10-05' && r.day <= '2026-10-08' ? 'chikusa' : 'togoshi' })),
      open: [...w.open!, { day: '2026-10-05', start: '10:15', end: '10:45', programs: ['training'], gym: 'chikusa', kind: 'weight' }, { day: '2026-10-05', start: '11:15', end: '11:45', programs: [], gym: 'togoshi' }],
      changes: [{ t: NOW, by: 'A', who: 'ウェイ', a: 'gym', d: '2026-10-05', g: 'chikusa', filled: true, text: '…' }] };
    const c = parseConfig(JSON.parse(JSON.stringify(x)))!;
    expect([1, 2, 5, 6].map((i) => c.rows[i].gym)).toEqual(['togoshi', 'chikusa', 'chikusa', 'togoshi']);
    // (a quarter-hour clock is 名古屋's only: the home gym's slot at 11:15 is garbled, left out)
    expect(c.open).toEqual([w.open![0], { day: '2026-10-05', start: '10:15', end: '10:45', programs: ['training'], gym: 'chikusa', kind: 'weight' }]);
    expect(c.changes[0]).toMatchObject({ a: 'gym', g: 'chikusa', filled: true });
  });
  it('keeps it all', () => {
    expect(parseConfig(JSON.parse(JSON.stringify(wire())))).toEqual(wire());
  });

  it.each([
    ['not an object', () => 'nope'],
    ['another version', () => ({ ...wire(), v: 2 })],
    ['an older Worker’s (no rows)', () => ({ ...wire(), rows: undefined })],
    ['a row with a bad rule', () => ({ ...wire(), rows: [row(0, { rule: ['12:15', '13:00'] })] })],
    ['a row with a bad announced time', () => ({ ...wire(), rows: [row(0, { announced: ['noon'] })] })],
    ['a row with a text ⏳', () => ({ ...wire(), rows: [{ ...row(0), from: '12:00' }] })],
    ['a day without its rule', () => ({ ...wire(), days: [{ day: '2026-10-03', date: '10/3（土）' }] })],
    ['a notice that isn’t text', () => ({ ...wire(), notice: true })],
    ['paused not a boolean', () => ({ ...wire(), paused: 'no' })],
    ['a proxy’s page', () => ({ ok: false, error: 'unauthorized' })]
  ])('garbled → null: %s', (_, make) => {
    expect(parseConfig(make())).toBeNull();
  });

  it('leaves a garbled change out, and takes missing extras as their defaults', () => {
    const p = { ...wire(), changes: [{ t: 'x' }, ...wire().changes], intervals: undefined, checking: undefined, defaultDays: undefined };
    expect(parseConfig(p)).toMatchObject({ changes: wire().changes, intervals: [10, 15, 30, 60], checking: false, defaultDays: 4 });
  });

  it('いま空いている枠: a garbled slot or program left out; an older Worker’s config (none) has none', () => {
    const open = [{ day: '2026-10-04', start: '12:15', end: '12:30', programs: ['training'] }, { day: '2026-10-04', start: '13:00', end: '13:30', programs: ['pilates', 'yoga'] }];
    expect(parseConfig({ ...wire(), open, openAt: 'x' })).toMatchObject({ open: [{ ...open[1], programs: ['pilates'] }], openAt: null });
    expect(parseConfig({ ...wire(), open: undefined, openAt: undefined })).toMatchObject({ open: [], openAt: null });
  });

  it('openAt: the slots not started yet', () => {
    const cfg = { ...wire(), open: [{ day: '2026-10-03', start: '12:00', end: '12:30', programs: ['training' as const] }, ...wire().open!] };
    expect(openAt(cfg, NOW - 1)).toHaveLength(2);
    expect(openAt(cfg, NOW)).toEqual(wire().open);
    expect(openAt({ ...cfg, open: undefined }, NOW)).toEqual([]);
  });

  it('reads a weekend row; an older Worker’s rows (no weekend) as weekdays', () => {
    const sat = { ...row(0), rule: 'skip', usual: false, weekend: true };
    expect(parseConfig({ ...wire(), rows: [sat] })?.rows[0]).toEqual(sat);
    const { weekend: _, ...old } = row(0);
    expect(parseConfig({ ...wire(), rows: [old] })?.rows[0].weekend).toBe(false);
  });
});

describe('fetchConfig', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: unknown) => {
    const f = vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('asks with this phone’s key, never from a cache', async () => {
    const f = answer(200, wire());
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: true, config: wire() });
    expect(f).toHaveBeenCalledWith(`${URL_}/gym/config`, expect.objectContaining({ cache: 'no-store', headers: { Authorization: `Bearer ${KEY}` } }));
  });

  it('hides the section for an older Worker (404, or 📋’s parts without the rows), a key it won’t take (401, 403), or no key', async () => {
    for (const s of [401, 403, 404]) {
      answer(s, 'not found');
      expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'hide' });
    }
    const { rows: _, ...old } = wire();
    answer(200, old);
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'hide' });
    const f = answer(200, wire());
    expect(await fetchConfig(undefined, URL_, null)).toEqual({ ok: false, why: 'hide' });
    expect(await fetchConfig(undefined, '', KEY)).toEqual({ ok: false, why: 'hide' });
    expect(f).not.toHaveBeenCalled();
  });

  it('fails on a server error or garbage; unreached when fetch throws (offline, or a refused preflight)', async () => {
    answer(500, '{}');
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'failed' });
    answer(200, { v: 1, rows: 'x' });
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'failed' });
    answer(200, '<html>');
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'failed' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'unreached' });
  });

  it('a hung network (lie-fi): unreached once its answer or its body is past the deadline, never a wait for ever', async () => {
    // (the headers never come)
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)))));
    expect(await fetchConfig(undefined, URL_, KEY, 20)).toEqual({ ok: false, why: 'unreached' });
    // the headers in time, the body never whole
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => new Response(new ReadableStream({ start: (c) => init.signal!.addEventListener('abort', () => c.error(init.signal!.reason)) }))));
    expect(await fetchConfig(undefined, URL_, KEY, 20)).toEqual({ ok: false, why: 'unreached' });
  });

  it('the LINE link’s key refused (401: rotated): `link`, which drops the kept settings', async () => {
    const LINK = '7a'.repeat(32);
    takeLinkKey(`#${LINK}`, null);
    answer(401, '{"ok":false,"error":"unauthorized"}');
    expect(await fetchConfig(undefined, URL_)).toEqual({ ok: false, why: 'link' });
    answer(403, '{}');
    expect(await fetchConfig(undefined, URL_)).toEqual({ ok: false, why: 'hide' });
    takeLinkKey('', null);
    expect(settle(wire(), { ok: false, why: 'link' })).toEqual({ cfg: null, state: 'hidden' });
  });

  it('takes the read gym.html began (early.ts) when it is this Worker’s and key’s, once', async () => {
    const f = answer(500, '{}');
    const w = globalThis as { __gymEarly?: unknown };
    w.__gymEarly = { u: URL_, k: KEY, c: Promise.resolve(new Response(JSON.stringify(wire()))) };
    expect(await fetchConfig(undefined, URL_, 'ff'.repeat(32))).toEqual({ ok: false, why: 'failed' }); // another key: fetched
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: true, config: wire() });
    expect(w.__gymEarly).toBeUndefined();
    expect(await fetchConfig(undefined, URL_, KEY)).toEqual({ ok: false, why: 'failed' });
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('settle', () => {
  const good: ConfigReply = { ok: true, config: wire() };
  const no = (why: 'hide' | 'failed' | 'unreached'): ConfigReply => ({ ok: false, why });

  it('shows a good answer', () => {
    expect(settle(null, good)).toEqual({ cfg: wire(), state: 'ok' });
  });

  it('before any good answer: unreached hides (an older Worker’s refused preflight looks the same), failed offers a retry', () => {
    expect(settle(null, no('unreached'))).toEqual({ cfg: null, state: 'hidden' });
    expect(settle(null, no('hide'))).toEqual({ cfg: null, state: 'hidden' });
    expect(settle(null, no('failed'))).toEqual({ cfg: null, state: 'failed' });
  });

  it('after one: a failure keeps it under the retry row; hide drops it', () => {
    expect(settle(wire(), no('unreached'))).toEqual({ cfg: wire(), state: 'failed' });
    expect(settle(wire(), no('failed'))).toEqual({ cfg: wire(), state: 'failed' });
    expect(settle(wire(), no('hide'))).toEqual({ cfg: null, state: 'hidden' });
  });
});

describe('postAct', () => {
  beforeEach(() => void logs.splice(0));
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    const f = vi.fn(async (_u: string, _i: RequestInit) => new Response(JSON.stringify(body), { status, headers }));
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('posts the act with the key and a request id, and takes the config after it', async () => {
    const f = answer(200, { ok: true, changed: true, reply: '👍 …', config: wire() });
    expect(await postAct({ a: 'any', d: '2026-10-05', base: 'b2' }, undefined, URL_, KEY)).toEqual({ ok: true, changed: true, config: wire() });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(`${URL_}/gym/act`);
    expect(init).toMatchObject({ method: 'POST', cache: 'no-store', body: '{"a":"any","d":"2026-10-05","base":"b2"}' });
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'X-Request-Id': expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(logs).toEqual([]);
  });

  it('🔎: the lines, partial and the slots', async () => {
    const slots = [{ day: '2026-10-04', start: '12:00', end: '12:30', programs: ['training', 'x'] }];
    answer(200, { ok: true, changed: false, reply: '', config: wire(), lines: ['🟢 いま空いている枠', '10/4（日）'], partial: false, slots });
    expect(await postAct({ a: 'check' }, undefined, URL_, KEY)).toMatchObject({ ok: true, lines: ['🟢 いま空いている枠', '10/4（日）'], partial: false, slots: [{ ...slots[0], programs: ['training'] }] });
  });

  it('a refusal: the code, the bot’s hint, a 409’s config, a 429’s seconds; logged with the code and the id', async () => {
    answer(409, { ok: false, error: 'stale', hint: 'ほかの人が…', config: wire() });
    expect(await postAct({ a: 'skip', d: '2026-10-05', base: 'old' }, undefined, URL_, KEY)).toEqual({ ok: false, err: 'stale', http: 409, hint: 'ほかの人が…', config: wire() });
    answer(429, { ok: false, error: 'cooldown', hint: '⏱️ 45秒ほど…' }, { 'Retry-After': '45' });
    expect(await postAct({ a: 'check' }, undefined, URL_, KEY)).toEqual({ ok: false, err: 'cooldown', http: 429, hint: '⏱️ 45秒ほど…', retryAfter: 45 });
    answer(422, { ok: false, error: 'from_passed', hint: 'その日時はもう過ぎています。' });
    expect(await postAct({ a: 'from', d: '2026-10-03', at: '09:00' }, undefined, URL_, KEY)).toMatchObject({ ok: false, err: 'from_passed', http: 422 });
    answer(502, '<html>');
    expect(await postAct({ a: 'check' }, undefined, URL_, KEY)).toEqual({ ok: false, err: 'http', http: 502 });
    expect(logs.map(([name, f, level]) => [name, (f as { err: string }).err, (f as { rid: string }).rid.length, level])).toEqual([
      ['gym.fail', 'stale', 8, 1], ['gym.fail', 'cooldown', 8, 1], ['gym.fail', 'from_passed', 8, 1], ['gym.fail', 'http', 8, 2]
    ]);
  });

  it('今すぐ確認 waited for as long as its requests can take (the contract\'s CHECK_ACT_MS, 30 s at least), another act 20 s', async () => {
    const clock = vi.spyOn(AbortSignal, 'timeout');
    answer(200, { ok: true, changed: false, reply: '', config: wire(), lines: [], slots: [] });
    await postAct({ a: 'check' }, undefined, URL_, KEY);
    answer(200, { ok: true, changed: true, reply: '', config: wire() });
    await postAct({ a: 'pause' }, undefined, URL_, KEY);
    expect(clock.mock.calls.map((c) => c[0])).toEqual([CHECK_ACT_MS, 20_000]);
    expect(CHECK_ACT_MS).toBeGreaterThanOrEqual(30_000);
    clock.mockRestore();
  });

  it('offline, garbage, no key; the page’s own abort is no failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    expect(await postAct({ a: 'pause' }, undefined, URL_, KEY)).toEqual({ ok: false, err: 'offline', http: null });
    answer(200, { ok: true });
    expect(await postAct({ a: 'pause' }, undefined, URL_, KEY)).toEqual({ ok: false, err: 'json', http: 200 });
    expect(await postAct({ a: 'pause' }, undefined, URL_, null)).toEqual({ ok: false, err: 'no_key', http: null });
    const ctl = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => { ctl.abort(); throw new DOMException('aborted', 'AbortError'); }));
    logs.splice(0);
    await postAct({ a: 'pause' }, ctl.signal, URL_, KEY);
    expect(logs).toEqual([]);
  });
});

describe('checkRan (a 今すぐ確認 whose answer was lost: the settings read again)', () => {
  const before = wire();
  it('ran: a check since the one before, the 🔎 cooldown on, none running', () => {
    expect(checkRan(before, { ...wire(), lastCheck: NOW + 5_000, checkReadyAt: NOW + 60_000 })).toBe(true);
    expect(checkRan(null, { ...wire(), lastCheck: NOW + 5_000, checkReadyAt: NOW + 60_000 })).toBe(true);
  });
  it('not: no check since, an alarm\'s alone (no cooldown), or one still running', () => {
    expect(checkRan(before, { ...wire(), checkReadyAt: NOW + 60_000 })).toBe(false);
    expect(checkRan(before, { ...wire(), lastCheck: NOW + 5_000 })).toBe(false);
    expect(checkRan(before, { ...wire(), lastCheck: NOW + 5_000, checkReadyAt: NOW + 60_000, checking: true })).toBe(false);
  });
});
