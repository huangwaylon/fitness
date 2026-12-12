// The night sky's shooting stars (stars.ts, NH's star hours; a meteor shower's night: meteor.ts): a quick streak
// through the sky clear of every control, never over the island, and the wish's moment after it (SceneTaps' sky tap).
import { addDays } from '#lib/time/dates.ts';
import { dayKey, jst, minuteNow } from '#lib/time/clock.ts';
import { hook, islandSeed } from '#lib/world/devHooks.ts';
import { STREAK_MS, WISH_MS, inStarHours, nextShowerMs, showerPlan, streakPath } from '#lib/world/stars.ts';
import { nextStarMs, showerAt } from '#lib/world/meteor.ts';
import { scenePreview } from '#lib/ui-state/preview.svelte.ts';
import type { World } from './camera.svelte.ts';
import { guardsU, stageGeo } from './placement.ts';
import { sceneSfx } from './sceneTaps.ts';
import { weather } from './weatherNow.svelte.ts';

/** In a component's init (its effects): the scene, the island, SceneTaps' flourish in the sky and timers; the streak
 *  now (a sky tap within its WISH_MS makes a wish). */
export function useStarShower(o: {
  scene: () => HTMLElement | undefined;
  w: World;
  spawn: (f: { kind: 'shoot'; x: number; y: number; a: number; len: number }, ms: number) => void;
  later: (fn: () => void, ms: number) => void;
  enabled: () => boolean;
  night: () => boolean;
}) {
  const { w, spawn, later } = o;
  let streak: { until: number; wished: boolean } | null = null;
  /** NH's shooting star: a quick white streak falling to the lower left through the night sky, its whole path inside
   *  the sky (under the status bar, above the camera's live horizon, data-horizon) and clear of every control (the
   *  dumbbell, the bowl, the leaf menu, the sync chip). It stays in the background: never over the island (the user,
   *  2026-11-25), so a view with only a sliver of sky has none (streakPath: null; the shower's next simply comes). */
  function shootingStar() {
    const scene = o.scene(), g = stageGeo(scene);
    const band = scene?.querySelector('.band')?.getBoundingClientRect();
    if (!g || !band) return;
    const r = g.r, s = scene!.getBoundingClientRect();
    // in stage px (the stage is the whole viewport: the sky is its top, down to the horizon)
    const sky = { x0: s.left - r.left + 8, x1: s.right - r.left - 8, y0: band.top - r.top + 6, y1: w.view.horizon - 14 };
    const avoid = guardsU(g, 4).map((b) => ({ x0: b.x0 / g.k, x1: b.x1 / g.k, y0: b.y0 / g.k, y1: b.y1 / g.k }));
    const path = streakPath(sky, avoid, Math.random);
    if (!path) return;
    spawn({ kind: 'shoot', x: path.x, y: path.y, a: path.angle, len: path.len }, STREAK_MS + 100);
    streak = { until: performance.now() + WISH_MS, wished: false };
    sceneSfx('shooting-star');
    // a visitor watching the sky looks up at it (Celeste points: visitor.svelte.ts)
    scene?.dispatchEvent(new CustomEvent('island:star', { detail: { x: path.x } }));
  }

  // The night sky's shooting stars (stars.ts): on a clear night (no rain or snow: weatherNow.svelte.ts) (NH's star hours) a shower every 3–8 minutes of
  // on-screen night, the first soon after the night sky shows; on a meteor shower's night (meteor.ts, Celeste's) one
  // every 3–8 s. Not while covered or hidden (the countdown holds). A star with no sky to fall in (a view that's nearly
  // all island) is skipped, not saved up: the next comes on its own time.
  const seed = islandSeed();
  const shower = $derived.by(() => {
    const c = minuteNow(), date = dayKey(c);
    return showerAt(date, addDays(date, -1), jst(c).hour, seed, scenePreview().event === 'shower');
  });
  $effect(() => {
    if (!o.night() || !shower || !o.enabled()) return;
    let id: ReturnType<typeof setTimeout>;
    const arm = () => {
      id = setTimeout(() => {
        if (o.enabled()) shootingStar();
        arm();
      }, nextStarMs());
    };
    arm();
    return () => clearTimeout(id);
  });
  const starHours = $derived(inStarHours(jst(minuteNow()).hour));
  /** `?stars=none` (dev or test mode; the e2e's ambient life off): no ordinary night's showers (a meteor shower's still
   *  comes). */
  const noStars = hook('stars') === 'none';
  let showerIn = nextShowerMs(Math.random, true);
  $effect(() => {
    if (noStars || !o.night() || shower || !starHours || weather.sky !== 'clear' || !o.enabled()) return;
    let started = performance.now();
    let id: ReturnType<typeof setTimeout>;
    const arm = () => {
      started = performance.now();
      id = setTimeout(() => {
        for (const at of showerPlan(Math.random)) later(() => o.enabled() && shootingStar(), at);
        showerIn = nextShowerMs(Math.random);
        arm();
      }, showerIn);
    };
    arm();
    return () => {
      clearTimeout(id);
      showerIn = Math.max(1000, showerIn - (performance.now() - started));
    };
  });
  return { streak: () => streak };
}
