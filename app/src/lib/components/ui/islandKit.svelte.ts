// The island's figures in the kit's shared screens (ui/Toast.svelte's pebble and reaction, ui/NookScreen.svelte's Tom
// Nook and しずえ) and the lasting banner's ✕ (ui/NavButton.svelte): Host and OfficialArt bring the director, the
// sound's cues, the art's manifest, the reactions and the looks, ~23 KB a bare page never draws. Every page's first
// load holds the toasts and the error page, so they never import these: the island's shell binds them (it holds them
// anyway: routes/AppShell.svelte), and a bare page's own route (共有リンク's, ジム's) gives their loader (islandKitParts.ts),
// so they come only when one is drawn. Never the root layout: SvelteKit links the stylesheets of a layout's lazy imports
// into every page's first frame, お金's too. お金 never gets one: nothing here reaches a figure (deps.test.ts).
type Kit = {
  Host: typeof import('../characters/Host.svelte').default;
  OfficialArt: typeof import('../characters/OfficialArt.svelte').default;
  NavButton: typeof import('./NavButton.svelte').default;
};

let kit = $state.raw<Kit | null>(null);
let loader: (() => Promise<Kit>) | null = null;
let asked = false;

/** The figures, once bound or loaded (null till then: the screen draws without them). */
export const islandKit = {
  get current(): Kit | null {
    return kit;
  }
};

/** The shell's own (routes/AppShell.svelte): at hand from the island's first frame. */
export const bindIslandKit = (k: Kit): void => void (kit = k);

/** Where a bare page's figures come from (routes/s, routes/gym: never お金's pages). */
export const islandKitLoader = (load: () => Promise<Kit>): void => void (loader = load);

/** A screen that draws one: loaded now unless bound, on its way, or the page has no loader (a failed load, offline, is
 *  asked for again by the next screen; the screen meanwhile draws without them). */
export function wantIslandKit(): void {
  if (kit || asked || !loader) return;
  asked = true;
  loader().then(
    ({ Host, OfficialArt, NavButton }) => void (kit ??= { Host, OfficialArt, NavButton }),
    () => void (asked = false)
  );
}
