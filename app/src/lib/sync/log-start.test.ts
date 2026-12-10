// The phone's log's lifecycle (sync/log.ts startLog): the open, the island's ready, the frames sample and its display
// rate from the median gap, a page error, hidden (the keepalive flush) and shown again, and the stop. A browser's
// globals stubbed; the timers, Date and performance faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureLog, FLUSH_INFO_MS, flushLog, log, markLeaving, noteHiddenReload, routeError, setDrawnFps, startLog } from './log.ts';
import type { LogBatch } from '#lib/contract/log.ts';
import { isLeaving } from './logLite.ts';

const KEY = '3f9a'.repeat(16);

class Mem {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let sent: { body: LogBatch; keepalive: boolean }[];
let win: EventTarget, doc: EventTarget & { hidden: boolean };
let ready: boolean;
/** The display's frame gap (ms) the stubbed rAF runs at. */
let gap: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.parse('2026-11-05T03:00:00Z') });
  sent = [];
  ready = false;
  gap = 1000 / 60;
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { hidden: false });
  const kv = new Mem();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('navigator', { webdriver: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)' });
  vi.stubGlobal('sessionStorage', new Mem());
  vi.stubGlobal('localStorage', new Mem());
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('innerWidth', 393);
  vi.stubGlobal('innerHeight', 852);
  vi.stubGlobal('devicePixelRatio', 3);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), gap));
  configureLog({
    reset: true, on: false, kv, key: () => KEY, now: () => Date.now(), rand: () => 0.5,
    fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ body: JSON.parse(String(init?.body)) as LogBatch, keepalive: !!init?.keepalive });
      return new Response(JSON.stringify({ ok: true }));
    }) as typeof fetch
  });
});
afterEach(() => {
  configureLog({ reset: true, on: false });
  setDrawnFps(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const start = () => startLog({ build: 'b1', url: 'https://relay/log', demo: false, route: () => '/', ready: () => ready, queue: () => ({ n: 2, ageMs: 4000 }) });
const evs = () => sent.flatMap((s) => s.body.es);
const named = (e: string) => evs().filter((x) => x.e === e);

describe('the log started on a phone', () => {
  it('the ready at the moment `readyOn` tells it (not the next poll), once; its watch stopped then', async () => {
    let tell = () => {}, off = 0;
    const stop = startLog({ build: 'b1', url: 'https://relay/log', demo: false, route: () => '/', ready: () => ready, queue: () => ({ n: 0, ageMs: 0 }), readyOn: (f) => ((tell = f), () => void off++) });
    await vi.advanceTimersByTimeAsync(1_230);
    ready = true;
    tell();
    tell();
    await flushLog();
    expect(named('app.ready').map((e) => e.d?.ms)).toEqual([1_230]);
    expect(off).toBe(1);
    stop();
  });

  it('logs the open, then the ready once the island is up, then 5 s of frames 10 s later: 60 Hz from the median gap', async () => {
    const stop = start();
    ready = true;
    await vi.advanceTimersByTimeAsync(500);
    setDrawnFps(() => 30);
    await vi.advanceTimersByTimeAsync(16_000);
    await flushLog();
    expect(named('app.open')[0].d).toMatchObject({ route: '/', w: 393, dpr: 3, pwa: true, q: 2, qAgeS: 4 });
    expect(named('app.ready')).toHaveLength(1);
    const f = named('perf.frames')[0]?.d;
    expect(f).toMatchObject({ hz: 60, when: 'ready', mode: '3d', drawFps: 30, long: 0 });
    expect(Number(f?.fps)).toBeGreaterThan(55);
    expect(sent[0].body).toMatchObject({ build: 'b1', os: 'ios18.1' });
    stop();
  });

  it('a launch hidden before ready says hid (the report leaves it out of cold load); one in sight says nothing', async () => {
    let stop = start();
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    ready = true;
    await vi.advanceTimersByTimeAsync(500);
    await flushLog();
    expect(named('app.ready')[0].d).toMatchObject({ hid: true });
    stop();
    sent.length = 0;
    ready = false;
    stop = start();
    ready = true;
    await vi.advanceTimersByTimeAsync(500);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await flushLog();
    expect(named('app.ready')[0].d).not.toHaveProperty('hid');
    stop();
  });

  it('a 120 Hz display reads 120: the median gap under 12 ms', async () => {
    gap = 1000 / 120;
    const stop = start();
    ready = true;
    await vi.advanceTimersByTimeAsync(16_000);
    await flushLog();
    expect(named('perf.frames')[0]?.d).toMatchObject({ hz: 120, mode: 'none', drawFps: -1 });
    stop();
  });

  it('a chunk not fetched is one chunk.fail an incident, by file, its import error not one more; none once the page is leaving (the app\'s own reload cut its imports off): an error then is a warning', async () => {
    const stop = start();
    const fail = (msg: string) => win.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: new TypeError(msg) }));
    // Safari's: no file, 4 in the same ms, and the unhandled rejection after them
    for (let i = 0; i < 4; i++) fail('Importing a module script failed.');
    win.dispatchEvent(Object.assign(new Event('error'), { error: new TypeError('Importing a module script failed.') }));
    // Chrome's names it (the base name only)
    fail('Failed to fetch dynamically imported module: https://x/_app/immutable/nodes/3.Ab12.js?v=1');
    markLeaving();
    fail('Importing a module script failed.');
    win.dispatchEvent(Object.assign(new Event('error'), { error: new TypeError('Importing a module script failed.') }));
    win.dispatchEvent(Object.assign(new Event('error'), { error: new Error('boom') }));
    await flushLog();
    expect(named('chunk.fail').map((e) => [e.l, e.d])).toEqual([[2, { n: 4 }], [2, { file: '3.Ab12.js', n: 1 }]]);
    expect(named('js.error').map((e) => [e.l, e.d?.msg, e.d?.leaving])).toEqual([[2, 'Error: boom', true]]);
    expect(named('use')[0].d).toMatchObject({ 'swallow:import.chunk': 1, 'swallow:import.leaving': 1 });
    stop();
  });

  it('a page error is a js.error; hidden sends what it has with keepalive; shown again is app.show; stopped, nothing more', async () => {
    const stop = start();
    win.dispatchEvent(Object.assign(new Event('error'), { error: new Error('boom'), filename: 'https://x/_app/a.js', lineno: 3 }));
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)?.keepalive).toBe(true);
    expect(named('js.error')[0].d).toMatchObject({ msg: 'Error: boom', src: 'a.js:3' });
    await vi.advanceTimersByTimeAsync(5_000);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    // (logged at the second frame after the show: its `ms`, the resume's wait)
    await vi.advanceTimersByTimeAsync(gap * 2 + 1);
    await flushLog();
    expect(named('app.show')[0].d).toMatchObject({ awayS: 5 });
    expect(Math.abs(Number(named('app.show')[0].d?.ms) - gap * 2)).toBeLessThan(2);
    expect(Math.abs(Number(named('app.show')[0].d?.f1) - gap)).toBeLessThan(2);
    stop();
    const n = evs().length;
    win.dispatchEvent(Object.assign(new Event('error'), { error: new Error('after') }));
    await flushLog();
    expect(evs().length).toBe(n);
  });

  it('shown again sends nothing at once: the show (info) joins the hide\'s batch, or FLUSH_INFO_MS on (no radio wake of its own: network F9)', async () => {
    const stop = start();
    log('app.show', { awayS: 0 });
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)?.keepalive).toBe(true);
    const n = sent.length;
    await vi.advanceTimersByTimeAsync(60_000);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(FLUSH_INFO_MS - 1_000);
    expect(sent.length).toBe(n);
    await vi.advanceTimersByTimeAsync(1_000 + gap * 2);
    expect(sent.length).toBe(n + 1);
    expect([sent[n].keepalive, sent[n].body.es.map((e) => e.e)]).toEqual([false, ['app.show']]);
    // shown, then hidden within it: the show goes with the hide's keepalive batch
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(gap * 2 + 60_000);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect([sent.length, sent.at(-1)!.keepalive, sent.at(-1)!.body.es.map((e) => e.e)]).toEqual([n + 2, true, ['app.show']]);
    stop();
  });

  it('a fresh load after a hide says how long since (coldS: a background kill); none after a show, nor on a reload', async () => {
    const perf = performance as unknown as { getEntriesByType?: unknown };
    let nav = 'navigate';
    perf.getEntriesByType = () => [{ type: nav }];
    try {
      let stop = start();
      doc.hidden = true;
      doc.dispatchEvent(new Event('visibilitychange'));
      stop();
      // (killed in the background: the next load is a fresh one, 40 s on)
      await vi.advanceTimersByTimeAsync(40_000);
      doc.hidden = false;
      stop = start();
      // shown, then closed while shown (no hide): no coldS next time
      stop();
      stop = start();
      stop();
      // hidden, and the next load one of ours (a reload)
      doc.hidden = true;
      doc.dispatchEvent(new Event('visibilitychange'));
      stop = start();
      doc.hidden = true;
      doc.dispatchEvent(new Event('visibilitychange'));
      stop();
      nav = 'reload';
      doc.hidden = false;
      stop = start();
      await vi.advanceTimersByTimeAsync(60_000);
      await flushLog();
      stop();
      // (each batch once: a resent one is the same batch id, which the relay takes once)
      const opens = [...new Map(sent.map((x) => [x.body.b, x.body])).values()].flatMap((b) => b.es).filter((e) => e.e === 'app.open');
      expect(opens.map((e) => e.d?.coldS ?? null)).toEqual([null, 40, null, null, null]);
    } finally {
      delete perf.getEntriesByType;
    }
  });

  it('a load that is the app\'s own reload at a hide says so (hr, hrS) and whether it loaded hidden (vis): did iOS run it out of sight', async () => {
    const perf = performance as unknown as { getEntriesByType?: unknown };
    perf.getEntriesByType = () => [{ type: 'reload' }];
    try {
      // the deploy taken at a hide, the reload loading out of sight
      noteHiddenReload();
      doc.hidden = true;
      let stop = start();
      stop();
      // iOS froze it: the reload only ran 90 s on, as the player came back
      noteHiddenReload();
      await vi.advanceTimersByTimeAsync(90_000);
      doc.hidden = false;
      stop = start();
      stop();
      // an ordinary load: neither
      stop = start();
      await vi.advanceTimersByTimeAsync(60_000);
      await flushLog();
      stop();
      const opens = [...new Map(sent.map((x) => [x.body.b, x.body])).values()].flatMap((b) => b.es).filter((e) => e.e === 'app.open');
      // (a page's ring kept and sent again with the next page's: each event once, by its sequence and time)
      const once = [...new Map(opens.map((e) => [`${e.q}:${e.t}`, e])).values()];
      expect(once.map((e) => [e.d?.vis, e.d?.hr ?? null, e.d?.hrS ?? null])).toEqual([['hidden', true, 0], ['visible', true, 90], ['visible', null, null]]);
    } finally {
      delete perf.getEntriesByType;
    }
  });

  it('nothing in the demo or under automation', () => {
    expect(startLog({ build: 'b1', url: 'u', demo: true, route: () => '/', ready: () => true, queue: () => ({ n: 0, ageMs: 0 }) })()).toBeUndefined();
    vi.stubGlobal('navigator', { webdriver: true, userAgent: '' });
    start()();
    expect(sent).toEqual([]);
  });

  it("a route's crash (hooks.client.ts): a js.error from kit with its route, held from before the start; a 404 counted", async () => {
    routeError(new TypeError('a is undefined'), '/shop/deep');
    const stop = start();
    routeError(null, '/nope', 404);
    await flushLog();
    stop();
    const errs = evs().filter((e) => e.e === 'js.error');
    expect(errs.map((e) => [e.d?.src, e.d?.route, e.d?.kind, String(e.d?.msg).startsWith('TypeError')])).toEqual([['kit', '/shop', 'error', true]]);
    expect(evs().find((e) => e.e === 'use')?.d).toMatchObject({ 'route:404': 1 });
  });

  it('the worker\'s counters asked at the start and each show', async () => {
    const asks: unknown[] = [];
    vi.stubGlobal('navigator', { webdriver: false, userAgent: '', serviceWorker: { controller: { postMessage: (m: unknown) => asks.push(m) } } });
    const stop = startLog({ build: 'b1', url: 'https://relay/log', demo: false, route: () => '/', ready: () => false, queue: () => ({ n: 0, ageMs: 0 }) });
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await flushLog();
    stop();
    expect(asks).toEqual([{ k: 'counts' }, { k: 'counts' }]);
  });

  it('back from the back/forward cache, the page is no longer leaving (R9c M9); a fresh pageshow or a pagehide alone keep it', () => {
    const stop = start();
    const show = (persisted: boolean) => win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    win.dispatchEvent(new Event('pagehide'));
    expect(isLeaving.now).toBe(true);
    show(false);
    expect(isLeaving.now).toBe(true);
    show(true);
    expect(isLeaving.now).toBe(false);
    stop();
    markLeaving();
    show(true);
    expect(isLeaving.now).toBe(true); // (stopped: nothing listens)
  });
});
