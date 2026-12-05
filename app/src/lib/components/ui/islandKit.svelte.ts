// The island's figures in the kit's shared screens (ui/Toast.svelte's pebble and reaction, ui/NookScreen.svelte's Tom
// Nook and しずえ) and the lasting banner's ✕ (ui/NavButton.svelte): Host and OfficialArt bring the director, the
// sound's cues, the art's manifest, the reactions and the looks, ~23 KB a bare page never draws. Every page's first
// load holds the toasts and the error page, so they never import these: the island's shell binds them (it holds them
// anyway: routes/AppShell.svelte), and a bare page (お金, 共有リンク, ジム) asks for them only when one is drawn.
type Kit = {
  Host: typeof import('../characters/Host.svelte').default;
  OfficialArt: typeof import('../characters/OfficialArt.svelte').default;
  NavButton: typeof import('./NavButton.svelte').default;
};

let kit = $state.raw<Kit | null>(null);
let asked = false;

/** The figures, once bound or loaded (null till then: the screen draws without them). */
export const islandKit = {
  get current(): Kit | null {
    return kit;
  }
};

/** The shell's own (routes/AppShell.svelte): at hand from the island's first frame. */
export const bindIslandKit = (k: Kit): void => void (kit = k);

/** A screen that draws one: loaded now unless bound or on its way (a failed load, offline, is asked for again by the
 *  next screen; the screen meanwhile draws without them). */
export function wantIslandKit(): void {
  if (kit || asked) return;
  asked = true;
  import('./islandKitParts.ts').then(
    ({ Host, OfficialArt, NavButton }) => void (kit ??= { Host, OfficialArt, NavButton }),
    () => void (asked = false)
  );
}
