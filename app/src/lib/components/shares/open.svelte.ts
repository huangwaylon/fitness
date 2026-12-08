// 共有's always-loaded part (docs/sharing.md "The 共有 page"): its sheet, a lazySheet (the chunk with the page and its strings;
// the trails' picker behind another), opened over whatever is up: りょこう's share disc, トレイル's, 設定's row.
//   openShares('trips')   the list; a new share starts on that kind
//   openShares()          the list (設定's)
// Never a menu tile (the fixed tile grid).
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';
import type { ShareKind } from '#lib/contract/share.ts';

/** Its show's arg: the kind a new share starts on (null: the first a member can make). */
export const sharesSheet = lazySheet<ShareKind | null>(() => import('./SharesSheet.svelte'));

export const openShares = (kind: ShareKind | null = null): void => sharesSheet.show(kind);
