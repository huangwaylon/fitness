// The shell generations (caches.ts): what activation and an install keep, copy and drop.
import { describe, expect, it } from 'vitest';
import { topUpStatics, copyChunks, dedupeShells, SHELLS_KEPT, SHELLS_UNSURE, liveShells, contentHash, installStatics, STATIC_HASHES, isShellOf, keepShell, olderShells, staleCaches } from './caches.ts';
import { FOOD_CACHE } from './paths.ts';
import { onPutFail } from './fetches.ts';

describe('service worker cache generations', () => {
  const keep = ['island-fonts-v1', 'island-villagers-v1'];

  it('keeps the current, the newest older shell and each open page\'s (a page a few deploys behind loads its own chunks), and the runtime caches; a page whose build isn\'t known: the SHELLS_UNSURE newest older', () => {
    const keys = ['island-fonts-v1', 'island-shell-1', 'island-villagers-v1', 'island-shell-2', 'island-shell-3', 'island-shell-4', 'island-shell-5', 'island-shell-6'];
    expect([SHELLS_KEPT, SHELLS_UNSURE]).toEqual([1, 1]);
    // every page said its build: one on 5 (a deploy behind), one on 2 (four behind, a sheet left open)
    expect(staleCaches(keys, 'island-shell-6', keep, ['island-shell-5', 'island-shell-2'])).toEqual(['island-shell-1', 'island-shell-3', 'island-shell-4']);
    // none open, or all on this build
    expect(staleCaches(keys, 'island-shell-6', keep, [])).toEqual(['island-shell-1', 'island-shell-2', 'island-shell-3', 'island-shell-4']);
    expect(staleCaches(keys, 'island-shell-6', keep, ['island-shell-6'])).toEqual(['island-shell-1', 'island-shell-2', 'island-shell-3', 'island-shell-4']);
    // one didn't say (not yet): the newest older alone (three till 2026-11-21: ~1,100 entries more); a page further
    // behind loads a chunk that went from the network, else its chunk.fail reloads it into the deployed build
    expect(staleCaches(keys, 'island-shell-6', keep, null)).toEqual(['island-shell-1', 'island-shell-2', 'island-shell-3', 'island-shell-4']);
    expect(staleCaches(keys, 'island-shell-6', keep)).toEqual(['island-shell-1', 'island-shell-2', 'island-shell-3', 'island-shell-4']);
  });

  it('the open pages\' shells: each one\'s build as it said it, null when one hasn\'t', () => {
    expect(liveShells([], {})).toEqual([]);
    expect(liveShells(['a', 'b', 'c'], { a: '5', b: '2', c: '5', gone: '1' })).toEqual(['island-shell-5', 'island-shell-2']);
    expect(liveShells(['a', 'b'], { a: '5' })).toBeNull();
    expect(liveShells(['a'], { a: 5 })).toBeNull();
  });

  it('drops the food cache of an older layout (island-food-v1: schema 1, datasets as objects) and keeps FOOD_CACHE', () => {
    expect(FOOD_CACHE).toBe('island-food-v2');
    expect(staleCaches(['island-food-v1', FOOD_CACHE, 'island-shell-1'], 'island-shell-1', [...keep, FOOD_CACHE])).toEqual(['island-food-v1']);
  });

  it("drops the retired ききみみ's caches: its packs (island-listen-v1, ≤ 30 MB) and its mic's recogniser (island-stt-v1, ~67 MB)", () => {
    expect(staleCaches(['island-listen-v1', 'island-stt-v1', 'island-shell-1'], 'island-shell-1', keep)).toEqual(['island-listen-v1', 'island-stt-v1']);
  });

  it('first install: nothing to delete', () => {
    expect(staleCaches(['island-shell-1'], 'island-shell-1', keep)).toEqual([]);
  });

  it('a new install copies its unchanged chunks from the older shells, the newest first', () => {
    expect(olderShells(['island-fonts-v1', 'island-shell-1', 'island-shell-2', 'island-shell-3'], 'island-shell-3')).toEqual(['island-shell-2', 'island-shell-1']);
    expect(olderShells(['island-shell-1'], 'island-shell-1')).toEqual([]);
  });

  it('a newer shell (the next deploy installing beside this worker) is never older: the old worker drops or dedupes only shells made before its own', () => {
    expect(olderShells(['island-shell-1', 'island-shell-2', 'island-shell-3'], 'island-shell-2')).toEqual(['island-shell-1']);
    expect(olderShells(['island-shell-1', 'island-shell-2'], 'island-shell-9'), 'its own not made yet: all of them').toEqual(['island-shell-2', 'island-shell-1']);
  });

  it('drops the saved map areas\' Cache API caches from before 12-10 (lib/offline/store.ts holds the areas)', () => {
    const keys = ['island-offline-trip-nz', 'island-shell-1', 'island-shell-2', 'island-shell-3'];
    expect(staleCaches(keys, 'island-shell-3', keep, [])).toEqual(['island-offline-trip-nz', 'island-shell-1']);
  });

  it('drops caches from older schemes', () => {
    expect(staleCaches(['island-fonts-v0', 'island-shell-1', 'island-shell-2'], 'island-shell-2', keep)).toEqual(['island-fonts-v0']);
  });
});

describe("an install's hashed chunks (copyChunks: kept, copied from an older shell, else fetched)", () => {
  const B = 'https://x/app/';
  /** A cache of URLs (each body its URL) that counts its matches. */
  const cacheOf = (urls: string[]) => {
    const m = new Map(urls.map((u) => [u, u]));
    const c = { matches: 0, keys: async () => [...m.keys()].map((u) => new Request(u)), match: async (u: string) => (c.matches++, m.has(u) ? new Response(m.get(u)) : undefined), put: async (u: string, r: Response) => void m.set(new URL(u, B).href, await r.text()), has: (u: string) => m.has(u) };
    return c;
  };
  it('one held already kept, one an older shell holds copied (the newest first), the rest to fetch in order; a match only for a copy', async () => {
    const own = cacheOf([`${B}_app/a.js`]), newer = cacheOf([`${B}_app/b.js`]), older = cacheOf([`${B}_app/b.js`, `${B}_app/c.js`]);
    const fetch = await copyChunks(['_app/a.js', '_app/b.js', '_app/d.js', '_app/c.js', '_app/e.js'], own, [newer, older], B);
    expect(fetch).toEqual(['_app/d.js', '_app/e.js']);
    expect([own.has(`${B}_app/b.js`), own.has(`${B}_app/c.js`)]).toEqual([true, true]);
    expect([newer.matches, older.matches]).toEqual([1, 1]);
  });
});

describe("an install's static files (installStatics: copied when unchanged, by content hash)", () => {
  const KEY = `https://x.test/${STATIC_HASHES}`;
  /** A shell: its files by path (the index's key too). */
  const shell = (files: Record<string, string> = {}) => {
    const m = new Map<string, Response>(Object.entries(files).map(([k, v]) => [k, new Response(v)]));
    return {
      m,
      match: async (k: RequestInfo | URL) => m.get(String(k))?.clone(),
      put: async (k: RequestInfo | URL, r: Response) => void m.set(String(k), r)
    };
  };
  const text = async (c: ReturnType<typeof shell>, k: string) => (await c.match(k))!.text();
  const hashOf = (s: string) => contentHash(new TextEncoder().encode(s));

  it('hashes as the build does: SHA-256, its first 8 bytes in hex', async () => {
    expect(await hashOf('abc')).toBe('ba7816bf8f01cfea');
  });

  it("copies a file an older shell recorded at the build's hash; fetches the changed, the new and the unrecorded", async () => {
    const [a, b, c, d] = await Promise.all(['A', 'B', 'C2', 'D'].map(hashOf));
    // the previous shell: a and b recorded; c at its old bytes; e held but never recorded (a failed fetch's gap)
    const prev = shell({ 'art/a.webp': 'A', 'art/b.webp': 'B', 'art/c.webp': 'C1', 'art/e.webp': 'E' });
    await prev.put(KEY, new Response(JSON.stringify({ 'art/a.webp': a, 'art/b.webp': b, 'art/c.webp': await hashOf('C1') })));
    const asked: string[] = [];
    const net = async (p: string) => (asked.push(p), new Response({ 'art/c.webp': 'C2', 'art/d.webp': 'D', 'art/e.webp': 'E' }[p] ?? '', { status: p in { 'art/c.webp': 1, 'art/d.webp': 1, 'art/e.webp': 1 } ? 200 : 404 }));
    const cache = shell();
    const files = [{ path: 'art/a.webp', hash: a }, { path: 'art/b.webp', hash: b }, { path: 'art/c.webp', hash: c }, { path: 'art/d.webp', hash: d }, { path: 'art/e.webp', hash: await hashOf('E') }];
    expect(await installStatics(files, cache, [prev], net, KEY)).toEqual({ copied: 2, fetched: 3 });
    expect(asked.sort()).toEqual(['art/c.webp', 'art/d.webp', 'art/e.webp']);
    expect(await Promise.all(['art/a.webp', 'art/b.webp', 'art/c.webp', 'art/d.webp'].map((p) => text(cache, p)))).toEqual(['A', 'B', 'C2', 'D']);
    // the next install copies all five
    const again: string[] = [];
    expect(await installStatics(files, shell(), [cache], async (p) => (again.push(p), new Response('')), KEY)).toEqual({ copied: 5, fetched: 0 });
    expect(again).toEqual([]);
  });

  it('records the hash of the bytes stored: a file the server answered with another build fetches again', async () => {
    const want = await hashOf('NEW');
    const first = shell();
    await installStatics([{ path: 'm.json', hash: want }], first, [], async () => new Response('OLD'), KEY);
    expect(JSON.parse(await text(first, KEY))).toEqual({ 'm.json': await hashOf('OLD') });
    const asked: string[] = [];
    await installStatics([{ path: 'm.json', hash: want }], shell(), [first], async (p) => (asked.push(p), new Response('NEW')), KEY);
    expect(asked).toEqual(['m.json']);
  });

  it('a fetch that fails costs that file (not recorded, not the install); a shell from before the hashes fetches all once', async () => {
    const h = await hashOf('X');
    const old = shell({ 'x.webp': 'X', 'y.webp': 'Y' }); // no index: an install from before
    const cache = shell();
    const net = async (p: string) => (p === 'y.webp' ? Promise.reject(new TypeError('offline')) : new Response('X'));
    expect(await installStatics([{ path: 'x.webp', hash: h }, { path: 'y.webp', hash: await hashOf('Y') }], cache, [old], net, KEY)).toEqual({ copied: 0, fetched: 1 });
    expect(JSON.parse(await text(cache, KEY))).toEqual({ 'x.webp': h });
    // a broken index: the same
    const broken = shell({ 'x.webp': 'X' });
    await broken.put(KEY, new Response('{'));
    expect(await installStatics([{ path: 'x.webp', hash: h }], shell(), [broken], async () => new Response('X'), KEY)).toEqual({ copied: 0, fetched: 1 });
  });

  it('the newest shell that recorded the file at this hash and still holds it', async () => {
    const h = await hashOf('Z');
    const newer = shell(), older = shell({ 'z.webp': 'Z' });
    await newer.put(KEY, new Response(JSON.stringify({ 'z.webp': h }))); // recorded, the file gone
    await older.put(KEY, new Response(JSON.stringify({ 'z.webp': h })));
    const cache = shell();
    expect(await installStatics([{ path: 'z.webp', hash: h }], cache, [newer, older], async () => new Response('net'), KEY)).toEqual({ copied: 1, fetched: 0 });
    expect(await text(cache, 'z.webp')).toBe('Z');
  });
});

describe('the offline shell from a navigation (keepShell)', () => {
  const fakeCache = (has: boolean) => {
    const puts: string[] = [];
    return { puts, cache: { match: async () => (has ? new Response('old') : undefined), put: async (k: RequestInfo | URL) => void puts.push(String(k)) } };
  };

  const html = (v: string) => `<html><script>__sveltekit_x = {\n base: "",\n version: "${v}"\n };</script></html>`;
  it('kept when this version has no shell yet (offline at install)', async () => {
    const c = fakeCache(false);
    await keepShell(c.cache as unknown as Cache, '/fitness/', new Response(html('2026-11-05.abc1234')), '2026-11-05.abc1234');
    expect(c.puts).toEqual(['/fitness/']);
  });

  it('never another build’s HTML (a deploy since: its chunks are in no cache of this version)', async () => {
    const c = fakeCache(false);
    await keepShell(c.cache as unknown as Cache, '/fitness/', new Response(html('2026-11-06.def5678')), '2026-11-05.abc1234');
    expect(c.puts).toEqual([]);
    expect(isShellOf(html('2026-11-05.abc1234'), '2026-11-05.abc1234')).toBe(true);
    expect(isShellOf(html('2026-11-05.abc12345'), '2026-11-05.abc1234')).toBe(false);
  });

  it('never over the version’s own shell (a newer build’s HTML would point at chunks no cache holds)', async () => {
    const c = fakeCache(true);
    await keepShell(c.cache as unknown as Cache, '/fitness/', new Response(html('2026-11-05.abc1234')), '2026-11-05.abc1234');
    expect(c.puts).toEqual([]);
  });

  it('never an error page', async () => {
    const c = fakeCache(false);
    await keepShell(c.cache as unknown as Cache, '/fitness/', new Response('nope', { status: 404 }), '2026-11-05.abc1234');
    expect(c.puts).toEqual([]);
  });
});

describe("an older shell's duplicates dropped (dedupeShells)", () => {
  it("dedupeShells: an older shell's hashed files the current one holds go, nothing else", async () => {
    const B = 'https://x/', imm = (f: string) => `${B}_app/immutable/chunks/${f}`;
    const store = new Map<string, Set<string>>([
      ['island-fonts-v1', new Set([imm('a.js')])],
      ['island-shell-1', new Set([B, `${B}__live`, `${B}art/x.webp`, imm('a.js'), imm('b.js'), imm('old.js')])],
      ['island-shell-2', new Set([B, `${B}__live`, `${B}art/x.webp`, imm('a.js'), imm('c.js')])],
      ['island-shell-3', new Set([B, `${B}__live`, `${B}art/x.webp`, imm('a.js'), imm('b.js'), imm('c.js')])]
    ]);
    const cs = {
      keys: async () => [...store.keys()],
      open: async (k: string) => ({ keys: async () => [...store.get(k)!].map((url) => ({ url })), delete: async (r: { url: string }) => store.get(k)!.delete(r.url) })
    } as unknown as CacheStorage;
    expect(await dedupeShells(cs, 'island-shell-3', { chunk: 2, gapMs: 0 })).toBe(4);
    expect([...store.get('island-shell-1')!], 'its page, keys, statics and the chunk the current lacks kept').toEqual([B, `${B}__live`, `${B}art/x.webp`, imm('old.js')]);
    expect([...store.get('island-shell-2')!]).toEqual([B, `${B}__live`, `${B}art/x.webp`]);
    expect(store.get('island-shell-3')!.size, 'the current untouched').toBe(6);
    expect(store.get('island-fonts-v1')!.size, 'no other cache').toBe(1);
    expect(await dedupeShells(cs, 'island-shell-3'), 'again: nothing').toBe(0);
    expect(await dedupeShells(cs, 'island-shell-9'), 'no such current shell').toBe(0);
  });

  it("the old worker's dedupe (a page's `live` at its launch's end) leaves the next deploy's shell, installing meanwhile, whole", async () => {
    const B = 'https://x/', imm = (f: string) => `${B}_app/immutable/chunks/${f}`;
    const store = new Map<string, Set<string>>([
      ['island-shell-1', new Set([B, imm('a.js'), imm('b.js')])],
      ['island-shell-2', new Set([B, imm('a.js'), imm('c.js')])]
    ]);
    const cs = {
      keys: async () => [...store.keys()],
      open: async (k: string) => ({ keys: async () => [...store.get(k)!].map((url) => ({ url })), delete: async (r: { url: string }) => store.get(k)!.delete(r.url) })
    } as unknown as CacheStorage;
    expect(await dedupeShells(cs, 'island-shell-1', { gapMs: 0 })).toBe(0);
    expect([...store.get('island-shell-2')!], 'its copied chunk kept').toEqual([B, imm('a.js'), imm('c.js')]);
  });
});

describe('a static file the install missed (topUpStatics)', () => {
  it('fetched and recorded later, the record whole (its older shell may go); still short: tried again only a day on, a failed keep counted', async () => {
    const m = new Map<string, Response>();
    let full = false, failed = 0;
    onPutFail(() => failed++);
    const cache = { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => { if (full && k !== KEY) throw new DOMException('full', 'QuotaExceededError'); m.set(k, r); } };
    const KEY = 'https://x/__statics';
    m.set(KEY, new Response(JSON.stringify({ 'a.webp': 'ha' })));
    const h = async (p: string) => contentHash(new TextEncoder().encode(`body ${p}`).buffer as ArrayBuffer);
    const files = [{ path: 'a.webp', hash: 'ha' }, { path: 'b.webp', hash: await h('b.webp') }, { path: 'c.webp', hash: await h('c.webp') }];
    let up = { 'b.webp': true, 'c.webp': false } as Record<string, boolean>;
    const asked: string[] = [];
    const net = async (p: string) => (asked.push(p), up[p] ? new Response(`body ${p}`) : new Response('', { status: 503 }));
    const T = 1_800_000_000_000, DAY = 24 * 3600_000;
    expect(await topUpStatics(files, cache, net, KEY, T)).toBe(false);
    expect(Object.keys(await m.get(KEY)!.clone().json()).filter((k) => !k.startsWith('__'))).toEqual(['a.webp', 'b.webp']);
    up = { 'c.webp': true };
    asked.length = 0;
    expect(await topUpStatics(files, cache, net, KEY, T + DAY - 1), 'within the day: nothing asked').toBe(false);
    expect(asked).toEqual([]);
    expect(await topUpStatics(files, cache, net, KEY, T + DAY)).toBe(true);
    expect(await m.get('c.webp')!.clone().text()).toBe('body c.webp');
    expect(await topUpStatics(files, cache, async () => { throw new Error('not asked'); }, KEY, T + DAY), 'whole: nothing fetched').toBe(true);
    // another build's file under the name (the next deploy's): not this shell's, not recorded
    m.set(KEY, new Response(JSON.stringify({ 'a.webp': 'ha', 'b.webp': 'x' })));
    expect(await topUpStatics([...files, { path: 'd.webp', hash: 'not-this' }], cache, async (p) => new Response(`body ${p}`), KEY, T + 3 * DAY)).toBe(false);
    expect('d.webp' in (await m.get(KEY)!.clone().json())).toBe(false);
    // storage full: fetched, not kept, counted; a day's wait before the next try
    m.set(KEY, new Response(JSON.stringify({ 'a.webp': 'ha' })));
    full = true;
    up = { 'b.webp': true, 'c.webp': true };
    expect(await topUpStatics(files, cache, net, KEY, T)).toBe(false);
    expect(failed).toBe(2);
    m.delete(KEY);
    expect(await topUpStatics(files, cache, net, KEY, T), 'no record (no shell at the install): not whole').toBe(false);
    onPutFail(() => {});
  });
});
