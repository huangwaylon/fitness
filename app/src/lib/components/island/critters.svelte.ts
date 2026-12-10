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
import { seeded } from '#lib/random.ts';
import { hook, islandSeed } from '#lib/world/devHooks.ts';
import { yieldSky } from './weatherNow.svelte.ts';
import type { Sky } from '#lib/world/weather.ts';
import { untrack } from 'svelte';
import { grow, hitSources, type Seen } from './hitbox.ts';
import { artUrl } from '#lib/art.ts';
import { jst, now } from '#lib/time/clock.ts';
import { slotAt } from './ambient.ts';
import { relayOffset } from './ambientClock.ts';
import { coasts } from '#lib/world/coast.ts';
import { sceneSfx } from './sceneTaps.ts';
import type { Box } from '#lib/world/geom.ts';
import { clearAt, guardsU, stageGeo } from './placement.ts';
import { loadLines } from './catchLine.ts';
import { findArt } from '#lib/world/beach.ts';
import { partnerTurnTo, sendTo, turnTo } from './avatar.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import type { Who } from '#lib/types.ts';
import type { How } from '#lib/contract/live-protocol.ts';
import { GLIDE_U, bubblesAt, bugAt, fishPath, inWater, legAt, type Leg } from './critterPath.ts';
import { tellPartner } from './partnerNews.ts';
import { inMotion, livePos } from '../motion/director.svelte.ts';
import type { DiveItem } from '#lib/world/sea.ts';
import type { World } from './camera.svelte.ts';
import { SEA_BOX, SHORE_Z } from '#lib/world/world.ts';
import {
  BUGS, FISH, FRESH, POND_SHADOW, SEA_SWIM, STAY_MS, freshAreas, shadowLen, hookItem, pickFish, swimAt, swimPick, swimmable, type BugId, type FishId, type Swim
} from '#lib/world/critters.ts';
import { critterArt, landing, sameWater, type Water } from '#lib/world/critterBits.ts';
import type { PondFishId } from '#lib/world/pondFish.ts';
import type { FreshWhere } from '#lib/world/world.ts';
import { poolOf, type Bubbles, type Bug, type Dive, type Fish, type Pool, type Shared } from './critterTypes.ts';
import { critterTaps, digFx } from './critterTaps.ts';
import { critterBugs } from './critterBugs.svelte.ts';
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
    /** A spot of bubbles in the sea: something to dive for. */
    let bubbles = $state<Bubbles | null>(null);
    /** A dive: the splash, then (a quick one) its shadow darting off, catchable until `until`. */
    let diving = $state<Dive | null>(null);
    /** The sea creatures' module (world/sea.ts): loaded with the first bubble spot, out of the island's first load. */
    let S: typeof import('#lib/world/sea.ts') | null = null;
    const loadSea = once(() => import('#lib/world/sea.ts').then((m) => (S = m)));
    let seq = 0;
    $effect(() => {
      const list = () => bugLife.bugs().flatMap((b) => {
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
      bugLife.clear();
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
      const to = landing(at.x, at.z) ?? taps.onShadow(px, py);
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
    const { mos, balls, fishId, bugId, fishGlide } = mo;
    // ---------- bugs (critterBugs.svelte.ts) ----------
    const bugLife = critterBugs(w, { seen, guards, preload, rand, next: () => ++seq, later, mo });
    const { isBug, dropBug, spawnBug, offLegs, bugLeave, whiteHeads, fromRock, fromVillager, flea, fromBush, theirBug } = bugLife;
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
      for (const b of bugLife.bugs()) {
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
      const b = bugLife.bugs().find((x) => x.cid === id) ?? null;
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

    // ---------- the taps (critterTaps.ts) ----------
    const taps = critterTaps(w, {
      line: () => line, geo, bugs: () => bugLife.bugs(), fish: allFish, diving: () => diving, bubbles: () => bubbles, sea: () => S,
      fishNow, sizeU, mo, reelIn, bugLeave, dived, diveAt, castAt, offLegs, full3, later, isBug, dropBug, show
    });
    const { bugBox, chaseMid } = taps;
    // the e2e's boxes and lists, and window.__fish (critterProbes.svelte.ts)
    critterProbes(w, {
      fish: allFish, bugs: () => bugLife.bugs(), line: () => line, lines: () => others.all(), bubbles: () => bubbles, diving: () => diving,
      chaseAt: () => (diving?.chase ? chaseMid(diving) : null), fishId, bugId, fishNow, sizeU, bugBox, why: () => why, bites: () => others.bites()
    });
    // ---------- the others' lines (critterLines.svelte.ts) ----------
    const others = critterLines({ line: () => line, fish: allFish, fishByKey, fishId, fishNow, sizeU, swimTo, letGo, later });

    // ---------- the visits (critterVisits.svelte.ts) ----------
    critterVisits({
      scene: o.scene, enabled, later, clearAll,
      hasFish: (pool) => !!fishes[pool], hasBubbles: () => !!bubbles, diving: () => !!diving, hasBug: (cid) => bugLife.bugs().some((b) => b.cid === cid),
      fish: (water, stay, r, v) => void spawnFish(water, stay, undefined, false, r, v),
      bubbles: (stay, r, v) => void spawnBubbles(stay, undefined, false, r, v),
      bug: (id, v) => void spawnBug(id, v),
      whiteHeads
    });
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
    critters3d(w, { fish: allFish, bugs: () => bugLife.bugs(), bubbles: () => bubbles, diving: () => diving, line: () => line, rings: () => rings, lines: () => others.all() }, mo);

    api = { tap: taps.tap, claims: taps.claims, fishClaims: taps.fishClaims, fish: taps.fish, lineOut: taps.lineOut, onCritter: taps.onCritter, fromRock, fromVillager, fromBush };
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

