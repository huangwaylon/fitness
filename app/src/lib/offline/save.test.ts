// Saving a map area (save.ts) into the saved areas' IndexedDB store (store.ts, on fake-indexeddb): the host's pace, the
// keys, a resume, the retries, an update's builds, a trail's files, a tile the plan dropped, a stop; and an area from
// before 12-10 (its own Cache API cache) moved over.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { SAVE_HEADER } from '../../service-worker/paths.ts';
import type { Plan } from './plan.ts';
import { saveArea, TILEJSON_URL, type SaveDeps } from './save.ts';
import { areaRec, configureOffline, deleteArea, savedFile } from './store.ts';

let idb: IDBFactory;
beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  idb = new IDBFactory();
  configureOffline(idb);
});
/** An area's rows in the store, by key: the build each is. */
async function filesOf(id: string): Promise<Map<string, string | null>> {
  const d = await new Promise<IDBDatabase>((ok) => {
    const r = idb.open('island-offline');
    r.onsuccess = () => ok(r.result);
  });
  const rows = await new Promise<{ a: string; u: string; v: string | null }[]>((ok) => {
    const g = d.transaction('files', 'readonly').objectStore('files').getAll();
    g.onsuccess = () => ok(g.result);
  });
  d.close();
  return new Map(rows.filter((r) => r.a === id).map((r) => [r.u, r.v]));
}

const TPL = (build: string) => `https://tiles.openfreemap.org/planet/${build}/{z}/{x}/{y}.pbf`;
const plan = (source: Plan['source'], n: number): Plan => ({ id: `t-${source}`, source, tiles: Array.from({ length: n }, (_, i) => `14/${i}/7`), files: [], byZoom: { 14: n }, bytes: n * 100 });

/** A host: the TileJSON at `build`, each tile 100 bytes, `fail(url, nth)` refusing some. */
function host(o: { build?: string; fail?: (url: string, nth: number) => boolean; status?: (url: string) => number } = {}) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const nth = new Map<string, number>();
  let live = 0, peak = 0;
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url === TILEJSON_URL) return Response.json({ tiles: [TPL(o.build ?? '20261101_080013_pt')] });
    const k = (nth.get(url) ?? 0) + 1;
    nth.set(url, k);
    live++;
    peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 1));
    live--;
    if (o.fail?.(url, k)) throw new TypeError('network');
    const status = o.status?.(url) ?? 200;
    return new Response(status === 200 ? new Uint8Array(100) : null, { status });
  }) as typeof fetch;
  return { f, asked, peak: () => peak, tiles: () => asked.filter((a) => a.url !== TILEJSON_URL) };
}
const deps = (h: ReturnType<typeof host>, controlled = true): SaveDeps => ({ fetch: h.f, controlled, sleep: async () => {}, now: () => 1_000, name: { ja: 'x', en: 'x' } });

/** A fresh store, as another phone's. */
const fresh = () => configureOffline((idb = new IDBFactory()));
const pbfs = async (id: string) => [...(await filesOf(id)).entries()].filter(([k]) => k.endsWith('.pbf'));

describe('saving an area', () => {
  it("OpenFreeMap's: 4 at a time, under the versionless keys, the TileJSON kept, the record whole, the worker's answer", async () => {
    const h = host();
    const seen: number[] = [];
    const m = await saveArea(plan('ofm', 30), deps(h), (p) => seen.push(p.done));
    expect(m).toMatchObject({ id: 't-ofm', source: 'ofm', tileVersion: '20261101_080013_pt', tiles: 30, stored: 30, bytes: 3000, done: true, at: 1000 });
    expect(h.peak()).toBe(4);
    const keys = [...(await filesOf('t-ofm')).keys()];
    expect(keys).toContain('https://tiles.openfreemap.org/planet/_/14/0/7.pbf');
    expect(keys).toContain(TILEJSON_URL);
    expect(h.tiles()[0].url).toBe('https://tiles.openfreemap.org/planet/20261101_080013_pt/14/0/7.pbf');
    expect(h.tiles()[0].headers[SAVE_HEADER]).toBe('1');
    expect(seen.at(-1)).toBe(30);
    expect(await areaRec('t-ofm')).toEqual(m);
    expect((await savedFile('https://tiles.openfreemap.org/planet/_/14/0/7.pbf'))?.headers.get('x-island-bytes')).toBe('100');
  });

  it('USGS and GSI: 2 at a time with a pause after each; no worker, no save header', async () => {
    const h = host();
    const pauses: number[] = [];
    const m = await saveArea(plan('usgs', 6), { ...deps(h, false), sleep: async (ms) => void pauses.push(ms) });
    expect(m.done).toBe(true);
    expect(h.peak()).toBe(2);
    expect(pauses).toEqual([150, 150, 150, 150, 150, 150]);
    expect(h.tiles()[0].url).toBe('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/14/7/0');
    expect(h.tiles()[0].headers).toEqual({});
  });

  it('resumes from its record: the tiles stored are skipped and counted', async () => {
    const ctl = new AbortController();
    let n = 0;
    await expect(saveArea(plan('gsi', 10), deps(host()), () => ++n === 5 && ctl.abort(), ctl.signal)).rejects.toThrow();
    const part = await areaRec('t-gsi');
    expect(part?.done).toBe(false);
    expect(part!.stored).toBeGreaterThan(0);
    const h2 = host();
    const m = await saveArea(plan('gsi', 10), deps(h2));
    expect(m).toMatchObject({ stored: 10, bytes: 1000, done: true });
    expect(h2.tiles().length).toBe(10 - part!.stored);
  });

  it('a tile that fails is asked again (3 more passes), then 一部のみ; a 404 is none there, done', async () => {
    const h = host({ fail: (u, k) => u.endsWith('/14/3/7.pbf') && k < 3, status: (u) => (u.endsWith('/14/4/7.pbf') ? 404 : 200) });
    expect(await saveArea(plan('ofm', 6), deps(h))).toMatchObject({ stored: 5, empty: ['14/4/7'], done: true });
    fresh();
    const bad = host({ fail: (u) => u.endsWith('/14/2/7.pbf') });
    expect(await saveArea(plan('ofm', 6), deps(bad))).toMatchObject({ stored: 5, done: false });
    expect(bad.tiles().filter((a) => a.url.endsWith('/14/2/7.pbf')).length).toBe(4);
  });

  it("another week's build fetches the area again whole (never two builds counted)", async () => {
    await saveArea(plan('ofm', 4), deps(host({ build: 'old_pt' })));
    const h = host({ build: 'new_pt' });
    expect(await saveArea(plan('ofm', 4), deps(h))).toMatchObject({ tileVersion: 'new_pt', stored: 4, bytes: 400, done: true });
    expect(h.tiles().length).toBe(4);
    expect((await pbfs('t-ofm')).map(([, v]) => v)).toEqual(['new_pt', 'new_pt', 'new_pt', 'new_pt']);
  });

  it("a trail's net file: stored under the page's URL for it, not counted a tile, kept across a resume; asked again when it fails, a 404 none there", async () => {
    const NET = 'https://app.test/hiking/net/x.json';
    const p = { ...plan('gsi', 4), files: ['hiking/net/x.json'] };
    const fileUrl = (path: string) => `https://app.test/${path}`;
    const h = host({ fail: (url, nth) => url === NET && nth === 1 });
    expect(await saveArea(p, { ...deps(h), fileUrl })).toMatchObject({ tiles: 4, stored: 4, done: true });
    expect(h.asked.filter((a) => a.url === NET)).toHaveLength(2);
    expect(h.asked.find((a) => a.url === NET)!.headers).toEqual({});
    expect((await filesOf('t-gsi')).has(NET)).toBe(true);
    const again = host();
    expect(await saveArea(p, { ...deps(again), fileUrl })).toMatchObject({ stored: 4, done: true });
    expect(again.asked).toEqual([]);
    fresh();
    expect(await saveArea(p, { ...deps(host({ status: (u) => (u === NET ? 404 : 200) })), fileUrl })).toMatchObject({ done: true });
    fresh();
    expect(await saveArea(p, { ...deps(host({ fail: (u) => u === NET })), fileUrl })).toMatchObject({ stored: 4, done: false });
  });

  it('OpenFreeMap without its TileJSON (down, or no build in it): the save fails before anything is stored', async () => {
    const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    await expect(saveArea(plan('ofm', 3), { ...deps(host()), fetch: down })).rejects.toThrow('tilejson 503');
    const odd = (async () => Response.json({ tiles: ['https://tiles.example/{z}/{x}/{y}.pbf'] })) as unknown as typeof fetch;
    await expect(saveArea(plan('ofm', 3), { ...deps(host()), fetch: odd })).rejects.toThrow('no build');
    expect([await areaRec('t-ofm'), (await filesOf('t-ofm')).size]).toEqual([null, 0]);
  });

  it('an area saved from another map source starts again empty: its tiles gone, its tiles none there not carried over', async () => {
    // (GSI and USGS both unversioned: only the source tells them apart)
    expect(await saveArea(plan('gsi', 3), deps(host({ status: (u) => (u.endsWith('/14/1/7.png') ? 404 : 200) })))).toMatchObject({ stored: 2, empty: ['14/1/7'] });
    const h = host();
    const m = await saveArea({ ...plan('usgs', 3), id: 't-gsi' }, deps(h));
    expect(m).toMatchObject({ source: 'usgs', tiles: 3, stored: 3, empty: [], bytes: 300, done: true });
    expect(h.tiles()).toHaveLength(3);
    expect([...(await filesOf('t-gsi')).keys()].every((k) => k.startsWith('https://basemap.nationalmap.gov/'))).toBe(true);
  });

  it('a tile or a file the host answers with an error (a 5xx) is asked again, not stored as it', async () => {
    const NET = 'https://app.test/hiking/net/y.json';
    const n = new Map<string, number>();
    const h = host({ status: (u) => { n.set(u, (n.get(u) ?? 0) + 1); return (u.endsWith('/14/1/7.png') || u === NET) && n.get(u)! < 3 ? 502 : 200; } });
    const m = await saveArea({ ...plan('gsi', 3), files: ['hiking/net/y.json'] }, { ...deps(h), fileUrl: (p) => `https://app.test/${p}` });
    expect(m).toMatchObject({ stored: 3, bytes: 300, done: true });
    expect([n.get(NET), h.tiles().filter((a) => a.url.endsWith('/14/1/7.png')).length]).toEqual([3, 3]);
    expect(m.have[NET]).toEqual({ v: null, n: 100 });
  });

  it('deleted: its record and files gone', async () => {
    await saveArea(plan('usgs', 2), deps(host()));
    await deleteArea('t-usgs');
    expect((await filesOf('t-usgs')).size).toBe(0);
    expect(await areaRec('t-usgs')).toBeNull();
  });

  it('更新 cut short keeps the old tiles serving (never a hole); its resume asks only the old build’s again, then done', async () => {
    await saveArea(plan('ofm', 8), deps(host({ build: 'old_pt' })));
    const ctl = new AbortController();
    let n = 0;
    await expect(saveArea(plan('ofm', 8), deps(host({ build: 'new_pt' })), () => ++n === 4 && ctl.abort(), ctl.signal)).rejects.toThrow();
    const builds = (await pbfs('t-ofm')).map(([, v]) => v);
    expect(builds).toHaveLength(8);
    expect(builds.filter((b) => b === 'new_pt').length).toBeGreaterThan(0);
    expect(builds.filter((b) => b === 'new_pt').length).toBeLessThan(8);
    const part = (await areaRec('t-ofm'))!;
    expect(part).toMatchObject({ tileVersion: 'new_pt', done: false });
    const h = host({ build: 'new_pt' });
    expect(await saveArea(plan('ofm', 8), deps(h))).toMatchObject({ tileVersion: 'new_pt', stored: 8, bytes: 800, done: true });
    expect(h.tiles().length).toBe(8 - part.stored);
  });

  it('a body cut off mid-tile is asked again like a failed fetch (the save goes on); a tile left out of the plan is dropped', async () => {
    const broken = new Set<string>();
    const h = host();
    const f = h.f;
    h.f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await f(input, init);
      const url = String(input);
      if (url.endsWith('/14/1/7.pbf') && !broken.has(url)) {
        broken.add(url);
        return { ok: true, status: 200, type: 'basic', headers: new Headers(), blob: () => Promise.reject(new TypeError('Load failed')) } as unknown as Response;
      }
      return res;
    }) as typeof fetch;
    expect(await saveArea(plan('ofm', 6), deps(h))).toMatchObject({ stored: 6, done: true });
    // the plan shrunk to 3 (a trip's places changed): 3 stored, the others gone, never over 100 %
    const seen: number[] = [];
    expect(await saveArea(plan('ofm', 3), deps(host()), (p) => seen.push(p.done / p.total))).toMatchObject({ tiles: 3, stored: 3, bytes: 300, done: true });
    expect(Math.max(...seen)).toBe(1);
    expect(await pbfs('t-ofm')).toHaveLength(3);
  });

  it('止める during a retry’s wait stops at once (the wait cut short)', async () => {
    const ctl = new AbortController();
    const h = host({ fail: (u) => u.endsWith('/14/0/7.png') });
    const waits: number[] = [];
    const sleep = (ms: number) => (waits.push(ms), ms >= 1000 ? (ctl.abort(), new Promise<void>(() => {})) : Promise.resolve());
    await expect(saveArea(plan('gsi', 2), { ...deps(h), sleep }, () => {}, ctl.signal)).rejects.toThrow();
    expect(waits.filter((w) => w >= 1000)).toEqual([1000]);
  });

  it('a write refused midway (the store full): every loop stops, none goes on fetching into the next save (R9c TR-L3)', async () => {
    const h = host();
    const f = h.f;
    let n = 0;
    // (the 6th tile's answer: the database gone, so its write and every one after is refused)
    h.f = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input) !== TILEJSON_URL && ++n === 6 && configureOffline(null), f(input, init))) as typeof fetch;
    await expect(saveArea(plan('ofm', 40), deps(h))).rejects.toThrow();
    const asked = h.tiles().length;
    await new Promise((r) => setTimeout(r, 30));
    expect(h.tiles().length).toBe(asked);
    expect(asked).toBeLessThan(12);
  });
});
