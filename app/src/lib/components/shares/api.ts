// 共有's member side (docs/sharing.md "The 共有 page"): the relay's share actions (online only, never queued: a share is made,
// listed, changed and deleted while connected; a 削除 held for its 取り消す first), every kind's shares in one list, and share / copy
// (navigator.share where there is one, a cancel no failure; else the clipboard). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import type { ShareKind, SharePreset, ShareRow, ShareToday, ShareVisit } from '#lib/contract/share.ts';

export const makeShare = (kind: ShareKind, days: SharePreset, label: string): Promise<ApiResult<{ row: ShareRow }>> =>
  post('share_make', { kind, days, ...(label.trim() ? { label: label.trim() } : {}) });
export const setShare = (id: string, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<ApiResult<{ row: ShareRow }>> => post('share_set', { id, ...o });
export const shareVisits = (id: string): Promise<ApiResult<{ row: ShareRow; visits: ShareVisit[] }>> => post('share_visits', { id });
/** 終了した共有を全部削除 (`share_clear {}`): every ended share, how many. */
export const clearEnded = (): Promise<ApiResult<{ n: number }>> => post('share_clear', {});

/** The shares whose 削除 is held (delHeld): a list read meanwhile leaves them out. */
export const deleting = new Set<string>();
/** A held 削除's longest hold (its banner touched or focused). */
const HOLD_MAX_MS = 60_000;
/** 削除 an ended share: held `ms` first (取り消す on the banner while held, and while it's touched: ui-state/toast.svelte.ts
 *  undoBanner), then `share_del {id}` sent, `done` with its answer (a refusal or offline: the caller puts it back). */
export function delHeld(id: string, ms: number, done: (r: ApiResult<object>) => void): { ok: true; undo: () => boolean; hold: (ms: number | null) => number } {
  deleting.add(id);
  // (taken back or sent, it's over: the banner's dismiss after its 取り消す holds it with 0, which must send nothing)
  let over = false;
  const go = () => {
    over = true;
    void post('share_del', { id }).then((r) => (deleting.delete(id), done(r)));
  };
  let tm = setTimeout(go, ms);
  return {
    ok: true,
    undo: () => (over ? false : ((over = true), clearTimeout(tm), deleting.delete(id), true)),
    hold: (h) => {
      if (over) return 0;
      clearTimeout(tm);
      const g = h === null ? HOLD_MAX_MS : Math.min(h, HOLD_MAX_MS);
      tm = setTimeout(go, g);
      return g;
    }
  };
}

/** The catalog's t (passed in: the tests' own). */
type T = typeof import('#lib/i18n/index.ts').t;
/** A kind's name (旅行 · トレイル). */
export const kindName = (kind: ShareKind, t: T): string => t(`share.kind.${kind}`);
/** What a share shows, a line a kind: the whole trips page, every trail with every photo, or a calendar's 日程調整
 *  (`title`: its calendar's, share_list's `name`). */
export const whatOf = (kind: ShareKind, t: T, title: string | null = null): string => t(`share.what.${kind}`, kind === 'calendar' ? { title: title ?? '' } : undefined);

/** An action refused, in words: the cap, offline, else もう一度 (`other`: a 削除's). */
export const failText = (e: { error: string; detail?: string }, t: T, other = 'share.saveFailed'): string => t(e.detail === 'cap' ? 'share.cap' : e.error === 'offline' ? 'share.offline' : other);

/** Every share of every kind (`share_list {}`), the newest first (the relay's order), and the friends' reads today. */
export const listAll = (): Promise<ApiResult<{ rows: ShareRow[]; today?: ShareToday }>> => post('share_list', {});

/** How a share went: the share sheet took it, it was copied instead, it was cancelled (never an error), or neither
 *  could be done. */
export type Sent = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Copy `url` (the clipboard; false when it is refused). */
export async function copyUrl(url: string, nav: Pick<Navigator, 'clipboard'> = navigator): Promise<boolean> {
  try {
    await nav.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

/** The system's share sheet (iOS's) with the link; where there is none, or it refuses (not a cancel), the clipboard. An
 *  AbortError is the visitor's cancel (WebKit throws it): nothing happened, nothing to say. */
export async function shareOrCopy(url: string, title: string, nav: Partial<Pick<Navigator, 'share' | 'clipboard'>> = navigator): Promise<Sent> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ url, title });
      return 'shared';
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelled';
    }
  }
  return nav.clipboard && (await copyUrl(url, nav as Pick<Navigator, 'clipboard'>)) ? 'copied' : 'failed';
}
