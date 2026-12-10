// The island's critters' taps (critters.svelte.ts, R3 H6's first seam): what a tap at client px is for (resolve: decided
// once for SceneTaps' claims and its tap), and what it does: my line's reel, a bug netted, dug up or a stalker come at, a
// bug startled off, the dive's chase, the bubbles' dive, a cast on the water; the boxes the bugs and shadows are tapped
// by. The critters' state is read through `d` (its getters) and moved by its actions: nothing of its own.
import type { World } from './camera.svelte.ts';
import { fx3d } from './to3d.svelte.ts';
import { SHOWN, drawn3, grow, inside, type Seen } from './hitbox.ts';
import { hitWorld, sceneSfx } from './sceneTaps.ts';
import { turnTo } from './avatar.ts';
import { site } from './site.svelte.ts';
import type { stageGeo } from './placement.ts';
import { claim, theirs } from './critterShare.ts';
import type { critterMotion3d } from './critterMotion3d.ts';
import type { Bubbles, Bug, Dive, Fish } from './critterTypes.ts';
import type { CritKind } from '../world3d/pace.ts';
import type { Line as MyLine } from '#lib/world/fishing.ts';
import { REAR_MS, netSwing, stalkTap } from '#lib/world/critters.ts';
import { landing } from '#lib/world/critterBits.ts';
import { clamp } from '#lib/math.ts';

/** What the taps read of the critters and ask of them. */
export interface Tapped {
  line(): MyLine | null;
  geo(): ReturnType<typeof stageGeo>;
  bugs(): readonly Bug[];
  fish(): Fish[];
  diving(): Dive | null;
  bubbles(): Bubbles | null;
  /** The sea creatures' module once loaded (world/sea.ts). */
  sea(): typeof import('#lib/world/sea.ts') | null;
  fishNow(f: Fish): { x: number; z: number };
  sizeU(f: Fish): number;
  mo: Pick<ReturnType<typeof critterMotion3d>, 'mos' | 'bugId' | 'len3'>;
  reelIn(): void;
  bugLeave(b: Bug, fast?: boolean, away?: number): void;
  dived(dv: Dive): void;
  diveAt(spot: Bubbles): void;
  castAt(at: { x: number; z: number }, seen: Seen, px: number, py: number): boolean;
  offLegs(b: Bug): void;
  full3(kind: CritKind, ms: number): void;
  later(fn: () => void, ms: number): void;
  isBug(b: Bug): boolean;
  dropBug(b: Bug): void;
  show(item: string, x: number, y: number, cid?: string): unknown;
}

/** NH's shovel at a mound and the earth flying up (the 3D island's): my dig's, the partner's. */
export const digFx = (x: number, z: number) => (fx3d('swing', x, z, 0, { v: 'shovel' }), fx3d('dust', x, z, 0, { v: '#b48a5a' }));

export function critterTaps(w: World, d: Tapped) {
  /** What a tap at client (px, py) meets here, decided once for claims() and tap(): my line's reel (`reel`); a bug
   *  that takes it (`bug`: netted, dug up, or a stalker come at: its act); past a bug only startled
   *  (`startled`: it flies off, the tap goes on), the shadow a dive chases (`chase`) or the dive spot's bubbles
   *  (`bubbles`); `none`, or `stop` (a burrower's mound missed: nothing else there takes it either). */
  type Hit =
    | { kind: 'reel' }
    | { kind: 'stop' }
    | { kind: 'bug'; b: Bug; r: DOMRect; act: ReturnType<typeof stalkTap> | null }
    | { kind: 'chase'; dv: Dive; startled: Bug | null; r: DOMRect | null }
    | { kind: 'bubbles'; spot: Bubbles; startled: Bug | null; r: DOMRect | null }
    | { kind: 'none'; startled: Bug | null; r: DOMRect | null };
  function resolve(px: number, py: number, seen: Seen, reel: boolean): Hit {
    if (d.line()) return reel ? { kind: 'reel' } : { kind: 'none', startled: null, r: null };
    if (!d.geo()) return { kind: 'none', startled: null, r: null };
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
    const dv = d.diving();
    if (dv && onChase(dv, px, py, seen)) return { kind: 'chase', dv, startled, r: br };
    const at = w.worldAtClient(px, py);
    const spot = d.bubbles(), S = d.sea();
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
    if (d.line() || !d.geo()) return null;
    const at = w.worldAtClient(px, py), to = at && (landing(at.x, at.z) ?? onShadow(px, py));
    return to && seen(to.x, to.z) ? to.water : null;
  }
  /** A tap on the scene (client px), before SceneTaps' own flourishes: true when a critter took it; only what shows there
   *  (`seen`); a line out reels in (`reel`: not on a building's door, which one goes through with it out). */
  function tap(px: number, py: number, seen: Seen = SHOWN, reel = true): boolean {
    const h = resolve(px, py, seen, reel);
    if (h.kind === 'reel') return (d.reelIn(), true);
    if (h.kind === 'stop') return false;
    if (h.kind === 'bug') return bugTapped(h, px, py);
    if (h.startled) {
      // it flies off (on both phones); the tap still lands where it was meant (a visitor, a shell, the grass)
      const b = h.startled, r = h.r!;
      claim(b.cid, b.id, b.x, b.z, 'flee');
      sceneSfx('bug-flee');
      d.bugLeave(b, true, px < r.left + r.width / 2 ? 1 : -1);
    }
    if (h.kind === 'chase') {
      turnTo(h.dv.x); // no walk: the chase is a timing game
      sceneSfx('splash');
      d.dived(h.dv);
      return true;
    }
    if (h.kind === 'bubbles') {
      // in place (avatar.ts): my villager turns to the bubbles and the dive plays there; the chase never walks
      turnTo(h.spot.x);
      d.diveAt(h.spot);
      return true;
    }
    return false;
  }
  /** A bug that takes the tap (resolve's): a stalker rears up or charges off, a burrower is dug up, the rest netted. */
  function bugTapped({ b, r, act }: Extract<Hit, { kind: 'bug' }>, px: number, py: number): boolean {
    const g = d.geo()!, at = { x: (r.left + r.width / 2 - g.r.left) * g.k, y: (r.top + r.height / 2 - g.r.top) * g.k };
    if (act) {
      // NH's tarantula: it rears up when it's come at, charges if you keep coming; settled again, it can be netted
      if (act === 'rear' || act === 'charge') turnTo(b.x); // no walk: its mood is the game
      if (act !== 'none') d.offLegs(b); // (come at, it stays where it is till it charges off or is netted)
      if (act === 'rear') {
        b.stalk = 'rear';
        d.full3('rear', REAR_MS + 200); // (its front lifted, drawn at once: it may have been resting, its model still)
        // reared up, on the 3D island too: it lifts its front (bug3) under NH's 「！」 till it settles (the 3D model
        // had no rear: the first tap showed nothing, the second came while it was reared and it always charged off)
        fx3d('bang', b.x, b.z, b.lift + 12, { ms: REAR_MS, held: () => d.isBug(b) && b.stalk === 'rear' });
        d.later(() => d.isBug(b) && b.stalk === 'rear' && (b.stalk = 'settled'), REAR_MS);
        return true;
      }
      if (act === 'charge') {
        claim(b.cid, b.id, b.x, b.z, 'flee');
        sceneSfx('bug-flee');
        const to = w.worldAtClient(px, py) ?? b;
        const dx = Math.sign(to.x - b.x) || 1;
        b.stalk = 'calm';
        Object.assign(b, { ms: 220, flip: dx > 0, x: b.x + clamp(to.x - b.x, -16, 16), z: b.z + clamp(to.z - b.z, -8, 8) });
        d.later(() => d.bugLeave(b, true, -dx), 260);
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
      d.dropBug(b);
      d.later(() => {
        sceneSfx('catch');
        d.show(b.id, at.x, at.y, b.cid);
      }, 260);
      return true;
    }
    // netted (its swing a catch)
    if (b.held) return true;
    // first wins: claimed at the tap (the relay's first claim is the catch)
    d.offLegs(b); // (netted where it's drawn)
    if (!claim(b.cid, b.id, b.x, b.z, 'net')) return true;
    // it holds still where it is (mid-flight included) under the net, swung where it is (my villager turns to it)
    Object.assign(b, { held: true, ms: 0 });
    turnTo(b.x);
    fx3d('swing', b.x, b.z, b.lift, { v: 'net', dir: b.x < site.midX ? -1 : 1 });
    sceneSfx('net');
    d.later(() => {
      d.dropBug(b);
      sceneSfx('catch');
      d.show(b.id, at.x, at.y, b.cid);
    }, 160);
    return true;
  }
  /** A tap on the water (SceneTaps, once nothing on it took the tap: a find, a visitor, a tree over it): the cast there
   *  from where my villager stands, or why not. True when it cast. */
  function fish(px: number, py: number, seen: Seen = SHOWN): boolean {
    if (d.line() || !d.geo()) return false;
    const at = w.worldAtClient(px, py);
    return !!at && d.castAt(at, seen, px, py);
  }
  /** A tap on a shadow as drawn (its body and half a finger round it: the ground under the finger may be the bank
   *  behind a narrow stream, near the horizon): where its float lands. */
  function onShadow(px: number, py: number): ReturnType<typeof landing> {
    for (const f of d.fish()) {
      if (f.gone) continue;
      const { p, cx, cy, half, shown } = seenOf(f);
      if (shown && Math.hypot(px - cx, py - cy) <= half + 22) return landing(p.x, p.z);
    }
    return null;
  }
  /** My line is out (SceneTaps: any tap on the island but a door is its reel, NH's A button). */
  const lineOut = (): boolean => !!d.line();
  /** Where a shadow is seen now (client px), its half-length there (px: the 3D model's, longer than the 2D sprite's in a
   *  fresh water) and whether it's in view. */
  function seenOf(f: Fish): { p: { x: number; z: number }; cx: number; cy: number; half: number; shown: boolean } {
    const p = d.fishNow(f), [cx, cy] = w.clientAt(p.x, p.z);
    return { p, cx, cy, half: ((w.rest.three ? Math.max(d.mo.len3(f), d.sizeU(f)) : d.sizeU(f)) / 2) * w.scaleAt(p.x, p.z) * w.view.s, shown: w.inView(p.x, p.z) };
  }
  /** Where a bug is drawn (client px): its 3D model's silhouette, at least 20 px each way about its middle (a bug's thin
   *  legs and wings); till its model is in, 24 px round its spot (bug3's, the 3D island's curve, once it moves; else
   *  its itinerary's start). The same for the DOM's taps and the 3D's (R4 step 7: no 2D sprite left). */
  function bugBox(b: Bug): DOMRect {
    const r3 = drawn3(w, d.mo.bugId(b));
    if (r3) {
      const bw = Math.max(r3.width, 20), bh = Math.max(r3.height, 20);
      return new DOMRect(r3.left + r3.width / 2 - bw / 2, r3.top + r3.height / 2 - bh / 2, bw, bh);
    }
    const m = d.mo.mos.get(d.mo.bugId(b)), [x, z, lift] = m?.g.started ? m.xyz : [b.x, b.z, 0];
    const [cx, cy] = w.clientAt(x, z, lift);
    return new DOMRect(cx - 12, cy - 12, 24, 24);
  }
  /** The dive's shadow darting off, catchable now, and a tap at client (px, py) is on it: within the dive's reach of
   *  where its 3D model is drawn (its spot till the model's in). */
  function onChase(dv: Dive, px: number, py: number, seen: Seen): boolean {
    if (!dv.chase || dv.gone || performance.now() > dv.until || !seen(dv.x, dv.z)) return false;
    const c = chaseMid(dv), reach = Math.max((d.sea()?.DIVE_U ?? 30) * w.scaleAt(dv.x, dv.z) * w.view.s, 22);
    return Math.hypot(px - c[0], py - c[1]) <= reach * 1.2;
  }
  const chaseMid = (dv: Dive): readonly [number, number] =>
    ((r) => (r ? [r.left + r.width / 2, r.top + r.height / 2] as const : w.clientAt(dv.x, dv.z)))(drawn3(w, `dive-${dv.n}`));
  /** Whether a tap at client (px, py) is on my bug as drawn: SceneTaps gives it the tap over the island's buttons (a bug
   *  flies or crawls in front of my villager, a canopy, a door). A fish's shadow lies on the water, behind them all: a
   *  button over it hides it, and the button keeps its tap (a canopy over the pond shakes its tree). */
  function onCritter(px: number, py: number): boolean {
    if (d.line()) return false;
    return d.bugs().some((b) => {
      return !b.gone && !theirs(b.cid) && inside(grow(bugBox(b), 0, 0), px, py);
    });
  }
  /** The bug a tap is for: of those mine to catch and shown, the one nearest it as drawn (null: none about). */
  function nearestBug(px: number, py: number, seen: Seen): Bug | null {
    let best: Bug | null = null, bd = Infinity;
    for (const b of d.bugs()) {
      if (b.gone || theirs(b.cid) || !seen(b.x, b.z)) continue;
      const r = bugBox(b), d = Math.hypot(px - (r.left + r.width / 2), py - (r.top + r.height / 2));
      if (d < bd) (best = b), (bd = d);
    }
    return best;
  }

  return { claims, fishClaims, tap, fish, lineOut, onCritter, onShadow, bugBox, chaseMid };
}
