// The desk's pure helpers beside the table: the 定期 grid (each template a row, each month a cell: recorded, due or
// not scheduled), a 履歴 row's change (fin_log's before → after, field by field) and the key's keeping on a shared
// computer (this session only, or forgotten). Pure but the key's three, over the storage they're handed.
import { finInstanceId, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { recurringRows } from '#lib/finance/recurring.ts';
import { shiftMonth } from '#lib/finance/dates.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';

/** A grid's cell: `rec` an instance exists (its amount; `del` deleted, still recorded), `due` scheduled and not yet,
 *  `off` not scheduled that month. */
export type GridCell = { month: string; state: 'rec'; amt: number; del: boolean } | { month: string; state: 'due' | 'off' };

/** The `n` months ending with `last`, oldest first. */
export const monthsEnding = (last: string, n: number): string[] => Array.from({ length: n }, (_, i) => shiftMonth(last, i - n + 1));

/** Each template's cells over `months`. */
export function recurGrid(templates: readonly FinTemplate[], all: ReadonlyMap<string, FinEntry>, months: readonly string[]): { t: FinTemplate; cells: GridCell[] }[] {
  const byMonth = months.map((m) => recurringRows(templates, all, m));
  return templates.map((t, ti) => ({
    t,
    cells: months.map((month, mi): GridCell => {
      const e = all.get(finInstanceId(t.id, month));
      if (e) return { month, state: 'rec', amt: e.amt, del: e.del !== undefined };
      return { month, state: byMonth[mi][ti].scheduled ? 'due' : 'off' };
    })
  }));
}

/** A 履歴 row's fields that changed: each [field, before, after] (null: absent), `del` and `imp` included. */
export function diffFields(before: Record<string, unknown> | null, after: Record<string, unknown>): [string, unknown, unknown][] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])];
  return keys
    .filter((k) => k !== 'id' && JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null))
    .map((k) => [k, before?.[k] ?? null, after[k] ?? null]);
}

/** This tab's own copy of the key ("this session only": gone when the tab is). */
const SESSION_KEY = 'island.money.sessionKey';

/** The key the desk sends with: this session's, else the device's. */
export const deskKey = (local: KV | null, session: KV | null): string | null => session?.getItem(SESSION_KEY) || local?.getItem(LIVE.key) || null;
/** Whether the key is this session's only (nothing kept on the device). */
export const sessionOnly = (local: KV | null, session: KV | null): boolean => !!session?.getItem(SESSION_KEY) && !local?.getItem(LIVE.key);

/** The key kept for this session only (`on`) or on the device again: moved, never copied. */
export function keepForSession(local: KV | null, session: KV | null, on: boolean): void {
  const key = deskKey(local, session);
  if (!key) return;
  if (on) {
    session?.setItem(SESSION_KEY, key);
    local?.removeItem(LIVE.key);
  } else {
    local?.setItem(LIVE.key, key);
    session?.removeItem(SESSION_KEY);
  }
}

/** 忘れる: the key and who it is, off this device and this session. */
export function forgetDevice(local: KV | null, session: KV | null): void {
  session?.removeItem(SESSION_KEY);
  local?.removeItem(LIVE.key);
  local?.removeItem(LIVE.me);
}
