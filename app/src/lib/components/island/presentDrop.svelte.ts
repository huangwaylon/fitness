// NH's balloon present, shot down (balloon.svelte.ts sends `island:present`): it falls along a short floaty arc to the
// spot Balloon chose (presentLanding.ts), drawn in 3D, and lands with a sparkle among the day's finds (finds.svelte.ts).
import { untrack } from 'svelte';
import { minuteNow } from '#lib/time/clock.ts';
import { eggTime, eventNow } from '#lib/world/events.ts';
import { eggInBalloon } from '#lib/world/eggs.ts';
import { findArt } from '#lib/world/beach.ts';
import { RIG, fallAt } from '#lib/world/balloonFlight.ts';
import { thing } from '../world3d/things3.ts';
import type { World } from './camera.svelte.ts';
import type { Finds } from './finds.svelte.ts';
import { sceneSfx } from './sceneTaps.ts';
import { fx3d } from './to3d.svelte.ts';

type P3 = readonly [number, number, number];
interface Drop { id: number; from: P3; to: P3; t0: number; ms: number; art: string; m3: { key: string; id: string; pitch: number; size: number } }

/** The `island:present` listener (SceneTaps': its scene's), in a component's init (its falling presents' $effect). */
export function usePresentDrop(o: { w: World; enabled: () => boolean; finds: () => Finds | null | undefined; later: (fn: () => void, ms: number) => void }) {
  const { w, later } = o;
  let seq = 0;
  let drops = $state<Drop[]>([]);
  /** A balloon's present lies this big (u). */
  const PRESENT_U = 30;
  function present(e: Event) {
    const d = (e as CustomEvent<{ from: P3; to: P3 | null; ms: number }>).detail;
    if (!d?.to || !o.enabled()) return;
    const id = ++seq, to = d.to;
    // Bunny Day's celebrations: now and then the balloon carried NH's sky egg instead of its present
    const egg = eggTime(eventNow(minuteNow())) && eggInBalloon();
    const art = egg ? findArt('sky-egg') : 'deco/present';
    drops = [...drops.slice(-1), { id, from: d.from, to, t0: performance.now(), ms: d.ms, art, m3: { key: art, id: `drop-${id}`, pitch: 0, size: GIFT_K } }];
    sceneSfx('present');
    // (frames while it falls)
    later(w.moveStart('present'), d.ms + 100);
    // landed: it lies there among the day's finds until it's picked up, with a sparkle and a smaller one
    later(() => o.finds()?.present(to[0], to[2], art, PRESENT_U), d.ms);
    later(() => fx3d('sparkle', to[0], to[2], PRESENT_U * 0.8), d.ms + 50);
    later(() => fx3d('sparkle', to[0], to[2], PRESENT_U * 0.5, { size: 0.6 }), d.ms + 250);
    later(() => (drops = drops.filter((q) => q.id !== id)), d.ms + 400);
  }
  // each falling present on its arc: a things3 thing (its node's live position, no DOM)
  $effect(() => {
    const list = drops;
    return untrack(() => {
      const offs = list.map((p) => thing(w, { x: p.to[0], z: p.to[2], h: 40, live: () => fallNow(p), m3: p.m3 })());
      return () => offs.forEach((off) => off());
    });
  });
  /** The present on the balloon's string is this much of its size on the ground (NH's model, 24u: assets.json). */
  const GIFT_K = RIG.gift / 24;
  /** A falling present's feet now (its node's live position: world x, z, lift), its tumble and its size on its model
   *  (from the string's to the ground's as it falls). */
  function fallNow(p: Drop): readonly [number, number, number] {
    const k = Math.min(1, (performance.now() - p.t0) / p.ms), { at, tilt } = fallAt(p.from, p.to, k);
    p.m3.pitch = tilt;
    p.m3.size = GIFT_K + (1 - GIFT_K) * Math.min(1, k * 1.5);
    return [at[0], at[2], at[1] - w.feetAt(at[0], at[2])];
  }
  return present;
}
