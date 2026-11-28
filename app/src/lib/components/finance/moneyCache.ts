// The /money app's own copy of the money (docs/finance.md "The /money app"): the record's `fin_*` rows, a row a slot,
// with the cursor and epoch of the last read, in IndexedDB (`island-money`), so the app opens on them at once and
// offline. Only this app's (the island reads the money from its own snapshot cache); 「この端末を外す」 deletes it whole.
import type { EventRow, Who } from '#lib/contract/api.ts';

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

function open(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
      req.onblocked = () => ok(null);
    } catch {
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
      const req = db.transaction(STORE).objectStore(STORE).get(KEY);
      req.onsuccess = () => {
        const c = req.result as MoneyCache | undefined;
        ok(c && c.v === 1 && Array.isArray(c.rows) ? c : null);
      };
      req.onerror = () => ok(null);
    } catch {
      ok(null);
    } finally {
      db.close();
    }
  });
}

/** Keeps `c` (a failed write: the next read starts over). */
export async function writeMoney(c: MoneyCache): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((ok) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(c, KEY);
      tx.oncomplete = tx.onerror = tx.onabort = () => ok();
    } catch {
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
      req.onsuccess = req.onerror = req.onblocked = () => ok();
    } catch {
      ok();
    }
  });
}
