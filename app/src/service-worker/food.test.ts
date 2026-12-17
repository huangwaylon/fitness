// ごはん's data and pictures in the worker (food.ts): versions, promotion, the sheets' staleness.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFoodData, precachable } from './paths.ts';
import { FOOD_IMG_CAP_N, foodImgEvict, FOOD_IMG_CAP_BYTES, type RoomIndex } from './evict.ts';
import { foodFetch, foodImgFetch, staleFood } from './food.ts';

describe('food data cache', () => {
  it('is never precached, and kept apart from the art', () => {
    for (const p of ['food/index.json', 'food/products.json', '/fitness/food/verify.json']) expect(precachable(p)).toBe(false);
    expect(isFoodData('/fitness/food/foods.json')).toBe(true);
    expect(isFoodData('/fitness/art/fruit/peach.webp')).toBe(false);
  });
  it('a new index drops the files it no longer names (a file’s other versions, a dataset gone), never index.json', () => {
    const f = (file: string, v?: string) => `https://x.example/fitness/food/${file}${v ? `?v=${v}` : ''}`;
    const keep = [f('foods.json', 'f1'), f('kalori.json', 'k2')];
    expect(staleFood([f('index.json'), f('foods.json', 'f1'), f('kalori.json', 'k1'), f('kalori.json', 'k2'), f('gone.json', 'f1')], keep)).toEqual([f('kalori.json', 'k1'), f('gone.json', 'f1')]);
    expect(staleFood([f('index.json'), ...keep], keep)).toEqual([]);
  });
});

describe('food data fetches (foodFetch)', () => {
  const BASE = 'https://x.example/fitness/food/';
  const index = (v: string) => JSON.stringify({ version: v, datasets: [{ file: 'foods.json' }, { file: 'products.json' }], files: { 'foods.json': v, 'products.json': v, 'verify.json': v } });
  const files = (v: string) => ['foods.json', 'products.json', 'verify.json'].map((f) => `${BASE}${f}?v=${v}`);
  /** A Cache in memory (keys in insertion order, as CacheStorage's). */
  class MemCache {
    m = new Map<string, string>();
    key = (r: Request | string) => (typeof r === 'string' ? r : r.url);
    async match(r: Request | string) { const b = this.m.get(this.key(r)); return b === undefined ? undefined : new Response(b); }
    async put(r: Request | string, res: Response) { this.m.set(this.key(r), await res.text()); }
    async delete(r: Request | string) { return this.m.delete(this.key(r)); }
    async keys() { return [...this.m.keys()].map((k) => new Request(k)); }
  }
  let cache: MemCache;
  let bg: Promise<unknown>[];
  /** The network: each URL's body, `slow` ms late; `offline` fails every request. */
  let served: Record<string, string>;
  let slow: number;
  let offline: boolean;
  const net = async (r: Request) => {
    if (offline) throw new TypeError('offline');
    if (slow) await new Promise((ok) => setTimeout(ok, slow));
    const b = served[r.url];
    return b === undefined ? new Response('', { status: 404 }) : new Response(b);
  };
  const get = async (url: string) => {
    const res = await foodFetch(new Request(url), cache as unknown as Cache, net, (p) => bg.push(p), 40);
    return res.type === 'error' ? null : await res.text();
  };
  /** The background work done (a late answer's timer run out on the fake clock first). */
  const settled = async () => {
    while (bg.length) {
      await vi.runAllTimersAsync();
      await bg.shift();
    }
  };
  const serve = (v: string) => {
    served = { [`${BASE}index.json`]: index(v) };
    for (const f of files(v)) served[f] = `${f}-body`;
  };
  beforeEach(() => {
    cache = new MemCache();
    bg = [];
    slow = 0;
    offline = false;
    vi.useFakeTimers(); // the network's lateness and the timeout on a fake clock (docs/ops/testing.md "Hermetic")
    serve('aaa');
  });
  afterEach(() => vi.useRealTimers());
  /** `p` once `ms` of fake time have passed: it must have answered by then. */
  const by = async <T,>(p: Promise<T>, ms: number): Promise<T> => {
    let done = false;
    void p.then(() => (done = true), () => (done = true));
    await vi.advanceTimersByTimeAsync(ms);
    expect(done).toBe(true);
    return p;
  };
  const loadAll = async (v: string) => {
    expect(await get(`${BASE}index.json`)).toBe(index(v));
    for (const f of files(v)) expect(await get(f)).toBe(`${f}-body`);
    await settled();
  };

  it('index.json from the network; offline or slower than the timeout, its cached copy at once', async () => {
    await loadAll('aaa');
    offline = true;
    expect(await get(`${BASE}index.json`)).toBe(index('aaa'));
    offline = false;
    // (the network at 200 ms, past the 40 ms timeout: settled() below runs it out on the fake clock)
    slow = 200;
    serve('bbb');
    expect(await by(get(`${BASE}index.json`), 40)).toBe(index('aaa')); // the cached copy at the timeout, not the 200 ms one
    for (const f of files('aaa')) expect(await get(f)).toBe(`${f}-body`); // its files, all cached
    await settled(); // the late answer stored, for when its files come
  });

  it('index.json with nothing cached waits for the network however slow', async () => {
    slow = 100;
    expect(await by(get(`${BASE}index.json`), 100)).toBe(index('aaa'));
    offline = true;
    expect(await get(`${BASE}foods.json?v=aaa`)).toBeNull();
  });

  it('a new version replaces the old only once every file it names is cached: cut off midway, the old stays whole', async () => {
    await loadAll('aaa');
    serve('bbb');
    expect(await get(`${BASE}index.json`)).toBe(index('bbb'));
    expect(await get(files('bbb')[0])).toBe(`${files('bbb')[0]}-body`);
    await settled();
    // offline midway: the cached index still names aaa, and every aaa file is there
    offline = true;
    expect(await get(`${BASE}index.json`)).toBe(index('aaa'));
    for (const f of files('aaa')) expect(await get(f)).toBe(`${f}-body`);
    // back online, the rest of bbb: now bbb is the cached one and aaa goes
    offline = false;
    expect(await get(`${BASE}index.json`)).toBe(index('bbb'));
    for (const f of files('bbb')) await get(f);
    await settled();
    expect([...cache.m.keys()].sort()).toEqual([`${BASE}index.json`, ...files('bbb')].sort());
    offline = true;
    expect(await get(`${BASE}index.json`)).toBe(index('bbb'));
  });

  it('each file under its own version: a refresh of one refetches that one, the rest answered from the cache', async () => {
    // (index.json's `files`: foods.json and verify.json unchanged, products.json new)
    const own = (p: string) => JSON.stringify({ version: `all-${p}`, files: { 'foods.json': 'f1', 'products.json': p, 'verify.json': 'v1' }, datasets: [{ file: 'foods.json' }, { file: 'products.json' }] });
    const urls = (p: string) => [`${BASE}foods.json?v=f1`, `${BASE}products.json?v=${p}`, `${BASE}verify.json?v=v1`];
    const serveOwn = (p: string) => {
      served = { [`${BASE}index.json`]: own(p) };
      for (const u of urls(p)) served[u] = `${u}-body`;
    };
    serveOwn('p1');
    expect(await get(`${BASE}index.json`)).toBe(own('p1'));
    for (const u of urls('p1')) await get(u);
    await settled();
    serveOwn('p2');
    const asked: string[] = [];
    const spy = async (r: Request) => (asked.push(r.url), net(r));
    const getVia = async (url: string) => (await foodFetch(new Request(url), cache as unknown as Cache, spy, (p) => bg.push(p), 40)).text();
    expect(await getVia(`${BASE}index.json`)).toBe(own('p2'));
    for (const u of urls('p2')) expect(await getVia(u)).toBe(`${u}-body`);
    await settled();
    expect(asked).toEqual([`${BASE}index.json`, `${BASE}products.json?v=p2`]);
    expect([...cache.m.keys()].sort()).toEqual([`${BASE}index.json`, ...urls('p2')].sort());
  });

  for (const dir of ['jan', 'kal'] as const) it(`a shard (${dir}/: the barcodes', the chain menus' by id): cached on use, kept while the index names its version (${dir === 'jan' ? 'jan' : 'kalori.json’s'}), dropped when it changes; never at the install`, async () => {
    const janIndex = (v: string, j: string) => {
      const x = JSON.parse(index(v));
      return JSON.stringify(dir === 'jan' ? { ...x, jan: j } : { ...x, files: { ...x.files, 'kalori.json': j } });
    };
    served[`${BASE}index.json`] = janIndex('aaa', 'j1');
    const shard = (j: string) => `${BASE}${dir}/81.json?v=${j}`;
    served[shard('j1')] = 'shard-1';
    expect(await get(`${BASE}index.json`)).toBe(janIndex('aaa', 'j1'));
    for (const f of files('aaa')) await get(f);
    expect(await get(shard('j1'))).toBe('shard-1');
    await settled();
    expect(cache.m.has(shard('j1'))).toBe(true);
    expect(cache.m.has(`${BASE}${dir}/index.json`)).toBe(false);
    // a new deploy, the same shards: kept
    serve('bbb');
    served[`${BASE}index.json`] = janIndex('bbb', 'j1');
    expect(await get(`${BASE}index.json`)).toBe(janIndex('bbb', 'j1'));
    for (const f of files('bbb')) await get(f);
    await settled();
    expect(cache.m.has(shard('j1'))).toBe(true);
    // the shards changed: the old one goes once the new index is whole
    served[`${BASE}index.json`] = janIndex('bbb', 'j2');
    await get(`${BASE}index.json`);
    await settled();
    expect(cache.m.has(shard('j1'))).toBe(false);
    expect(isFoodData(`/fitness/food/${dir}/81.json`)).toBe(true);
    expect(precachable(`food/${dir}/81.json`)).toBe(false);
    // the 3-digit shards (before 2026-11-16) under the old version: dropped by the new one's sweep; the other folder's version keeps none
    expect(staleFood([`${BASE}${dir}/881.json?v=j1`, `${BASE}${dir}/81.json?v=j2`], [], { [dir]: 'j2' })).toEqual([`${BASE}${dir}/881.json?v=j1`]);
    expect(staleFood([`${BASE}${dir}/81.json?v=j2`], [], { [dir === 'jan' ? 'kal' : 'jan']: 'j2' })).toEqual([`${BASE}${dir}/81.json?v=j2`]);
  });

  it('never stores a failed answer', async () => {
    served = {};
    expect(await get(`${BASE}foods.json?v=aaa`)).toBe('');
    expect(await get(`${BASE}index.json`)).toBe('');
    await settled();
    expect(cache.m.size).toBe(0);
  });
  it('a lazy dataset this phone never opened (products, 4 MB) holds no update back; one it opened must be whole first (its offline copy)', async () => {
    const lazyIndex = (v: string) => JSON.stringify({ version: v, datasets: [{ file: 'foods.json' }, { file: 'products.json', lazy: true }], files: { 'foods.json': v, 'products.json': v, 'verify.json': v } });
    const serveLazy = (v: string) => (serve(v), (served[`${BASE}index.json`] = lazyIndex(v)));
    const core = (v: string) => [`${BASE}foods.json?v=${v}`, `${BASE}verify.json?v=${v}`];
    serveLazy('aaa');
    await get(`${BASE}index.json`);
    for (const u of core('aaa')) await get(u);
    await settled();
    serveLazy('bbb');
    await get(`${BASE}index.json`);
    for (const u of core('bbb')) await get(u);
    await settled();
    expect(JSON.parse((await (await cache.match(`${BASE}index.json`))!.text())).version, 'products never opened: promoted').toBe('bbb');
    expect(cache.m.has(`${BASE}foods.json?v=aaa`), 'the older core dropped').toBe(false);
    // products opened now (bbb), then a new version: held till its products are in too
    await get(`${BASE}products.json?v=bbb`);
    await settled();
    serveLazy('ccc');
    await get(`${BASE}index.json`);
    for (const u of core('ccc')) await get(u);
    await settled();
    expect(JSON.parse((await (await cache.match(`${BASE}index.json`))!.text())).version, 'products opened: held').toBe('bbb');
    await get(`${BASE}products.json?v=ccc`);
    await settled();
    expect(JSON.parse((await (await cache.match(`${BASE}index.json`))!.text())).version).toBe('ccc');
    expect(cache.m.has(`${BASE}products.json?v=bbb`)).toBe(false);
  });

});

describe("ごはん's picture fetches (foodImgFetch)", () => {
  const BASE = 'https://x.example/fitness/food-img/';
  class MemCache {
    m = new Map<string, string>();
    failPut = false;
    key = (r: Request | string) => (typeof r === 'string' ? r : r.url);
    async match(r: Request | string) { const b = this.m.get(this.key(r)); return b === undefined ? undefined : new Response(b); }
    async put(r: Request | string, res: Response) { if (this.failPut) throw new Error('quota'); this.m.set(this.key(r), await res.text()); }
    async delete(r: Request | string) { return this.m.delete(this.key(r)); }
    async keys() { return [...this.m.keys()].map((k) => new Request(k)); }
  }
  let cache: MemCache, bg: Promise<unknown>[], served: Record<string, string>, slow: number, offline: boolean;
  const net = async (r: Request) => {
    if (offline) throw new TypeError('offline');
    if (slow) await new Promise((ok) => setTimeout(ok, slow));
    const b = served[r.url];
    return b === undefined ? new Response('', { status: 404 }) : new Response(b);
  };
  const get = async (f: string) => {
    const res = await foodImgFetch(new Request(BASE + f), cache as unknown as Cache, net, (p) => bg.push(p), 40);
    return res.type === 'error' ? null : await res.text();
  };
  /** The background work done (a late answer's timer run out on the fake clock first). */
  const settled = async () => {
    while (bg.length) {
      await vi.runAllTimersAsync();
      await bg.shift();
    }
  };
  beforeEach(() => {
    cache = new MemCache();
    bg = [];
    slow = 0;
    offline = false;
    vi.useFakeTimers(); // the network's lateness and the timeout on a fake clock (docs/ops/testing.md "Hermetic")
    served = { [`${BASE}index.json`]: JSON.stringify({ sheets: ['t-a-0-11111111.webp'] }), [`${BASE}t-a-0-11111111.webp`]: 'sheet' };
  });

  afterEach(() => vi.useRealTimers());
  /** `p` once `ms` of fake time have passed: it must have answered by then. */
  const by = async <T,>(p: Promise<T>, ms: number): Promise<T> => {
    let done = false;
    void p.then(() => (done = true), () => (done = true));
    await vi.advanceTimersByTimeAsync(ms);
    expect(done).toBe(true);
    return p;
  };

  it('marks each sheet used for the bound (its bytes once stored), and the bound lets the oldest sheets go, never index.json', async () => {
    const marks: [string, number | undefined][] = [];
    const f = 't-a-0-11111111.webp';
    await foodImgFetch(new Request(BASE + f), cache as unknown as Cache, net, (p) => bg.push(p), 40, (u, n) => void marks.push([u, n]));
    await settled();
    await foodImgFetch(new Request(BASE + f), cache as unknown as Cache, net, (p) => bg.push(p), 40, (u, n) => void marks.push([u, n]));
    expect(marks).toEqual([[BASE + f, 5], [BASE + f, undefined]]);
    const MB = 1_000_000;
    const idx: RoomIndex = { [`${BASE}index.json`]: [1000, 1], [`${BASE}a.webp`]: [25 * MB, 2], [`${BASE}b.webp`]: [20 * MB, 3], [`${BASE}c.webp`]: [10 * MB, 4] };
    expect(FOOD_IMG_CAP_BYTES).toBe(40 * MB);
    expect(foodImgEvict(idx, 10)).toEqual([`${BASE}a.webp`]);
    // and past FOOD_IMG_CAP_N sheets, the least recently used (index.json not counted)
    expect(FOOD_IMG_CAP_N).toBe(300);
    expect(foodImgEvict(idx, 10, 40 * MB, 1)).toEqual([`${BASE}a.webp`, `${BASE}b.webp`]);
  });

  it('answers a sheet before it is stored, from the cache after; a failed store still shows it', async () => {
    cache.failPut = true;
    expect(await get('t-a-0-11111111.webp')).toBe('sheet');
    await settled();
    expect(cache.m.size).toBe(0);
    cache.failPut = false;
    await get('t-a-0-11111111.webp');
    await settled();
    offline = true;
    expect(await get('t-a-0-11111111.webp')).toBe('sheet');
  });

  it('takes index.json from the network, its cached copy when the network is slow or gone, and drops sheets it no longer names', async () => {
    cache.m.set(`${BASE}t-a-0-00000000.webp`, 'old');
    expect(await get('index.json')).toContain('11111111');
    await settled();
    expect([...cache.m.keys()]).toEqual([`${BASE}index.json`]);
    slow = 200;
    served[`${BASE}index.json`] = JSON.stringify({ sheets: ['t-a-0-22222222.webp'] });
    expect(await by(get('index.json'), 40)).toContain('11111111');
    await settled();
    offline = true;
    expect(await get('index.json')).toContain('22222222');
  });
});
