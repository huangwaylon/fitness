// English Study's always-loaded part (docs/english.md): its sheet, a lazySheet (the chunk with the clips, the lesson
// and the player), opened by the leaf menu's 英語 pill (island/HudMenu.svelte) and mounted by the HUD (island/Hud.svelte).
import { lazySheet } from '#lib/ui-state/lazySheet.svelte.ts';

/** `show('game')`: on すごろく's tab (back from the board's own screen); `show('settings')`: on ⚙ (back from /speech).
 *  None: on the tab it was left on this session (ui-state/tabs.svelte.ts). The sheet takes an ask once (lazySheet take()). */
export const english = lazySheet<'game' | 'settings'>(() => import('./components/EnglishSheet.svelte'));
