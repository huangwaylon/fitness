// The island's bugs (critters.svelte.ts, R3 H6's second seam): the ones about (MAX_BUGS at most), where each comes on
// (a trunk, a flower's head, its patch; critters.ts bugPlace) and its itinerary (critterPath.ts), its moves, its leave,
// my villager running at one, and the ones a person's doing puts down (out of a bush, from under the rock, off a
// villager: shared, the partner's too). Owns the `bugs` state; the taps (critterTaps.ts), the catches and the 3D
// island read it through `bugs()`. Called in the critters' root: its effect goes with it.
import type { World } from './camera.svelte.ts';
import { untrack } from 'svelte';
import { flowersOf } from './flowers.svelte.ts';
import { site } from './site.svelte.ts';
import { sceneSfx } from './sceneTaps.ts';
import { loadLines } from './catchLine.ts';
import { claim, theirs } from './critterShare.ts';
import { bugAt, bugPath, freeIn, groundOk, STILL, type BugOpts } from './critterPath.ts';
import type { critterMotion3d } from './critterMotion3d.ts';
import type { Bug, P3, Shared } from './critterTypes.ts';
import { actors, inMotion, livePos } from '../motion/director.svelte.ts';
import { things3 } from '../world3d/things3.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { caught } from '#lib/sync/world-day.ts';
import { fnv1a as seedOf, pickOne, shuffle } from '#lib/random.ts';
import { hook, hookFlag } from '#lib/world/devHooks.ts';
import { jst, now } from '#lib/time/clock.ts';
import { yieldSky } from './weatherNow.svelte.ts';
import type { Box } from '#lib/world/geom.ts';
import { GOAL_TREES, ROCK } from '#lib/world/world.ts';
import { BUGS, bushes, bugPlace, bushBug, fleesFrom, fleaJumps, oddsAt, patches, perch3d, STAY_MS, type BugId, type Patch } from '#lib/world/critters.ts';
import { critterArt, perches } from '#lib/world/critterBits.ts';

/** What the bugs ask of the critters. */
export interface Bugged {
  /** A world point is on screen and, with `keep`, clear of every control (critters.svelte.ts seen). */
  seen(x: number, z: number, lift: number, keep: Box[] | null, hw?: number, hh?: number): boolean;
  /** The controls nothing of ours covers, grown by `pad` u. */
  guards(pad: number): Box[];
  preload(key: string): void;
  rand(): number;
  /** The critters' next number (shared with the shadows and the bubbles). */
  next(): number;
  later(fn: () => void, ms: number): void;
  mo: Pick<ReturnType<typeof critterMotion3d>, 'mos' | 'bugId'>;
}

export function critterBugs(w: World, d: Bugged) {
  /** The bugs about (ambient life's two roaming ones, one out of a bush, from under the rock, off a villager), at
   *  most MAX_BUGS. */
  let bugs = $state<Bug[]>([]);
  const MAX_BUGS = 2;
  const isBug = (b: Bug) => bugs.includes(b);
  const dropBug = (b: Bug) => void (isBug(b) && (bugs = bugs.filter((x) => x !== b)));
  // ---------- bugs ----------
  // (what they are and how they move: critterPath.ts)
  /** The wild flowers' heads (world; the 3D island's flower is 0.8 of its height, objects.ts: its head near the top):
   *  where a ladybug or a mantis sits and a butterfly rests. The orchid mantis prefers white flowers. */
  const flowerHeads = (): (P3 & { fid: string; white: boolean })[] =>
    flowersOf(w).map((f) => ({ fid: f.id, x: f.x, z: f.z, lift: Math.max(6, f.h * 0.68), white: f.white }));
  /** A trunk spot for a percher, on screen and clear of the tree's own buttons (the canopy, the fruit row): up the
   *  trunk, then a little lower or higher where a button covers it. */
  function perchSpot(palm: boolean, keep: Box[], pinned: boolean, r: () => number = d.rand): P3 | null {
    const all = perches(palm), spots: P3[] = [];
    for (const p of all)
      for (const f of [1, 0.85, 1.15, 0.7]) {
        // (on the 3D island: on the model's bark, toward the camera, under its canopy)
        const s = w.rest.three ? perch3d(p, f) : { x: p.x + p.dx, z: p.z - 1, lift: p.lift * f };
        if (d.seen(s.x, s.z, s.lift, keep, 5, 6)) {
          spots.push(s);
          break;
        }
      }
    if (spots.length) return pickOne(spots, r);
    if (!pinned) return null;
    // nowhere on screen: the nearest trunk ahead of the camera all the same
    const p = [...all].sort((a, b) => Math.abs(a.z - w.view.camZ - 150) - Math.abs(b.z - w.view.camZ - 150))[0];
    return p ? (w.rest.three ? perch3d(p) : { x: p.x + p.dx, z: p.z - 1, lift: p.lift }) : null;
  }

  /** A bug comes on where NH keeps it and the camera can see it (`pinned`: or at its place anyway); false when there's
   *  nowhere clear for it right now. `from`: it flies (or hops) in from there (a shaken bush, my villager, the rock),
   *  keeping to `area`. */
  function spawnBug(id: BugId | null, o: { from?: P3; area?: Patch; avoid?: Patch[]; taken?: P3[]; stay?: boolean | number; pinned?: boolean; keep?: BugOpts['keep']; place?: () => number } & Shared = {}): boolean {
    const { area, stay = true, pinned = false } = o;
    // (`place`: a seeded spot, a hook's bug's: the same spot and moves each run, as a hook's fish's)
    const r = o.place ?? d.rand;
    if (!id || bugs.length >= MAX_BUGS) return bugs.length > 0;
    d.preload(critterArt(id));
    void loadLines().catch(() => {});
    if (o.path) return placeBug(id, o, o.path);
    const flight = BUGS[id].flight, place = bugPlace(id);
    let spot: P3 | null = null, patch: Patch | null = null;
    const keep = d.guards(flight === 'perch' || flight === 'flower' ? 4 : 10);
    const ok = (p: P3) => groundOk(place, p.x, p.z) && d.seen(p.x, p.z, p.lift, keep);
    if (flight === 'perch') spot = perchSpot(BUGS[id].tree === 'palm', keep, pinned, r);
    else if (flight === 'flower') {
      // a ladybug or a mantis sits on a flower's head (the orchid mantis on a white one if there are any)
      let heads = flowerHeads();
      const shown = heads.filter((h) => d.seen(h.x, h.z, h.lift, keep, 5, 5));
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
      spot = heads.length ? pickOne(heads, r) : null;
    } else {
      let list = area ? [area] : patches(place);
      // the moth round a lamp; where there's none on screen, round a bush
      if (place === 'lights' && !list.some((a) => d.seen((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2, a.l0, null))) list = patches('bush').map((a) => ({ ...a, l0: a.l0 + 6, l1: a.l1 + 30 }));
      for (const a of shuffle([...list], r)) {
        const p = freeIn(a, ok, r);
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
        for (const a of seenFirst) if ((spot = freeIn(a, (p) => groundOk(place, p.x, p.z), r))) { patch = a; break; }
        if (!spot) {
          patch = seenFirst[0];
          spot = { x: (patch.x0 + patch.x1) / 2, z: (patch.z0 + patch.z1) / 2, lift: patch.l0 };
        }
      }
    }
    if (!spot) return false;
    const shown = d.seen(spot.x, spot.z, spot.lift, null);
    // (a perch's or a flower's spot is its one, vetted already with its own margins: the walk in never looks again)
    const oneSpot = flight === 'perch' || flight === 'flower';
    // this phone's own itinerary from there (critterPath.ts, as a shared one's), kept on screen and clear of the
    // controls when its spot is
    const total = typeof stay === 'number' ? stay : stay ? STAY_MS.bug : KEPT_MS;
    return placeBug(id, { ...o, at: { spot, patch: oneSpot ? null : patch }, keep: shown && !oneSpot ? ok : undefined }, { seed: (r() * 2 ** 32) >>> 0, t0: shared.now(), total });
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
      n: d.next(), id, flight: path.flight, place: path.place, x: at.x, z: at.z, lift: at.lift, ax: spot.x, az: spot.z, ms: 0,
      flip: spot.x >= site.midX, gone: false, sat: !!last?.sat && e >= last.t + last.ms,
      ...(path.flight === 'stalk' && { stalk: 'calm' as const }), cid: o.cid, legs: path.legs, start: path.start, t0: p.t0
    });
    const b = bugs.at(-1)!; // (the state's proxy: the timers compare against it)
    // (`&hop=still`, the e2e's: a hopper or a crawler holds the spot it came to, off its itinerary, so a spec stands my
    // villager in front of it once and taps once, never chasing it on a slow runner)
    if (hook('hop') === 'still' && (b.flight === 'hop' || b.flight === 'crawl')) offLegs(b);
    else d.later(() => fly(b), 60);
    const stay = o.stay ?? true;
    if (stay) d.later(() => bugLeave(b), stay === true ? STAY_MS.bug : stay);
    return true;
  }
  /** The white flowers' ids (the orchid mantis's). */
  const whiteHeads = () => flowerHeads().filter((h) => h.white).map((h) => h.fid);
  /** Its next move, at its time (critterPath.ts): a shared one's the same moves at the same moments on both phones.
   *  The 3D model follows the itinerary's own curve (bug3); the invisible sprite, the tap box's fallback, its legs. */
  function fly(b: Bug) {
    if (!isBug(b) || b.gone || b.held || !b.legs || b.t0 === undefined) return;
    if (b.stalk === 'rear') return d.later(() => fly(b), 600); // reared up at my tap: it holds still
    const e = shared.now() - b.t0;
    const k = b.legs.findIndex((l) => l.t + l.ms > e);
    if (k < 0) return;
    const l = b.legs[k];
    if (l.t > e) return d.later(() => fly(b), l.t - e);
    const left = Math.max(0, l.t + l.ms - e);
    b.sat = false;
    Object.assign(b, { ms: left, flip: l.x > b.x, x: l.x, z: l.z, lift: l.lift });
    if (l.sat) d.later(() => isBug(b) && !b.gone && !b.held && (b.sat = true), left);
    d.later(() => fly(b), left + 20);
  }
  /** Off its itinerary, from where it's drawn now (a startle, a charge, a rear, the net take it from there). */
  function offLegs(b: Bug) {
    if (!b.legs || !b.start || b.t0 === undefined) return;
    const m = d.mo.mos.get(d.mo.bugId(b)), p = m?.g.started ? { x: m.xyz[0], z: m.xyz[1], lift: m.xyz[2] } : bugAt(b.flight, b.legs, b.start, shared.now() - b.t0);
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
    d.later(() => dropBug(b), b.ms + 50);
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
        const m = d.mo.mos.get(d.mo.bugId(b)), qx = m?.g.started ? m.xyz[0] : b.x, qz = m?.g.started ? m.xyz[1] : b.z;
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
    if (bugs.length >= MAX_BUGS || !(forceFlea || fleaJumps(jst(now()).month, d.rand))) return;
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
    const bid = bushBug(month, hour, () => (won ? ((won = false), 0) : d.rand()), yieldSky.sky);
    if (bid) putBug(bid, 'bush', b.x, b.z);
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

  /** `?flea` (dev or test mode): every tap on my villager sends a flea hopping off it (the e2e's hook). */
  const forceFlea = hookFlag('flea');

  return {
    bugs: (): Bug[] => bugs,
    /** All gone at once (the critters' clearAll). */
    clear: () => void (bugs = []),
    isBug, dropBug, spawnBug, offLegs, bugLeave, whiteHeads, fromRock, fromVillager, flea, fromBush, theirBug
  };
}
