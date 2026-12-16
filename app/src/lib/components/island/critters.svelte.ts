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
import { moveFast, pace, type CritKind } from '../world3d/pace.ts';
import { timers } from './timers.ts';
import { seeded } from '#lib/random.ts';
import { hook, islandSeed } from '#lib/world/devHooks.ts';
import { untrack } from 'svelte';
import { grow, hitSources, type Seen } from './hitbox.ts';
import { artUrl } from '#lib/art.ts';
import { jst, now } from '#lib/time/clock.ts';
import { sceneSfx } from './sceneTaps.ts';
import type { Box } from '#lib/world/geom.ts';
import { clearAt, guardsU, stageGeo } from './placement.ts';
import { loadLines } from './catchLine.ts';
import { findArt } from '#lib/world/beach.ts';
import { partnerTurnTo } from './avatar.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import type { Who } from '#lib/types.ts';
import type { How } from '#lib/contract/live-protocol.ts';
import { bubblesAt, bugAt, inWater } from './critterPath.ts';
import { tellPartner } from './partnerNews.ts';
import type { DiveItem } from '#lib/world/sea.ts';
import type { World } from './camera.svelte.ts';
import { SEA_BOX, SHORE_Z } from '#lib/world/world.ts';
import {
  BUGS, FISH, FRESH, SEA_SWIM, swimPick, type BugId, type FishId, type Swim
} from '#lib/world/critters.ts';
import { critterArt, type Water } from '#lib/world/critterBits.ts';
import type { PondFishId } from '#lib/world/pondFish.ts';
import type { FreshWhere } from '#lib/world/world.ts';
import { type Bubbles, type Bug, type Dive, type Fish, type Shared } from './critterTypes.ts';
import { critterTaps, digFx } from './critterTaps.ts';
import { critterBugs } from './critterBugs.svelte.ts';
import { critterFish } from './critterFish.svelte.ts';
import { critterMotion3d } from './critterMotion3d.ts';
import { once } from '#lib/once.ts';
import { claim, nameOf, artOf, verbOf } from './critterShare.ts';
import { catchPlates } from './critterCatch.ts';
import { critterLines } from './critterLines.svelte.ts';
import { critterProbes } from './critterProbes.svelte.ts';
import { critterVisits } from './critterVisits.svelte.ts';
import { critters3d } from './critters3d.svelte.ts';

/** A critter this near the screen's edges (px) is in view for the ambience (its model's size, a bug's lift over it). */
const SEEN_PAD = 80;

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

    /** A spot of bubbles in the sea: something to dive for. */
    let bubbles = $state<Bubbles | null>(null);
    /** A dive: the splash, then (a quick one) its shadow darting off, catchable until `until`. */
    let diving = $state<Dive | null>(null);
    /** The sea creatures' module (world/sea.ts): loaded with the first bubble spot, out of the island's first load. */
    let S: typeof import('#lib/world/sea.ts') | null = null;
    const loadSea = once(() => import('#lib/world/sea.ts').then((m) => (S = m)));
    let seq = 0;
    $effect(() => {
      const list = () => bugLife.bugs().flatMap((b) => (!b.gone ? [{ box: grow(bugBox(b)), kind: 'bug' }] : []));
      hitSources.add(list);
      return () => void hitSources.delete(list);
    });

    // ---------- timers (all cleared when the critters leave) ----------
    const pending = timers(), later = pending.later;
    function clearAll() {
      pending.clear();
      fishL.clear();
      bugLife.clear();
      bubbles = diving = null;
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

    function preload(key: string) {
      const url = artUrl(key);
      if (url) new Image().src = url;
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
      line: () => fishL.line(), nose: () => fishL.nose(), lineN: () => fishL.lineN(), relayNow: () => shared.now(), snapshot: (v) => $state.snapshot(v) as typeof v
    });
    const { mos, balls, fishId, bugId } = mo;
    // ---------- the fish and my line (critterFish.svelte.ts) ----------
    const fishL = critterFish(w, {
      seen, guards, preload, rand, enabled, between, next: () => ++seq, later, freeSwim, stageAt, show: (...a) => show(...a),
      onShadow: (px, py) => taps.onShadow(px, py), others: () => others, mo
    });
    const { fish: allFish, fishNow, sizeU, spawnFish, loadPond, swimTo, letGo, fishByKey, castAt, reelIn, tick } = fishL;
    // ---------- bugs (critterBugs.svelte.ts) ----------
    const bugLife = critterBugs(w, { seen, guards, preload, rand, next: () => ++seq, later, mo });
    const { isBug, dropBug, spawnBug, offLegs, bugLeave, whiteHeads, fromRock, fromVillager, flea, fromBush, theirBug } = bugLife;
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
    /** Whether a critter is in view this frame, or will be in its move (pace.ts seen: the ambience only then): where
     *  its model was last drawn, where it's heading, or half way. One off screen draws nothing; its next move (a new
     *  heading: the effect below wakes the island) is judged again. */
    function critSeen(): boolean {
      const on = (x: number, z: number) => w.inView(x, z, SEEN_PAD);
      const any = (id: string, x: number, z: number) => {
        const m = mos.get(id);
        return on(x, z) || (!!m && (on(m.xyz[0], m.xyz[1]) || on((m.xyz[0] + x) / 2, (m.xyz[1] + z) / 2)));
      };
      return allFish().some((f) => any(fishId(f), f.x, f.z)) || bugLife.bugs().some((b) => any(bugId(b), b.x, b.z));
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
      pace.seen = critSeen;
      wake();
      return () => {
        pace.ambient--;
        if (pace.seen === critSeen) pace.seen = null;
      };
    });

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
      if (f && fishL.line()?.fish === fishId(f)) queueMicrotask(tick);
      if (how === 'flee') {
        if (f && fishL.has(f)) {
          // (from where it is now: mid-swim)
          const p = fishNow(f);
          Object.assign(f, { x: p.x, z: p.z, dash: true, gone: true });
          swimTo(f, p.x + (f.flip ? 30 : -30), p.z, 650);
          later(() => fishL.drop(f), 700);
        }
        if (b) bugLeave(b, true);
        if (bb && bubbles === bb) bubbles = null;
        if (dv) getAway(dv.n, true);
        return;
      }
      const at = e.at ?? (f ? [f.x, f.z] : b ? [b.x, b.z] : bb ? [bb.x, bb.z] : null);
      const gone = () => {
        if (f && fishL.has(f)) {
          f.gone = true;
          later(() => fishL.drop(f), 500);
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
      line: () => fishL.line(), geo, bugs: () => bugLife.bugs(), fish: allFish, diving: () => diving, bubbles: () => bubbles, sea: () => S,
      fishNow, sizeU, mo, reelIn, bugLeave, dived, diveAt, castAt, offLegs, full3, later, isBug, dropBug, show
    });
    const { bugBox, chaseMid } = taps;
    // the e2e's boxes and lists, and window.__fish (critterProbes.svelte.ts)
    critterProbes(w, {
      fish: allFish, bugs: () => bugLife.bugs(), line: () => fishL.line(), lines: () => others.all(), bubbles: () => bubbles, diving: () => diving,
      chaseAt: () => (diving?.chase ? chaseMid(diving) : null), fishId, bugId, fishNow, sizeU, bugBox, why: () => fishL.why(), bites: () => others.bites()
    });
    // ---------- the others' lines (critterLines.svelte.ts) ----------
    const others = critterLines({ line: () => fishL.line(), fish: allFish, fishByKey, fishId, fishNow, sizeU, swimTo, letGo, later });

    // ---------- the visits (critterVisits.svelte.ts) ----------
    critterVisits({
      scene: o.scene, enabled, later, clearAll,
      hasFish: (pool) => fishL.hasPool(pool), hasBubbles: () => !!bubbles, diving: () => !!diving, hasBug: (cid) => bugLife.bugs().some((b) => b.cid === cid),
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
        if (!spawnBug(id, { stay: false, pinned: tries >= 4, cid, place: hookRand }) && ++tries < 10) later(() => bugFor(id), 400);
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
    critters3d(w, { fish: allFish, bugs: () => bugLife.bugs(), bubbles: () => bubbles, diving: () => diving, line: () => fishL.line(), rings: () => fishL.rings(), lines: () => others.all() }, mo);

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

