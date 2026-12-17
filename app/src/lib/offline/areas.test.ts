// The saved areas (areas.svelte.ts): one save at a time, a second tap while the first still checks storage is busy;
// the log's line for a save (counts only).
import { afterEach, describe, expect, it, vi } from 'vitest';
const saved: string[] = [];
const fake = vi.hoisted(() => ({
  /** allAreas fails (the database's read refused). */
  readFails: false,
  /** saveArea's own run (none: done at once). */
  run: null as null | ((signal: AbortSignal) => Promise<unknown>),
  /** The manifests on "disk", by area. */
  disk: new Set<string>(),
  deleted: [] as string[]
}));
const rec = (id: string) => ({ id, source: 'ofm', bytes: 5, done: false, at: 0, tileVersion: null, name: { ja: id, en: id }, tiles: 1, stored: 0, empty: [], have: {} });
vi.mock('./save.ts', () => ({
  saveArea: async (plan: { id: string }, _d: unknown, _p: unknown, signal: AbortSignal) => {
    saved.push(plan.id);
    if (fake.run) return fake.run(signal);
    return { bytes: 1, done: true, at: 0, tileVersion: null };
  }
}));
vi.mock('./store.ts', () => ({
  allAreas: async () => {
    if (fake.readFails) throw new DOMException('lost', 'UnknownError');
    return [...fake.disk].map(rec);
  },
  areaRec: async (id: string) => (fake.disk.has(id) ? rec(id) : null),
  deleteArea: async (id: string) => (fake.deleted.push(id), fake.disk.delete(id))
}));
import { areas, saveReport, saveWhy } from './areas.svelte.ts';
import { configureStorage, DEVICE } from '#lib/sync/storage.ts';
import { cleanData } from '#lib/contract/log.ts';
import { OFM_MAX_BYTES } from './plan.ts';

afterEach(() => vi.unstubAllGlobals());

describe('areas.save', () => {
  it('two quick taps: one save, the second busy', async () => {
    let free!: () => void;
    const slow = new Promise<void>((r) => (free = r));
    vi.stubGlobal('navigator', { onLine: true, storage: { estimate: () => slow.then(() => ({ quota: 1e12, usage: 0 })), persist: async () => true } });
    const plan = { id: 'a1', source: 'ofm', tiles: [], bytes: 1000 } as never;
    const first = areas.save(plan, { ja: 'x', en: 'x' } as never);
    const second = await areas.save(plan, { ja: 'x', en: 'x' } as never);
    free();
    expect([second, await first, saved]).toEqual(['busy', null, ['a1']]);
  });
});

describe('areas.remove mid-save', () => {
  it('the save stopped and waited for: its last manifest write doesn’t list the area again, its cache deleted after', async () => {
    vi.stubGlobal('navigator', { onLine: true, storage: { estimate: async () => ({ quota: 1e12, usage: 0 }), persist: async () => true } });
    let started!: () => void;
    const go = new Promise<void>((r) => (started = r));
    // a save that writes its manifest as it stops (save.ts's finally), a moment after the abort
    fake.run = (signal) => new Promise((_, no) => {
      fake.disk.add('t1');
      started();
      signal.addEventListener('abort', () => void Promise.resolve().then(() => (fake.disk.add('t1'), no(new Error('aborted')))));
    });
    const plan = { id: 't1', source: 'ofm', tiles: ['1/0/0'], bytes: 1000 } as never;
    const saving = areas.save(plan, { ja: 'x', en: 'x' } as never);
    await go;
    expect(areas.state('t1').k).toBe('saving');
    await areas.remove('t1');
    await saving;
    expect(areas.state('t1')).toEqual({ k: 'none' });
    expect(fake.disk.has('t1')).toBe(false);
    expect(fake.deleted).toEqual(['t1']);
    fake.run = null;
  });
});

describe('the log\'s offline.save', () => {
  it('counts only: the source, whole or not, the tiles stored, empty and missing, kB; never the area or its id', () => {
    const plan = { id: 'trail-secret-peak', source: 'gsi', tiles: ['1/0/0', '1/0/1', '1/1/0', '1/1/1'] } as never;
    const r = saveReport(plan, { stored: 2, empty: ['1/1/1'], bytes: 4096, done: false }, 'net', 1234);
    expect(r).toEqual({ src: 'gsi', ok: false, tiles: 4, stored: 2, empty: 1, failed: 1, kB: 4, ms: 1234, why: 'net' });
    expect(cleanData('offline.save', { ...r, id: 'trail-secret-peak', name: 'x' })).toEqual(r);
    expect(saveReport(plan, null, 'tilejson', 5)).toMatchObject({ ok: false, stored: 0, failed: 4, why: 'tilejson' });
  });
  it('why a save threw: the player\'s stop, the TileJSON, storage full, the network, else other', () => {
    expect(saveWhy(new Error('x'), true)).toBe('abort');
    expect(saveWhy(new Error('tilejson 503'), false)).toBe('tilejson');
    expect(saveWhy(new DOMException('full', 'QuotaExceededError'), false)).toBe('quota');
    expect(saveWhy(new TypeError('Load failed'), false)).toBe('net');
    expect(saveWhy('?', false)).toBe('other');
  });
});

describe('areas.refresh', () => {
  it('the store is the truth (R9c M16): a mirror read empty lists the store\'s areas again, deletes nothing; one the store lost is gone', async () => {
    fake.deleted.length = 0;
    fake.disk.clear();
    fake.disk.add('kept').add('lost-from-mirror');
    const entry = { name: { ja: 'x', en: 'x' }, source: 'ofm', bytes: 1, at: 0, done: true, tileVersion: null } as never;
    areas.list = { kept: entry, evicted: entry };
    await areas.refresh();
    expect([areas.state('kept').k, areas.state('lost-from-mirror').k, areas.state('evicted').k]).toEqual(['partial', 'partial', 'gone']);
    expect(areas.list['lost-from-mirror'].name).toEqual({ ja: 'lost-from-mirror', en: 'lost-from-mirror' });
    expect(fake.deleted).toEqual([]);
  });

  it('the store\'s read failing (B-03): no area marked gone, asked again by the next refresh', async () => {
    fake.disk.clear();
    fake.disk.add('kept');
    const entry = { name: { ja: 'x', en: 'x' }, source: 'ofm', bytes: 1, at: 0, done: true, tileVersion: null } as never;
    (areas as unknown as { checked: boolean }).checked = false;
    areas.list = { kept: entry };
    areas.gone = {};
    fake.readFails = true;
    await areas.refresh();
    expect(areas.state('kept').k).toBe('saved');
    fake.readFails = false;
    fake.disk.clear();
    await areas.refresh();
    expect(areas.state('kept').k).toBe('gone');
  });

  it('a 削除 cut off as the page went (its mark kept): finished at the next look, never listed again', async () => {
    const m = new Map<string, string>();
    configureStorage({ local: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } });
    fake.deleted.length = 0;
    fake.disk.clear();
    fake.disk.add('half-deleted').add('kept2');
    m.set(DEVICE.offlineDeleting, JSON.stringify(['half-deleted']));
    (areas as unknown as { checked: boolean }).checked = false;
    areas.list = {};
    await areas.refresh();
    expect(fake.deleted).toEqual(['half-deleted']);
    expect([areas.state('half-deleted').k, areas.state('kept2').k]).toEqual(['none', 'partial']);
    expect(m.get(DEVICE.offlineDeleting)).toBe('[]');
  });
  it('may a save start: offline, over OpenFreeMap\'s asks, the 150 MB of every area (its own old copy not counted), the phone\'s free space', async () => {
    const entry = (bytes: number) => ({ name: { ja: 'x', en: 'x' }, source: 'gsi', bytes, at: 0, done: true, tileVersion: null }) as never;
    const plan = (id: string, bytes: number, source = 'gsi') => ({ id, source, tiles: ['14/0/0'], files: [], byZoom: { 14: 1 }, bytes }) as never;
    areas.list = { a: entry(90_000_000), b: entry(40_000_000) };
    areas.gone = {};
    areas.held = {};
    const space = (quota: number, usage: number) => vi.stubGlobal('navigator', { onLine: true, storage: { estimate: async () => ({ quota, usage }) } });
    space(1e12, 0);
    expect(await areas.refusal(plan('c', 20_000_000))).toBeNull();
    expect(await areas.refusal(plan('c', 20_000_001))).toBe('cap');
    // (b saved again: its 40 MB replaced, not added)
    expect(await areas.refusal(plan('b', 60_000_000))).toBeNull();
    // (a gone or held area counts nothing)
    areas.gone = { a: true };
    expect(await areas.refusal(plan('c', 100_000_000))).toBeNull();
    areas.gone = {};
    areas.held = { a: true };
    expect(await areas.refusal(plan('c', 100_000_000))).toBeNull();
    areas.held = {};
    expect(await areas.refusal(plan('c', OFM_MAX_BYTES + 1, 'ofm'))).toBe('limit');
    // free space: the plan and a fifth more
    space(1_000_000_000, 1_000_000_000 - 12_000_000);
    expect(await areas.refusal(plan('c', 10_000_000))).toBeNull();
    expect(await areas.refusal(plan('c', 10_000_001))).toBe('space');
    vi.stubGlobal('navigator', { onLine: false });
    expect(await areas.refusal(plan('c', 1))).toBe('offline');
    // (no estimate on this browser: not refused for it)
    vi.stubGlobal('navigator', { onLine: true, storage: { estimate: async () => { throw new Error('nope'); } } });
    expect(await areas.refusal(plan('c', 1))).toBeNull();
  });

  it('削除 held for its 取り消す: gone to the eye at once, nothing deleted; undone, back; let be, deleted when the time is up', async () => {
    vi.useFakeTimers();
    try {
      const m = new Map<string, string>();
      configureStorage({ local: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } });
      fake.deleted.length = 0;
      fake.disk.clear();
      fake.disk.add('yari');
      const entry = { name: { ja: 'x', en: 'x' }, source: 'gsi', bytes: 7, at: 0, done: true, tileVersion: null } as never;
      areas.list = { yari: entry };
      areas.gone = {};
      areas.held = {};
      const h = areas.removeHeld('yari', 4000);
      expect([areas.state('yari').k, areas.total(), fake.deleted]).toEqual(['none', 0, []]);
      expect(h.undo()).toBe(true);
      expect([areas.state('yari').k, areas.total()]).toEqual(['saved', 7]);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fake.deleted).toEqual([]);

      const h2 = areas.removeHeld('yari', 4000);
      await vi.advanceTimersByTimeAsync(3999);
      expect(fake.deleted).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect([fake.deleted, areas.list.yari, areas.held, h2.undo()]).toEqual([['yari'], undefined, {}, false]);
      // (its mark cleared once the delete is through: a reload doesn't delete it again)
      expect(m.get(DEVICE.offlineDeleting)).toBe('[]');
    } finally {
      vi.useRealTimers();
    }
  });
});
