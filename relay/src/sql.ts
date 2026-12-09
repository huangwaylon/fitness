// The record's SQL and reply primitives, shared by the record's parts and the modules beside it (img, share, places,
// ledger, pusher, the log): no imports of the relay's own, so none of them reaches store.ts for a type.
import type { ApiError, Fail } from '../../app/src/lib/contract/api.ts';

export type Bind = string | number | null | ArrayBuffer | Uint8Array;

/** The SQL the store needs: Durable Objects' `ctx.storage.sql` (and node:sqlite in the tests). */
export interface Sql {
  exec<T extends Record<string, Bind> = Record<string, Bind>>(query: string, ...bindings: Bind[]): { toArray(): T[] };
}

export type Rec = Record<string, unknown>;
/** A stored row's data as an object, or null: a corrupt row, skipped and told as `where` (StoreBase rowRec). */
export type RowRec = (data: string, where: string) => Rec | null;

/** A refusal reply (`detail` when said). */
export const fail = (error: ApiError, detail?: string): Fail => (detail ? { ok: false, error, detail } : { ok: false, error });

/** An `INSERT OR IGNORE` run: whether it wrote its row (false: one held already). */
export function inserted(sql: Sql, q: string, ...b: Bind[]): boolean {
  return (sql.exec(q, ...b) as { rowsWritten?: number }).rowsWritten !== 0;
}

/** A time (ms) as the record keeps it: ISO with ms. */
export const iso = (ms: number): string => new Date(ms).toISOString();

/** A stored JSON string's value; undefined for anything else (not a string, not JSON). */
export function jsonOf(v: unknown): unknown {
  try {
    return typeof v === 'string' ? JSON.parse(v) : undefined;
  } catch {
    return undefined;
  }
}
