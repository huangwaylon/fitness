// The /money app's own copy (moneyCache.ts): kept and read back with its cursor; and every failure (no IndexedDB, a
// refused open) answered as none and counted for IslandLog (quiet.ts `swallow:fin.idb.*`), never silent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { dropMoney, readMoney, writeCursor, writeMoney, type MoneyCache } from './moneyCache.ts';

const tags = vi.hoisted(() => [] as string[]);
vi.mock('#lib/quiet.ts', async (orig) => ({ ...(await orig<typeof import('#lib/quiet.ts')>()), swallowed: (t: string) => void tags.push(t) }));

const copy: MoneyCache = { v: 1, me: 'A', rev: 'r1', since: '2026-11-29T00:00:00Z', rows: [] };

describe('the /money copy', () => {
  beforeEach(() => (tags.length = 0));
  afterEach(() => vi.unstubAllGlobals());

  it('kept, read back with a later cursor, dropped; nothing counted', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await writeMoney(copy);
    await writeCursor('r1', '2026-11-29T01:00:00Z');
    expect(await readMoney()).toEqual({ ...copy, since: '2026-11-29T01:00:00Z' });
    await dropMoney();
    expect(await readMoney()).toBeNull();
    expect(tags).toEqual([]);
  });

  it('no IndexedDB (or it throws): none, each failure counted', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await readMoney()).toBeNull();
    await writeMoney(copy);
    await dropMoney();
    expect(tags).toEqual(['fin.idb.open', 'fin.idb.open', 'fin.idb.drop']);
  });

  it('an open refused: none, counted', async () => {
    const req = { result: null } as unknown as IDBOpenDBRequest;
    vi.stubGlobal('indexedDB', { open: () => (queueMicrotask(() => req.onerror?.(new Event('error'))), req) });
    expect(await readMoney()).toBeNull();
    expect(tags).toEqual(['fin.idb.open']);
  });
});
