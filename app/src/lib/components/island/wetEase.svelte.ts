// A wet day's darkening (docs/decisions.md "Lights in depth": the 3D island's lights, Island3D `wet`): a change of sky
// on screen eases it over about a minute, as the grey sky and the rain fade (Weather.svelte); the opening sky at once.
import { untrack } from 'svelte';
import { WET } from '#lib/world/weather.ts';
import { weather } from './weatherNow.svelte.ts';

/** In a component's init (its effect): the darkening now, its colour and strength (a getter: reactive where read). */
export function useWetEase(): () => { c: string; a: number } {
  const WET_STEP = 0.06, WET_STEP_MS = 5000, WET_OPENING_MS = 20_000;
  const wetTarget = $derived(weather.sky !== 'clear' ? WET[weather.sky] : null);
  /** The darkening now: the last grey sky's colour and how strong (eased toward wetTarget's). */
  let wetNow = $state<{ c: string; a: number }>(untrack(() => ({ c: wetTarget?.[0] ?? '#FFFFFF', a: wetTarget?.[1] ?? 0 })));
  $effect(() => {
    const to = wetTarget;
    let t: ReturnType<typeof setTimeout> | undefined;
    untrack(() => {
      if (to) wetNow = { c: to[0], a: wetNow.a };
      const goal = to?.[1] ?? 0;
      // the page's first seconds: the sky it opens to, at once
      if (performance.now() < WET_OPENING_MS) return void (wetNow = { c: wetNow.c, a: goal });
      const step = () => {
        const d = goal - wetNow.a;
        wetNow = { c: wetNow.c, a: Math.abs(d) <= WET_STEP ? goal : wetNow.a + Math.sign(d) * WET_STEP };
        if (wetNow.a !== goal) t = setTimeout(step, WET_STEP_MS);
      };
      if (wetNow.a !== goal) step();
    });
    return () => clearTimeout(t);
  });
  return () => wetNow;
}
