// The kept IndexedDB connection (idb.ts) on fake-indexeddb: dropped on close and versionchange, a failed open asked
// again only after FAIL_RETRY_MS, a dead connection's transaction opened again once.
import { describe, expect, it, vi } from 'vitest';
import { IDBDatabase, IDBFactory } from 'fake-indexeddb';
import { FAIL_RETRY_MS, idbConn } from './idb.ts';
import { quietSink } from './quiet.ts';

const up = (d: globalThis.IDBDatabase) => void d.createObjectStore('s');

describe('idbConn', () => {
  it('one connection kept; closed by the browser (its close event), a new one next time', async () => {
    const f = new IDBFactory(), c = idbConn('t1', 1, up, () => f);
    const a = await c.open();
    expect(a).not.toBeNull();
    expect(await c.open()).toBe(a);
    a!.onclose!(new Event('close'));
    const b = await c.open();
    expect(b).not.toBeNull();
    expect(b).not.toBe(a);
  });

  it('a newer page upgrading: this one closes and lets go', async () => {
    const f = new IDBFactory(), c = idbConn('t2', 1, up, () => f);
    const a = await c.open();
    await new Promise<void>((ok) => { const r = f.open('t2', 2); r.onsuccess = () => (r.result.close(), ok()); });
    const b = idbConn('t2', 2, up, () => f);
    expect(await b.open()).not.toBeNull();
    expect(await c.open()).not.toBe(a);
  });

  it('a failed open: null, not asked again till FAIL_RETRY_MS, then asked', async () => {
    let t = 0, asks = 0;
    const real = new IDBFactory();
    const f = { open: (...a: Parameters<IDBFactory['open']>) => { asks++; if (t < FAIL_RETRY_MS) throw new DOMException('no', 'InvalidStateError'); return real.open(...a); } } as unknown as IDBFactory;
    const c = idbConn('t3', 1, up, () => f, () => t);
    expect(await c.open()).toBeNull();
    expect(await c.open()).toBeNull();
    expect(asks).toBe(1);
    t = FAIL_RETRY_MS;
    expect(await c.open()).not.toBeNull();
    expect(asks).toBe(2);
  });

  it('a transaction on a dead connection (no close event): opened again once, counted', async () => {
    const tags: string[] = [];
    quietSink((tag) => tags.push(tag), () => {});
    const f = new IDBFactory(), c = idbConn('t4', 1, up, () => f);
    await c.open();
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new DOMException('closed', 'InvalidStateError'); });
    const t = await c.tx('s', 'readonly');
    expect(t).not.toBeNull();
    expect(tags).toContain('idb.reopen');
    spy.mockImplementationOnce(() => { throw new DOMException('closed', 'InvalidStateError'); }).mockImplementationOnce(() => { throw new DOMException('closed', 'InvalidStateError'); });
    await expect(c.tx('s', 'readonly')).rejects.toThrow('closed');
    spy.mockRestore();
  });

  it('no IndexedDB: null, never a throw', async () => {
    const c = idbConn('t5', 1, up, () => null);
    expect(await c.open()).toBeNull();
    expect(await c.tx('s', 'readonly')).toBeNull();
  });
});
