// 共有's member side (docs/sharing.md "The 共有 page"): the relay's share actions (online only, never queued: a share is made,
// listed and changed while connected), every kind's shares in one list, a share's link, and share / copy
// (navigator.share where there is one, a cancel no failure; else the clipboard). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import { shareUrl, type ShareKind, type SharePreset, type ShareRow, type ShareToday, type ShareVisit } from '#lib/contract/share.ts';

/** A share is its kind, nothing picked. */
export const makeShare = (kind: ShareKind, days: SharePreset, label: string): Promise<ApiResult<{ row: ShareRow }>> =>
  post('share_make', { kind, days, ...(label.trim() ? { label: label.trim() } : {}) });
export const setShare = (id: string, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<ApiResult<{ row: ShareRow }>> => post('share_set', { id, ...o });
export const shareVisits = (id: string): Promise<ApiResult<{ row: ShareRow; visits: ShareVisit[] }>> => post('share_visits', { id });
/** A share's link: the token in the fragment (never sent to a server, never in a Referer) of its page: a `trails`
 *  share's the friends' viewer's (contract/share.ts shareUrl), any other's the app's `/s` (`page`, absolute). */
export const linkOf = (r: Pick<ShareRow, 'kind' | 'token'>, page: string): string => (r.kind === 'trails' ? shareUrl(r.token) : `${page}#${r.token}`);

type T = (key: string, vars?: Record<string, string | number>) => string;
/** A kind's name (旅行 · トレイル). */
export const kindName = (kind: ShareKind, t: T): string => t(`share.kind.${kind}`);
/** What a share shows: the trips page, or every trail with its photos. */
export const whatOf = (r: { kind: ShareKind }, t: T): string => t(`share.what.${r.kind}`);

/** An action refused, in words: the cap, offline, else もう一度. */
export const failText = (e: { error: string; detail?: string }, t: T): string => t(e.detail === 'cap' ? 'share.cap' : e.error === 'offline' ? 'share.offline' : 'share.saveFailed');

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
