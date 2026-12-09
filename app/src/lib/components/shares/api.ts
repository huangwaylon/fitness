// 共有's member side (docs/sharing.md "The 共有 page"): the relay's share actions (online only, never queued: a share is made,
// listed, changed and deleted while connected; a 削除 held for its 取り消す first), every kind's shares in one list, and share / copy
// (navigator.share where there is one, a cancel no failure; else the clipboard). Plain TS, unit-tested.
import { post, type ApiResult } from '#lib/sync/transport.ts';
import { heldFor, type HeldAct } from '#lib/held.ts';
import { toasts, UNDO_MS } from '#lib/ui-state/toast.svelte.ts';
import type { ShareKind, SharePreset, ShareRow, ShareToday, ShareVisit } from '#lib/contract/share.ts';

/** A new link (`share_make`): its kind, `ref` a calendar's id (trips and trails: none), its expiry, `label` its name
 *  (trimmed; blank: none). @public (components/calendar: its link card's リンクを作成) */
export const makeShare = (o: { kind: ShareKind; ref?: string; days: SharePreset; label?: string }): Promise<ApiResult<{ row: ShareRow }>> =>
  post('share_make', { kind: o.kind, ...(o.ref ? { ref: o.ref } : {}), days: o.days, ...(o.label?.trim() ? { label: o.label.trim() } : {}) });
export const setShare = (id: string, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<ApiResult<{ row: ShareRow }>> => post('share_set', { id, ...o });
export const shareVisits = (id: string): Promise<ApiResult<{ row: ShareRow; visits: ShareVisit[] }>> => post('share_visits', { id });
/** 終了した共有を全部削除 (`share_clear {ids}`): the ended shares the question counted (each deleted only if still ended),
 *  how many went. */
export const clearEnded = (ids: readonly string[]): Promise<ApiResult<{ n: number }>> => post('share_clear', { ids });

/** The shares whose 削除 is held (delHeld): a list read meanwhile leaves them out. */
export const deleting = new Set<string>();
/** 削除 an ended share: held for the banner's UNDO_MS first (取り消す on the banner while held, and while it's touched; the page hiding
 *  sends it then: held.ts heldFor, ui-state/toast.svelte.ts undoBanner), then `share_del {id}` sent, `done` with its answer (a
 *  refusal or offline: the caller puts it back). */
export function delHeld(id: string, done: (r: ApiResult<object>) => void): HeldAct {
  deleting.add(id);
  // (keepalive: it may go as the page does)
  const h = heldFor(UNDO_MS, () => void post('share_del', { id }, { keepalive: true }).then((r) => (deleting.delete(id), done(r))));
  return { ...h, undo: () => h.undo() && (deleting.delete(id), true) };
}

/** The catalog's t (passed in: the tests' own). */
type T = typeof import('#lib/i18n/index.ts').t;
/** A kind's name (旅行 · トレイル). */
export const kindName = (kind: ShareKind, t: T): string => t(`share.kind.${kind}`);
/** What a share shows, a line a kind: the whole trips page, every trail with every photo, or a calendar's 日程調整
 *  (`title`: its calendar's, share_list's `name`). */
export const whatOf = (kind: ShareKind, t: T, title: string | null = null): string => t(`share.what.${kind}`, kind === 'calendar' ? { title: title ?? '' } : undefined);

/** The words of a refusal (i18n keys): past the cap, offline, anything else. */
export interface FailWords { cap?: string; offline?: string; other?: string }
/** An action refused, in words: the cap, offline, else もう一度; `words` another sheet's (a calendar's link: cal.*) or
 *  another act's (a 削除's `other`), each defaulting to 共有's. @public (components/calendar) */
export const failText = (e: { error: string; detail?: string }, t: T, words: FailWords = {}): string =>
  t(e.detail === 'cap' ? (words.cap ?? 'share.cap') : e.error === 'offline' ? (words.offline ?? 'share.offline') : (words.other ?? 'share.saveFailed'));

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

/** 共有's notices docked low, as every sheet's confirmation is (a high banner sits on the title bar and the lead). */
export const LOW = { low: true };
/** The words of a link passed on (i18n keys): copied, or that it couldn't be. */
export interface SentWords { copied: string; failed: string }
const SENT: SentWords = { copied: 'share.copied', failed: 'share.copyFailed' };
/** 共有…: the link to the share sheet (else copied), the outcome said on a low banner: copied, or that it couldn't be
 *  (a share or a cancel says nothing); `words` another sheet's (a calendar's: cal.copied, cal.copyFailed). @public
 *  (components/calendar: LinkCard) */
export async function sendLink(url: string, title: string, t: T, words: SentWords = SENT): Promise<void> {
  const how = await shareOrCopy(url, title);
  if (how === 'copied') toasts.show(t(words.copied), 2600, LOW);
  else if (how === 'failed') toasts.show(t(words.failed), 2600, LOW);
}
/** コピー: the link to the clipboard, said on a low banner (`words` as sendLink's). @public (components/calendar: LinkCard) */
export async function copyLink(url: string, t: T, words: SentWords = SENT): Promise<void> {
  toasts.show(t((await copyUrl(url)) ? words.copied : words.failed), 2600, LOW);
}
