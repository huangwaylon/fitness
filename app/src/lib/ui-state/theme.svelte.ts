// The scene's look on <html>: data-tod (dawn | day | dusk | night, from the clock), data-season and data-foliage (the
// sea under 島, --sea-flat, follows it). The chrome has one light theme: neither the clock nor the phone's dark mode.
// Rules: ui-state/season.ts. The seasonal preview (ui-state/preview.svelte.ts: せってい's きせつ, `?season=`, `?theme=`)
// shows another season or time of day; `?date=` (time/clock.ts) moves the clock itself.
import { untrack } from 'svelte';
import { minuteNow } from '#lib/time/clock.ts';
import { deriveTheme, themeColor, type Season, type ThemeInput, type ThemeState } from './season.ts';
import { scenePreview } from './preview.svelte.ts';

export type { Season };

export const theme = $state<ThemeState>({
  season: 'spring',
  tod: 'day',
  foliage: 'green'
});

function apply(at: Date, preview: ThemeInput) {
  Object.assign(theme, deriveTheme(at, preview));
  const root = document.documentElement;
  root.dataset.season = theme.season;
  root.dataset.foliage = theme.foliage;
  root.dataset.tod = theme.tod;
  paintTint();
}

/** A sheet's own ground held over the page's (`holdTint`), else null. */
let held: string | null = null;
/** Safari's bars (the address pill, the keyboard's accessory bar ∧ ∨ ✓) are tinted from the page's ground and its
 *  theme-color, not from a sheet over it: a full-screen sheet of another ground (お金's) holds both while it's up, so
 *  they're not the island's paper; the release puts the scene's back. */
export function holdTint(color: string): () => void {
  held = color;
  paintTint();
  return () => {
    if (held !== color) return;
    held = null;
    paintTint();
  };
}
function paintTint() {
  for (const el of [document.documentElement, document.body]) if (el) el.style.backgroundColor = held ?? '';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', held ?? themeColor(theme));
}

/** Follow the clock (at each new minute) and the preview; returns a cleanup function. */
export function startTheme(): () => void {
  apply(minuteNow(), scenePreview()); // before the first paint
  return $effect.root(() => {
    $effect(() => {
      const at = minuteNow(), preview = scenePreview();
      untrack(() => apply(at, preview));
    });
  });
}
