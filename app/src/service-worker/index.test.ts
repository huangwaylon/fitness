// The island worker's wiring (index.ts): a deploy's install waits for the launch it came with (the worker in control
// says `over` on the launch channel; INSTALL_HOLD_MS at most), then caches this build's chunks all or nothing and takes
// over at once (skipWaiting); its activation drops the stale shells and claims the open pages. The page takes the
// deploy only at a safe moment (ui-state/update.svelte.ts, its own tests). Here with a fake `self`, Cache Storage and
// network: the handlers as the browser calls them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://island.example';
const CHUNKS = ['/_app/immutable/entry/start.A1.js', '/_app/immutable/chunks/core.B2.js'];

class MemCache {
  m = new Map<string, Response>();
  constructor(private net: (u: string) => Promise<Response>) {}
  key = (r: RequestInfo | URL) => new URL(typeof r === 'string' ? r : r instanceof URL ? r.href : r.url, ORIGIN).href;
  async match(r: RequestInfo | URL) { return this.m.get(this.key(r))?.clone(); }
  async put(r: RequestInfo | URL, res: Response) { this.m.set(this.key(r), res); }
  async delete(r: RequestInfo | URL) { return this.m.delete(this.key(r)); }
  async keys() { return [...this.m.keys()].map((u) => new Request(u)); }
  async add(r: RequestInfo | URL) { await this.addAll([r]); }
  async addAll(rs: (RequestInfo | URL)[]) {
    const got = await Promise.all(rs.map(async (r) => [this.key(r), await this.net(this.key(r))] as const));
    if (got.some(([, res]) => !res.ok)) throw new TypeError('addAll: a request failed');
    for (const [u, res] of got) this.m.set(u, res);
  }
}

let stores: Map<string, MemCache>;
let failing: Set<string>;
const net = async (u: string) => (failing.has(new URL(u, ORIGIN).pathname) ? new Response('', { status: 503 }) : new Response(`body of ${u}`));
const cacheStorage = {
  open: async (k: string) => stores.get(k) ?? (stores.set(k, new MemCache(net)), stores.get(k)!),
  keys: async () => [...stores.keys()],
  delete: async (k: string) => stores.delete(k),
  has: async (k: string) => stores.has(k),
  match: async () => undefined
};

type Handler = (e: { waitUntil(p: Promise<unknown>): void }) => void;
const handlers: Record<string, Handler> = {};
const self = {
  location: { href: `${ORIGIN}/service-worker.js`, origin: ORIGIN },
  registration: { scope: `${ORIGIN}/`, active: null as object | null, navigationPreload: { enable: async () => {} } },
  clients: { claim: vi.fn(async () => {}), matchAll: async () => [] },
  skipWaiting: vi.fn(async () => {}),
  fetch: (r: RequestInfo | URL) => net(typeof r === 'string' ? r : r instanceof URL ? r.href : r.url),
  addEventListener: (t: string, f: Handler) => void (handlers[t] = f),
  navigator: {}
};
vi.mock('$app/service-worker', () => ({ self }));
vi.mock('$app/manifest', () => ({ immutable: CHUNKS.map((path) => ({ path })), assets: [] }));
vi.mock('$app/env', () => ({ version: 'v2' }));

/** An event as the browser hands it: what it waits for, settled. */
const fire = async (type: string) => {
  const held: Promise<unknown>[] = [];
  handlers[type]({ waitUntil: (p) => void held.push(p) });
  return Promise.allSettled(held).then((r) => r.map((x) => x.status));
};
/** The worker in control's side of the launch channel: answers `over?` once `over()` is called. */
function launchChannel() {
  const ch = new BroadcastChannel('island-launch');
  let done = false, heard = () => {};
  const asked = new Promise<void>((ok) => (heard = ok));
  ch.onmessage = (e) => void (e.data === 'over?' && (heard(), done && ch.postMessage('over')));
  return { asked, over: () => ((done = true), ch.postMessage('over')), close: () => ch.close() };
}

beforeEach(async () => {
  stores = new Map();
  failing = new Set();
  self.registration.active = null;
  self.clients.claim.mockClear();
  self.skipWaiting.mockClear();
  vi.stubGlobal('caches', cacheStorage);
  vi.resetModules();
  await import('./index.ts');
});
afterEach(() => vi.unstubAllGlobals());

describe('the island worker: a deploy', () => {
  it('its install waits for the launch it came with, then caches the build\'s chunks and takes over at once', async () => {
    self.registration.active = {}; // a worker in control: a launch under way
    const old = launchChannel();
    const installed = fire('install');
    await old.asked; // (the install asking whether the launch is over: it waits)
    expect(stores.has('island-shell-v2'), 'nothing before the launch is over').toBe(false);
    expect(self.skipWaiting).not.toHaveBeenCalled();
    old.over();
    expect(await installed).toEqual(['fulfilled']);
    expect((await stores.get('island-shell-v2')!.keys()).map((r) => new URL(r.url).pathname)).toEqual(expect.arrayContaining(CHUNKS));
    expect(self.skipWaiting).toHaveBeenCalledOnce();
    old.close();
  });

  it('a first visit (none in control) installs at once; a chunk that fails fails the install whole, never taking over', async () => {
    failing.add(CHUNKS[1]);
    expect(await fire('install')).toEqual(['rejected']);
    expect(self.skipWaiting).not.toHaveBeenCalled();
    failing.clear();
    expect(await fire('install')).toEqual(['fulfilled']);
    expect(self.skipWaiting).toHaveBeenCalledOnce();
  });

  it('its activation drops the shells no page needs (the newest older kept) and claims the open pages', async () => {
    for (const k of ['island-shell-v0', 'island-shell-v1']) await cacheStorage.open(k);
    expect(await fire('install')).toEqual(['fulfilled']);
    expect(await fire('activate')).toEqual(['fulfilled']);
    expect(await cacheStorage.keys()).toEqual(expect.arrayContaining(['island-shell-v1', 'island-shell-v2']));
    expect(await cacheStorage.keys()).not.toContain('island-shell-v0');
    expect(self.clients.claim).toHaveBeenCalledOnce();
  });
});
