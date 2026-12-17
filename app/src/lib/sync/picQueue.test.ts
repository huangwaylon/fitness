// sync/picQueue.ts: a picture kept under its relay URL, sent by `POST <route>?id=`; taken: let go (after `taken`);
// refused for the picture itself (400, 413, 415): let go, counted; offline, 401, 429, 5xx: kept, the run stopped there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { picQueue } from './picQueue.ts';
import { configureStorage, LIVE, type KV } from './storage.ts';
import { configureTransport } from './transport.ts';
import { count } from './log.ts';

vi.mock('./log.ts', async (orig) => ({ ...(await orig<typeof import('./log.ts')>()), count: vi.fn() }));

const RELAY = 'https://relay.example';
const ID = (n: number) => n.toString(16).padStart(32, '0');

/** An in-memory CacheStorage's one store (keys in insertion order, as the Cache API keeps them). */
function memCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    const m = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, m);
    return {
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      match: async (r: Request) => m.get(r.url)?.clone(),
      put: async (u: string, res: Response) => void m.set(u, res),
      delete: async (r: Request | string) => m.delete(typeof r === 'string' ? r : r.url)
    };
  };
  return { open, ids: (name: string) => [...(stores.get(name)?.keys() ?? [])].map((u) => u.slice(-32)) };
}

let mem: ReturnType<typeof memCaches>, posted: string[], status: (id: string) => number | 'offline';
beforeEach(() => {
  mem = memCaches();
  posted = [];
  vi.stubGlobal('caches', { open: mem.open });
  vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
    const id = new URL(u).searchParams.get('id')!;
    expect([new URL(u).pathname, init.method, (init.headers as Record<string, string>).Authorization]).toEqual(['/himg', 'POST', 'Bearer k']);
    posted.push(id);
    const s = status(id);
    if (s === 'offline') throw new TypeError('Load failed');
    return new Response('{}', { status: s });
  });
  const kv = new Map<string, string>([[LIVE.key, 'k']]);
  configureStorage({ local: { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, v), removeItem: (k) => void kv.delete(k) } as KV });
  configureTransport({ url: `${RELAY}/api` });
});
afterEach(() => vi.unstubAllGlobals());

describe('picQueue', () => {
  it('keeps a picture under its relay URL; waiting gives each back by id', async () => {
    const q = picQueue({ cache: 'c', route: '/himg', fail: 'x', answerMs: 1000 });
    expect(q.url(ID(1))).toBe(`${RELAY}/himg/${ID(1)}`);
    await q.keep(ID(1), new Blob(['a'], { type: 'image/webp' }));
    const w = await q.waiting();
    expect([w.map(([id]) => id), await w[0][1].text(), w[0][1].type]).toEqual([[ID(1)], 'a', 'image/webp']);
  });

  it('taken: let go after `taken`; the picture refused (400, 413, 415): let go; 401, 429, 5xx, offline: kept, the run stops', async () => {
    const taken: string[] = [];
    const q = picQueue({ cache: 'c', route: '/himg', fail: 'x', answerMs: 1000, taken: async (u) => void taken.push(u) });
    const codes: Record<string, number | 'offline'> = { [ID(1)]: 200, [ID(2)]: 400, [ID(3)]: 413, [ID(4)]: 415, [ID(5)]: 401, [ID(6)]: 200 };
    status = (id) => codes[id];
    for (let i = 1; i <= 6; i++) await q.keep(ID(i), new Blob([String(i)], { type: 'image/jpeg' }));
    await q.drain();
    expect(posted).toEqual([ID(1), ID(2), ID(3), ID(4), ID(5)]);
    expect(taken).toEqual([`${RELAY}/himg/${ID(1)}`]);
    expect(mem.ids('c')).toEqual([ID(5), ID(6)]);
    for (const s of [429, 503, 'offline'] as const) {
      codes[ID(5)] = s;
      await q.drain();
      expect(mem.ids('c'), String(s)).toEqual([ID(5), ID(6)]);
    }
    codes[ID(5)] = 200;
    await Promise.all([q.drain(), q.drain()]);
    expect(mem.ids('c')).toEqual([]);
    expect(posted.filter((x) => x === ID(6))).toHaveLength(1);
  });

  it('kept or not, said: true once stored; storage refusing it (full, private mode) or no store at all: false, counted', async () => {
    const q = picQueue({ cache: 'c', route: '/himg', fail: 'x', answerMs: 1000 });
    const b = new Blob(['a'], { type: 'image/webp' });
    expect(await q.keep(ID(1), b)).toBe(true);
    vi.stubGlobal('caches', { open: async () => ({ ...(await mem.open('c')), put: async () => { throw new DOMException('full', 'QuotaExceededError'); } }) });
    expect(await q.keep(ID(2), b)).toBe(false);
    expect(count).toHaveBeenCalledWith('swallow:pic.keep');
    vi.stubGlobal('caches', { open: async () => { throw new Error('no'); } });
    expect(await q.keep(ID(3), b)).toBe(false);
    expect(count).toHaveBeenCalledWith('swallow:pic.open');
    expect(mem.ids('c')).toEqual([ID(1)]);
  });

  it('forget: one kept let go before it went', async () => {
    const q = picQueue({ cache: 'c', route: '/himg', fail: 'x', answerMs: 1000 });
    await q.keep(ID(1), new Blob(['a']));
    await q.keep(ID(2), new Blob(['b']));
    await q.forget(ID(1));
    expect(mem.ids('c')).toEqual([ID(2)]);
  });

  it('unpaired: nothing sent', async () => {
    configureStorage({ local: null });
    const q = picQueue({ cache: 'c', route: '/himg', fail: 'x', answerMs: 1000 });
    await q.keep(ID(1), new Blob(['a']));
    await q.drain();
    expect([posted, mem.ids('c')]).toEqual([[], [ID(1)]]);
  });
});
