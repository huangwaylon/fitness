// 共有's always-loaded part (docs/sharing.md "The 共有 page"): its sheet, a lazySheet (the chunk with the page and its
// strings). The menu's 共有 tile opens it as a page of its own; a feature's share disc (りょこう's, トレイル's) as a paper
// sheet over that page (✕ back to it: docs/design.md "Navigation").
//   openShares()                the page (the menu's tile)
//   openShares('trips', true)   a paper sheet over 旅行; a new share starts on that kind
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';
import type { ShareKind } from '#lib/contract/share.ts';

/** Its show's arg: the kind a new share starts on (null: the first a member can make), and `over` a feature's page. */
export type SharesAsk = { kind: ShareKind | null; over: boolean };
export const sharesSheet = lazySheet<SharesAsk>(() => import('./SharesSheet.svelte'));

export const openShares = (kind: ShareKind | null = null, over = false): void => sharesSheet.show({ kind, over });
