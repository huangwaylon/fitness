// update.svelte.ts startUpdates against a fake page: a fresh return takes the deploy once a deployed version a session
// (doneFor), the second-by-second tick takes it once nothing is in hand, a touch ends the return, a lost chunk (Vite's
// preload error) is taken as the app hides, and the stop lets every listener go. Kit's `updated`, the worker's control
// and version.json faked. (vitest compiles .svelte.ts for the server, where no $effect runs: a return is taken by the
// tick here, the effect's own take being the same takeNow.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, SESSION, type KV } from '#lib/sync/storage.ts';

const h = vi.hoisted(() => ({
  updated: { current: true, check: async () => true },
  reloads: [] as string[],
  info: (): Promise<{ version: string; compat: number } | null> => Promise.resolve({ version: 'v2', compat: 0 }),
  worker: (): Promise<boolean> => Promise.resolve(true)
}));
vi.mock('$app/state', () => ({ updated: h.updated }));
vi.mock('#lib/sync/log.ts', () => ({ noteHiddenReload: () => void h.reloads.push('noted') }));
vi.mock('./reload.ts', async (orig) => ({
  ...(await orig<object>()),
  newWorker: () => h.worker(),
  deployedInfo: () => h.info(),
  safeReload: (_now: number, why: string) => (h.reloads.push(why), true)
}));
const { AWAY_MS, startUpdates } = await import('./update.svelte.ts');

const kv = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState, activeElement: null });
const win = new EventTarget();
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const show = (v: DocumentVisibilityState) => {
  doc.visibilityState = v;
  doc.dispatchEvent(new Event('visibilitychange'));
};
/** The app hidden, shown again AWAY_MS later. */
const back = async () => {
  show('hidden');
  vi.setSystemTime(Date.now() + AWAY_MS);
  show('visible');
  await settle();
};
const preloadError = (payload: Error) => Object.assign(new Event('vite:preloadError'), { payload });
let route = '/';
let session = kv();
let stop: (() => void) | null = null;
const start = () => {
  const u = startUpdates({ open: () => false, route: () => route });
  stop = u.stop;
  return u;
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000_000 });
  session = kv();
  configureStorage({ local: kv(), session });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  h.reloads = [];
  h.info = () => Promise.resolve({ version: 'v2', compat: 0 });
  h.worker = () => Promise.resolve(true);
  route = '/';
  doc.visibilityState = 'visible';
});
afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startUpdates', () => {
  it("a fresh return takes the deploy; the next return to the same deployed version doesn't (once a version a session)", async () => {
    start();
    route = '/shop';
    await back();
    route = '/';
    vi.advanceTimersByTime(1000);
    expect([h.reloads, session.m.get(SESSION.updateFor)]).toEqual([['update'], 'v2']);
    route = '/shop';
    await back();
    route = '/';
    vi.advanceTimersByTime(1000);
    expect(h.reloads).toEqual(['update']);
  });
  it("a second deploy while the app is busy waits for its own worker: never a reload into the first's shell, marked done for the second", async () => {
    start();
    route = '/shop';
    await back();
    // v2's worker in control, the app busy; then v3 lands, its worker still installing
    let claim = (_: boolean) => {};
    h.info = () => Promise.resolve({ version: 'v3', compat: 0 });
    h.worker = () => new Promise<boolean>((ok) => (claim = ok));
    await back();
    route = '/';
    vi.advanceTimersByTime(3000);
    expect(h.reloads).toEqual([]);
    claim(true);
    await settle();
    vi.advanceTimersByTime(1000);
    expect([h.reloads, session.m.get(SESSION.updateFor)]).toEqual([['update'], 'v3']);
  });
  it("no reload before the deployed version is read: never one marked done for '?'", async () => {
    let read = (_: { version: string; compat: number }) => {};
    h.info = () => new Promise((ok) => (read = ok));
    start();
    await back();
    vi.advanceTimersByTime(3000);
    expect(h.reloads).toEqual([]);
    read({ version: 'v2', compat: 0 });
    await settle();
    vi.advanceTimersByTime(1000);
    expect([h.reloads, session.m.get(SESSION.updateFor)]).toEqual([['update'], 'v2']);
  });
  it('a return before AWAY_MS is no safe moment', async () => {
    start();
    route = '/shop';
    show('hidden');
    vi.setSystemTime(Date.now() + AWAY_MS - 1000);
    show('visible');
    await settle();
    route = '/';
    vi.advanceTimersByTime(3000);
    expect(h.reloads).toEqual([]);
  });
  it("the tick: something in hand at the return, taken within the second it's put down", async () => {
    start();
    route = '/shop';
    await back();
    expect(h.reloads).toEqual([]);
    route = '/';
    vi.advanceTimersByTime(1000);
    expect(h.reloads).toEqual(['update']);
  });
  it('a touch ends the fresh return: the tick takes nothing after it', async () => {
    start();
    route = '/shop';
    await back();
    win.dispatchEvent(new Event('pointerdown'));
    await settle();
    route = '/';
    vi.advanceTimersByTime(3000);
    expect(h.reloads).toEqual([]);
  });
  it("a lost chunk (Vite's preload error for a chunk not fetched) is taken as the app hides; a module that threw isn't", async () => {
    const u = start();
    await settle();
    u.stale(preloadError(new Error('boom')));
    show('hidden');
    await settle();
    expect(h.reloads).toEqual([]);
    show('visible');
    u.stale(preloadError(new TypeError('Importing a module script failed.')));
    await settle();
    show('hidden');
    await settle();
    expect([h.reloads, session.m.get(SESSION.staleFor)]).toEqual([['noted', 'stale'], 'v2']);
  });
  it('stop: no return, tick or touch heard after it', async () => {
    start();
    route = '/shop';
    await back();
    stop!();
    stop = null;
    route = '/';
    vi.advanceTimersByTime(2000);
    await back();
    expect(h.reloads).toEqual([]);
  });
});
