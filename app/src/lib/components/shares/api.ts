// 共有's member side (docs/sharing.md "UI"): the relay's share actions (online only, never queued: a share is made,
// listed and changed while connected), every kind's shares in one list, a share's link, and share / copy
// (navigator.share where there is one, a cancel no failure; else the clipboard). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import { shareDelivery, type ShareItems, type ShareKind, type SharePreset, type ShareRow, type ShareVisit } from '#lib/contract/share.ts';
import { TRIP_META } from '#lib/travel/trips/meta.ts';
import type { Locale } from '#lib/i18n/index.ts';
import { pick } from '../travel/text.ts';

/** The visitor's page for a token: `page` (the app's `/s`, absolute) and the token in the fragment (never sent to
 *  Pages, never in a Referer). */
export const shareUrl = (page: string, token: string): string => `${page}#${token}`;

export const listShares = (kind: ShareKind, ref: string): Promise<ApiResult<{ rows: ShareRow[] }>> => post('share_list', { kind, ref });
/** `items`: a static kind's picks (required there, never sent for a live kind). */
export const makeShare = (kind: ShareKind, ref: string, days: SharePreset, label: string, items?: ShareItems): Promise<ApiResult<{ row: ShareRow }>> =>
  post('share_make', { kind, ref, days, ...(label.trim() ? { label: label.trim() } : {}), ...(items && isStatic(kind) ? { items } : {}) });
export const setShare = (id: string, o: { days?: SharePreset; label?: string; off?: boolean; items?: ShareItems }): Promise<ApiResult<{ row: ShareRow }>> => post('share_set', { id, ...o });
export const shareVisits = (id: string): Promise<ApiResult<{ row: ShareRow; visits: ShareVisit[] }>> => post('share_visits', { id });
/** 公開する: the static kinds' publish started now (the relay's `share_publish`, at most one a minute). */
export const publishNow = (): Promise<ApiResult<object>> => post('share_publish');

/** The site the static kinds are published to (docs/sharing.md: `umeway/umeway.github.io`), a path a kind. */
const STATIC_SITE = 'https://umeway.github.io';

/** Whether a kind's shares are published (encrypted, at the next publish) rather than served by the relay per visit. */
export const isStatic = (kind: ShareKind): boolean => shareDelivery(kind) === 'static';

/** A share's link: a live kind's the app's `/s` (`page`) with the token, a static kind's the published site's with
 *  the secret (the fragment: never sent to a server). */
export const linkOf = (r: Pick<ShareRow, 'kind' | 'token' | 'secret'>, page: string): string =>
  isStatic(r.kind) ? `${STATIC_SITE}/${r.kind}/#${r.secret ?? ''}` : shareUrl(page, r.token);

type T = (key: string, vars?: Record<string, string | number>) => string;
/** A kind's name (旅行 · トレイル; a v1 `trip` link's is 旅行's). */
export const kindName = (kind: ShareKind, t: T): string => t(`share.kind.${kind === 'trip' ? 'trips' : kind}`);
/** A v1 `trip` link's trip by name (TRIP_META's title), '' for any other. */
const tripOf = (r: { kind: ShareKind; ref?: string }, locale: Locale): string => (r.kind === 'trip' ? pick(TRIP_META.find((m) => m.id === r.ref)?.title, locale) : '');
/** A share's kind as its card says it: a v1 `trip` link's with its trip (旅行 · 沖縄). */
export const kindLabel = (r: { kind: ShareKind; ref?: string }, t: T, locale: Locale): string => [kindName(r.kind, t), tripOf(r, locale)].filter(Boolean).join(' · ');
/** What a share shows: the trips page, a v1 link's one trip, or a `trails` share's trails (with their photos). */
export function whatOf(r: { kind: ShareKind; ref?: string; items?: ShareItems }, t: T, locale: Locale): string {
  if (r.kind === 'trails') return t('share.what.trails', { n: r.items?.length ?? 0 });
  const trip = tripOf(r, locale);
  return trip ? t('share.what.trip', { trip }) : t('share.what.trips');
}

/** Every share of every kind (`share_list {}`), the newest first (the relay's order). */
export const listAll = (): Promise<ApiResult<{ rows: ShareRow[] }>> => post('share_list', {});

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
