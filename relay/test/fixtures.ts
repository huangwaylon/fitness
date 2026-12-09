// The tests' shared fixtures: the person keys, the app's origin, a record over an in-memory SQLite.
import { StoreCore } from '../src/store.ts';
import type { StoreIO } from '../src/storeBase.ts';

export const KEY_A = 'a'.repeat(64), KEY_B = 'b'.repeat(64), KEY_C = 'c'.repeat(64);
export const KEYS = { KEY_A, KEY_B, KEY_C };
/** Each person's key by who. */
export const keyOf = { A: KEY_A, B: KEY_B, G: KEY_C } as const;
/** The app's page (Cloudflare Pages). */
export const ORIGIN = 'https://island-fund.pages.dev';

/** A record over `db` (test/sqlite.ts memSql) at `now`, the three keys, telling nobody, `o` over that. */
export const storeOf = (db: { sql: StoreIO['sql']; tx: StoreIO['tx'] }, now: () => number, o: Partial<StoreIO> = {}): StoreCore =>
  new StoreCore({ sql: db.sql, tx: db.tx, keys: KEYS, now, notify: () => {}, ...o });
