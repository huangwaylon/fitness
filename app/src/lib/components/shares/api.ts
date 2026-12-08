// 共有's member side (docs/sharing.md "UI"): the relay's share actions (online only, never queued: a share is made,
// listed and changed while connected), every kind's shares in one list, a share's link, and share / copy
// (navigator.share where there is one, a cancel no failure; else the clipboard). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import { SHARE_TRAILS_REF, SHARE_TRIPS_REF, shareDelivery, type ShareItems, type ShareKind, type SharePreset, type ShareRow, type ShareVisit } from '#lib/contract/share.ts';

/** The visitor's page for a token: `page` (the app's `/s`, absolute) and the token in the fragment (never sent to
 *  Pages, never in a Referer). */
export const shareUrl = (page: string, token: string): string => `${page}#${token}`;

export const listShares = (kind: ShareKind, ref: string): Promise<ApiResult<{ rows: ShareRow[] }>> => post('share_list', { kind, ref });
/** `items`: a static kind's picks (required there, never sent for a live kind). */
export const makeShare = (kind: ShareKind, ref: string, days: SharePreset, label: string, items?: ShareItems): Promise<ApiResult<{ row: ShareRow }>> =>
  post('share_make', { kind, ref, days, ...(label.trim() ? { label: label.trim() } : {}), ...(items && isStatic(kind) ? { items } : {}) });
export const setShare = (id: string, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<ApiResult<{ row: ShareRow }>> => post('share_set', { id, ...o });
export const shareVisits = (id: string): Promise<ApiResult<{ row: ShareRow; visits: ShareVisit[] }>> => post('share_visits', { id });

/** The site the static kinds are published to (docs/sharing.md: `umeway/umeway.github.io`), a path a kind. */
const STATIC_SITE = 'https://umeway.github.io';

/** Whether a kind's shares are published (encrypted, at the next publish) rather than served by the relay per visit. */
export const isStatic = (kind: ShareKind): boolean => shareDelivery(kind) === 'static';

/** A share's link: a live kind's the app's `/s` (`page`) with the token, a static kind's the published site's with
 *  the secret (the fragment: never sent to a server). */
export const linkOf = (r: Pick<ShareRow, 'kind' | 'token' | 'secret'>, page: string): string =>
  isStatic(r.kind) ? `${STATIC_SITE}/${r.kind}/#${r.secret ?? ''}` : shareUrl(page, r.token);

/** The lists the page reads (share_list by kind and ref): the trips page's and the trails'. (The v1 `trip` links,
 *  one a trip, no longer made, aren't listed.) */
const SHARE_LISTS: readonly (readonly [ShareKind, string])[] = [['trips', SHARE_TRIPS_REF], ['trails', SHARE_TRAILS_REF]];

type T = (key: string, vars?: Record<string, string | number>) => string;
/** A kind's name (旅行 · トレイル; a v1 `trip` link's is 旅行's). */
export const kindName = (kind: ShareKind, t: T): string => t(`share.kind.${kind === 'trip' ? 'trips' : kind}`);
/** What a share shows: the trips page, or a `trails` share's picks (trails, photos). */
export function whatOf(r: { kind: ShareKind; items?: ShareItems }, t: T): string {
  if (r.kind !== 'trails') return t('share.what.trips');
  const items = r.items ?? [];
  return t('share.what.trails', { n: items.length, p: items.reduce((n, x) => n + x.pics.length, 0) });
}

/** Every list's shares, the newest first; the first failure if any list failed. */
export async function listAll(): Promise<ApiResult<{ rows: ShareRow[] }>> {
  const got = await Promise.all(SHARE_LISTS.map(([k, r]) => listShares(k, r)));
  const bad = got.find((g) => !g.ok);
  if (bad && !bad.ok) return bad;
  const rows = got.flatMap((g) => (g.ok ? g.rows : []));
  return { ok: true, rows: rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1)) };
}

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
