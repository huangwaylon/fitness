// /money's key, one model for its phone and desk views (docs/finance.md "The /money app"): a one-time code redeemed
// for a member's key, kept on this device (localStorage, the island's own key in a browser tab) or for this tab only
// (sessionStorage). In a browser tab the island's key is never removed: /money lets go of it with LIVE.moneyOff.
import { post } from '#lib/sync/transport.ts';
import { LIVE, getKey, getStoredMe, localKV, remove, sessionKV, writeRaw, type KV } from '#lib/sync/storage.ts';
import { storeKey } from '#lib/sync/storeKey.ts';
import { dropEvents, queued } from '#lib/sync/queue.ts';
import { PEOPLE } from '#lib/config/people.ts';
import { t } from '#lib/i18n/index.ts';
import type { PersonId, Who } from '#lib/types.ts';
import { dropMoney } from './moneyCache.ts';
import { isFinOp, isLocalePref } from './source.ts';

/** A redeem refused, as a page says it: `wrong` the code (wrong, used, expired, malformed), `wait` the relay busy or
 *  its reply unreadable, `offline` the relay unreachable. */
type RedeemError = 'wrong' | 'wait' | 'offline';
/** A pairing's answer, as the phone and the desk say it: kept and ready; a RedeemError (a pasted key's too); the
 *  guest's key (メンバー専用: the phone's paste); another person's island key kept (not replaced). */
export type PairResult = 'ok' | RedeemError | 'guest' | 'kept';

export async function redeemCode(code: string): Promise<{ ok: true; me: PersonId; key: string } | { ok: false; error: RedeemError }> {
  const r = await post<{ me?: unknown; key?: unknown }>('pairredeem', { code: code.trim().toUpperCase() }, { key: null });
  if (!r.ok) return { ok: false, error: r.error === 'forbidden' || r.error === 'bad_request' ? 'wrong' : r.error === 'offline' ? 'offline' : 'wait' };
  return typeof r.key === 'string' && (r.me === 'A' || r.me === 'B') ? { ok: true, me: r.me, key: r.key } : { ok: false, error: 'wait' };
}

/** sessionStorage: this tab's own key (このセッションだけ: gone with the tab). */
const TAB_KEY = 'island.money.sessionKey';

const read = (kv: KV | null, k: string): string | null => {
  try {
    return kv?.getItem(k) || null;
  } catch {
    return null;
  }
};

/** Whether this page's storage is its own: an iOS home-screen app (`navigator.standalone`). Not `display-mode:
 *  standalone` alone: a desktop browser's installed app shares the browser's storage. */
const ownStorage = (): boolean => (globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone === true;

/** The key /money sends with: this tab's, else the device's unless /money let go of it here (moneyOff). */
export const moneyKey = (): string | null => read(sessionKV(), TAB_KEY) ?? (read(localKV(), LIVE.moneyOff) ? null : getKey());

/** Whether /money's key is this tab's only. */
export const tabOnly = (): boolean => !!read(sessionKV(), TAB_KEY);

/** The question before another person's island key is replaced (`who`: whose it is, null not known). */
function replaceAsk(who: Who | null): string {
  const name = who === 'A' || who === 'B' ? PEOPLE[who].villager : t(who === 'G' ? 'fin.pair.guestName' : 'fin.pair.someoneName');
  return t('fin.pair.replaceAsk', { name });
}

export type Confirm = (message: string) => boolean;
const confirmBox: Confirm = (m) => globalThis.confirm?.(m) ?? false;

/** A member's key kept: for this tab (`tab`: the device's key, the island's, left alone and let go of by /money), or
 *  on the device. A browser's island key of another person (or of a person not known: `held` says whose, when a page
 *  found it out) is replaced only when `confirm` says so; refused, nothing is kept (`kept`). Replaced by another
 *  person, theirs go as the island's pairing drops them (setKey: queue, log, outbox, the island's snapshot), with this
 *  device's money copy. */
export async function keepKey(key: string, me: PersonId, o: { tab?: boolean; held?: Who | null; confirm?: Confirm } = {}): Promise<'ok' | 'kept'> {
  if (o.tab) {
    writeRaw(sessionKV(), TAB_KEY, key);
    if (getKey()) writeRaw(localKV(), LIVE.moneyOff, '1');
    return 'ok';
  }
  const held = getKey(), was = getStoredMe();
  if (!ownStorage() && held && held !== key && was !== me && !(o.confirm ?? confirmBox)(replaceAsk(was ?? o.held ?? null))) return 'kept';
  const other = was !== me;
  storeKey(key, me);
  remove(sessionKV(), TAB_KEY);
  remove(localKV(), LIVE.moneyOff);
  if (other) await Promise.all([dropMoney(), clearIslandCache()]);
  return 'ok';
}

/** The money's ops still in this device's queue (保存中…): what この端末を外す would lose, its confirmation says. */
export const unsentMoney = (): number => queued().filter(isFinOp).length;

/** この端末を外す / 忘れる: this device's money gone (its queued and acked ops, its copy, the tab's key). The device's key
 *  goes only where the storage is /money's alone (ownStorage); in a browser tab the island stays signed in and /money
 *  asks for a code again (moneyOff). The storage is written before the first await. */
export async function letGo(): Promise<void> {
  dropEvents(isFinOp);
  remove(sessionKV(), TAB_KEY);
  if (!ownStorage()) {
    writeRaw(localKV(), LIVE.moneyOff, '1');
    return dropMoney();
  }
  // (a 言語 pref still queued goes with the key: never sent as whoever pairs next)
  dropEvents(isLocalePref);
  remove(localKV(), LIVE.key);
  remove(localKV(), LIVE.me);
  remove(localKV(), LIVE.outbox);
  // (the island's snapshot cache too, if the island was ever opened in this container)
  await Promise.all([dropMoney(), clearIslandCache()]);
}

/** The island's snapshot cache dropped (its module loaded for it: /money never loads it otherwise). */
const clearIslandCache = (): Promise<void> => import('#lib/sync/cache.ts').then((m) => m.clearCache(), () => {});
