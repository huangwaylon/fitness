// The island's fish and my line (critters.svelte.ts, R3 H6's third seam): a shadow off each stretch of the coast and
// in each fresh water (pondFish.ts its own chunk), its swims, its flee and its leave; my line's state machine
// (fishing.ts) played step by step (the cast, the nibbles, the bite, the reel, the catch) and the 3D angler it drives.
// Owns `fishes` and `line` (and the line's number, its rings, the nose at the float, the last why); the taps, the
// others' lines, the 3D island and the catches read them through the getters. Called in the critters' root: its effect
// and mount go with it.
import { mount } from './mount.svelte.ts';
import { angle, angling, nibbled } from '../world3d/fishing3d.ts';
import { NOTICE_U, cast as castLine, due, pull, step as stepLine, type Around, type Line as MyLine, type Plan, type Step } from '#lib/world/fishing.ts';
import { hook } from '#lib/world/devHooks.ts';
import { yieldSky } from './weatherNow.svelte.ts';
import type { Sky } from '#lib/world/weather.ts';
import { untrack } from 'svelte';
import type { Seen } from './hitbox.ts';
import { jst, now } from '#lib/time/clock.ts';
import { slotAt } from './ambient.ts';
import { relayOffset } from './ambientClock.ts';
import { coasts } from '#lib/world/coast.ts';
import { sceneSfx } from './sceneTaps.ts';
import type { Box } from '#lib/world/geom.ts';
import { loadLines } from './catchLine.ts';
import { sendTo, turnTo } from './avatar.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { GLIDE_U, fishPath, inWater, legAt, type Leg } from './critterPath.ts';
import { inMotion, livePos } from '../motion/director.svelte.ts';
import type { World } from './camera.svelte.ts';
import { FISH, POND_SHADOW, STAY_MS, freshAreas, shadowLen, hookItem, pickFish, swimAt, swimmable, type FishId, type Swim } from '#lib/world/critters.ts';
import { critterArt, landing, sameWater, type Water } from '#lib/world/critterBits.ts';
import type { PondFishId } from '#lib/world/pondFish.ts';
import { FLEE, poolOf, type Fish, type Pool, type Shared } from './critterTypes.ts';
import type { critterMotion3d } from './critterMotion3d.ts';
import { clamp } from '#lib/math.ts';
import { once } from '#lib/once.ts';
import { claim, theirs } from './critterShare.ts';
import type { critterLines } from './critterLines.svelte.ts';
import type { catchPlates } from './critterCatch.ts';

/** What the fish ask of the critters. */
export interface Fished {
  seen(x: number, z: number, lift: number, keep: Box[] | null, hw?: number, hh?: number): boolean;
  guards(pad: number): Box[];
  preload(key: string): void;
  rand(): number;
  /** Live, not covered by a sheet, page visible. */
  enabled(): boolean;
  between(a: number, b: number): number;
  next(): number;
  later(fn: () => void, ms: number): void;
  freeSwim(a: Swim, ok: (x: number, z: number) => boolean, r?: () => number): { x: number; z: number } | null;
  stageAt(x: number, z: number, lift?: number): { x: number; y: number };
  /** The catch's plate (critterCatch.ts catchPlates). */
  show: ReturnType<typeof catchPlates>;
  /** A tap on a shadow as drawn: where its float lands (critterTaps.ts onShadow: made after this). */
  onShadow(px: number, py: number): ReturnType<typeof landing>;
  /** The others' lines (critterLines.svelte.ts: made after this). */
  others(): ReturnType<typeof critterLines>;
  mo: Pick<ReturnType<typeof critterMotion3d>, 'fishId' | 'fishGlide' | 'mos'>;
}

export function critterFish(w: World, dep: Fished) {
  const { seen, guards, preload, rand, between, later, freeSwim, stageAt, show, enabled } = dep;
  const { fishId, fishGlide } = dep.mo;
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
    if (!l) untrack(() => dep.others().tell('off'));
  });
  // gone with the line out (through a door: the phone's socket stays, so the others hear it end), and the others'
  // villagers' rods down (their steps go unheard till I'm back)
  mount(() => () => {
    clearTimeout(tickT);
    if (line) dep.others().tell('off');
    angle(null);
    for (const l of dep.others().all()) if (l) angle(null, undefined, l.slot);
  });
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
      n: dep.next(), item, water, pool, size: look.size, shape: look.shape, x: p.x, z: p.z, ax: anchor.x, az: anchor.z, ms: 0, flip: place() < 0.5, area,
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
    const run = f.water === 'sea' ? FLEE.sea : FLEE.small; // a small water: it dives instead of darting off
    Object.assign(f, { x: p.x, z: p.z });
    swimTo(f, p.x + ((p.x - x) / d) * run, p.z + ((p.z - z) / d) * run, FLEE.ms);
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
        dep.others().tell('cast');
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
        dep.others().tell('bite');
        sceneSfx('bite');
        return;
      }
      case 'escape':
        // too late: it got away (the float stays out, bobbing)
        dep.others().tell('cast');
        sceneSfx('flee');
        if (f) fleeFrom(f, l.x, l.z);
        return;
      case 'lost':
        dep.others().tell('cast');
        return;
      case 'off':
        return;
    }
  }

  /** A tap on water at world `at` with no line out: the cast there, however far, from where my villager stands (NH: no
   *  walk; the user: "I want to be able to fish from anywhere"). False: no water there, or a building's in front of it
   *  (not ours: the tap goes on to what's there). */
  function castAt(at: { x: number; z: number }, seen: Seen, px: number, py: number): boolean {
    const to = landing(at.x, at.z) ?? dep.onShadow(px, py);
    if (!to) return (why = 'not water'), false;
    // (behind a building's body: the building's tap)
    if (!seen(to.x, to.z)) return (why = 'behind a building'), false;
    const [mx, mz] = livePos('mine');
    // walking: it stops where it is, and casts
    if (inMotion('mine')) sendTo(mx, mz);
    turnTo(to.x);
    line = castLine(to, performance.now(), today());
    lineN++;
    dep.others().cast();
    rings = 0;
    // the partner's phone: their villager of mine turns to it (the line itself is the `fish` steps')
    shared.share({ kind: 'act', act: 'cast', pt: [Math.round(to.x), Math.round(to.z)] });
    dep.others().tell('cast');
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
  /** My line's fish, nose to the float from `at` (performance.now() ms) on, for that line (`n`: lineN). */
  let nose: { f: Fish; at: number; n: number } | null = null;
  /** A nibble: the float twitches, a small gentle wiggle (nothing like the bite's plunge: fishing3d.ts), the shadow's
   *  nose bumping it (critterMotion3d.ts). */
  function nibble() {
    nibbled();
    dep.others().tell('nibble');
  }

  /** NH's A button while the line is out (fishing.ts pull, on the line as it's shown): the line comes in; on the bite
   *  the fish with it, any earlier with a fish at it, it's scared off. */
  function reelIn() {
    const l = line!, p = pull(l), f = 'fish' in p ? fishByKey(p.fish) : null;
    clearTimeout(tickT);
    line = null;
    turnTo(l.x);
    angle('reel', l);
    dep.others().tell('reel', l);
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

  return {
    fish: allFish,
    has: (f: Fish) => fishes[f.pool] === f,
    hasPool: (pool: Pool) => !!fishes[pool],
    /** Gone from its pool (the partner's catch). */
    drop: (f: Fish) => void (fishes[f.pool] === f && (fishes[f.pool] = null)),
    line: () => line, lineN: () => lineN, rings: () => rings, nose: () => nose, why: () => why,
    /** All gone, my line in (the critters' clearAll). */
    clear() {
      clearTimeout(tickT);
      fishes = none();
      line = null;
    },
    sizeU, spawnFish, loadPond, swimTo, letGo, fishByKey, fishNow, castAt, reelIn, tick
  };
}
