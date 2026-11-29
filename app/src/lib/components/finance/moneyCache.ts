// The /money app's own copy of the money (docs/finance.md "The /money app"): the record's `fin_*` rows, a row a slot,
// with the cursor and epoch of the last read, in IndexedDB (`island-money`), so the app opens on them at once and
// offline. Only this app's (the island reads the money from its own snapshot cache); 「この端末を外す」 deletes it whole.
// Every failure answers as none (the app reads the record again) and is counted for IslandLog (quiet.ts
// `swallow:fin.idb.<open|read|write|drop>`), never silent.
import type { EventRow, Who } from '#lib/contract/api.ts';
import { swallowed } from '#lib/quiet.ts';

/** What's kept: whose phone, the record's epoch (`rev`), the time to read on from (`since`: the last read's `now`),
 *  the rows (a slot each, in the record's order). */
export interface MoneyCache {
  v: 1;
  me: Who;
  rev: string;
  since: string;
  rows: EventRow[];
}

const DB = 'island-money', STORE = 'kv', KEY = 'fin';
/** The cursor alone (`{rev, since}`: writeCursor), stored after a read that brought nothing new: the rows left as written. */
const CURSOR = 'fin.cursor';

/** The copy with its cursor as last stored (a later `since` under the same epoch: an empty read's since). */
function withCursor(c: MoneyCache, cur: unknown): MoneyCache {
  const k = cur as { rev?: unknown; since?: unknown } | null | undefined;
  return k && k.rev === c.rev && typeof k.since === 'string' && k.since > c.since ? { ...c, since: k.since } : c;
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => ok(req.result);
      req.onerror = req.onblocked = () => (swallowed('fin.idb.open'), ok(null));
    } catch {
      swallowed('fin.idb.open');
      ok(null);
    }
  });
}

/** The kept copy, or null (none, another shape, or no IndexedDB). */
export async function readMoney(): Promise<MoneyCache | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((ok) => {
    try {
      const store = db.transaction(STORE).objectStore(STORE);
      const req = store.get(KEY), cur = store.get(CURSOR);
      cur.onsuccess = () => {
        const c = req.result as MoneyCache | undefined;
        ok(c && c.v === 1 && Array.isArray(c.rows) ? withCursor(c, cur.result) : null);
      };
      req.onerror = cur.onerror = () => (swallowed('fin.idb.read'), ok(null));
    } catch {
      swallowed('fin.idb.read');
      ok(null);
    } finally {
      db.close();
    }
  });
}

/** Keeps `c` (a failed write: the next read starts over). */
export const writeMoney = (c: MoneyCache): Promise<void> => put([[KEY, c], [CURSOR, { rev: c.rev, since: c.since }]]);

/** Keeps a read's cursor alone (it brought no rows: the copy's rows stand, not written again). */
export const writeCursor = (rev: string, since: string): Promise<void> => put([[CURSOR, { rev, since }]]);

async function put(kvs: [string, unknown][]): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((ok) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      for (const [k, v] of kvs) tx.objectStore(STORE).put(v, k);
      tx.oncomplete = () => ok();
      tx.onabort = () => (swallowed('fin.idb.write'), ok()); // (an error aborts it too)
    } catch {
      swallowed('fin.idb.write');
      ok();
    }
  });
  db.close();
}

/** The whole store gone (この端末を外す). */
export function dropMoney(): Promise<void> {
  return new Promise((ok) => {
    try {
      const req = indexedDB.deleteDatabase(DB);
      req.onsuccess = () => ok();
      req.onerror = req.onblocked = () => (swallowed('fin.idb.drop'), ok());
    } catch {
      swallowed('fin.idb.drop');
      ok();
    }
  });
}
