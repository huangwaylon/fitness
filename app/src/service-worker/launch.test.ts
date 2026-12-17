// The launch's race and logs (launch.ts): checkShell, checkLog, marked, netLog, the first launch's warm-up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromOlder } from './caches.ts';
import { marked, netLog, bigFetchName, BIG_FETCH, checkShell, checkLog, CHECK_MS, FRESH_MS, freshNow, warmable, WARM_MAX } from './launch.ts';

describe("a first launch's files kept once the worker is in (warmable)", () => {
  const O = 'https://island.test';
  it('the room\'s and the on-use art, ours only, each once; not the precached villagers, the chunks, a relay or a bad URL', () => {
    const urls = [`${O}/room/world3d/tree.glb?v=1`, `${O}/room/tex/ab.ktx2p?e=2`, `${O}/room/world3d/tree.glb?v=1`, `${O}/room/player/everyday.12345678.pak`, `${O}/art/villagers/goldie.webp`,
      `${O}/art/villagers/bob-icon.webp`, `${O}/terrain/nh/sand.webp?v=3`, `${O}/art/critters/fish/koi.webp`, `${O}/_app/immutable/chunks/x.js`, 'https://relay.test/room/x', 'nope', 7];
    expect(warmable(urls, O)).toEqual([`${O}/room/world3d/tree.glb?v=1`, `${O}/room/tex/ab.ktx2p?e=2`, `${O}/room/player/everyday.12345678.pak`, `${O}/art/villagers/bob-icon.webp`, `${O}/terrain/nh/sand.webp?v=3`, `${O}/art/critters/fish/koi.webp`]);
  });
  it('at most WARM_MAX', () => {
    expect(warmable(Array.from({ length: WARM_MAX + 5 }, (_, i) => `${O}/room/m${i}.glb`), O)).toHaveLength(WARM_MAX);
  });
});

describe('a launch checks the deployed build in the background (checkShell, checkLog)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const V = '2026-11-14.aaaaaaa';
  const html = (v: string) => `<html><script>__sveltekit = { version: ${JSON.stringify(v)} }</script></html>`;
  const page = (body = html('next'), init: ResponseInit = {}, type = 'basic') => {
    const r = new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });
    Object.defineProperty(r, 'type', { value: type });
    return r;
  };
  const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(r, ms, v));
  /** A page whose headers come at `head` ms and its body at `body` ms. */
  const slowBody = (head: number, body: number) => later(head, page(new ReadableStream({ start: (c) => void setTimeout(() => (c.enqueue(new TextEncoder().encode(html('next'))), c.close()), body - head) }) as unknown as BodyInit));

  it('another build\'s whole page: `new` (the deploy taken at the next hide, never booted under this worker), its ms said', async () => {
    const p = checkShell(later(120, page()), V);
    await vi.advanceTimersByTimeAsync(120);
    expect(await p).toEqual({ from: 'new', ms: 120 });
  });
  it('the ms from the navigation\'s event: a page in before the check began (the preload\'s) says how long it took, not 0', async () => {
    const t0 = Date.now();
    await vi.advanceTimersByTimeAsync(90);
    expect(await checkShell(Promise.resolve(page()), V, CHECK_MS, Date.now, t0)).toEqual({ from: 'new', ms: 90 });
  });
  it('this build\'s own page from the network: `same`; a slow one (2 s: one bar) still read', async () => {
    const p = checkShell(later(2000, page(html(V))), V);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).from).toBe('same');
  });
  it('headers in time but the body never whole within CHECK_MS (lie-fi): `cache` at CHECK_MS from the event (review 11-14 #1)', async () => {
    const t0 = Date.now();
    await vi.advanceTimersByTimeAsync(100);
    const p = checkShell(slowBody(50, CHECK_MS + 5000), V, CHECK_MS, Date.now, t0);
    await vi.advanceTimersByTimeAsync(CHECK_MS - 100);
    expect(await p).toEqual({ from: 'cache', ms: CHECK_MS });
    await vi.advanceTimersByTimeAsync(5000);
  });
  it('late altogether: `cache` at CHECK_MS, the late answer let go', async () => {
    const late = page();
    const cancel = vi.spyOn(late.body!, 'cancel');
    const p = checkShell(later(CHECK_MS + 500, late), V);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect((await p).from).toBe('cache');
    await vi.advanceTimersByTimeAsync(500);
    expect(cancel).not.toHaveBeenCalled(); // (read, not cancelled: its text, dropped)
  });
  it('offline (no ask) or a failed one: `cache` at once', async () => {
    expect(await checkShell(null, V)).toEqual({ from: 'cache', ms: 0 });
    expect((await checkShell(Promise.reject(new TypeError('offline')), V)).from).toBe('cache');
  });
  it('the SPA fallback (404.html is index.html) names its build; an error, a redirect, or not HTML does not', async () => {
    expect((await checkShell(Promise.resolve(page(html('next'), { status: 404 })), V)).from).toBe('new');
    expect((await checkShell(Promise.resolve(page('oops', { status: 503 })), V)).from).toBe('cache');
    const json = new Response('{}', { headers: { 'content-type': 'application/json' } });
    Object.defineProperty(json, 'type', { value: 'basic' });
    expect((await checkShell(Promise.resolve(json), V)).from).toBe('cache');
    expect((await checkShell(Promise.resolve(page('', {}, 'opaqueredirect')), V)).from).toBe('cache');
  });
  it('checkLog: a launch\'s check by its t0, waited for 300 ms at most (then `cache`, the ms so far); an unknown or evicted t0 says nothing', async () => {
    const log = checkLog(2), t0 = Date.now();
    log.add(t0, later(100, { from: 'same' as const, ms: 100 }));
    log.add(t0 + 1, new Promise(() => {}));
    const done = log.of(t0);
    await vi.advanceTimersByTimeAsync(100);
    expect(await done).toEqual({ shell: 'same', raceMs: 100 });
    const hung = log.of(t0 + 1);
    await vi.advanceTimersByTimeAsync(300);
    expect(await hung).toEqual({ shell: 'cache', raceMs: 399 });
    expect(await log.of('x')).toEqual({});
    log.add(t0 + 2, Promise.resolve({ from: 'skip', ms: 0 }));
    expect(await log.of(t0), 'the oldest out past keep').toEqual({});
    expect(await log.of(t0 + 2)).toEqual({ shell: 'skip', raceMs: 0 });
  });
  it('freshNow: the network named this build the deployed one within FRESH_MS', () => {
    expect(freshNow(1000, 1000 + FRESH_MS - 1)).toBe(true);
    expect(freshNow(1000, 1000 + FRESH_MS)).toBe(false);
    expect(freshNow(null, 5)).toBe(false);
    expect(freshNow(5000, 1000), 'a clock moved back: race').toBe(false);
  });
  it('marked: the answer says where it came from and the race\'s ms (Server-Timing), its own headers (the CSP) kept', async () => {
    const res = marked({ res: page('x', { headers: { 'content-type': 'text/html', 'content-security-policy': "script-src 'sha256-a'" } }), from: 'new', ms: 183 });
    expect(res.headers.get('server-timing')).toBe('shell;desc=new;dur=183');
    expect(res.headers.get('content-security-policy')).toBe("script-src 'sha256-a'");
    expect(await res.text()).toBe('x');
  });
  it('marked: with the fetch event\'s clock, a t0 entry (the page\'s pre) and whether the worker had just started', () => {
    const res = marked({ res: page('x'), from: 'skip', ms: 0 }, { t0: 1763150000123, cold: true });
    expect(res.headers.get('server-timing')).toBe('shell;desc=skip;dur=0, t0;desc=1;dur=1763150000123');
  });
  it('marked: the worker\'s steps (ms from the fetch event: perf.boot swUp, swOwn, swFresh, swAns), one not over left out', () => {
    const res = marked({ res: page('x'), from: 'skip', ms: 0 }, { t0: 1000, cold: true, steps: { up: 40.4, own: 212.6, fresh: undefined } }, 1231);
    expect(res.headers.get('server-timing')).toBe('shell;desc=skip;dur=0, t0;desc=1;dur=1000, sw;desc=up;dur=40, sw;desc=own;dur=213, sw;desc=ans;dur=231');
  });
  it('netLog: the worker\'s network fetches since a time, its room files and KB (Content-Length, else the size its index took), the last `keep`', async () => {
    const log = netLog(3);
    await log.track(Promise.resolve(new Response('', { headers: { 'content-length': '2048' } })), 'https://x/room/world3d/a.glb', 100);
    const chunked = await log.track(Promise.resolve(new Response('a'.repeat(3000))), 'https://x/room/b.glb', 200);
    expect((await chunked.text()).length, 'the page\'s answer whole').toBe(3000);
    await log.track(Promise.resolve(new Response('', { headers: { 'content-length': '1024' } })), 'https://x/room/c.ktx2', 300);
    expect(log.since(150), 'no Content-Length, no size yet: 0').toEqual({ swNet: 2, swRoom: 2, swKB: 1 });
    log.sized('https://x/room/b.glb', 3072);
    log.sized('https://x/room/c.ktx2', 9999);
    expect(log.since(150), 'the index\'s size; a Content-Length kept').toEqual({ swNet: 2, swRoom: 2, swKB: 4 });
    expect(log.since(0)).toEqual({ swNet: 3, swRoom: 3, swKB: 6 });
    await log.track(Promise.resolve(new Response('')), 'https://x/d', 400);
    expect(log.since(0), 'the first gone past keep').toEqual({ swNet: 3, swRoom: 2, swKB: 4 });
  });
  it('netLog: the biggest fetch since a time named when BIG_FETCH or more (perf.boot swBig, swBigKB)', async () => {
    const log = netLog();
    const len = (n: number) => Promise.resolve(new Response('', { headers: { 'content-length': String(n) } }));
    await log.track(len(BIG_FETCH - 1), 'https://x/a.json', 100);
    expect(log.since(0)).toEqual({ swNet: 1, swRoom: 0, swKB: 64 });
    await log.track(len(600 * 1024), 'https://x/food/kalori.json?v=2026-11-24.abc1234', 200);
    await log.track(len(100 * 1024), 'https://x/_app/immutable/chunks/Island3D.DrK9xYz1aB2c.js', 300);
    expect(log.since(0)).toEqual({ swNet: 3, swRoom: 0, swKB: 764, swBig: 'food/kalori.json', swBigKB: 600 });
    expect(log.since(250)).toMatchObject({ swBig: 'chunks/Island3D.h.js', swBigKB: 100 });
    expect(bigFetchName('https://x/')).toBe('/');
    expect(bigFetchName('https://x/a b/' + 'z'.repeat(60)), 'encoded, a long run cut').toBe('a_20b/h');
  });
  it('fromOlder: the older shells\' copy newest first (caches.match answers the oldest: review 11-14 #3)', async () => {
    const store = new Map<string, Map<string, string>>([['island-shell-A', new Map([['/', 'A']])], ['island-shell-B', new Map([['/', 'B']])], ['island-shell-C', new Map([['/x', 'C']])], ['island-shell-D', new Map()]]);
    const cs = { keys: async () => [...store.keys()], open: async (k: string) => ({ match: async (r: string) => (store.get(k)!.has(r) ? new Response(store.get(k)!.get(r)) : undefined) }) } as unknown as CacheStorage;
    expect(await (await fromOlder(cs, 'island-shell-D', '/'))!.text()).toBe('B');
    expect(await fromOlder(cs, 'island-shell-D', '/none')).toBeUndefined();
  });
});
