// The island's critters (docs/design.md "Critters", "Scene interactions": who comes, fishing, diving, the bugs; the
// rules are critters.ts, fishing.ts, sea.ts, pondFish.ts and critterPath.ts, each header its numbers). This model plays
// them: the slots (ambient life's, island/ambient.ts), a fish shadow off each stretch of the coast (world/coast.ts) and
// in each fresh water (pondFish.ts, its own chunk, with the first such shadow), the bubbles (sea.ts, loaded with the
// first spot) and the bugs (where each: critters.ts bugPlace; a mole cricket under a mound, dug up by a tap; a reared
// tarantula or scorpion charges off at a second tap); the partner's catches played here. The 3D island draws each one
// (world3d/things3.ts: its NH model, moving by critterMotion3d.ts' curves, frame by frame); its net, shovel, splashes
// and rings are fx3d flourishes. No DOM of its own (R4 step 7).
// SceneTaps loads this chunk with the island and routes taps here first (`tap`, client px), a shaken bush (`fromBush`),
// a tap on my villager (`fromVillager`) and the rock (`fromRock`). Covered or hidden: they all leave at once and the
// countdown holds.
//   ?critter=fish | pond | river | mouth | clifftop | <fish id> | <fresh fish id> | <bug id> | none (dev or test mode):
//   one now, staying until caught (the e2e's hook; it comes where the camera can see it if it can, else at its place;
//   `&swim=still`, the e2e's default: a shadow of it never dawdles off its spot; a fish's spot and kind seeded by the
//   hook and the island seed, `&dice=<seed>` another);
//   ?sea=<id>|pearl: a bubble spot; ?flea: a tap on my villager always sends a flea off it.
import { mount } from './mount.svelte.ts';
import { fx3d } from './to3d.svelte.ts';
import { angle, angling, nibbled } from '../world3d/fishing3d.ts';
import { NOTICE_U, cast as castLine, due, pull, step as stepLine, type Around, type Line as MyLine, type Plan, type Step } from '#lib/world/fishing.ts';
import { moveFast, pace, type CritKind } from '../world3d/pace.ts';
import { timers } from './timers.ts';
import { fnv1a as seedOf, pickOne, seeded, shuffle } from '#lib/random.ts';
import { hook, hookFlag, islandSeed } from '#lib/world/devHooks.ts';
import { yieldSky } from './weatherNow.svelte.ts';
import type { Sky } from '#lib/world/weather.ts';
import { untrack } from 'svelte';
import { SHOWN, drawn3, grow, hitSources, inside, type Seen } from './hitbox.ts';
import { flowersOf } from './flowers.svelte.ts';
import { artUrl } from '#lib/art.ts';
import { jst, now } from '#lib/time/clock.ts';
import { slotAt } from './ambient.ts';
import { relayOffset } from './ambientClock.ts';
import { coasts } from '#lib/world/coast.ts';
import { site } from './site.svelte.ts';
import { hitWorld, sceneSfx } from './sceneTaps.ts';
import type { Box } from '#lib/world/geom.ts';
import { clearAt, guardsU, stageGeo } from './placement.ts';
import { loadLines } from './catchLine.ts';
import { findArt } from '#lib/world/beach.ts';
import { partnerTurnTo, sendTo, turnTo } from './avatar.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { caught } from '#lib/sync/world-day.ts';
import type { Who } from '#lib/types.ts';
import type { How } from '#lib/contract/live-protocol.ts';
import { GLIDE_U, STILL, bubblesAt, bugAt, bugPath, fishPath, freeIn, groundOk, inWater, legAt, type BugOpts, type Leg } from './critterPath.ts';
import { tellPartner } from './partnerNews.ts';
import { actors, inMotion, livePos } from '../motion/director.svelte.ts';
import type { DiveItem } from '#lib/world/sea.ts';
import type { World } from './camera.svelte.ts';
import { things3 } from '../world3d/things3.ts';
import { GOAL_TREES, ROCK, SEA_BOX, SHORE_Z } from '#lib/world/world.ts';
import {
  BUGS, bushes, FISH, FRESH, POND_SHADOW, REAR_MS, SEA_SWIM, STAY_MS, bugPlace, bushBug, fleesFrom, freshAreas, shadowLen, fleaJumps, hookItem, netSwing, oddsAt, patches, perch3d, pickFish, stalkTap, swimAt, swimPick, swimmable, type BugId, type FishId, type Patch, type Swim
} from '#lib/world/critters.ts';
import { critterArt, landing, perches, sameWater, type Water } from '#lib/world/critterBits.ts';
import type { PondFishId } from '#lib/world/pondFish.ts';
import type { FreshWhere } from '#lib/world/world.ts';
import { poolOf, type Bug, type Fish, type P3, type Pool, type Shared } from './critterTypes.ts';
import { critterMotion3d } from './critterMotion3d.ts';
import { clamp } from '#lib/math.ts';
import { once } from '#lib/once.ts';
import { claim, nameOf, artOf, verbOf, theirs } from './critterShare.ts';
import { catchPlates } from './critterCatch.ts';
import { critterLines } from './critterLines.svelte.ts';
import { critterProbes } from './critterProbes.svelte.ts';
import { critterVisits } from './critterVisits.svelte.ts';
import { critters3d } from './critters3d.svelte.ts';

/** The critters on island `w`: their effects in a root of their own (SceneTaps loads this chunk after the first load and
 *  calls this once it's in: `stop` with the scene). */
export function useCritters(w: World, o: {
  scene: () => HTMLElement | undefined;
  /** Live, not covered by a sheet, page visible. */
  enabled: () => boolean;
}) {
  const enabled = o.enabled;
  let api!: Critters;
  const stop = $effect.root(() => {

    const rand = Math.random;
    const between = (a: number, b: number) => a + rand() * (b - a);

    /** One shadow off each stretch of coast and one in each fresh water, at most. */
    const none = (): Partial<Record<Pool, Fish | null>> => ({});
    let fishes = $state<Partial<Record<Pool, Fish | null>>>(none());
    /** The shadows here now. */
    const allFish = (): Fish[] => Object.values(fishes).filter((f): f is Fish => !!f);
    // ---------- my line (fishing.ts: its state machine; here, what each of its steps plays) ----------
    /** My line, as the machine has it (null: none out). */
    let line = $state.raw<MyLine | null>(null);
    /** Each line's number (a shadow's darts at an older one stand down), and its rings so far (the landing's, each
     *  nibble's small ring, the bite's splash: a node each). */
    let lineN = 0;
    let rings = $state(0);
    // (the bite's 「！」 is the 3D island's, over my villager's head: world3d/biteMark.ts, from the angler's step)
    /** Why the last tap on water did what it did (the e2e's `__fish.why()`). */
    let why = '';
    // the 3D island's angler (world3d/fishing3d.ts: my 3D villager's rod swings out, tugs at the bite, reels in); a reel
    // stays said till the next cast
    $effect(() => {
      const l = line;
      if (l) angle(l.phase === 'bite' ? 'bite' : l.phase === 'flying' ? 'cast' : 'wait', l);
      else if (angling.phase !== 'reel') angle(null);
      // (the line in without a reel: the critters left, the day ended)
      if (!l) untrack(() => others.tell('off'));
    });
    // gone with the line out (through a door: the phone's socket stays, so the others hear it end), and the others'
    // villagers' rods down (their steps go unheard till I'm back)
    mount(() => () => {
      clearTimeout(tickT);
      if (line) others.tell('off');
      angle(null);
      for (const l of others.all()) if (l) angle(null, undefined, l.slot);
    });
    /** The bugs about (ambient life's two roaming ones, one out of a bush, from under the rock, off a villager), at
     *  most MAX_BUGS. */
    let bugs = $state<Bug[]>([]);
    const MAX_BUGS = 2;
    const isBug = (b: Bug) => bugs.includes(b);
    const dropBug = (b: Bug) => void (isBug(b) && (bugs = bugs.filter((x) => x !== b)));
    /** A spot of bubbles in the sea: something to dive for. */
    let bubbles = $state<{ n: number; item: DiveItem; x: number; z: number; cid?: string } | null>(null);
    /** A dive: the splash, then (a quick one) its shadow darting off, catchable until `until`. */
    let diving = $state<{ n: number; item: DiveItem; x: number; z: number; ax: number; az: number; ms: number; size: number; chase: boolean; until: number; gone: boolean; cid?: string } | null>(null);
    /** The sea creatures' module (world/sea.ts): loaded with the first bubble spot, out of the island's first load. */
    let S: typeof import('#lib/world/sea.ts') | null = null;
    const loadSea = once(() => import('#lib/world/sea.ts').then((m) => (S = m)));
    let seq = 0;
    $effect(() => {
      const list = () => bugs.flatMap((b) => {
        return !b.gone ? [{ box: grow(bugBox(b)), kind: 'bug' }] : [];
      });
      hitSources.add(list);
      return () => void hitSources.delete(list);
    });

    // ---------- timers (all cleared when the critters leave) ----------
    const pending = timers(), later = pending.later;
    function clearAll() {
      pending.clear();
      clearTimeout(tickT);
      fishes = none();
      bugs = [];
      line = bubbles = diving = null;
    }

    // ---------- geometry ----------
    const geo = () => stageGeo(o.scene());
    /** The controls nothing of ours covers (stage units), grown by `pad` u. */
    const guards = (pad: number): Box[] => {
      const g = geo();
      return g ? guardsU(g, pad) : [];
    };
    /** A world point is on screen (inside its edges, below the horizon) and, with `keep`, a box of half-size hw × hh
     *  units round it (at its perspective scale) is clear of every control. */
    function seen(x: number, z: number, lift: number, keep: Box[] | null, hw = 8, hh = 8): boolean {
      const p = w.screenAt(x, z, lift), v = w.view;
      if (!w.inView(x, z, -12)) return false;
      if (p.sy < v.horizon + 6 || p.sy > v.vh - 10 || p.sx < 10 || p.sx > v.vw - 10) return false;
      if (!keep) return true;
      const [ux, uy] = w.screenU(x, z, lift);
      return clearAt(keep, ux, uy, hw * p.scale, hh * p.scale);
    }
    /** A world point in stage units (the catch plate's point). */
    const stageAt = (x: number, z: number, lift = 0) => {
      const [sx, sy] = w.screenU(x, z, lift);
      return { x: sx, y: sy };
    };
    function freeSwim(a: Swim, ok: (x: number, z: number) => boolean, r = rand): { x: number; z: number } | null {
      for (let i = 0; i < 40; i++) {
        const p = swimPick(a, r);
        if (ok(p.x, p.z)) return p;
      }
      return null;
    }
    /** A shadow's length (u): NH's sizes 1–6 (critters.ts SHADOW_U); the eels' thin shadow is long; smaller in fresh water. */
    const sizeU = (f: Fish) => shadowLen(f.size, f.shape) * (f.water === 'sea' ? 1 : POND_SHADOW);
    /** Where a shadow may swim to now: in its water, on screen, clear of the controls. */
    const swimOk = (f: { water: Water; size: number; shape?: 'narrow' | 'fin' }, keep: Box[]) => (x: number, z: number) =>
      inWater(f.water, x, z) && seen(x, z, 0, keep, sizeU(f as Fish) / 2, 4);
    /** The swim patches of a water whose middle is on screen. */
    /** (`?coast=front|back|left|right`, dev or test mode: a hook's sea shadow off that side of the island) */
    const coastSide = hook('coast');
    const areasOf = (water: Water): Swim[] =>
      water === 'sea' ? coasts().filter((c) => !coastSide || c.side === coastSide).map((c) => c.area) : freshAreas(water);
    const inViewArea = (a: Swim) => a.tiles
      ? a.tiles.some(([x, z], i) => i % 3 === 0 && w.inView(x, z, -16))
      : [0, -0.7, 0.7].some((s) => [0, -0.8, 0.8].some((t) => { const p = swimAt(a, s, t); return w.inView(p.x, p.z, -16); }));


    function preload(key: string) {
      const url = artUrl(key);
      if (url) new Image().src = url;
    }

    // ---------- fish ----------
    /** The fresh-water fish table: its own chunk, fetched with the first fresh-water shadow (a failed fetch let go of:
     *  the next shadow asks again, as loadSea does). */
    const loadPond = once(() => import('#lib/world/pondFish.ts'));

    /** A shadow in `water`, `want` being one of its fish: a shared one (`o.path`) where its seed puts it, wherever that is
     *  (drawn when the camera sees it); else (a dev hook's) where the camera can see it (`pinned`: or
     *  anywhere in it). `stay`: how long it stays (ms; true: STAY_MS.fish, false: until caught); `r`: what it is
     *  (ambient life's seeded species, the same on both phones); `o.place`: the dice of where (a hook's seeded). */
    async function spawnFish(water: Water, stay: boolean | number = true, want?: FishId | PondFishId, pinned = false, r = rand, o: Shared & { month?: number; hour?: number; coast?: number; sky?: Sky; place?: () => number } = {}): Promise<boolean> {
      const pool = poolOf(water, o.coast), place = o.place ?? rand;
      if (fishes[pool]) return true;
      const t = jst(now()), month = o.month ?? t.month, hour = o.hour ?? t.hour;
      let id: FishId | PondFishId, look: { size: number; shape?: 'narrow' | 'fin' };
      if (water === 'sea') {
        id = want ?? pickFish(month, hour, r, o.sky ?? yieldSky.sky);
        look = FISH[id as FishId];
      } else {
        const { POND_FISH, pickFresh } = await loadPond();
        if (fishes[pool] || !enabled()) return !!fishes[pool];
        id = want ?? pickFresh(water, month, hour, r);
        look = POND_FISH[id as PondFishId];
      }
      let area: Swim | null = null, p: { x: number; z: number } | null = null, anchor: { x: number; z: number } | null = null;
      let legs: Leg[] | undefined;
      if (o.path) {
        // the shared world's: from its seed, where it is now in its stay
        const path = fishPath(o.path.seed, water, o.path.total, o.coast);
        if (!path) return false;
        area = path.area;
        anchor = path.start;
        legs = path.legs;
        p = legAt(legs, { ...path.start, lift: 0 }, shared.now() - o.path.t0).at;
      } else {
        const ok = swimOk({ water, ...look }, guards(4));
        // the nearer reaches first (by the horizon a shadow is a speck), in a random order
        const far = (a: Swim) => (w.screenAt(a.cx, a.cz).ground < 0.6 ? 1 : 0);
        const areas = areasOf(water).filter(inViewArea).map((a) => [a, far(a) + place()] as const).sort((a, b) => a[1] - b[1]).map(([a]) => a);
        for (const a of areas) if ((p = freeSwim(a, ok, place))) { area = a; break; }
        if (!p && pinned) {
          // nowhere on screen: at its water all the same (the e2e brings the camera to it)
          area = areas[0] ?? areasOf(water)[0] ?? null;
          p = area && (freeSwim(area, (x, z) => inWater(water, x, z), place) ?? { x: area.cx, z: area.cz });
        }
      }
      if (!area || !p) return false;
      anchor ??= p;
      // a dev hook's fish (kept until caught: `stay` false) is always a fish, never junk
      const item = want ?? (stay ? hookItem(id, r) : id);
      preload(critterArt(item));
      void loadLines().catch(() => {});
      const f: Fish = {
        n: ++seq, item, water, pool, size: look.size, shape: look.shape, x: p.x, z: p.z, ax: anchor.x, az: anchor.z, ms: 0, flip: place() < 0.5, area,
        gone: false, dash: false, ...(o.cid ? { cid: o.cid } : {}), ...(legs ? { legs, t0: o.path!.t0 } : {})
      };
      fishes[pool] = f;
      const fp = fishes[pool]!; // the state's proxy (the timers compare against it)
      later(() => swim(fp), legs ? 60 : 400);
      if (stay) later(() => leaveFish(fp), stay === true ? STAY_MS.fish : stay);
      return true;
    }
    /** Turn a shadow toward (x, z): head right (mirrored) or left (its 3D yaw before it first moves). */
    function face(f: Fish, x: number, z: number) {
      const dx = x - f.x, dy = -(z - f.z);
      if (Math.hypot(dx, dy) < 0.5) return;
      const a = (Math.atan2(dy, dx) * 180) / Math.PI;
      f.flip = Math.abs(a) <= 90;
    }
    /** Swim to (x, z) over ms. */
    function swimTo(f: Fish, x: number, z: number, ms: number) {
      face(f, x, z);
      Object.assign(f, { x, z, ms });
    }
    /** Playing with a bobber: mine, or another's line out at it. */
    const busy = (f: Fish) => line?.fish === fishId(f) || !!f.taken;
    /** A slow wander to another spot in its patch of water (NH shadows dawdle), unless it's busy with a bobber: a shared
     *  one along its itinerary, leg by leg at its time (the same on both phones). */
    function swim(f: Fish) {
      if (fishes[f.pool] !== f || f.gone) return;
      if (f.legs && f.t0 !== undefined) {
        const e = shared.now() - f.t0;
        const k = f.legs.findIndex((l) => l.t + l.ms > e);
        if (k < 0) return;
        const l = f.legs[k];
        if (l.t > e) return later(() => swim(f), l.t - e);
        if (!busy(f)) {
          f.spurt = false;
          swimTo(f, l.x, l.z, Math.max(0, l.t + l.ms - e));
        }
        return later(() => swim(f), Math.max(0, l.t + l.ms - e) + 20);
      }
      // (`?swim=still`, the e2e's with ambient life off: a hook's shadow holds its spot till a float draws it, so a cast
      // by it lands where it still is)
      if (!busy(f) && hook('swim') !== 'still') {
        f.spurt = false;
        // (along a coast, a glide at a time and by sea, as the shared ones: critterPath.ts)
        const ok = swimOk(f, guards(4)), from = { x: f.x, z: f.z };
        const p = freeSwim(f.area, f.area.tiles ? (x, z) => Math.hypot(x - from.x, z - from.z) <= GLIDE_U && swimmable(f.water, from.x, from.z, x, z) && ok(x, z) : ok) ?? f;
        swimTo(f, p.x, p.z, clamp(Math.hypot(p.x - f.x, p.z - f.z) * (f.water === 'sea' ? 110 : 160), 2500, 6000));
      }
      later(() => swim(f), f.ms + between(600, 2200));
    }
    function leaveFish(f: Fish) {
      if (fishes[f.pool] !== f) return;
      if (busy(f)) return void (f.due = true); // (letGo: once the line lets it go)
      f.gone = true;
      later(() => fishes[f.pool] === f && (fishes[f.pool] = null), 1200);
    }
    /** A line let go of it (reeled in, ended, another came to it): its stay over meanwhile, it leaves now. */
    const letGo = (f: Fish | null | undefined) => f && f.due && !busy(f) && leaveFish(f);
    /** Spooked (an early pull, or the bite missed): a quick dart away from the float (x, z) and gone (on both phones: it
     *  got away). */
    function fleeFrom(f: Fish, x: number, z: number) {
      if (fishes[f.pool] !== f || f.gone) return;
      const p = fishNow(f);
      claim(f.cid, f.item, p.x, p.z, 'flee');
      const d = Math.hypot(p.x - x, p.z - z) || 1;
      const run = f.water === 'sea' ? 40 : 14; // a small water: it dives instead of darting off
      Object.assign(f, { x: p.x, z: p.z });
      swimTo(f, p.x + ((p.x - x) / d) * run, p.z + ((p.z - z) / d) * run, 650);
      Object.assign(f, { dash: true, gone: true });
      later(() => fishes[f.pool] === f && (fishes[f.pool] = null), 700);
    }

    /** The shadow under a key (fishId), while it's here. */
    const fishByKey = (k: string | null | undefined): Fish | null => (k ? (allFish().find((f) => fishId(f) === k) ?? null) : null);
    /** The island's day (ambient life's, on the relay's clock: the shadows' own). */
    const today = () => slotAt(now().getTime(), relayOffset()).date;
    /** What a step of my line asks of the island: my villager, the day, the shadows. */
    const around = (): Around => {
      return {
        day: today(), rand,
        // the nearest free shadow on that water within NOTICE_U, open water between it and the float
        notice(x, z, water) {
          let best: { fish: string; d: number } | null = null;
          for (const f of allFish()) {
            if (f.gone || f.taken || theirs(f.cid) || !sameWater(water, f.water)) continue;
            const p = fishNow(f), d = Math.hypot(p.x - x, p.z - z);
            if (d <= NOTICE_U && (!best || d < best.d) && swimmable(f.water, p.x, p.z, x, z)) best = { fish: fishId(f), d };
          }
          return best;
        },
        here(k) {
          const f = fishByKey(k);
          return !!f && !f.gone && !f.taken && !theirs(f.cid);
        }
      };
    };
    /** The look between steps while the float waits (ms): a shadow swimming near it notices it within this. */
    const LOOK_MS = 250;
    let tickT: ReturnType<typeof setTimeout> | undefined;
    /** My line stepped to now (fishing.ts step), what it did played, and the next step set for when it's due. */
    function tick() {
      clearTimeout(tickT);
      const l = line;
      if (!l) return;
      const t = performance.now(), r = stepLine(l, t, around());
      line = r.line;
      for (const st of r.steps) play(st, l);
      if (l.fish && r.line?.fish !== l.fish) letGo(fishByKey(l.fish));
      if (r.line) tickT = setTimeout(tick, Math.max(10, Math.min(due(r.line), t + LOOK_MS) - t));
    }
    /** A step of my line, played: the float, the shadow, the sounds, the 「！」, the others' phones. */
    function play(st: Step, was: MyLine) {
      const l = line ?? was, f = 'fish' in st ? fishByKey(st.fish) : null;
      switch (st.ev) {
        case 'land':
          rings++;
          sceneSfx('plop');
          return;
        case 'notice':
          // (the others' phones: the shadow at it is mine now)
          others.tell('cast');
          if (f) follow(f, l, st.plan);
          return;
        case 'arrive':
          return;
        case 'nibble':
          rings++;
          nibble();
          sceneSfx('nibble');
          return;
        case 'bite': {
          // NH's 「！」 (the phone's cue: NH has only the plunk): the 3D island draws it over my villager's head while the
          // bite lasts (world3d/biteMark.ts, from the angler's step: on the others' phones too); its splash and big ring
          // are the float's
          rings++;
          others.tell('bite');
          sceneSfx('bite');
          return;
        }
        case 'escape':
          // too late: it got away (the float stays out, bobbing)
          others.tell('cast');
          sceneSfx('flee');
          if (f) fleeFrom(f, l.x, l.z);
          return;
        case 'lost':
          others.tell('cast');
          return;
        case 'off':
          return;
      }
    }

    /** A tap on water at world `at` with no line out: the cast there, however far, from where my villager stands (NH: no
     *  walk; the user: "I want to be able to fish from anywhere"). False: no water there, or a building's in front of it
     *  (not ours: the tap goes on to what's there). */
    function castAt(at: { x: number; z: number }, seen: Seen, px: number, py: number): boolean {
      const to = landing(at.x, at.z) ?? onShadow(px, py);
      if (!to) return (why = 'not water'), false;
      // (behind a building's body: the building's tap)
      if (!seen(to.x, to.z)) return (why = 'behind a building'), false;
      const [mx, mz] = livePos('mine');
      // walking: it stops where it is, and casts
      if (inMotion('mine')) sendTo(mx, mz);
      turnTo(to.x);
      line = castLine(to, performance.now(), today());
      lineN++;
      others.cast();
      rings = 0;
      // the partner's phone: their villager of mine turns to it (the line itself is the `fish` steps')
      shared.share({ kind: 'act', act: 'cast', pt: [Math.round(to.x), Math.round(to.z)] });
      others.tell('cast');
      sceneSfx('cast');
      why = `cast in the ${to.water}`;
      tick();
      return true;
    }

    /** The shadow that noticed my float swims up to it (NH): it turns to it, then closes in over 2–3 short darts with
     *  pauses between, nose to the float by the plan's `arrive` (all from when it noticed). */
    function follow(f: Fish, l: MyLine, plan: Plan) {
      const n = lineN, key = fishId(f), t0 = l.noticed || performance.now();
      const live = () => lineN === n && line?.fish === key;
      const at = (ms: number) => Math.max(0, t0 + ms - performance.now());
      const from = fishNow(f);
      const d = Math.hypot(from.x - l.x, from.z - l.z) || 1;
      const ux = (l.x - from.x) / d, uz = (l.z - from.z) / d;
      const len = sizeU(f) * 0.5;
      const end = { x: l.x - ux * len, z: l.z - uz * len };
      Object.assign(f, { ms: 0, x: from.x, z: from.z, spurt: true });
      // (the 3D model's nose meets the float once it's there)
      nose = { f, at: t0 + plan.arrive, n };
      face(f, l.x, l.z);
      const k3 = d > 60 ? 3 : 2, share = k3 === 3 ? [0.5, 0.82, 1] : [0.62, 1];
      const moves = share.map(() => between(450, 700)), pauses = share.slice(1).map(() => between(300, 600));
      const total = [...moves, ...pauses].reduce((a, b) => a + b, 0), avail = at(plan.arrive);
      const k = Math.min(1, avail / total);
      let t = Math.max(0, avail - total * k); // a beat to turn and look first
      moves.forEach((m, i) => {
        later(() => live() && Object.assign(f, { ms: m * k, x: from.x + (end.x - from.x) * share[i], z: from.z + (end.z - from.z) * share[i] }), t);
        t += (m + (pauses[i] ?? 0)) * k;
      });
    }

    /** Where the shadow is right now (world), mid-move included: where its 3D model's middle is (its glide, by the
     *  curves the model moves by). */
    function fishNow(f: Fish): { x: number; z: number } {
      const g = fishGlide(fishId(f), f, performance.now());
      return { x: g.x, z: g.z };
    }
    // ---------- the 3D island's critters, frame by frame (glide.ts) ----------
    // The game moves each one between waypoints a timer picks every second or few (its x, z and how long the move
    // takes); the 3D models read those moves here each frame (their things' `live`), smooth from wherever they are
    // (never a jump), turning toward where they go. A fish's model stands
    // by its nose (assets.json shadow/*: the body trails behind it), so the middle the game moves is set half a body
    // behind it. While it plays with my line its nose meets the float: backed off a little, each nibble a bump on it with
    // the float's dip (fishing3d.ts), the bite a lunge onto it as it plunges; scared, it darts off with a quick tail
    // wiggle. The models fade in and out (world3d/things.ts: never popped).
    const mo = critterMotion3d({
      line: () => line, nose: () => nose, lineN: () => lineN, relayNow: () => shared.now(), snapshot: (v) => $state.snapshot(v) as typeof v
    });
    const { mos, balls, fishId, bugId, len3, fishGlide } = mo;
    /** My line's fish, nose to the float from `at` (performance.now() ms) on, for that line (`n`: lineN). */
    let nose: { f: Fish; at: number; n: number } | null = null;
    // the 3D island's frames for them (world3d/pace.ts): a shadow dawdling at the ambient rate (the engine's 30 a
    // second: a slow move is ambience), a dart off or a bug's flight fast on screen at the full rate to its move's end (a
    // butterfly drifting slowly or off screen is ambience, as a slow model's move is: Island3D); their fades are the 3D
    // island's own (world3d/things.ts). The moves' state of the critters gone dropped.
    // (by kind: perf.rest says which keeps the island at the full rate)
    const fullTill: Record<CritKind, number> = { fish: 0, bug: 0, rear: 0 };
    const fullTimer: Partial<Record<CritKind, ReturnType<typeof setTimeout>>> = {};
    const wake = () => w.moveStart('crit')();
    function full3(kind: CritKind, ms: number) {
      const till = performance.now() + ms;
      if (till <= fullTill[kind]) return;
      if (!fullTill[kind]) pace.full[kind]++;
      fullTill[kind] = till;
      clearTimeout(fullTimer[kind]);
      fullTimer[kind] = setTimeout(() => {
        pace.full[kind]--;
        fullTill[kind] = 0;
      }, ms);
      wake();
    }
    /** A bug's move drawn at the full rate (pace.ts moveFast: a startled flight on screen, or one at least SLOW_PX a
     *  second on screen, a dart's and a hop's alike, from its model's spot, or with no model yet its itinerary's). */
    function bugFast(b: Bug): boolean {
      const m = mos.get(bugId(b));
      if (!pace.slow) return true;
      const p = m?.g.started ? { x: m.xyz[0], z: m.xyz[1], lift: m.xyz[2] } : b.legs && b.start && b.t0 !== undefined ? bugAt(b.flight, b.legs, b.start, shared.now() - b.t0) : null;
      return moveFast(b.ms, !!b.fled, p ? w.screenAt(p.x, p.z, p.lift) : null, w.screenAt(b.x, b.z, b.lift), w.view);
    }
    /** A fish's dart off drawn at the full rate: as a bug's move, on screen and fast there (a startled shadow anywhere on
     *  the island held all of it at 30 frames a second for ~0.85 s, review 2026-11-13). */
    function dashFast(f: Fish): boolean {
      const m = mos.get(fishId(f));
      if (!pace.slow) return true;
      return moveFast(f.ms, false, m ? w.screenAt(m.xyz[0], m.xyz[1], m.xyz[2]) : null, w.screenAt(f.x, f.z), w.view);
    }
    mount(() => () => {
      for (const k of ['fish', 'bug', 'rear'] as const) {
        clearTimeout(fullTimer[k]);
        if (fullTill[k]) pace.full[k]--;
        fullTill[k] = 0;
      }
    });
    $effect(() => {
      if (!w.rest.three) return;
      const ids = new Set<string>();
      for (const f of allFish()) {
        ids.add(fishId(f));
        void f.x, void f.z, void f.ms;
        if (f.dash && untrack(() => dashFast(f))) full3('fish', f.ms + 200);
      }
      for (const b of bugs) {
        ids.add(bugId(b));
        void b.x, void b.z, void b.lift, void b.flip, void b.gone;
        if (untrack(() => bugFast(b))) full3('bug', b.ms + 200);
      }
      for (const m of [mos, balls]) for (const id of m.keys()) if (!ids.has(id)) m.delete(id);
      if (!ids.size) return;
      pace.ambient++;
      wake();
      return () => void pace.ambient--;
    });

    /** A nibble: the float twitches, a small gentle wiggle (nothing like the bite's plunge: fishing3d.ts), the shadow's
     *  nose bumping it (critterMotion3d.ts). */
    function nibble() {
      nibbled();
      others.tell('nibble');
    }

    /** NH's A button while the line is out (fishing.ts pull, on the line as it's shown): the line comes in; on the bite
     *  the fish with it, any earlier with a fish at it, it's scared off. */
    function reelIn() {
      const l = line!, p = pull(l), f = 'fish' in p ? fishByKey(p.fish) : null;
      clearTimeout(tickT);
      line = null;
      turnTo(l.x);
      angle('reel', l);
      others.tell('reel', l);
      sceneSfx('reel');
      if (p.ev === 'reel' || !f) return void ((why = 'reel'), letGo(fishByKey(l.fish)));
      if (p.ev === 'scare') {
        why = 'scared';
        sceneSfx('flee');
        return fleeFrom(f, l.x, l.z);
      }
      why = 'caught';
      if (fishes[f.pool] === f) fishes[f.pool] = null;
      // first wins: the partner reeling in the same shadow a moment before has it (their news says so here)
      if (!claim(f.cid, f.item, l.x, l.z, 'rod')) return;
      sceneSfx('catch');
      const at = stageAt(l.x, l.z);
      show(f.item, at.x, at.y, f.cid);
    }

    // ---------- bugs ----------
    // (what they are and how they move: critterPath.ts)
    /** The wild flowers' heads (world; the 3D island's flower is 0.8 of its height, objects.ts: its head near the top):
     *  where a ladybug or a mantis sits and a butterfly rests. The orchid mantis prefers white flowers. */
    const flowerHeads = (): (P3 & { fid: string; white: boolean })[] =>
      flowersOf(w).map((f) => ({ fid: f.id, x: f.x, z: f.z, lift: Math.max(6, f.h * 0.68), white: f.white }));
    /** A trunk spot for a percher, on screen and clear of the tree's own buttons (the canopy, the fruit row): up the
     *  trunk, then a little lower or higher where a button covers it. */
    function perchSpot(palm: boolean, keep: Box[], pinned: boolean): P3 | null {
      const all = perches(palm), spots: P3[] = [];
      for (const p of all)
        for (const f of [1, 0.85, 1.15, 0.7]) {
          // (on the 3D island: on the model's bark, toward the camera, under its canopy)
          const s = w.rest.three ? perch3d(p, f) : { x: p.x + p.dx, z: p.z - 1, lift: p.lift * f };
          if (seen(s.x, s.z, s.lift, keep, 5, 6)) {
            spots.push(s);
            break;
          }
        }
      if (spots.length) return pickOne(spots, rand);
      if (!pinned) return null;
      // nowhere on screen: the nearest trunk ahead of the camera all the same
      const p = [...all].sort((a, b) => Math.abs(a.z - w.view.camZ - 150) - Math.abs(b.z - w.view.camZ - 150))[0];
      return p ? (w.rest.three ? perch3d(p) : { x: p.x + p.dx, z: p.z - 1, lift: p.lift }) : null;
    }

    /** A bug comes on where NH keeps it and the camera can see it (`pinned`: or at its place anyway); false when there's
     *  nowhere clear for it right now. `from`: it flies (or hops) in from there (a shaken bush, my villager, the rock),
     *  keeping to `area`. */
    function spawnBug(id: BugId | null, o: { from?: P3; area?: Patch; avoid?: Patch[]; taken?: P3[]; stay?: boolean | number; pinned?: boolean; keep?: BugOpts['keep'] } & Shared = {}): boolean {
      const { area, stay = true, pinned = false } = o;
      if (!id || bugs.length >= MAX_BUGS) return bugs.length > 0;
      preload(critterArt(id));
      void loadLines().catch(() => {});
      if (o.path) return placeBug(id, o, o.path);
      const flight = BUGS[id].flight, place = bugPlace(id);
      let spot: P3 | null = null, patch: Patch | null = null;
      const keep = guards(flight === 'perch' || flight === 'flower' ? 4 : 10);
      const ok = (p: P3) => groundOk(place, p.x, p.z) && seen(p.x, p.z, p.lift, keep);
      if (flight === 'perch') spot = perchSpot(BUGS[id].tree === 'palm', keep, pinned);
      else if (flight === 'flower') {
        // a ladybug or a mantis sits on a flower's head (the orchid mantis on a white one if there are any)
        let heads = flowerHeads();
        const shown = heads.filter((h) => seen(h.x, h.z, h.lift, keep, 5, 5));
        if (shown.length || !pinned) heads = shown;
        if (id === 'orchid-mantis' && heads.some((h) => h.white)) heads = heads.filter((h) => h.white);
        // away from the villagers: they idle and wander round where they stand, and one passing in front would take the
        // tap meant for the bug; the half of the heads farthest from them
        const vils = (['mine', 'partner', 'third'] as const).flatMap((v) => ((r) => (r?.width ? [r] : []))(things3(w).boxes.get('villager')?.(v)));
        const far = (h: { x: number; z: number; lift: number }) => {
          const q = w.screenAt(h.x, h.z, h.lift);
          return Math.min(Infinity, ...vils.map((r) => Math.hypot(q.sx - (r.left + r.width / 2 - w.view.left), q.sy - (r.top + r.height / 2 - w.view.top))));
        };
        if (vils.length && heads.length > 1) heads = [...heads].sort((a, b) => far(b) - far(a)).slice(0, Math.ceil(heads.length / 2));
        spot = heads.length ? pickOne(heads, rand) : null;
      } else {
        let list = area ? [area] : patches(place);
        // the moth round a lamp; where there's none on screen, round a bush
        if (place === 'lights' && !list.some((a) => seen((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2, a.l0, null))) list = patches('bush').map((a) => ({ ...a, l0: a.l0 + 6, l1: a.l1 + 30 }));
        for (const a of shuffle([...list], rand)) {
          const p = freeIn(a, ok, rand);
          if (p) {
            spot = p;
            patch = a;
            break;
          }
        }
        if (!spot && (pinned || area) && list.length) {
          // (one in view first; on its own ground where a patch has any, off screen or not: a bench may stand in front of
          // the campfire)
          const seenFirst = [...list].sort((a, b) => +w.inView((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) - +w.inView((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2));
          for (const a of seenFirst) if ((spot = freeIn(a, (p) => groundOk(place, p.x, p.z), rand))) { patch = a; break; }
          if (!spot) {
            patch = seenFirst[0];
            spot = { x: (patch.x0 + patch.x1) / 2, z: (patch.z0 + patch.z1) / 2, lift: patch.l0 };
          }
        }
      }
      if (!spot) return false;
      const shown = seen(spot.x, spot.z, spot.lift, null);
      // (a perch's or a flower's spot is its one, vetted already with its own margins: the walk in never looks again)
      const oneSpot = flight === 'perch' || flight === 'flower';
      // this phone's own itinerary from there (critterPath.ts, as a shared one's), kept on screen and clear of the
      // controls when its spot is
      const total = typeof stay === 'number' ? stay : stay ? STAY_MS.bug : KEPT_MS;
      return placeBug(id, { ...o, at: { spot, patch: oneSpot ? null : patch }, keep: shown && !oneSpot ? ok : undefined }, { seed: (rand() * 2 ** 32) >>> 0, t0: shared.now(), total });
    }
    /** How long a bug kept until it's caught (a dev hook's) has moves for. */
    const KEPT_MS = 30 * 60_000;
    /** A bug on its itinerary (critterPath.ts bugPath: a shared one's from its seed, wherever that is: drawn
     *  when the camera sees it), where in its stay it is now. */
    function placeBug(id: BugId, o: { from?: P3; area?: Patch; avoid?: Patch[]; taken?: P3[]; stay?: boolean | number; at?: BugOpts['at']; keep?: BugOpts['keep'] } & Shared, p: NonNullable<Shared['path']>): boolean {
      const path = bugPath(id, p.seed, p.total, { from: o.from, area: o.area, white: whiteHeads(), avoid: o.avoid, taken: o.taken, at: o.at, keep: o.keep });
      if (!path) return false;
      const e = shared.now() - p.t0, at = bugAt(path.flight, path.legs, path.start, e);
      const k = path.legs.findLastIndex((l) => l.t <= e), spot = path.spot, last = k >= 0 ? path.legs[k] : null;
      bugs.push({
        n: ++seq, id, flight: path.flight, place: path.place, x: at.x, z: at.z, lift: at.lift, ax: spot.x, az: spot.z, ms: 0,
        flip: spot.x >= site.midX, gone: false, sat: !!last?.sat && e >= last.t + last.ms,
        ...(path.flight === 'stalk' && { stalk: 'calm' as const }), cid: o.cid, legs: path.legs, start: path.start, t0: p.t0
      });
      const b = bugs.at(-1)!; // (the state's proxy: the timers compare against it)
      later(() => fly(b), 60);
      const stay = o.stay ?? true;
      if (stay) later(() => bugLeave(b), stay === true ? STAY_MS.bug : stay);
      return true;
    }
    /** The white flowers' ids (the orchid mantis's). */
    const whiteHeads = () => flowerHeads().filter((h) => h.white).map((h) => h.fid);
    /** Its next move, at its time (critterPath.ts): a shared one's the same moves at the same moments on both phones.
     *  The 3D model follows the itinerary's own curve (bug3); the invisible sprite, the tap box's fallback, its legs. */
    function fly(b: Bug) {
      if (!isBug(b) || b.gone || b.held || !b.legs || b.t0 === undefined) return;
      if (b.stalk === 'rear') return later(() => fly(b), 600); // reared up at my tap: it holds still
      const e = shared.now() - b.t0;
      const k = b.legs.findIndex((l) => l.t + l.ms > e);
      if (k < 0) return;
      const l = b.legs[k];
      if (l.t > e) return later(() => fly(b), l.t - e);
      const left = Math.max(0, l.t + l.ms - e);
      b.sat = false;
      Object.assign(b, { ms: left, flip: l.x > b.x, x: l.x, z: l.z, lift: l.lift });
      if (l.sat) later(() => isBug(b) && !b.gone && !b.held && (b.sat = true), left);
      later(() => fly(b), left + 20);
    }
    /** Off its itinerary, from where it's drawn now (a startle, a charge, a rear, the net take it from there). */
    function offLegs(b: Bug) {
      if (!b.legs || !b.start || b.t0 === undefined) return;
      const m = mos.get(bugId(b)), p = m?.g.started ? { x: m.xyz[0], z: m.xyz[1], lift: m.xyz[2] } : bugAt(b.flight, b.legs, b.start, shared.now() - b.t0);
      Object.assign(b, { x: p.x, z: p.z, lift: p.lift, ms: 0, legs: undefined });
    }
    /** Off to the nearer side, up a little, fading (a firefly or a cricket just fades where it is). */
    function bugLeave(b: Bug, fast = false, away?: number) {
      if (!isBug(b) || b.gone || b.held) return;
      offLegs(b);
      b.gone = true;
      b.goneAt = performance.now();
      const ground = b.flight === 'crawl' || b.flight === 'stalk';
      const dir = away ?? (w.screenAt(b.x, b.z).sx < w.view.vw / 2 ? -1 : 1);
      if (b.flight === 'drift' || b.flight === 'burrow' || ((b.flight === 'hop' || ground || STILL.has(b.id)) && !fast)) {
        b.ms = 900;
      } else if (ground) {
        // startled: it scurries off along the ground and is gone
        Object.assign(b, { ms: 700, fled: true, flip: dir > 0, x: b.x + dir * 26 });
      } else if (fast) {
        // startled: it rises 40u up and away, in full view, and fades only at the end
        Object.assign(b, { ms: 800, sat: false, fled: true, flip: dir > 0, x: b.x + dir * 50, lift: b.lift + 40 });
      } else {
        Object.assign(b, { ms: 2000, sat: false, flip: dir > 0, x: b.x + dir * 90, lift: b.lift + 30 });
      }
      later(() => dropBug(b), b.ms + 50);
    }

    // my villager running at a flier, a percher or a hopper sends it off (on both phones), as in NH; walked up to slowly
    // or netted from where it stands, it stays (critters.ts fleesFrom). Looked at 5 times a second while one is about
    // and my villager moves (a walk, or its last segment sliding to its end after a stop): standing still, no timer (it
    // was 5 wake-ups a second at rest, perf review 12-07).
    $effect(() => {
      const list = bugs.filter((b) => !b.gone && !b.held && fleesFrom(b.flight, 0, Infinity));
      if (!list.length || !(actors.mine.walking || untrack(() => inMotion('mine')))) return;
      let last = livePos('mine'), lt = performance.now();
      const id = setInterval(() => {
        const p = livePos('mine'), t = performance.now();
        const ups = (Math.hypot(p[0] - last[0], p[1] - last[1]) / Math.max(1, t - lt)) * 1000;
        [last, lt] = [p, t];
        if (!inMotion('mine')) {
          // (stopped: the next walk's `walking` starts it again)
          if (!untrack(() => actors.mine.walking)) clearInterval(id);
          return;
        }
        for (const b of list) {
          if (!isBug(b) || b.gone || b.held || theirs(b.cid)) continue;
          const m = mos.get(bugId(b)), qx = m?.g.started ? m.xyz[0] : b.x, qz = m?.g.started ? m.xyz[1] : b.z;
          if (!fleesFrom(b.flight, Math.hypot(p[0] - qx, p[1] - qz), ups)) continue;
          claim(b.cid, b.id, b.x, b.z, 'flee');
          sceneSfx('bug-flee');
          bugLeave(b, true, Math.sign(qx - p[0]) || 1);
        }
      }, 200);
      return () => clearInterval(id);
    });

    /** A pill bug (or, in its hours, a centipede) crawls out from under the rock (Care's rock tap). */
    function fromRock(_x?: number, _y?: number) {
      if (bugs.length >= MAX_BUGS) return;
      const { hour } = jst(now());
      const id: BugId = oddsAt(BUGS.centipede, 1, hour) > 0 ? 'centipede' : 'pill-bug';
      // a little patch of lawn in front of the rock's foot
      putBug(id, 'rock', ROCK[0] + 8, ROCK[1] - 6);
    }

    /** The goal trees' fruit lies here once met (its row is a button): a flea never lands under it. */
    // (the row button stands up the screen from that ground: its top edge is ~30u further in, measured at 390 × 844)
    const fruitGround = (): Patch[] => Object.values(GOAL_TREES).map(([x, z]) => ({ x0: x - 56, x1: x + 56, z0: z - 34, z1: z + 34, l0: 0, l1: 0 }));
    /** Where a bug put down by a person's doing comes from and keeps to: out of a bush, from under the rock, off a
     *  villager (`src`), from (x, z). */
    function putFrom(src: string, x: number, z: number): { from: P3; area: Patch; avoid?: Patch[] } {
      if (src === 'rock') return { from: { x, z, lift: 0 }, area: patches('rock')[0] };
      // off the villager it hopped from, never back under its button (its figure stands up the screen from its feet)
      if (src === 'flea') return { from: { x, z, lift: 34 }, area: { x0: x - 90, x1: x + 90, z0: z - 50, z1: z + 16, l0: 0, l1: 0 }, avoid: [{ x0: x - 30, x1: x + 30, z0: z - 8, z1: z + 48, l0: 0, l1: 0 }, ...fruitGround()] };
      const b = bushes().find((s) => Math.abs(s.x - x) < 2 && Math.abs(s.z - z) < 2), h = b?.h ?? 40;
      return { from: { x, z, lift: h * 0.7 }, area: { x0: x - 30, x1: x + 30, z0: z - 14, z1: z + 14, l0: 20, l1: 50 } };
    }
    /** A bug out of a bush, from under the rock or off my villager: shared (a `put`, so it comes out on the partner's
     *  phone too, and either of us may net it), its itinerary from its id. */
    function putBug(id: BugId, src: 'bush' | 'rock' | 'flea', x: number, z: number, stay: boolean | number = true): boolean {
      const t0 = shared.now();
      const cid = `b${(shared.me ?? 'A').toLowerCase()}${t0.toString(36)}`;
      const at: [number, number] = [Math.round(x), Math.round(z)];
      if (!spawnBug(id, { ...putFrom(src, at[0], at[1]), stay, cid, path: { seed: seedOf(cid), t0, total: typeof stay === 'number' ? stay : STAY_MS.bug } })) return false;
      shared.share({ kind: 'put', id: cid, what: `bug:${id}:${src}`, at });
      return true;
    }

    /** A tap on my villager (IslandScene via SceneTaps): now and then a flea hops off it (NH's fleas) into the grass
     *  round its feet. */
    function fromVillager() {
      if (bugs.length >= MAX_BUGS || !(forceFlea || fleaJumps(jst(now()).month, rand))) return;
      flea();
    }
    function flea(stay = true) {
      const [x, z] = livePos('mine');
      if (stay) return putBug('flea', 'flea', x, z);
      return spawnBug('flea', { from: { x, z, lift: 34 }, area: { x0: x - 90, x1: x + 90, z0: z - 50, z1: z + 16, l0: 0, l1: 0 }, stay });
    }

    /** `?bush=bug` (dev or test mode): every shaken bush lets a bug out; under the e2e's `?critter=none` (their
     *  default) none does (one out took the next tap meant for the bush). */
    const bushHook = hook('bush'), noCritters = hook('critter') === 'none';
    /** A shaken bush lets a bug out now and then (SceneTaps' bush tap: its scenery id or 'hedge-<i>'): it flutters
     *  round that bush. */
    function fromBush(id: string) {
      if (bugs.length >= MAX_BUGS || (noCritters && bushHook !== 'bug')) return;
      const b = bushes().find((s) => s.id === id);
      if (!b) return;
      const { month, hour } = jst(now());
      // (forced: its 1 in 3 roll won, the rest of its dice as they fall)
      let won = bushHook === 'bug';
      const bid = bushBug(month, hour, () => (won ? ((won = false), 0) : rand()), yieldSky.sky);
      if (bid) putBug(bid, 'bush', b.x, b.z);
    }

    // ---------- diving ----------
    /** A spot of bubbles rises in the sea in front of the beach (where a shadow would swim, on screen), with a sea
     *  creature (or a pearl) under it. */
    async function spawnBubbles(stay: boolean | number = true, want?: string, pinned = false, r = rand, o: Shared & { month?: number; hour?: number } = {}) {
      const m = await loadSea().catch(() => null);
      if (!m || bubbles || diving) return;
      const ok = (x: number, z: number) => inWater('sea', x, z) && seen(x, z, 0, guards(8), 16, 6);
      // the shared world's spot (from its seed, on both phones), else one on screen
      const p = o.path ? bubblesAt(o.path.seed) : freeSwim(SEA_SWIM, ok) ?? (pinned ? { x: SEA_SWIM.cx, z: SHORE_Z - 24 } : null);
      if (!p) return;
      const t = jst(now()), month = o.month ?? t.month, hour = o.hour ?? t.hour;
      const item = (want as DiveItem | undefined) ?? m.pickDive(month, hour, r);
      preload(item === m.PEARL ? findArt(item) : critterArt(item));
      void loadLines().catch(() => {});
      const b = { n: ++seq, item, ...p, ...(o.cid ? { cid: o.cid } : {}) };
      bubbles = b;
      if (stay) later(() => bubbles?.n === b.n && (bubbles = null), stay === true ? m.BUBBLE_STAY_MS : stay);
    }
    /** NH's dive at the bubbles: a splash and a ripple; what's there is caught, darts off as a shadow, or is gone. */
    function diveAt(b: NonNullable<typeof bubbles>) {
      const m = S!;
      bubbles = null;
      sceneSfx('splash');
      // (NH's dive: a big splash and ring on the water where the bubbles were, the 3D island's)
      fx3d('splash', b.x, b.z, 0, { size: 1.3 });
      const speed = m.speedOf(b.item);
      const out = m.dive(speed, rand);
      const size = b.item === m.PEARL ? 1 : m.SEA[b.item].size;
      const d = { n: ++seq, item: b.item, x: b.x, z: b.z, ax: b.x, az: b.z, ms: 0, size, chase: false, until: 0, gone: false, cid: b.cid };
      diving = d;
      later(() => {
        if (diving?.n !== d.n) return;
        if (out === 'catch') return dived(d);
        // a quick one: its shadow darts off a little way in the sea, away from the nearer edge of its water if it's close
        const room = { l: d.x - SEA_BOX.x0, r: SEA_BOX.x1 - d.x };
        const dir = room.l < 30 ? 1 : room.r < 30 ? -1 : rand() < 0.5 ? -1 : 1;
        const dx = dir * between(26, 40), dz = between(-8, 8);
        const window = out === 'escape' ? 0 : m.CHASE_MS[speed];
        diving = { ...d, chase: true, ms: 320, x: d.x + dx, z: Math.min(-14, d.z + dz), until: performance.now() + 320 + window };
        if (out === 'escape') return later(() => getAway(d.n), 350);
        later(() => getAway(d.n), 320 + window);
      }, 450);
    }
    function getAway(n: number, theirs = false) {
      const d = diving;
      if (d?.n !== n) return;
      if (!theirs) claim(d.cid, d.item, d.x, d.z, 'flee');
      sceneSfx('flee');
      diving = { ...d, ms: 650, gone: true, x: d.x + Math.sign(d.x - d.ax || 1) * 40 };
      later(() => diving?.n === n && (diving = null), 700);
    }
    function dived(d: NonNullable<typeof diving>) {
      diving = null;
      if (!claim(d.cid, d.item, d.x, d.z, 'dive')) return;
      sceneSfx('catch');
      const at = stageAt(d.x, d.z);
      void show(d.item, at.x, at.y, d.cid);
    }

    // ---------- the catch (critterCatch.ts) ----------
    const show = catchPlates(o.scene, () => S?.SEA ?? null, rand);

    // ---------- the shared world (the claims: critterShare.ts) ----------
    /** The partner's catch (or a critter that got away from them), heard over the relay: gone here too. Just now (`live`):
     *  their villager runs over and nets it, reels it in, digs it up or dives for it, and its plate joins the stack (out
     *  of view, its icon from the edge); `beat`: I tapped it too, and the relay heard them first. */
    function theirCatch(e: { what: string; id?: string; at?: readonly [number, number]; how?: How; who?: Who; t?: number }, live: boolean, beat: boolean) {
      const id = e.id, how = e.how;
      const f = allFish().find((x) => x.cid === id) ?? null;
      const b = bugs.find((x) => x.cid === id) ?? null;
      const bb = bubbles && bubbles.cid === id ? bubbles : null;
      const dv = diving && diving.cid === id ? diving : null;
      // my line was out for it: it's theirs now (my float waits on: the next step finds it gone)
      if (f && line?.fish === fishId(f)) queueMicrotask(tick);
      if (how === 'flee') {
        if (f && fishes[f.pool] === f) {
          // (from where it is now: mid-swim)
          const p = fishNow(f);
          Object.assign(f, { x: p.x, z: p.z, dash: true, gone: true });
          swimTo(f, p.x + (f.flip ? 30 : -30), p.z, 650);
          later(() => fishes[f.pool] === f && (fishes[f.pool] = null), 700);
        }
        if (b) bugLeave(b, true);
        if (bb && bubbles === bb) bubbles = null;
        if (dv) getAway(dv.n, true);
        return;
      }
      const at = e.at ?? (f ? [f.x, f.z] : b ? [b.x, b.z] : bb ? [bb.x, bb.z] : null);
      const gone = () => {
        if (f && fishes[f.pool] === f) {
          f.gone = true;
          later(() => fishes[f.pool] === f && (fishes[f.pool] = null), 500);
        }
        if (b) dropBug(b);
        if (bb && bubbles === bb) bubbles = null;
        if (dv && diving === dv) diving = null;
      };
      if (!live || !at) return gone();
      const [x, z] = at;
      if (b) Object.assign(b, { held: true, ms: 0 });
      // in place: their villager turns to it, and the net or the shovel shows at the catch (a reel or a dive: a splash)
      partnerTurnTo(x, e.who, e.t);
      if (how === 'dig') digFx(x, z);
      else if (how !== 'rod' && how !== 'dive') fx3d('swing', x, z, 0, { v: 'net' });
      const ms = how === 'rod' ? 900 : how === 'dive' ? 450 : how === 'dig' ? 260 : 300;
      later(() => {
        gone();
        if (how === 'rod' || how === 'dive') sceneSfx('splash', [x, z]);
        tellPartner({ who: e.who, art: artOf(e.what), verb: beat ? 'beat' : verbOf(how), name: nameOf(e.what, how, S?.SEA ?? null), x, z });
      }, ms);
    }

    /** A bug the partner's doing put on the island (out of a bush, from under the rock, off their villager): it comes
     *  out here too, along the same itinerary (from its id), while its stay lasts. */
    function theirBug(e: { id: string; what: string; at: readonly [number, number]; t: number }) {
      const [, bid, src] = e.what.split(':');
      if (!bid || !(bid in BUGS) || bugs.length >= MAX_BUGS || bugs.some((b) => b.cid === e.id)) return;
      const left = STAY_MS.bug - (shared.now() - e.t);
      if (left < 1000 || caught(shared.day, e.id)) return;
      spawnBug(bid as BugId, { ...putFrom(src ?? 'bush', e.at[0], e.at[1]), stay: left, cid: e.id, path: { seed: seedOf(e.id), t0: e.t, total: STAY_MS.bug } });
    }

    mount(() =>
      shared.on(({ e, live, beat }) => {
        if (!enabled() && e.kind !== 'catch') return;
        if (e.kind === 'catch' && e.id && !/^(dg|ws):/.test(e.id)) theirCatch(e, live, !!beat);
        else if (e.kind === 'put' && e.what.startsWith('bug:')) theirBug(e);
        else if (e.kind === 'act' && e.act === 'cast' && live && e.pt) {
          // the partner casts: their villager turns to the water where it stands (their bite is theirs)
          partnerTurnTo(e.pt[0], e.who, e.t);
        }
      })
    );

    /** What a tap at client (px, py) meets here, decided once for claims() and tap(): my line's reel (`reel`); a bug
     *  that takes it (`bug`: netted, dug up, or a stalker come at: its act); past a bug only startled
     *  (`startled`: it flies off, the tap goes on), the shadow a dive chases (`chase`) or the dive spot's bubbles
     *  (`bubbles`); `none`, or `stop` (a burrower's mound missed: nothing else there takes it either). */
    type Hit =
      | { kind: 'reel' }
      | { kind: 'stop' }
      | { kind: 'bug'; b: Bug; r: DOMRect; act: ReturnType<typeof stalkTap> | null }
      | { kind: 'chase'; dv: NonNullable<typeof diving>; startled: Bug | null; r: DOMRect | null }
      | { kind: 'bubbles'; spot: NonNullable<typeof bubbles>; startled: Bug | null; r: DOMRect | null }
      | { kind: 'none'; startled: Bug | null; r: DOMRect | null };
    function resolve(px: number, py: number, seen: Seen, reel: boolean): Hit {
      if (line) return reel ? { kind: 'reel' } : { kind: 'none', startled: null, r: null };
      if (!geo()) return { kind: 'none', startled: null, r: null };
      // (the partner has it already, their villager on the way: it's theirs, the tap goes on to whatever else is there)
      const b = nearestBug(px, py, seen);
      let startled: Bug | null = null, br: DOMRect | null = null;
      if (b) {
        // what it draws: on its tap box (hitbox.ts, at least 44px) it's caught
        const r = (br = bugBox(b));
        const d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
        // (a percher on a trunk: a wider box, 56px, over the tree's own: the critters answer a tap first)
        const swing = inside(grow(r, b.flight === 'perch' ? 56 : undefined), px, py) ? 'catch' : netSwing(d, Math.max(r.width, r.height));
        const act = b.flight === 'stalk' && b.stalk ? stalkTap(b.stalk, swing) : null;
        if (act === 'rear' || act === 'charge') return { kind: 'bug', b, r, act };
        if (b.flight === 'burrow') return swing === 'catch' ? { kind: 'bug', b, r, act } : { kind: 'stop' };
        if (swing === 'catch') return { kind: 'bug', b, r, act };
        if (swing === 'startle') startled = b;
      }
      const dv = diving;
      if (dv && onChase(dv, px, py, seen)) return { kind: 'chase', dv, startled, r: br };
      const at = w.worldAtClient(px, py);
      const spot = bubbles;
      if (at && spot && S && hitWorld(at.x, at.z).kind === 'sea' && !theirs(spot.cid) && seen(spot.x, spot.z)) {
        const [bx, by] = w.clientAt(spot.x, spot.z), reach = Math.max(S.DIVE_U * w.scaleAt(spot.x, spot.z) * w.view.s, 22);
        if (Math.hypot(px - bx, py - by) <= reach) return { kind: 'bubbles', spot, startled, r: br };
      }
      return { kind: 'none', startled, r: br };
    }
    /** What a tap at client (px, py) is for here, as tap() would take it (no side effect: SceneTaps' claims): my line's
     *  reel, a bug (`critter`, its species), the shadow a dive chases or the dive spot's bubbles; null: none (a bug only
     *  startled passes the tap on). */
    function claims(px: number, py: number, seen: Seen = SHOWN, reel = true): { kind: 'reel' | 'critter' | 'chase' | 'bubbles'; id: string } | null {
      const h = resolve(px, py, seen, reel);
      return h.kind === 'bug' ? { kind: 'critter', id: h.b.id } : h.kind === 'reel' || h.kind === 'chase' || h.kind === 'bubbles' ? { kind: h.kind, id: '' } : null;
    }
    /** Whether a tap on the water at client (px, py) would cast there (fish()'s, no side effect: SceneTaps' claims), the
     *  water's kind, or null. */
    function fishClaims(px: number, py: number, seen: Seen = SHOWN): string | null {
      if (line || !geo()) return null;
      const at = w.worldAtClient(px, py), to = at && (landing(at.x, at.z) ?? onShadow(px, py));
      return to && seen(to.x, to.z) ? to.water : null;
    }
    /** A tap on the scene (client px), before SceneTaps' own flourishes: true when a critter took it; only what shows there
     *  (`seen`); a line out reels in (`reel`: not on a building's door, which one goes through with it out). */
    function tap(px: number, py: number, seen: Seen = SHOWN, reel = true): boolean {
      const h = resolve(px, py, seen, reel);
      if (h.kind === 'reel') return (reelIn(), true);
      if (h.kind === 'stop') return false;
      if (h.kind === 'bug') return bugTapped(h, px, py);
      if (h.startled) {
        // it flies off (on both phones); the tap still lands where it was meant (a visitor, a shell, the grass)
        const b = h.startled, r = h.r!;
        claim(b.cid, b.id, b.x, b.z, 'flee');
        sceneSfx('bug-flee');
        bugLeave(b, true, px < r.left + r.width / 2 ? 1 : -1);
      }
      if (h.kind === 'chase') {
        turnTo(h.dv.x); // no walk: the chase is a timing game
        sceneSfx('splash');
        dived(h.dv);
        return true;
      }
      if (h.kind === 'bubbles') {
        // in place (avatar.ts): my villager turns to the bubbles and the dive plays there; the chase never walks
        turnTo(h.spot.x);
        diveAt(h.spot);
        return true;
      }
      return false;
    }
    /** A bug that takes the tap (resolve's): a stalker rears up or charges off, a burrower is dug up, the rest netted. */
    function bugTapped({ b, r, act }: Extract<Hit, { kind: 'bug' }>, px: number, py: number): boolean {
      const g = geo()!, at = { x: (r.left + r.width / 2 - g.r.left) * g.k, y: (r.top + r.height / 2 - g.r.top) * g.k };
      if (act) {
        // NH's tarantula: it rears up when it's come at, charges if you keep coming; settled again, it can be netted
        if (act === 'rear' || act === 'charge') turnTo(b.x); // no walk: its mood is the game
        if (act !== 'none') offLegs(b); // (come at, it stays where it is till it charges off or is netted)
        if (act === 'rear') {
          b.stalk = 'rear';
          full3('rear', REAR_MS + 200); // (its front lifted, drawn at once: it may have been resting, its model still)
          // reared up, on the 3D island too: it lifts its front (bug3) under NH's 「！」 till it settles (the 3D model
          // had no rear: the first tap showed nothing, the second came while it was reared and it always charged off)
          fx3d('bang', b.x, b.z, b.lift + 12, { ms: REAR_MS, held: () => isBug(b) && b.stalk === 'rear' });
          later(() => isBug(b) && b.stalk === 'rear' && (b.stalk = 'settled'), REAR_MS);
          return true;
        }
        if (act === 'charge') {
          claim(b.cid, b.id, b.x, b.z, 'flee');
          sceneSfx('bug-flee');
          const to = w.worldAtClient(px, py) ?? b;
          const dx = Math.sign(to.x - b.x) || 1;
          b.stalk = 'calm';
          Object.assign(b, { ms: 220, flip: dx > 0, x: b.x + clamp(to.x - b.x, -16, 16), z: b.z + clamp(to.z - b.z, -8, 8) });
          later(() => bugLeave(b, true, -dx), 260);
          return true;
        }
      }
      if (b.flight === 'burrow') {
        // dug up: the shovel at the mound, a puff of earth and it's caught (a tap anywhere else left it under its mound:
        // resolve's `stop`). My villager turns to it where it stands (avatar.ts).
        if (b.held) return true;
        if (!claim(b.cid, b.id, b.x, b.z, 'dig')) return true;
        b.held = true;
        turnTo(b.x);
        digFx(b.x, b.z);
        sceneSfx('dig');
        dropBug(b);
        later(() => {
          sceneSfx('catch');
          show(b.id, at.x, at.y, b.cid);
        }, 260);
        return true;
      }
      // netted (its swing a catch)
      if (b.held) return true;
      // first wins: claimed at the tap (the relay's first claim is the catch)
      offLegs(b); // (netted where it's drawn)
      if (!claim(b.cid, b.id, b.x, b.z, 'net')) return true;
      // it holds still where it is (mid-flight included) under the net, swung where it is (my villager turns to it)
      Object.assign(b, { held: true, ms: 0 });
      turnTo(b.x);
      fx3d('swing', b.x, b.z, b.lift, { v: 'net', dir: b.x < site.midX ? -1 : 1 });
      sceneSfx('net');
      later(() => {
        dropBug(b);
        sceneSfx('catch');
        show(b.id, at.x, at.y, b.cid);
      }, 160);
      return true;
    }
    /** A tap on the water (SceneTaps, once nothing on it took the tap: a find, a visitor, a tree over it): the cast there
     *  from where my villager stands, or why not. True when it cast. */
    function fish(px: number, py: number, seen: Seen = SHOWN): boolean {
      if (line || !geo()) return false;
      const at = w.worldAtClient(px, py);
      return !!at && castAt(at, seen, px, py);
    }
    /** A tap on a shadow as drawn (its body and half a finger round it: the ground under the finger may be the bank
     *  behind a narrow stream, near the horizon): where its float lands. */
    function onShadow(px: number, py: number): ReturnType<typeof landing> {
      for (const f of allFish()) {
        if (f.gone) continue;
        const { p, cx, cy, half, shown } = seenOf(f);
        if (shown && Math.hypot(px - cx, py - cy) <= half + 22) return landing(p.x, p.z);
      }
      return null;
    }
    /** My line is out (SceneTaps: any tap on the island but a door is its reel, NH's A button). */
    const lineOut = (): boolean => !!line;
    /** Where a shadow is seen now (client px), its half-length there (px: the 3D model's, longer than the 2D sprite's in a
     *  fresh water) and whether it's in view. */
    function seenOf(f: Fish): { p: { x: number; z: number }; cx: number; cy: number; half: number; shown: boolean } {
      const p = fishNow(f), [cx, cy] = w.clientAt(p.x, p.z);
      return { p, cx, cy, half: ((w.rest.three ? Math.max(len3(f), sizeU(f)) : sizeU(f)) / 2) * w.scaleAt(p.x, p.z) * w.view.s, shown: w.inView(p.x, p.z) };
    }
    /** Where a bug is drawn (client px): its 3D model's silhouette, at least 20 px each way about its middle (a bug's thin
     *  legs and wings); till its model is in, 24 px round its spot (bug3's, the 3D island's curve, once it moves; else
     *  its itinerary's start). The same for the DOM's taps and the 3D's (R4 step 7: no 2D sprite left). */
    function bugBox(b: Bug): DOMRect {
      const r3 = drawn3(w, bugId(b));
      if (r3) {
        const bw = Math.max(r3.width, 20), bh = Math.max(r3.height, 20);
        return new DOMRect(r3.left + r3.width / 2 - bw / 2, r3.top + r3.height / 2 - bh / 2, bw, bh);
      }
      const m = mos.get(bugId(b)), [x, z, lift] = m?.g.started ? m.xyz : [b.x, b.z, 0];
      const [cx, cy] = w.clientAt(x, z, lift);
      return new DOMRect(cx - 12, cy - 12, 24, 24);
    }
    /** The dive's shadow darting off, catchable now, and a tap at client (px, py) is on it: within the dive's reach of
     *  where its 3D model is drawn (its spot till the model's in). */
    function onChase(dv: NonNullable<typeof diving>, px: number, py: number, seen: Seen): boolean {
      if (!dv.chase || dv.gone || performance.now() > dv.until || !seen(dv.x, dv.z)) return false;
      const c = chaseMid(dv), reach = Math.max((S?.DIVE_U ?? 30) * w.scaleAt(dv.x, dv.z) * w.view.s, 22);
      return Math.hypot(px - c[0], py - c[1]) <= reach * 1.2;
    }
    const chaseMid = (dv: NonNullable<typeof diving>): readonly [number, number] =>
      ((r) => (r ? [r.left + r.width / 2, r.top + r.height / 2] as const : w.clientAt(dv.x, dv.z)))(drawn3(w, `dive-${dv.n}`));
    /** NH's shovel at a mound and the earth flying up (the 3D island's). */
    const digFx = (x: number, z: number) => (fx3d('swing', x, z, 0, { v: 'shovel' }), fx3d('dust', x, z, 0, { v: '#b48a5a' }));
    // the e2e's boxes and lists, and window.__fish (critterProbes.svelte.ts)
    critterProbes(w, {
      fish: allFish, bugs: () => bugs, line: () => line, lines: () => others.all(), bubbles: () => bubbles, diving: () => diving,
      chaseAt: () => (diving?.chase ? chaseMid(diving) : null), fishId, bugId, fishNow, sizeU, bugBox, why: () => why, bites: () => others.bites()
    });
    /** Whether a tap at client (px, py) is on my bug as drawn: SceneTaps gives it the tap over the island's buttons (a bug
     *  flies or crawls in front of my villager, a canopy, a door). A fish's shadow lies on the water, behind them all: a
     *  button over it hides it, and the button keeps its tap (a canopy over the pond shakes its tree). */
    function onCritter(px: number, py: number): boolean {
      if (line) return false;
      return bugs.some((b) => {
        return !b.gone && !theirs(b.cid) && inside(grow(bugBox(b), 0, 0), px, py);
      });
    }
    /** The bug a tap is for: of those mine to catch and shown, the one nearest it as drawn (null: none about). */
    function nearestBug(px: number, py: number, seen: Seen): Bug | null {
      let best: Bug | null = null, bd = Infinity;
      for (const b of bugs) {
        if (b.gone || theirs(b.cid) || !seen(b.x, b.z)) continue;
        const r = bugBox(b), d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
        if (d < bd) (best = b), (bd = d);
      }
      return best;
    }
    // ---------- the others' lines (critterLines.svelte.ts) ----------
    const others = critterLines({ line: () => line, fish: allFish, fishByKey, fishId, fishNow, sizeU, swimTo, letGo, later });

    // ---------- the visits (critterVisits.svelte.ts) ----------
    critterVisits({
      scene: o.scene, enabled, later, clearAll,
      hasFish: (pool) => !!fishes[pool], hasBubbles: () => !!bubbles, diving: () => !!diving, hasBug: (cid) => bugs.some((b) => b.cid === cid),
      fish: (water, stay, r, v) => void spawnFish(water, stay, undefined, false, r, v),
      bubbles: (stay, r, v) => void spawnBubbles(stay, undefined, false, r, v),
      bug: (id, v) => void spawnBug(id, v),
      whiteHeads
    });
    /** `?flea` (dev or test mode): every tap on my villager sends a flea hopping off it (the e2e's hook). */
    const forceFlea = hookFlag('flea');
    mount(() => {
      const want = hook('critter'), dive = hook('sea');
      // (?critter=none, the e2e's default: no critter, and nothing loaded for one: not the pond fish's chunk)
      if (!(want || dive) || (want === 'none' && !dive)) return;
      // a critter waits for the world to be measured and a free spot (the layout may still be settling): a few tries; the
      // last ones take its place even off screen
      let tries = 0;
      // a hook's critter is shared too (its id the hook's: the demo's other tab, opened with the same hook, has the same one)
      const cid = `hook:${want ?? dive}`;
      // (its dice seeded, not Math.random's: the same shadow, of the same fish, in the same spot each run (docs/ops/testing.md
      // "Hermetic"; `&dice=` another seed): from a random spot a cast by it failed now and then, a flower's or a dig
      // spot's tap area at the bank, a far cast's line straight over the bank)
      const hookRand = seeded(hook('dice') || `${cid}:${islandSeed()}`);
      const fishFor = async (water: Water, id?: FishId | PondFishId) => {
        if (!(await spawnFish(water, false, id, tries >= 4, hookRand, { cid, place: hookRand })) && ++tries < 10) later(() => void fishFor(water, id), 400);
      };
      const bugFor = (id: BugId) => {
        if (!spawnBug(id, { stay: false, pinned: tries >= 4, cid }) && ++tries < 10) later(() => bugFor(id), 400);
      };
      // (and for the 3D island's camera a poll before, a few seconds at most: till it's up and has placed the nodes
      // through it, every control is hidden and a guard skips a hidden one: on a slow CPU a percher sat behind a goal
      // tree's fruit row, shown a moment later, bugs.spec's and critters.spec's cicada)
      let waits = 0, threeAt = 0;
      const go = () => {
        if (w.rest.three) threeAt ||= ++waits;
        if (!enabled() || !w.rest.ready || ((!threeAt || threeAt === waits) && ++waits < 20)) return later(go, 300);
        // ?sea=<id> | pearl | (anything else: the usual pick)
        if (dive !== null) void loadSea().then((m) => spawnBubbles(false, dive in m.SEA || dive === m.PEARL ? dive : undefined, true, rand, { cid }));
        else if (want === 'fish') void fishFor('sea');
        else if (!want) return;
        else if ((FRESH as readonly string[]).includes(want)) void fishFor(want as FreshWhere);
        else if (want in FISH) void fishFor('sea', want as FishId);
        else if (want === 'flea') flea(false);
        else if (want in BUGS && BUGS[want as BugId].flight !== 'dangle') bugFor(want as BugId);
        else void loadPond().then(({ POND_FISH }) => { if (want in POND_FISH) void fishFor(POND_FISH[want as PondFishId].water, want as PondFishId); });
      };
      later(go, 600);
      return clearAll;
    });

    // ---------- the 3D island's things (critters3d.svelte.ts) ----------
    critters3d(w, { fish: allFish, bugs: () => bugs, bubbles: () => bubbles, diving: () => diving, line: () => line, rings: () => rings, lines: () => others.all() }, mo);

    api = { tap, claims, fishClaims, fish, lineOut, onCritter, fromRock, fromVillager, fromBush };
  });
  return { ...api, stop };
}
/** What SceneTaps asks of the critters. */
export type Critters = {
  tap(px: number, py: number, seen?: Seen, reel?: boolean): boolean;
  claims(px: number, py: number, seen?: Seen, reel?: boolean): { kind: 'reel' | 'critter' | 'chase' | 'bubbles'; id: string } | null;
  fishClaims(px: number, py: number, seen?: Seen): string | null;
  fish(px: number, py: number, seen?: Seen): boolean;
  lineOut(): boolean;
  onCritter(px: number, py: number): boolean;
  fromRock(x?: number, z?: number): void;
  fromVillager(): void;
  fromBush(id: string): void;
};

