// The worker's strategies (fetches.ts): stale-while-revalidate, the TileJSON, shared and kept misses, the saved tiles.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tileKey } from './paths.ts';
import { onPutFail, fetchKeep, saveFetch, swrFetch, tileJsonFetch, fetchShared } from './fetches.ts';

describe('stale-while-revalidate (swrFetch: the guides\' photos, the tiles)', () => {
  class Mem {
    m = new Map<string, Response>();
    async match(k: string) { return this.m.get(k)?.clone(); }
    async put(k: string, r: Response) { this.m.set(k, r); }
  }
  let cache: Mem, bg: Promise<unknown>[], served: Record<string, string>, offline: boolean, calls: string[], t: number, used: [string, number | undefined][];
  const net = async (r: Request) => {
    calls.push(r.url);
    if (offline) throw new TypeError('offline');
    const b = served[r.url];
    return b === undefined ? new Response('', { status: 404 }) : new Response(b);
  };
  const get = async (url: string, key?: string) => {
    const res = await swrFetch(new Request(url), cache as unknown as Cache, net, (p) => bg.push(p), { key, freshMs: 100, now: () => t, used: (k, n) => void used.push([k, n]) }).catch(() => null);
    while (bg.length) await bg.shift();
    return res && res.ok ? await res.text() : null;
  };
  const P = 'https://x.example/travel/seattle/lake-22.webp';
  beforeEach(() => {
    cache = new Mem(); bg = []; served = { [P]: 'v1' }; offline = false; calls = []; t = 1000; used = [];
  });

  it('first view from the network, stored after; offline it answers from the cache', async () => {
    expect(await get(P)).toBe('v1');
    expect(used).toEqual([[P, 2]]);
    offline = true;
    expect(await get(P)).toBe('v1');
  });
  it('never seen and offline: the error (the page shows its placeholder); a 404 is never stored', async () => {
    offline = true;
    expect(await get(P)).toBeNull();
    offline = false;
    served = {};
    expect(await get(P)).toBeNull();
    expect(cache.m.size).toBe(0);
  });
  it('a stored copy at once; past freshMs refetched in the background, the next view the new one', async () => {
    await get(P);
    served[P] = 'v2';
    t += 50;
    expect(await get(P)).toBe('v1');
    expect(calls).toHaveLength(1); // fresh: not asked
    t += 100;
    expect(await get(P)).toBe('v1'); // stale: still at once, refetched behind it
    expect(calls).toHaveLength(2);
    expect(await get(P)).toBe('v2');
  });
  it('a failed revalidation keeps the stored copy', async () => {
    await get(P);
    t += 500;
    offline = true;
    expect(await get(P)).toBe('v1');
    expect(await get(P)).toBe('v1');
  });
  it('stores under its key (a tile under tileKey): another build\'s URL is answered from it', async () => {
    const a = 'https://tiles.openfreemap.org/planet/w1/1/0/0.pbf', b = 'https://tiles.openfreemap.org/planet/w2/1/0/0.pbf';
    served = { [a]: 'tile' };
    expect(await get(a, tileKey(new URL(a))!)).toBe('tile');
    offline = true;
    expect(await get(b, tileKey(new URL(b))!)).toBe('tile');
  });
});

describe("OpenFreeMap's TileJSON (tileJsonFetch)", () => {
  const J = 'https://tiles.openfreemap.org/planet';
  let m: Map<string, Response>, bg: Promise<unknown>[], body: string, offline: boolean, slow: number, t: number, calls: number;
  const cache = { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) } as unknown as Cache;
  const net = async () => {
    calls++;
    if (offline) throw new TypeError('offline');
    await new Promise((ok) => setTimeout(ok, slow));
    return new Response(body);
  };
  /** The answer once `ms` of the fake clock has run (the network's lateness, the 20 ms timeout), the stores settled. */
  const get = async (ms = 0) => {
    const p = tileJsonFetch(new Request(J), cache, net, (q) => bg.push(q), { ttlMs: 100, timeoutMs: 20, now: () => t }).catch(() => null);
    await vi.advanceTimersByTimeAsync(ms);
    const res = await p;
    const text = res?.ok ? await res.text() : null;
    await vi.runAllTimersAsync();
    while (bg.length) await bg.shift();
    return text;
  };
  beforeEach(() => {
    vi.useFakeTimers(); // (docs/ops/testing.md "Hermetic")
    m = new Map(); bg = []; body = 'w1'; offline = false; slow = 0; t = 0; calls = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('within its TTL the stored copy without asking; past it the network; offline or slower than the timeout the stored copy', async () => {
    expect(await get()).toBe('w1');
    body = 'w2';
    t = 50;
    expect([await get(), calls]).toEqual(['w1', 1]);
    t = 200;
    expect(await get()).toBe('w2');
    t = 400;
    offline = true;
    expect(await get()).toBe('w2');
    offline = false;
    slow = 60;
    body = 'w3';
    expect(await get(20)).toBe('w2');
    // (the late answer stored for the next time)
    t = 401;
    expect(await get()).toBe('w3');
  });
  it('nothing stored and offline: the error (the map shows its route with the offline note)', async () => {
    offline = true;
    expect(await get()).toBeNull();
  });
});

describe('fetchShared', () => {
  it('one fetch at a time per URL: a second ask meanwhile shares its answer, each its own copy; after it, a new fetch; a failure not kept', async () => {
    const flying = new Map<string, Promise<Response>>();
    let n = 0, go: () => void = () => {};
    const get = () => (n++, new Promise<Response>((r) => (go = () => r(new Response('pack')))));
    const a = fetchShared(flying, '/p.pak', get), b = fetchShared(flying, '/p.pak', get);
    go();
    expect(await Promise.all([(await a).text(), (await b).text()])).toEqual(['pack', 'pack']);
    expect(n).toBe(1);
    await Promise.resolve();
    const c = fetchShared(flying, '/p.pak', get);
    go();
    expect(await (await c).text()).toBe('pack');
    expect(n).toBe(2);
    await expect(fetchShared(flying, '/q.pak', () => Promise.reject(new TypeError('offline')))).rejects.toThrow('offline');
    await Promise.resolve();
    expect(flying.size).toBe(0);
  });
});

describe('saved areas in the worker (offline phase B)', () => {
  const key = 'https://tiles.openfreemap.org/planet/_/12/3629/1612.pbf';
  it("the page's save fetch: OpenFreeMap's from the network without the header; a raster tile's seen copy first", async () => {
    const nets: Request[] = [];
    const net = async (r: Request) => (nets.push(r), new Response('net'));
    const seen = { match: async () => new Response('seen') };
    const ofm = new Request('https://tiles.openfreemap.org/planet/20261101_080013_pt/12/3629/1612.pbf', { headers: { 'x-island-save': '1' } });
    expect(await (await saveFetch(ofm, seen, key, net)).text()).toBe('net');
    expect(nets[0].headers.has('x-island-save')).toBe(false);
    const usgs = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/14/5000/2600';
    expect(await (await saveFetch(new Request(usgs), seen, usgs, net)).text()).toBe('seen');
    expect(await (await saveFetch(new Request(usgs), { match: async () => undefined }, usgs, net)).text()).toBe('net');
  });
});

describe('a cache-first miss (fetchKeep)', () => {
  it('storage full: the copy fails, the answer still comes (health, sync #23)', async () => {
    const waits: Promise<unknown>[] = [];
    const res = await fetchKeep(new Request('https://x.test/a.webp'), async () => new Response('art'), async () => {
      throw new DOMException('quota', 'QuotaExceededError');
    }, (p) => void waits.push(p));
    expect(await res.text()).toBe('art');
    await expect(Promise.all(waits)).resolves.toBeDefined();
  });

  it('a failed answer is never kept', async () => {
    const kept: Response[] = [];
    const res = await fetchKeep(new Request('https://x.test/b.webp'), async () => new Response('', { status: 404 }), async (r) => void kept.push(r), () => {});
    expect(res.status).toBe(404);
    expect(kept).toEqual([]);
  });
});

describe('a background cache write that fails is counted (swallow:sw.put), never costing the answer', () => {
  it('fetchKeep: the answer as it came, the failed keep counted', async () => {
    let failed = 0;
    onPutFail(() => failed++);
    const kept: Promise<unknown>[] = [];
    const res = await fetchKeep(new Request('https://x/a.js'), async () => new Response('a'), async () => { throw new DOMException('full', 'QuotaExceededError'); }, (p) => void kept.push(p));
    await Promise.all(kept);
    expect([await res.text(), failed]).toEqual(['a', 1]);
    onPutFail(() => {});
  });
});
