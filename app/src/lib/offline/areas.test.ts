// The saved areas (areas.svelte.ts): one save at a time, a second tap while the first still checks storage is busy;
// the log's line for a save (counts only).
import { afterEach, describe, expect, it, vi } from 'vitest';
const saved: string[] = [];
const fake = vi.hoisted(() => ({
  /** saveArea's own run (none: done at once). */
  run: null as null | ((signal: AbortSignal) => Promise<unknown>),
  /** The manifests on "disk", by area. */
  disk: new Set<string>(),
  deleted: [] as string[]
}));
vi.mock('./save.ts', () => ({
  saveArea: async (plan: { id: string }, _d: unknown, _p: unknown, signal: AbortSignal) => {
    saved.push(plan.id);
    if (fake.run) return fake.run(signal);
    return { bytes: 1, done: true, at: 0, tileVersion: null };
  },
  readManifest: async (_s: unknown, id: string) => (fake.disk.has(id) ? { bytes: 5, done: false, at: 0, tileVersion: null } : null),
  deleteArea: async (_s: unknown, id: string) => (fake.deleted.push(id), fake.disk.delete(id)),
  savedIds: async () => [...fake.disk]
}));
import { areas, saveReport, saveWhy } from './areas.svelte.ts';
import { cleanData } from '#lib/contract/log.ts';

afterEach(() => vi.unstubAllGlobals());

describe('areas.save', () => {
  it('two quick taps: one save, the second busy', async () => {
    let free!: () => void;
    const slow = new Promise<void>((r) => (free = r));
    vi.stubGlobal('navigator', { onLine: true, storage: { estimate: () => slow.then(() => ({ quota: 1e12, usage: 0 })), persist: async () => true } });
    vi.stubGlobal('caches', {});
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
    vi.stubGlobal('caches', {});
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
  it('a listed area’s cache gone: listed as gone; a cache no longer listed (deleted as the page went) let go', async () => {
    vi.stubGlobal('caches', {});
    fake.deleted.length = 0;
    fake.disk.clear();
    fake.disk.add('kept').add('orphan');
    const entry = { name: { ja: 'x', en: 'x' }, source: 'ofm', bytes: 1, at: 0, done: true, tileVersion: null } as never;
    areas.list = { kept: entry, evicted: entry };
    await areas.refresh();
    await vi.waitFor(() => expect(fake.deleted).toEqual(['orphan']));
    expect([areas.state('kept').k, areas.state('evicted').k]).toEqual(['partial', 'gone']);
  });
});
