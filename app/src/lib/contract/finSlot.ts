// The shared money's event types and slots (contract/finance.ts: the rest of its rules), apart so the record's slot
// rule (contract/record.ts eventSlot, in the island's first load) doesn't carry the money's validators. Pure.

type Rec = Record<string, unknown>;

/** The four event types (`fin_x`: a bank row the desk's import left out, contract/finance.ts FinMark). @public (relay/src/store.ts) */
export const FIN_TYPES = ['fin_e', 'fin_t', 'fin_c', 'fin_x'] as const;
export type FinType = (typeof FIN_TYPES)[number];
/** @public (relay/src/store.ts) */
export const isFinType = (t: unknown): t is FinType => (FIN_TYPES as readonly unknown[]).includes(t);

/** An id's characters at most. */
const FIN_ID = 64;
/** The config's one slot id. */
export const FIN_CFG_ID = 'cfg';
const ID = /^[A-Za-z0-9#:_-]+$/;
/** A template's id: no `#` (it joins the month in an instance id), short enough that `<id>#YYYY-MM` is an id. */
const TPL_ID = /^[A-Za-z0-9:_-]+$/;
const TPL_ID_MAX = FIN_ID - 8;

/** An entry's id. */
export const isFinId = (v: unknown): v is string => typeof v === 'string' && v.length <= FIN_ID && ID.test(v);
/** A template's id. */
export const isTplId = (v: unknown): v is string => typeof v === 'string' && v.length <= TPL_ID_MAX && TPL_ID.test(v);

/** The slot a `fin_*` op fills (its type's and id's), or null for a malformed id. @public (relay/src/store.ts) */
export function finSlot(type: FinType, d: Rec): string | null {
  if (type === 'fin_c') return d.id === FIN_CFG_ID ? `fin_c|${FIN_CFG_ID}` : null;
  return (type === 'fin_t' ? isTplId(d.id) : isFinId(d.id)) ? `${type}|${d.id}` : null;
}
