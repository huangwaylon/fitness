import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVATE_WAIT_MS, chunkFailed, doneFor, markDone, isChunkError, lazy, newWorker, reloadOnRepeat, reloadUnlessLeaving, RELOAD_WINDOW_MS, safeReload } from './reload.ts';
import { version } from '$app/env';
import { configureLog, markLeaving } from '#lib/sync/log.ts';
import { configureStorage } from '#lib/sync/storage.ts';
import { toasts } from './toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';

const reload = vi.fn();
beforeEach(() => {
  // (a reload marks the page leaving: each test's page a fresh one)
  configureLog({ reset: true });
  const store = new Map<string, string>();
  configureStorage({ session: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) } });
  vi.stubGlobal('location', { reload });
});
afterEach(() => {
  vi.unstubAllGlobals();
  reload.mockReset();
});

describe('safeReload', () => {
  it('one reload a deployed version a session (doneFor / markDone)', () => {
    expect(doneFor('updateFor', 'v2')).toBe(false);
    markDone('updateFor', 'v2');
    expect(doneFor('updateFor', 'v2')).toBe(true);
    expect(doneFor('updateFor', 'v3')).toBe(false);
    expect(doneFor('staleFor', 'v2')).toBe(false);
  });

  it('reloads once per window, then again after it', () => {
    expect(safeReload(1_000_000)).toBe(true);
    expect(safeReload(1_000_000 + RELOAD_WINDOW_MS - 1)).toBe(false);
    expect(safeReload(1_000_000 + RELOAD_WINDOW_MS)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads without storage (no loop guard)', () => {
    configureStorage({ session: null });
    expect(safeReload()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('reloadOnRepeat (a もう一度 that failed again)', () => {
  it('reloads on a retry online into a newer deployed build, never on the first failure or offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(await reloadOnRepeat(1, { deployedNow: async () => 'next', module: true })).toBe(false);
    vi.stubGlobal('navigator', { onLine: true });
    expect(await reloadOnRepeat(0, { deployedNow: async () => 'next' })).toBe(false);
    expect(await reloadOnRepeat(2, { deployedNow: async () => 'next' })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a data fetch on a weak signal with this build still the deployed one (or version.json not had): no reload, however many tries', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(await reloadOnRepeat(1, { deployedNow: async () => version })).toBe(false);
    expect(await reloadOnRepeat(2, { deployedNow: async () => null })).toBe(false);
    expect(await reloadOnRepeat(3, { deployedNow: async () => { throw new TypeError('Load failed'); } })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it('a module with this build still the deployed one: reloads (WebKit keeps the failed import for the page\'s life), once a window', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(await reloadOnRepeat(1, { deployedNow: async () => version, module: true })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(await reloadOnRepeat(2, { deployedNow: async () => null, module: true }), 'the loop guard').toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a module on a page that is leaving: no reload', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    markLeaving();
    expect(await reloadOnRepeat(1, { deployedNow: async () => version, module: true })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('chunkFailed (a sheet\'s chunk a tap asked for)', () => {
  it('the banner with もう一度: offline\'s offline, else 読み込めませんでした; no reload on a first failure or offline', async () => {
    const show = vi.spyOn(toasts, 'show').mockImplementation(() => {});
    const retry = vi.fn();
    vi.stubGlobal('navigator', { onLine: true });
    expect(await chunkFailed(0, retry)).toBe(false);
    vi.stubGlobal('navigator', { onLine: false });
    expect(await chunkFailed(1, retry)).toBe(false);
    expect(show.mock.calls.map(([text, ms]) => [text, ms])).toEqual([[t('common.loadFailed'), 6000], [t('panel.sheetOffline'), 6000]]);
    show.mock.calls[1][2]?.action?.run();
    expect([retry.mock.calls.length, reload.mock.calls.length]).toEqual([1, 0]);
    show.mockRestore();
  });
});

describe('lazy', () => {
  it('memoises a successful load', async () => {
    const load = vi.fn(async () => 'mod');
    const get = lazy(load);
    expect(await get()).toBe('mod');
    expect(await get()).toBe('mod');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('forgets a failed load (the next call retries) and reloads once into a newer deployed build', async () => {
    const load = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module')).mockResolvedValue('mod');
    const get = lazy(load, async () => 'next');
    await expect(get()).rejects.toThrow(TypeError);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(await get()).toBe('mod');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a quiet load (a prefetch ahead of any tap) never reloads for a chunk not fetched, and forgets it', async () => {
    const load = vi.fn().mockRejectedValueOnce(new TypeError('Importing a module script failed.')).mockResolvedValue('mod');
    const get = lazy(load, async () => 'next');
    await expect(get(true)).rejects.toThrow(TypeError);
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).not.toHaveBeenCalled();
    expect(await get()).toBe('mod');
  });
  it('a tap joining a quiet load still on its way reloads when it fails (the touch-down prefetch, the tap after it)', async () => {
    let fail!: (e: unknown) => void;
    const load = vi.fn(() => new Promise<string>((_, no) => (fail = no)));
    const get = lazy(load, async () => 'next');
    const early = get(true), tap = get();
    expect(load).toHaveBeenCalledTimes(1);
    fail(new TypeError('Importing a module script failed.'));
    await expect(early).rejects.toThrow(TypeError);
    await expect(tap).rejects.toThrow(TypeError);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
  it('reloads nothing on a page that is leaving (or offline): version.json not fetched', async () => {
    for (const deployedNow of [async () => null, async () => { throw new TypeError('Load failed'); }]) {
      const get = lazy(vi.fn().mockRejectedValue(new TypeError('Importing a module script failed.')), deployedNow);
      await expect(get()).rejects.toThrow(TypeError);
    }
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('isChunkError (only a chunk not fetched reloads)', () => {
  it('the browsers\' module-load TypeErrors and Vite\'s CSS preload', () => {
    for (const m of ['Failed to fetch dynamically imported module: https://x/_app/immutable/chunks/a.js', 'Importing a module script failed.', 'error loading dynamically imported module: https://x/a.js'])
      expect(isChunkError(new TypeError(m)), m).toBe(true);
    expect(isChunkError(new Error('Unable to preload CSS for /_app/immutable/assets/a.css'))).toBe(true);
  });
  it('not a module that threw as it ran, nor anything else', () => {
    for (const e of [new TypeError("Cannot read properties of undefined (reading 'x')"), new TypeError('undefined is not an object'), new Error('boom'), new SyntaxError('Unexpected token'), 'x', null, undefined])
      expect(isChunkError(e), String(e)).toBe(false);
  });
  it('lazy reloads nothing for a module that threw (the sound\'s renderer, a JSON chunk), still forgets it', async () => {
    const load = vi.fn().mockRejectedValueOnce(new TypeError("Cannot read properties of undefined (reading 'ctx')")).mockResolvedValue('mod');
    const deployedNow = vi.fn(async () => 'next');
    const get = lazy(load, deployedNow);
    await expect(get()).rejects.toThrow(TypeError);
    await new Promise((r) => setTimeout(r, 0));
    expect(deployedNow).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(await get()).toBe('mod');
  });
});

describe('reloadUnlessLeaving (a chunk that failed)', () => {
  it('a page that is leaving asks nothing (no version.json, no swallow:reload.version)', async () => {
    markLeaving();
    const deployedNow = vi.fn(async () => 'v2');
    expect(await reloadUnlessLeaving(deployedNow, 'v1')).toBe(false);
    expect(deployedNow).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
  it('reloads nothing when the deployed build is the running one (a reload into it cures nothing)', async () => {
    expect(await reloadUnlessLeaving(async () => 'v1', 'v1')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it('once a deployed version a session, however many failures and windows', async () => {
    vi.useFakeTimers();
    try {
      expect(await reloadUnlessLeaving(async () => 'v2', 'v1')).toBe(true);
      // (the reload came back to the old build: the old shell still cached, the chunk still failing; a page not leaving)
      configureLog({ reset: true });
      vi.advanceTimersByTime(10 * RELOAD_WINDOW_MS);
      for (let i = 0; i < 5; i++) expect(await reloadUnlessLeaving(async () => 'v2', 'v1')).toBe(false);
      expect(reload).toHaveBeenCalledTimes(1);
      // a newer deploy still gets its one
      configureLog({ reset: true });
      expect(await reloadUnlessLeaving(async () => 'v3', 'v1')).toBe(true);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('newWorker (a deploy\'s reload waits for its service worker)', () => {
  type Outcome = 'claims' | 'fails' | 'hangs';
  const container = (o: { controller?: boolean; installs?: Outcome; offline?: boolean }) => {
    const listeners: (() => void)[] = [];
    const worker = { state: 'installing', on: [] as (() => void)[], addEventListener(_: string, f: () => void) { this.on.push(f); } };
    const reg = { installing: null as unknown, waiting: null, update: vi.fn(async () => {
      if (o.offline) throw new TypeError('Failed to update a ServiceWorker');
      if (!o.installs) return;
      reg.installing = worker;
      if (o.installs === 'claims') setTimeout(() => listeners.forEach((f) => f()), 10);
      if (o.installs === 'fails') setTimeout(() => ((worker.state = 'redundant'), worker.on.forEach((f) => f())), 10);
    }) };
    const sw = { controller: o.controller ? {} : null, getRegistration: async () => reg, addEventListener: (_: string, f: () => void) => listeners.push(f) };
    return { sw: sw as unknown as ServiceWorkerContainer, reg };
  };
  it('at once with no worker in control (a first visit)', async () => {
    const { sw, reg } = container({});
    expect(await newWorker(sw)).toBe(true);
    expect(reg.update).not.toHaveBeenCalled();
  });
  it('at once when the worker is already the newest', async () => {
    const { sw, reg } = container({ controller: true });
    expect(await newWorker(sw)).toBe(true);
    expect(reg.update).toHaveBeenCalledTimes(1);
  });
  it('once the new worker claims the page; one ask in flight, and a call after it asks again (a second deploy has its own worker)', async () => {
    const { sw, reg } = container({ controller: true, installs: 'claims' });
    // (on the claim, 10 ms in on the fake clock: a wall-clock bound fails on a loaded machine)
    vi.useFakeTimers();
    let both: boolean[] | null = null;
    try {
      void Promise.all([newWorker(sw), newWorker(sw)]).then((r) => (both = r));
      await vi.advanceTimersByTimeAsync(9);
      expect(both).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(both).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
    }
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(await newWorker(sw)).toBe(true);
    expect(reg.update).toHaveBeenCalledTimes(2);
  });
  it('a worker that claimed the page while still activating: true only once activated (no reload held behind its activate event)', async () => {
    const listeners: (() => void)[] = [];
    const next = { state: 'installing', addEventListener: () => {} };
    const ctl = { state: 'activating', on: [] as (() => void)[], addEventListener(_: string, f: () => void) { this.on.push(f); } };
    const reg = { installing: null as unknown, waiting: null, update: vi.fn(async () => {
      reg.installing = next;
      setTimeout(() => ((sw.controller = ctl), listeners.forEach((f) => f())), 5);
    }) };
    const sw = { controller: {} as unknown, getRegistration: async () => reg, addEventListener: (_: string, f: () => void) => listeners.push(f) };
    let done: boolean | null = null;
    void newWorker(sw as unknown as ServiceWorkerContainer).then((ok) => (done = ok));
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBeNull();
    ctl.state = 'activated';
    ctl.on.forEach((f) => f());
    await vi.waitFor(() => expect(done).toBe(true));
  });
  it('nothing installing but the worker in control still activating: waited for, at most ACTIVATE_WAIT_MS (false then: asked again next time)', async () => {
    vi.useFakeTimers();
    try {
      const ctl = { state: 'activating', addEventListener: () => {} };
      const reg = { installing: null, waiting: null, update: vi.fn(async () => {}) };
      const sw = { controller: ctl, getRegistration: async () => reg, addEventListener: () => {} } as unknown as ServiceWorkerContainer;
      let done: boolean | null = null;
      void newWorker(sw).then((ok) => (done = ok));
      await vi.advanceTimersByTimeAsync(ACTIVATE_WAIT_MS - 1);
      expect(done).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a worker gone redundant for a newer one (a deploy during its install): the newer one is waited for', async () => {
    const listeners: (() => void)[] = [];
    const w1 = { state: 'installing', on: [] as (() => void)[], addEventListener(_: string, f: () => void) { this.on.push(f); } };
    const w2 = { state: 'installing', on: [] as (() => void)[], addEventListener(_: string, f: () => void) { this.on.push(f); } };
    const reg = { installing: null as unknown, waiting: null, update: vi.fn(async () => {
      reg.installing = w1;
      setTimeout(() => {
        reg.installing = w2;
        w1.state = 'redundant';
        w1.on.forEach((f) => f());
        setTimeout(() => listeners.forEach((f) => f()), 10);
      }, 10);
    }) };
    const sw = { controller: {}, getRegistration: async () => reg, addEventListener: (_: string, f: () => void) => listeners.push(f) } as unknown as ServiceWorkerContainer;
    expect(await newWorker(sw)).toBe(true);
  });
  it('never on a timer: a slow install is waited for, however long', async () => {
    vi.useFakeTimers();
    try {
      const { sw } = container({ controller: true, installs: 'hangs' });
      let done = false;
      void newWorker(sw).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(done).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('leaves no listener behind, whatever the end (offline, a failed install, already the newest, claimed)', async () => {
    type L = { f: () => void; signal?: AbortSignal };
    const live = (ls: L[]) => ls.filter((l) => !l.signal?.aborted).length;
    for (const o of [{ offline: true }, { installs: 'fails' as const }, {}, { installs: 'claims' as const }]) {
      const page: L[] = [], worker: L[] = [];
      const w = { state: 'installing', addEventListener: (_: string, f: () => void, opt?: { signal?: AbortSignal }) => worker.push({ f, signal: opt?.signal }) };
      const reg = { installing: null as unknown, waiting: null, update: async () => {
        if ('offline' in o) throw new TypeError('Failed to update a ServiceWorker');
        if (!('installs' in o)) return;
        reg.installing = w;
        if (o.installs === 'claims') setTimeout(() => page.forEach((l) => l.f()), 10);
        else setTimeout(() => ((w.state = 'redundant'), worker.forEach((l) => l.f())), 10);
      } };
      const sw = { controller: {}, getRegistration: async () => reg, addEventListener: (_: string, f: () => void, opt?: { signal?: AbortSignal }) => page.push({ f, signal: opt?.signal }) };
      for (let i = 0; i < 3; i++) await newWorker(sw as unknown as ServiceWorkerContainer);
      expect([live(page), live(worker)], JSON.stringify(o)).toEqual([0, 0]);
    }
  });
  it('false when the install fails or the update can\'t be fetched; the next call asks again', async () => {
    for (const o of [{ installs: 'fails' as const }, { offline: true }]) {
      const { sw, reg } = container({ controller: true, ...o });
      expect(await newWorker(sw)).toBe(false);
      expect(await newWorker(sw)).toBe(false);
      expect(reg.update).toHaveBeenCalledTimes(2);
    }
  });
});
