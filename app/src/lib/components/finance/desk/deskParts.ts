// The desk's pure helpers beside the table: the 定期 grid (each template a row, each month a cell: recorded, due or
// not scheduled), a 履歴 row's change (fin_log's before → after, field by field) and the key's keeping on a shared
// computer (this session only, or forgotten). Pure but the key's three, over the storage they're handed.
import { finInstanceId, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { recurringRows } from '#lib/finance/recurring.ts';
import { shiftMonth } from '#lib/finance/dates.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';
import { PEOPLE } from '#lib/config/people.ts';
import type { Who } from '#lib/types.ts';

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

/** Who a stored `island.me` says, or null. */
const storedWho = (local: KV | null): Who | null => {
  try {
    const v = JSON.parse(local?.getItem(LIVE.me) ?? 'null') as unknown;
    return v === 'A' || v === 'B' || v === 'G' ? v : null;
  } catch {
    return null;
  }
};

/** Where a redeemed key goes: `session` this tab only (asked for, or the replace refused); `device` this browser
 *  (none kept yet, the same key, or the same person's); `ask` this browser holds another person's key (the island
 *  signed in as the guest or the other member, or whose isn't known): replaced only when they say so. */
export function pairPlace(local: KV | null, key: string, me: Who, session: boolean): 'device' | 'session' | 'ask' {
  if (session) return 'session';
  const had = local?.getItem(LIVE.key);
  return !had || had === key || storedWho(local) === me ? 'device' : 'ask';
}

/** The question before another person's key is replaced (pairPlace `ask`); `held`: who the desk found that key to
 *  be (whoami), when the island never stored it. */
export function replaceAsk(local: KV | null, held: Who | null = null): string {
  const who = storedWho(local) ?? held;
  const name = who === 'A' || who === 'B' ? PEOPLE[who].villager : who === 'G' ? 'ゲスト' : 'ほかの人';
  return `このブラウザには${name}の鍵（島アプリ）が保存されています。置き換えると、このブラウザの島は${name}のものではなくなります。\n\nOK: 置き換える\nキャンセル: このタブだけで使う（${name}の鍵はそのまま）`;
}

/** A redeemed key kept where pairPlace (and the question) said: this tab's alone (localStorage untouched: neither the
 *  key nor who it is), or the browser's (another person's unsent island events and live outbox dropped, as the
 *  island's own pairing does: sync/pairing.ts setKey). */
export function keepPaired(local: KV | null, session: KV | null, key: string, me: Who, where: 'device' | 'session'): void {
  if (where === 'session') return void session?.setItem(SESSION_KEY, key);
  if (storedWho(local) !== me) for (const k of [LIVE.queue, LIVE.acked, LIVE.outbox]) local?.removeItem(k);
  local?.setItem(LIVE.key, key);
  local?.setItem(LIVE.me, JSON.stringify(me));
  session?.removeItem(SESSION_KEY);
}

/** `write` (the URL's replaceState) once `ms` have passed without another (a search typed: Safari throttles
 *  replaceState, ~100 calls in 30 s, and throws past it); `flush` writes a waiting one now (the page hidden). */
export function debounced(write: (v: string) => void, ms = URL_WAIT_MS): { set(v: string): void; flush(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null, next: string | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (next !== null) write(next);
    next = null;
  };
  return {
    set(v) {
      next = v;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, ms);
    },
    flush
  };
}
/** The URL's wait after the view's last change (ms). */
const URL_WAIT_MS = 400;
