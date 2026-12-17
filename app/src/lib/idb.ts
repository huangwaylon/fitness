// One IndexedDB database's connection, kept (the page's caches: places, the food keys, the fields, the textures, the
// shader programs): let go when the browser closes it or a newer page upgrades it, a failed open asked again after
// FAIL_RETRY_MS, and a transaction on a connection closed under us (WebKit's storage process lost, no close event) on
// a connection opened again, once (sync/cache.ts and offline/store.ts keep their own).
import { swallowed } from './quiet.ts';

/** A failed or blocked open is answered null this long before it's asked again (private mode never storms). */
export const FAIL_RETRY_MS = 60_000;

export interface IdbConn {
  /** The connection, or null (no IndexedDB, or it couldn't be had). Never rejects. */
  open(): Promise<IDBDatabase | null>;
  /** A transaction, or null (no connection); a dead connection opened again once (`idb.reopen` counted). */
  tx(stores: string | string[], mode: IDBTransactionMode): Promise<IDBTransaction | null>;
  /** Tests: forget the connection and any failure. */
  reset(): void;
}

/** A request on a connection the browser has closed under us. */
const dead = (e: unknown): boolean => e instanceof DOMException && (e.name === 'InvalidStateError' || e.name === 'UnknownError');

export function idbConn(name: string, version: number, upgrade: (d: IDBDatabase) => void, factory: () => IDBFactory | null, now: () => number = Date.now): IdbConn {
  let db: Promise<IDBDatabase | null> | null = null, cur: IDBDatabase | null = null, failedAt: number | null = null;
  const drop = (d: IDBDatabase) => void (cur === d && ((cur = null), (db = null)));
  const open = (): Promise<IDBDatabase | null> => {
    if (db) return db;
    if (failedAt !== null && now() - failedAt < FAIL_RETRY_MS) return Promise.resolve(null);
    const p = new Promise<IDBDatabase | null>((ok) => {
      const idb = factory();
      if (!idb) return ok(null);
      try {
        const r = idb.open(name, version);
        r.onupgradeneeded = () => upgrade(r.result);
        r.onsuccess = () => {
          const d = r.result;
          // (a blocked open answered null already: its late connection closed, never kept beside the next one)
          if (db !== p) return d.close();
          d.onversionchange = () => (d.close(), drop(d));
          d.onclose = () => drop(d);
          cur = d;
          ok(d);
        };
        r.onerror = r.onblocked = () => ok(null);
      } catch {
        ok(null);
      }
    });
    db = p;
    // (none: forgotten, asked again after FAIL_RETRY_MS; a connection: the failure forgotten)
    void p.then((d) => (d ? (failedAt = null) : ((failedAt = now()), db === p && (db = null))));
    return p;
  };
  return {
    open,
    async tx(stores, mode) {
      const d = await open();
      if (!d) return null;
      try {
        return d.transaction(stores, mode);
      } catch (e) {
        if (!dead(e)) throw e;
        swallowed('idb.reopen');
        drop(d);
        const again = await open();
        return again ? again.transaction(stores, mode) : null;
      }
    },
    reset: () => void ((db = null), (cur = null), (failedAt = null))
  };
}
