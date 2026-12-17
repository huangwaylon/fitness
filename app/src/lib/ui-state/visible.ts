// Shown: neither display: none nor visibility: hidden (a KeptPane kept under another page holds its bar's heading and
// its ‹, visibility: hidden: checkVisibility() alone passes them, 66ad564e6). The levels' (levels.svelte.ts: the
// heading a push focuses) and Sheet's (its Esc's ‹) one test, apart so Sheet carries nothing more.
export const visible = (el: Element): boolean => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) ?? (el as HTMLElement).offsetParent !== null;
