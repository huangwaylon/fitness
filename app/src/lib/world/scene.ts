// Island scene data (design.md "Island scene"): sizes and season tables. Where things stand is world.ts (the rolling
// world's coordinates); this keeps what every scene shares besides: the unit helpers, the sizes measured against the
// villager (NH's scale), the wild flowers' and the hedge's species by season, the fruit's spots around a tree, the dated events.
import type { Season } from '#lib/ui-state/theme.svelte.ts';
import type { BushId, FlowerId, FlowerKind } from '#lib/art.ts';
import { jst } from '#lib/time/clock.ts';

/** World units → CSS length (relative to the stage's width: 390 units across at the pivot; the stage is the container). */
export const u = (n: number): string => `${((n * 100) / 390).toFixed(3)}cqw`;

export type Tod = 'dawn' | 'day' | 'dusk' | 'night';

/** One goal tree per person: a plain official hardwood of the season (world.ts GOAL_TREES), NH hardwood ≈ 1.5 × a
 *  villager tall. Today's four fruits hang in its canopy (TREE_FRUIT) and drop to the ground in front of the trunk once
 *  met (FRUIT_SPOTS). */
export const TREE = { h: 120 } as const;
/** The seasonal hardwood renders are 329 × 409 (summer 509 × 640: the same shape). */
export const OAK_AR = 329 / 409;
/** Fruit hanging in the canopy, 🍐 🍑 🍒 🍎 left to right (RING_FRUITS order): [dx, up] of each item's centre from the
 *  trunk base (units across, units up), on the canopy's lower front like NH's three, in a loose arc. */
export const TREE_FRUIT: [number, number][] = [[-27, 56], [-10, 68], [10, 62], [27, 54]];
/** A hanging fruit is a little smaller than one on the ground (the canopy is further back). */
export const TREE_FRUIT_U = 20;
/** Fruit on the ground, once met: [dx, dz] from the trunk base (dz < 0: in front of it), in a fixed arc, 🍐 🍑 🍒 🍎
 *  left to right, 20u apart, leaning FRUIT_LEAN u out from the island's middle. */
export const FRUIT_SPOTS: [number, number][] = [[-30, -8], [-10, -16], [10, -16], [30, -8]];
export const FRUIT_LEAN = 8;
/** A goal tree's fruit row's lean (u across): out from the island's middle `mid` (site.midX), the left tree's left. */
export const fruitLean = (x: number, mid: number): number => (x < mid ? -FRUIT_LEAN : FRUIT_LEAN);
/** Ground item size in u: NH dropped fruit ≈ 0.3 × a villager (≈ half a tile). */
export const FRUIT_U = 24;
/** Villagers (the scale's reference): 80u tall. */
export const VILLAGER = { h: 80 } as const;
/** A character's feet and head (charInView: one array, not one a call; it runs for each figure every frame). */
const LIFTS = [0, VILLAGER.h * 1.3] as const;
/** A character at (x, z) on a w × h px screen or near it: its feet or its head inside, with a margin of a finger and
 *  its height round it (the bend drops the far ones: their head may show over the horizon). The 3D island poses only
 *  these (Island3D `seen`), and draws at the full rate only for these walking (IslandScene anyMoving). */
export function charInView<A extends { sx: number; sy: number; k: number; depth: number }>(p: { at(x: number, z: number, lift: number, out?: A): A }, x: number, z: number, w: number, h: number, out: A): boolean {
  for (const lift of LIFTS) {
    const q = p.at(x, z, lift, out), m = 40 + q.k * VILLAGER.h;
    if (q.depth > 1 && q.sx > -m && q.sx < w + m && q.sy > -m && q.sy < h + m) return true;
  }
  return false;
}
/** A hedge bush ≈ 0.5 × a villager. */
export const BUSH_U = 40;

/** The hedge's species of the month (NH flowering seasons, northern hemisphere): one species per hedge,
 *  its two colours alternating (how NH players plant a tidy hedge). Spring azaleas, June hydrangeas,
 *  Jul–Aug hibiscus, Sep–Oct tea olive, Nov–Dec holly, Jan–Mar camellias. */
export function hedgePair(month: number): [BushId, BushId] {
  if (month >= 4 && month <= 5) return ['pink-azalea', 'white-azalea'];
  if (month === 6) return ['blue-hydrangea', 'pink-hydrangea'];
  if (month >= 7 && month <= 8) return ['red-hibiscus', 'yellow-hibiscus'];
  if (month >= 9 && month <= 10) return ['orange-tea-olive', 'yellow-tea-olive'];
  if (month >= 11) return ['holly', 'holly'];
  return ['pink-camellia', 'red-camellia'];
}

/** The cedar's and the campsite's snowy looks (NH's own snowy models: scripts/models.ts; the other renders' -winter
 *  looks Scenery picks itself). */
const WINTER_ART: Record<string, string> = { 'trees/cedar': 'trees/cedar-winter', 'deco/campsite': 'deco/campsite-winter' };
/** A scenery key resolved for the day: the month's bushes (`month-bush-a|b`: hedgePair), the winter look of a cedar
 *  or a building. */
export function sceneryKey(key: string, season: Season, month: number): string {
  if (key === 'month-bush-a' || key === 'month-bush-b') return `bushes/${hedgePair(month)[key.endsWith('a') ? 0 : 1]}`;
  return (season === 'winter' && WINTER_ART[key]) || key;
}
/** The fires (the campfire by the tent): lit at dusk and night (the DOM's flames, the 3D island's flame cards, glow
 *  and light), and where the flames sit: a share of the fire's height. */
export const FIRE_AT: Record<string, number> = { 'deco/campfire': 0.42 };
/** The lamps that glow at night (the 3D island's lights: Island3D), and where the light hangs: a share of the lamp's
 *  height. */
export const GLOW_AT: Record<string, number> = { 'deco/streetlamp': 0.9, 'deco/garden-lantern': 0.62, 'deco/garden-lantern-white': 0.62 };

/** The wild flowers' kinds by season (world.ts FLOWERS: a clump is one kind, clumps take the list in turn), NH's
 *  flowers blooming in their months: spring tulips and hyacinths, summer lilies and roses, autumn cosmos and mums,
 *  winter pansies and windflowers (NH's flowers bloom on under the snow). A flower ≈ 0.4 × a villager. */
export const WILD: Record<Season, readonly FlowerId[]> = {
  spring: ['red-tulips', 'white-hyacinths', 'yellow-tulips', 'pink-hyacinths', 'white-tulips', 'purple-hyacinths', 'pink-tulips'],
  summer: ['white-lilies', 'red-roses', 'orange-lilies', 'white-roses', 'pink-lilies', 'yellow-lilies', 'pink-roses'],
  autumn: ['pink-cosmos', 'yellow-mums', 'white-cosmos', 'purple-mums', 'red-cosmos', 'white-mums', 'yellow-cosmos', 'red-mums'],
  winter: ['white-pansies', 'red-windflowers', 'yellow-pansies', 'purple-windflowers', 'orange-pansies', 'white-windflowers', 'red-pansies']
};
/** A wild flower's kind this season (its clump's). */
export const wildFlower = (f: { clump: number }, season: Season): FlowerId => WILD[season][f.clump % WILD[season].length];
export const FLOWER_U = 30;
/** Per-kind height (pansies, windflowers and mums grow low, lilies tall). */
const KIND_SCALE: Partial<Record<FlowerKind, number>> = { pansies: 0.8, windflowers: 0.86, mums: 0.92, lilies: 1.06 };
export const flowerScale = (id: FlowerId): number => KIND_SCALE[id.slice(id.indexOf('-') + 1) as FlowerKind] ?? 1;
/** NH's flower model's width as a share of its height, by kind (world3d/assets.json's bounds: every colour of a kind
 *  the same clump; scenery.test holds them to it). */
const KIND_WIDE: Record<FlowerKind, number> = { tulips: 1.49, roses: 1.54, cosmos: 1.57, mums: 1.54, lilies: 1.2, pansies: 2.2, hyacinths: 1.22, windflowers: 1.65 };
/** A flower's 3D model as the island draws it (u): its height (0.8 of its tap area's: FLOWER_U × flowerScale) and its
 *  width. */
export const flowerModel = (id: FlowerId): { h: number; w: number } => {
  const h = FLOWER_U * 0.8 * flowerScale(id);
  return { h, w: h * KIND_WIDE[id.slice(id.indexOf('-') + 1) as FlowerKind] };
};

/** Halloween's pumpkins, 22u. */
export const PUMPKIN_U = 22;

/** Japan-date events (design.md "Particles and events"). */
export interface Events {
  cherry: boolean;
  maple: boolean;
  toyDay: boolean;
}
/** (The fireworks keep their own schedule: fireworks.ts.) `shown`: the seasonal preview's event. */
export function eventsAt(d: Date, shown: string | null = null): Events {
  const { month: m, day } = jst(d);
  return {
    cherry: shown === 'cherry' || (!shown && m === 4 && day <= 10),
    maple: shown === 'maple' || (!shown && m === 11 && day >= 16 && day <= 25),
    toyDay: shown === 'toy-day' || (!shown && m === 12 && day === 24)
  };
}
