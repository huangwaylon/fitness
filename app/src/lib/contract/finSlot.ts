// The shared money's event types, who each is for, and slots (contract/finance.ts: the rest of its rules), apart so the
// record's slot rule (contract/record.ts eventSlot, in the island's first load) doesn't carry the money's validators.
// Pure.

type Rec = Record<string, unknown>;

/** The event types (docs/finance.md "The record"): entries, recurring costs, the config, a member's bank lines
 *  (contract/finBank.ts) and import rules (contract/finRules.ts). Each type's check is contract/shopCheck.ts FIN_CHECK
 *  (kept off the first load; a type without one doesn't compile). @public (relay/src/store.ts) */
export const FIN_TYPES = ['fin_e', 'fin_t', 'fin_c', 'fin_b', 'fin_r'] as const;
export type FinType = (typeof FIN_TYPES)[number];
/** @public (relay/src/store.ts) */
export const isFinType = (t: unknown): t is FinType => (FIN_TYPES as readonly unknown[]).includes(t);

/**
 * Who a type's rows are for: THE table every read and write rule follows (contract/guest.ts rowsFor, relay/src/store.ts
 * keep / snapshot / hiddenFrom / notices, relay/src/finance.ts history, relay/src/storeRoute.ts finGate). `members`: A
 * and B; `owner`: the member the row is kept under (its id `<P>:…`, events.person P), no one else. Every `fin_*` type
 * is refused the guest (guest.ts membersOnly). @public (relay/)
 */
export const FIN_AUDIENCE: Readonly<Record<FinType, 'members' | 'owner'>> = Object.freeze({ fin_e: 'members', fin_t: 'members', fin_c: 'members', fin_b: 'owner', fin_r: 'owner' });
/** Whether a type's rows are their owner's alone (FIN_AUDIENCE). @public (relay/) */
export const isOwnerType = (t: unknown): boolean => isFinType(t) && FIN_AUDIENCE[t] === 'owner';
/** A snapshot's `kinds` (relay/src/store.ts): which rows travel, by FIN_AUDIENCE: `fin` the members' (the phones and
 *  the desk), `bank` the caller's own owner rows (the desk). The island's snapshot (no `kinds`) never carries an owner
 *  row. @public (relay/) */
export const SNAPSHOT_KINDS: Readonly<Record<'fin' | 'bank', readonly FinType[]>> = /* @__PURE__ */ Object.freeze({
  fin: FIN_TYPES.filter((t) => FIN_AUDIENCE[t] === 'members'),
  bank: FIN_TYPES.filter((t) => FIN_AUDIENCE[t] === 'owner')
});
/** @public (relay/src/store.ts) */
export type SnapshotKind = keyof typeof SNAPSHOT_KINDS;
/** An owner row's id: `<P>:…`, P the member it is kept under. @public (relay/src/store.ts) */
export const ownerOfId = (id: unknown): 'A' | 'B' | null => (typeof id === 'string' && /^[AB]:/.test(id) ? (id[0] as 'A' | 'B') : null);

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
