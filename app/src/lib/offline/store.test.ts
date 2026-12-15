// The saved areas' store (store.ts) on fake-indexeddb: files by area and key, any area's copy answering the worker's
// lookup (asks in one task sharing a read), an area's record, and an area deleted whole, its files with it, another's kept.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBDatabase, IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { allAreas, areaRec, configureOffline, deleteArea, dropFiles, putArea, putFile, savedFile, type AreaRec } from './store.ts';

const rec = (id: string, o: Partial<AreaRec> = {}): AreaRec => ({ id, source: 'gsi', tileVersion: null, tiles: 2, stored: 0, empty: [], bytes: 0, done: false, at: 1, name: { ja: id, en: id }, have: {}, ...o });
const T1 = 'https://cyberjapandata.gsi.go.jp/xyz/std/12/3638/1612.png', T2 = 'https://cyberjapandata.gsi.go.jp/xyz/std/12/3638/1613.png';

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  configureOffline(new IDBFactory());
});

describe('the saved areas in IndexedDB', () => {
  it('a file put is the worker\'s answer (its type and bytes), from whichever area has it; dropped, none', async () => {
    expect(await savedFile(T1)).toBeUndefined();
    await putFile('trail-a', T1, new Blob(['png1']), 'image/png', null);
    await putFile('trip-b', T2, new Blob(['png22']), 'image/png', null);
    const r = (await savedFile(T1))!;
    expect([r.status, r.headers.get('content-type'), r.headers.get('x-island-bytes'), await r.text()]).toEqual([200, 'image/png', '4', 'png1']);
    // a burst asked in one task: each its own answer (one read)
    const [a, b, c] = await Promise.all([savedFile(T1), savedFile(T2), savedFile(T1)]);
    expect([await a!.text(), await b!.text(), await c!.text()]).toEqual(['png1', 'png22', 'png1']);
    await dropFiles('trail-a', [T1]);
    expect(await savedFile(T1)).toBeUndefined();
    expect(await savedFile(T2)).toBeDefined();
  });

  it('an area deleted whole: its record and files gone, another area\'s copy of the same tile still answers', async () => {
    await putFile('trail-a', T1, new Blob(['a']), 'image/png', null);
    await putFile('trail-a', T2, new Blob(['a2']), 'image/png', null);
    await putFile('trail-ab', T1, new Blob(['b']), 'image/png', null); // (an id the first's a prefix of: its own)
    await putArea(rec('trail-a', { stored: 2 }));
    await putArea(rec('trail-ab', { stored: 1 }));
    expect((await allAreas()).map((r) => r.id).sort()).toEqual(['trail-a', 'trail-ab']);
    expect(await deleteArea('trail-a')).toBe(true);
    expect(await areaRec('trail-a')).toBeNull();
    expect(await (await savedFile(T1))!.text()).toBe('b');
    expect(await savedFile(T2)).toBeUndefined();
    expect((await areaRec('trail-ab'))?.stored).toBe(1);
  });

  it('a connection the browser closed under us (WebKit\'s storage process lost, no close event): opened again once, the areas and files still there', async () => {
    await putFile('trail-a', T1, new Blob(['a']), 'image/png', null);
    await putArea(rec('trail-a', { stored: 1 }));
    const dead = () => { throw new DOMException('closed', 'InvalidStateError'); };
    const t = vi.spyOn(IDBDatabase.prototype, 'transaction');
    t.mockImplementationOnce(dead);
    expect((await allAreas()).map((r) => r.id)).toEqual(['trail-a']);
    t.mockImplementationOnce(dead);
    expect(await (await savedFile(T1))!.text()).toBe('a');
    // (dead again on the reopened one: the error, never "no areas")
    t.mockImplementationOnce(dead).mockImplementationOnce(dead);
    await expect(allAreas()).rejects.toThrow('closed');
    t.mockRestore();
  });

  it('no database (private mode): no areas, every lookup a miss, a write refused', async () => {
    configureOffline(null);
    expect([await allAreas(), await areaRec('x'), await savedFile(T1), await deleteArea('x')]).toEqual([[], null, undefined, false]);
    await expect(putFile('x', T1, new Blob(['a']), 'image/png', null)).rejects.toThrow();
    await expect(putArea(rec('x'))).rejects.toThrow();
  });
});
