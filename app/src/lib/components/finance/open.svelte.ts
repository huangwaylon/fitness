// お金's always-loaded part (docs/finance.md): the sheet, a lazySheet (its chunk holds the money's code and strings,
// MoneySheet.svelte, and English's strings when お金 is in English: lang.svelte.ts); the menu's tile shows it (a
// member's), the HUD mounts it.
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';

export const moneySheet = lazySheet(() => Promise.all([import('./MoneySheet.svelte'), import('./lang.svelte.ts').then((m) => m.finStrings())]).then(([m]) => m));
