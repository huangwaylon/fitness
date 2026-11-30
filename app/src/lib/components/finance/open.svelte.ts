// お金's always-loaded part (docs/finance.md): the sheet, a lazySheet (its chunk holds the money's code and strings,
// MoneySheet.svelte); the menu's tile shows it (a member's), the HUD mounts it.
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';

export const moneySheet = lazySheet(() => import('./MoneySheet.svelte'));
