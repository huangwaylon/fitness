// お金's worker as the browser drives it (money.ts startMoney; its pure decisions in money.test.ts): the install reads
// the build's list and caches it all or nothing, its unchanged hashed files copied from the build before; activate
// drops the older money caches but the newest while a page of it is open (HELD_KEY), which a later launch lets go once
// none is; a launch is this build's cached shell, the desk online the network; a listed file from the cache (a worker
// started later reads the list back from it), an older page's hashed file from its cache, the relay never touched.
// A fake `self`, Cache Storage and network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONEY_DESK, MONEY_PREFIX } from './paths.ts';
import { startMoney } from './money.ts';

const ROOT = 'https://island.example/';
const V = '2026-12-17.bbb';
const shellHtml = (v: string) => `<html><script>__sveltekit_x = {\n base: "",\n version: "${v}"\n };</script></html>`;
const START = `${ROOT}_app/immutable/entry/start.SAME.js`, FIN = `${ROOT}_app/immutable/chunks/fin.NEW.js`, ICON = `${ROOT}money/icon-180.png`;
const LIST = ['money/', '_app/immutable/entry/start.SAME.js', '_app/immutable/chunks/fin.NEW.js', 'money/icon-180.png'];

type Req = { url: string; method?: string; mode?: string };
const urlOf = (r: RequestInfo | URL | Req) => (typeof r === 'string' ? r : r instanceof URL ? r.href : r.url);

class MemCache {
  m = new Map<string, Response>();
  async match(r: RequestInfo | URL | Req, o?: { ignoreSearch?: boolean }) {
    const u = new URL(urlOf(r));
    if (o?.ignoreSearch) u.search = '';
    return this.m.get(u.href)?.clone();
  }
  async put(r: RequestInfo | URL, res: Response) { this.m.set(new URL(urlOf(r), ROOT).href, res); }
  async delete(r: RequestInfo | URL) { return this.m.delete(new URL(urlOf(r), ROOT).href); }
  async keys() { return [...this.m.keys()].map((u) => new Request(u)); }
  async addAll(rs: Request[]) {
    const got = await Promise.all(rs.map(async (r) => [r.url, await net(r.url)] as const));
    if (got.some(([, res]) => !res.ok)) throw new TypeError('addAll: a request failed');
    for (const [u, res] of got) this.m.set(u, res);
  }
}

let stores: Map<string, MemCache>;
let site: Map<string, string>;
let fetched: string[];
let offline: boolean;
let pages: string[];
async function net(u: string): Promise<Response> {
  fetched.push(u);
  if (offline) throw new TypeError('Load failed');
  const body = site.get(u);
  return body === undefined ? new Response('', { status: 404 }) : new Response(body);
}
const cacheStorage = {
  open: async (k: string) => stores.get(k) ?? (stores.set(k, new MemCache()), stores.get(k)!),
  keys: async () => [...stores.keys()],
  delete: async (k: string) => stores.delete(k),
  has: async (k: string) => stores.has(k)
};

type Ev = { waitUntil(p: Promise<unknown>): void; respondWith(p: Promise<Response>): void; request?: Req };
let handlers: Record<string, (e: Ev) => void>;
let self: { registration: { scope: string }; clients: { claim: () => Promise<void>; matchAll: () => Promise<{ id: string }[]> }; skipWaiting: () => Promise<void>; addEventListener: (t: string, f: (e: Ev) => void) => void; navigator: { onLine: boolean } };
let skipped: number, claimed: number;

/** A worker started (a new one, or the browser's restart of the same version). */
function start() {
  handlers = {};
  startMoney(self as unknown as ServiceWorkerGlobalScope, V);
}
/** An install or activate, its waitUntil settled: 'fulfilled' or 'rejected'. */
async function lifecycle(type: 'install' | 'activate') {
  const held: Promise<unknown>[] = [];
  handlers[type]({ waitUntil: (p) => void held.push(p), respondWith: () => {} });
  return (await Promise.allSettled(held)).map((r) => r.status);
}
/** A fetch as the browser hands it: the worker's answer's body (null: no respondWith, the browser's own fetch). */
async function request(url: string, o: { mode?: string; method?: string } = {}): Promise<string | null> {
  let answer: Promise<Response> | null = null;
  const waits: Promise<unknown>[] = [];
  handlers.fetch({ request: { url, method: o.method ?? 'GET', mode: o.mode ?? 'no-cors' }, waitUntil: (p) => void waits.push(p), respondWith: (p) => void (answer = p) });
  if (!answer) return null;
  const res: Response = await answer;
  await Promise.all(waits);
  return res.type === 'error' ? 'error' : res.text();
}
const cacheOf = (v: string) => stores.get(MONEY_PREFIX + v);

beforeEach(() => {
  stores = new Map();
  fetched = [];
  offline = false;
  pages = [];
  skipped = claimed = 0;
  site = new Map([
    [`${ROOT}money/precache.json`, JSON.stringify(LIST)],
    [`${ROOT}money/`, shellHtml(V)],
    [START, 'start'], [FIN, 'fin new'], [ICON, 'icon']
  ]);
  self = {
    registration: { scope: `${ROOT}money/` },
    clients: { claim: async () => void claimed++, matchAll: async () => pages.map((id) => ({ id })) },
    skipWaiting: async () => void skipped++,
    addEventListener: (t, f) => void (handlers[t] = f),
    navigator: { onLine: true }
  };
  vi.stubGlobal('caches', cacheStorage);
  vi.stubGlobal('fetch', (r: RequestInfo | URL | Req) => net(new URL(urlOf(r), ROOT).href));
});
afterEach(() => vi.unstubAllGlobals());

describe('お金 worker: the install', () => {
  it("caches the list's files, the unchanged hashed ones copied from the build before; then takes over", async () => {
    const old = (await cacheStorage.open(`${MONEY_PREFIX}2026-12-16.aaa`)) as MemCache;
    await old.put(START, new Response('start (cached)'));
    start();
    expect(await lifecycle('install')).toEqual(['fulfilled']);
    // (the list first, then the rest in any order: the unchanged start copied, not fetched)
    expect([fetched[0], fetched.slice(1).sort()]).toEqual([`${ROOT}money/precache.json`, [`${ROOT}money/`, FIN, ICON].sort()]);
    expect([...cacheOf(V)!.m.keys()].sort()).toEqual([START, FIN, ICON, `${ROOT}money/`].sort());
    expect(await (await cacheOf(V)!.match(START))!.text()).toBe('start (cached)');
    expect(skipped).toBe(1);
  });

  it('fails whole (the old worker stays) on a list that is not one, a file the network refuses, or another build\'s shell', async () => {
    const fails = async (setup: () => void) => {
      stores = new Map();
      skipped = 0;
      setup();
      start();
      expect(await lifecycle('install')).toEqual(['rejected']);
      expect(skipped).toBe(0);
    };
    await fails(() => site.set(`${ROOT}money/precache.json`, JSON.stringify(['https://evil.example/x.js'])));
    await fails(() => site.delete(`${ROOT}money/precache.json`));
    await fails(() => (site.set(`${ROOT}money/precache.json`, JSON.stringify(LIST)), site.delete(FIN)));
    await fails(() => (site.set(FIN, 'fin new'), site.set(`${ROOT}money/`, shellHtml('2026-12-18.ccc'))));
  });
});

describe('お金 worker: activate', () => {
  it('no page open: every older money cache goes, never the desk\'s mark, a saved area or the island\'s; the pages claimed', async () => {
    for (const k of [`${MONEY_PREFIX}v0`, `${MONEY_PREFIX}v1`, MONEY_DESK, 'island-2026-12-17.bbb', 'island-area-yari']) await cacheStorage.open(k);
    start();
    await lifecycle('install');
    expect(await lifecycle('activate')).toEqual(['fulfilled']);
    expect([...stores.keys()]).toEqual([MONEY_DESK, 'island-2026-12-17.bbb', 'island-area-yari', MONEY_PREFIX + V]);
    expect(claimed).toBe(1);
  });

  it('a page open: the newest older cache stays for it (older ones go) till a launch finds none of those pages open', async () => {
    for (const k of [`${MONEY_PREFIX}v0`, `${MONEY_PREFIX}v1`]) await cacheStorage.open(k);
    await stores.get(`${MONEY_PREFIX}v1`)!.put(`${ROOT}_app/immutable/chunks/view.OLD.js`, new Response('old view'));
    pages = ['page-1'];
    start();
    await lifecycle('install');
    await lifecycle('activate');
    expect([...stores.keys()]).toEqual([`${MONEY_PREFIX}v1`, MONEY_PREFIX + V]);
    // the open page's lazy view, not in this build: from its own build's cache
    expect(await request(`${ROOT}_app/immutable/chunks/view.OLD.js`)).toBe('old view');
    // a launch while that page is still open keeps it
    pages = ['page-1', 'page-2'];
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml(V));
    expect(stores.has(`${MONEY_PREFIX}v1`)).toBe(true);
    // the page gone: the next launch lets the cache and its note go
    pages = ['page-2'];
    await request(`${ROOT}money/`, { mode: 'navigate' });
    expect([...stores.keys()]).toEqual([MONEY_PREFIX + V]);
    expect([...cacheOf(V)!.m.keys()].some((u) => u.endsWith('__held'))).toBe(false);
  });
});

describe('お金 worker: a launch and its files', () => {
  async function installed() {
    start();
    await lifecycle('install');
    await lifecycle('activate');
    fetched = [];
  }

  it("the phone: this build's cached shell at once, online or offline, the network never asked", async () => {
    await installed();
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml(V));
    self.navigator.onLine = false;
    offline = true;
    expect(await request(`${ROOT}money/?from=home`, { mode: 'navigate' })).toBe(shellHtml(V));
    expect(fetched).toEqual([]);
  });

  it('the desk online: the network (the deployed build), the cached shell if it fails', async () => {
    await installed();
    await cacheStorage.open(MONEY_DESK);
    site.set(`${ROOT}money/`, shellHtml('2026-12-18.ccc'));
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml('2026-12-18.ccc'));
    expect(fetched).toEqual([`${ROOT}money/`]);
    offline = true;
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml(V));
  });

  it("no shell of this build cached (a worker installed before it was): the network, else whatever shell is cached", async () => {
    await installed();
    await cacheOf(V)!.put(`${ROOT}money/`, new Response(shellHtml('2026-12-16.aaa')));
    site.set(`${ROOT}money/`, shellHtml(V));
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml(V));
    offline = true;
    expect(await request(`${ROOT}money/`, { mode: 'navigate' })).toBe(shellHtml('2026-12-16.aaa'));
  });

  it('a listed file from the cache (an unhashed one whatever its query), read back by a worker started later', async () => {
    await installed();
    site.set(ICON, 'icon (new on the network)');
    // (the browser stops an idle worker; the next one has only the cache)
    start();
    expect(await request(FIN)).toBe('fin new');
    expect(await request(`${ICON}?v=2`)).toBe('icon');
    expect(fetched).toEqual([]);
    // (one not listed and not hashed: the network's)
    site.set(`${ROOT}money/other.png`, 'other');
    expect(await request(`${ROOT}money/other.png`)).toBe('other');
    expect(fetched).toEqual([`${ROOT}money/other.png`]);
  });

  it('stays out of the relay, a POST and a page outside its scope (the network\'s, never its cache\'s, nothing stored)', async () => {
    await installed();
    expect(await request('https://relay.example/api', { mode: 'cors' })).toBeNull();
    expect(await request(`${ROOT}money/`, { method: 'POST' })).toBeNull();
    site.set(`${ROOT}island/`, 'the island');
    // (answered from the network, or not answered at all: the browser's own fetch)
    expect([null, 'the island']).toContain(await request(`${ROOT}island/`, { mode: 'navigate' }));
    expect([...stores.values()].some((c) => c.m.has(`${ROOT}island/`))).toBe(false);
  });
});
