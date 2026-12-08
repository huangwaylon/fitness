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
