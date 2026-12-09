// The e2e's hooks on the island (window.__world: testMode.ts testHooks, never on a live phone): where things are, the
// island's places as it has them now, a camera or a villager put somewhere, the two-phone harness's changes straight
// into the shared world and its canonical forms. IslandScene hands in what's its own (HookCtx); the rest is read here.
import type { LocalDate, Who } from '#lib/types.ts';
import { actorOf, castMe, islandActors, whoOf, type VillagerActor } from '#lib/ui-state/cast.ts';
import { beachedAt } from '#lib/world/visitors.ts';
import { CAMS, CENTRE_STAGE, HOMES, freshWhere, surfaceAt, BUILDINGS, LAWN_SPOTS, type BuildingId } from '#lib/world/world.ts';
import * as W from '#lib/world/world.ts';
import { doorAt, outOf } from '#lib/world/buildings.ts';
import { buildingAt, walkNav } from '#lib/world/nav.ts';
import { walkGeo, walkable } from '#lib/world/walkGraph.ts';
import { weedsAt } from '#lib/world/care.ts';
import { mushroomSpots } from '#lib/world/mushrooms.ts';
import { landing, perches } from '#lib/world/critterBits.ts';
import { digSpots, spotsOn } from '#lib/world/beach.ts';
import { hooksOn, islandSeed } from '#lib/world/devHooks.ts';
import { canonical, hash } from '#lib/sync/world-day.ts';
import { jst } from '#lib/time/clock.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { decor } from '#lib/store/decor.svelte.ts';
import { layout as islandLayout } from '#lib/store/layout.svelte.ts';
import { actors, eventsQuiet, livePos, place } from '../motion/director.svelte.ts';
import type { World } from './camera.svelte.ts';
import { site } from './site.svelte.ts';
import { kkSpot } from './kkSlider.ts';
import { giftTreesOn } from './treeGifts.ts';
import { wander } from './avatar.ts';
import { things3 } from '../world3d/things3.ts';

/** What the hooks read of the scene's own. */
export interface HookCtx {
  world: World;
  /** The opening beats under way (islandLife.svelte.ts). */
  opening(): boolean;
  /** Put the camera at z at once. */
  goTo(z: number): void;
  /** The 3D island's camera ends, or null before it's up. */
  limits(): { min: number; max: number } | null;
  /** The day and the minute's clock (ms). */
  today(): LocalDate;
  clock(): Date;
  /** The seat a villager is on (its spot's name), or null; in the tent. */
  seated(id: VillagerActor): string | null;
  inTent(id: VillagerActor): boolean;
  /** A villager as shown (probe.ts Actor less `v3`). */
  actor(id: VillagerActor): Record<string, unknown>;
  /** When each of the partner's changes arrived here (by kind and id). */
  heard(): Record<string, number>;
  /** The relay in use (the live one, the demo's), for its counters. */
  relay(): { metrics?(): unknown; status(): unknown } | null;
}

const VILLAGERS = ['mine', 'partner', 'third'] as const;

/** The decorations as both phones must have them (the two-phone harness): each item's id, kind, spot and facing. */
const decorCanon = () => JSON.stringify([...decor.items].sort((p, q) => (p.id < q.id ? -1 : 1)).map((p) => [p.id, p.item, p.x, p.z, p.f]));

/** The hooks (set on window.__world by the scene), and the villagers as shown (things3 probe 'actors': Island3D's
 *  __world3d.actor); `drop` takes them off. */
export function worldHooks(c: HookCtx): { hooks: Record<string, unknown>; drop(): void } {
  const { world } = c;
  things3(world).probes.set('actors', () => Object.fromEntries(VILLAGERS.map((id) => [id, c.actor(id)])));
  const hooks: Record<string, unknown> = {
    cam: () => world.view.camZ, idle: () => world.idle(), perf: world.perf,
    /** The opening beats are over: none to come, no event playing or queued (idle life may still wander). */
    quiet: () => !c.opening() && eventsQuiet(),
    /** The partner sets off on a one-stop outing now (false: it can't yet: the opening beats, someone else out, the
     *  island's targets not placed). The e2e's, after it has read where the partner stands. */
    wander: () => wander('partner', 1),
    /** Put the camera at z at once (e2e). */
    go: (z: number) => c.goTo(z),
    at: (x: number, z: number) => world.clientAt(x, z),
    /** Put my villager (or another actor: a visitor) at a world point (e2e: the depth order, a speaker moving). */
    put: (x: number, z: number, id: Parameters<typeof place>[0] = 'mine') => (place(id, x, z), world.kick()),
    /** An actor's feet now (e2e). */
    feet: (id: Parameters<typeof livePos>[0]) => livePos(id),
    /** My villager's feet now (e2e: tap-to-walk). */
    mine: () => livePos('mine'),
    /** The partner's villager's feet now (e2e: the shared world). */
    partner: () => livePos('partner'),
    /** The seat a villager is on (its spot's name: world.ts SEATS), or null (e2e: sitting). */
    seated: (id: VillagerActor) => c.seated(id),
    /** Anyone's villager's feet now (A, B or G), null when it's in the tent (e2e: the guest). */
    who: (w: Who) => (!c.inTent(actorOf(w)) ? livePos(actorOf(w)) : null),
    /** The camera's two ends for this screen (まえ, おく: the 3D island's; world.ts CAMS before it's up). */
    stops: () => ((l) => (world.three && l ? [l.min, l.max] : [CAMS.mae, CAMS.oku]))(c.limits()),
    /** The island on its layout (site.svelte.ts): whether it reads it, and where its doors, homes and centre stage are
     *  (e2e: the long island). */
    site: () => ({ on: site.on, doors: Object.fromEntries(BUILDINGS.map((b) => [b.id, doorAt(b.id)])), homes: HOMES, stage: CENTRE_STAGE, named: walkNav().named, grass: LAWN_SPOTS }),
    /** Where a villager (mine, or `who`'s) steps out of a building's door (buildings.ts outOf). */
    exit: (id: BuildingId, who: Who = castMe()) => outOf(id, who),
    /** What the ground is at a world point and the water a cast there lands in (world.ts: the layout's when on). */
    ground: (x: number, z: number) => ({ surface: surfaceAt(x, z), fresh: freshWhere(x, z) }),
    /** world.ts's places as the island has them now (the layout's when on): the e2e's, never world.ts's imported. */
    geo: () => ({
      CAMS: W.CAMS, SHORE_Z: W.SHORE_Z, POND: W.POND, CENTRE_STAGE: W.CENTRE_STAGE, ARCH: W.ARCH, CAKE: W.CAKE, HOMES: W.HOMES, SEATS: W.SEATS,
      BUILDINGS: W.BUILDINGS, FLOWERS: W.FLOWERS, SCENERY: W.SCENERY, DECOR_SLOTS: W.DECOR_SLOTS, CLIFF: W.CLIFF, RIVER: W.RIVER, RIVER_BEND: W.RIVER_BEND, PONDS: W.PONDS,
      GIFT_TREES: giftTreesOn(c.today(), islandSeed()), BEACHED: beachedAt(site.layout, c.today(), islandSeed())
    }),
    /** Whether (x, z) is open ground a tap there walks to (e2e: a spot for a tap-walk): walkable, `away` u from
     *  today's weeds, dig spots and mushrooms, 30 from the scenery's and the decor's tap areas, 32 from a flower (a thumb-sized tap area far up the screen),
     *  a thumb (20 u) off a building's footprint (a tap at its foot knocks at its door, and its model's eaves reach past it: a wide one's edge
     *  is far from its middle), and out of a finger's slack of any water (critterBits.ts landing: a tap there casts). */
    free: (x: number, z: number, away = 45) => {
      const today = c.today(), t = jst(c.clock()), ms = (t.hour * 60 + t.minute) * 60_000, seed = islandSeed();
      const near = (ps: readonly (readonly [number, number])[], d: number) => ps.some(([px, pz]) => Math.hypot(px - x, pz - z) < d);
      return walkable(walkGeo(), x, z) && !landing(x, z) && !([[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]] as const).some(([dx, dz]) => buildingAt(x + dx, z + dz)) && !near([...weedsAt(today, ms, seed).map((w) => [w.x, w.y] as const), ...digSpots(today, new Set(), seed).map((d) => [d.x, d.y] as const), ...mushroomSpots()], away)
        && !near([...W.SCENERY, ...W.DECOR_SLOTS].map((t) => [t.x, t.z] as const), 30) && !near([W.ROCK, W.TAPE_DECK, ...W.BUILDINGS.map((b) => [b.x, b.z + b.depth / 2] as const)], 40)
        && !near(((s) => (s ? [[s.x, s.z] as const] : []))(site.layout && kkSpot(site.layout)), 40)
        && !near(W.FLOWERS.map((f) => [f.x, f.z] as const), 32);
    },
    /** The trunks a bug perches on (critterBits.ts perches: the island's trees as they stand) and the ground's height
     *  at a point (the layout's): the e2e's bug on its bark. */
    perches: (palm: boolean) => perches(palm),
    height: async (x: number, z: number) => (await import('#lib/layout/height.ts')).heightAt(site.layout ?? islandLayout.current, x, z),
    /** Today's weed and dig spots (beach.ts spotsOn: the layout's open grass when on). */
    spots: () => spotsOn(c.today(), islandSeed()),
    /** The island as both phones must have it (e2e: the two-phone checks): the shared day's canonical hash, and each
     *  person's villager (where it stands, rounded, and whether it dozes). */
    state: () => ({
      day: hash(canonical(shared.day)),
      decor: hash(decorCanon()),
      villagers: Object.fromEntries(VILLAGERS.map((id) => {
        const [x, z] = livePos(id);
        return [whoOf(id), { x: Math.round(x), z: Math.round(z), asleep: actors[id].asleep, walking: actors[id].walking, life: islandActors().includes(id) }];
      }))
    }),
    ...(hooksOn() ? {
      /** A change of mine straight into the shared world (e2e: the two-phone harness), and when each of the
       *  partner's arrived here (Date.now(), by kind and id), and the socket's counters. */
      share: (i: Parameters<typeof shared.share>[0]) => shared.share(i).fresh,
      heard: () => c.heard(),
      /** The shared day's canonical form (what `state().day` hashes). */
      canon: () => canonical(shared.day),
      /** A decoration set (placed or moved) or removed straight into the layout, and the layout's canonical form. */
      decorSet: (p: Parameters<typeof decor.set>[0]) => decor.set(p),
      decorRemove: (id: string) => decor.remove(id),
      decorCanon: () => decorCanon(),
      /** Layout ops of mine straight into the layout (its stamp first: `layoutStamp()`), and the merged ops. */
      layoutApply: (ops: Parameters<typeof islandLayout.apply>[0]) => islandLayout.apply(ops).length,
      layoutStamp: () => islandLayout.stamp(),
      metrics: () => c.relay()?.metrics?.() ?? null,
      status: () => c.relay()?.status() ?? null
    } : {})
  };
  return { hooks, drop: () => void things3(world).probes.delete('actors') };
}
