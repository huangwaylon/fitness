// The 3D island's villagers in 3D (villager3d/: NH's own models, rigged and posed in code), driven from the director in
// each frame: where each stands (its live position), which way it faces (the way it walks; else as the director says),
// its state (walking, standing, sitting on a seat, dozing) and its moments (a hop, a high five, a surprise, a sting),
// its face from its emote. The day's visitor is one more (slot `visitor`, and `visitor:b` for Reese's Cyrus: NH's special
// characters, converted as the villagers are), lying face down asleep when it's Gulliver (`prone`). A villager whose
// model hasn't loaded, or who has none (NH's 2.0 newcomers), is drawn as its card meanwhile (Island3D: `cards`); a
// visitor is drawn once its model is in. Still, a villager holds its pose: its bones are posed only while something moves
// (it walks, it acts, the camera moves); its blinks are a texture's offset, so the island idles as it did. What it
// wears (a birthday hat, the party glasses: assets.json `joint` models, their origin NH's head joint) rides its head bone.
import { Euler, Matrix4, Quaternion, Vector3 as V3, type Vector3, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { turn, wrapAngle } from '#lib/math.ts';
import { keyModel, MODELS } from './models3d.ts';
import { VILLAGER_S, type Villager3D } from '../villager3d/villager3d.ts';
import { loopNow } from '../villager3d/loopClock.ts';
import { BOARD_HIDE_MS, hidesIn, motionOf, RIDE_MOVES } from '../villager3d/poses-ride.ts';
import { outdoorPiece } from '#lib/layout/outdoor.ts';
import { villager3, type Person3 } from '../person3d/person3d.ts';
import { testHooks } from '#lib/ui-state/testMode.ts';
import { ACTION_MS, poseBuf, seatOf, type Action, type Pose, type State } from '../villager3d/poses.ts';
import { playPose } from '../tent/playPose.ts';
import { endPlay, type Play } from '../island/islandPlay.ts';
import { anglerOf, type Phase } from './fishing3d.ts';
import { bend } from './bend.ts';
import { nhLambert, withMaps } from './blank.ts';
import { overHead } from './biteMark.ts';
import { faceFloat, FACE_FLOAT_K, rodTarget } from './facing.ts';
import { anchorsOf, shapeOf, STALL_HIDE_MS, type Anchor } from '../villager3d/seats3d.ts';
import ISLAND_MODELS from '#lib/world/models.json' with { type: 'json' };
import { DECOR_SLOTS, DECOR_U, SCENERY, seatAt } from '#lib/world/world.ts';
import type { Face } from '../villager3d/faces.ts';
import type { Motion } from '../motion/reactions.ts';
import { site } from '../island/site.svelte.ts';
import { seatAnchor, seatNamed } from '../island/sitting.ts';
import { ASSET_MODELS } from './assets.ts';
import { barAt, barK, blendFrame, GRAB_MS, HELD, HELD_PROPS, HELD_SCALE, heldAt, heldIn, type Held } from './benchBar.ts';
import { WHOLE } from './things.ts';
import { glbLoader } from './gltf.ts';

export interface VSpec {
  /** The slot (an actor: mine, partner, third, visitor) and the roster id it draws. */
  slot: string;
  id: string;
  /** A person's model (person3d: their villager or their human player), by its key; else the roster id's villager. */
  model?: Person3;
  x: number;
  z: number;
  /** Its feet's height (the ground under it, a bridge's deck). */
  y: number;
  walking: boolean;
  /** Which way the director has it look: as drawn, inward, left or right. */
  face: 'home' | 'in' | 'l' | 'r';
  /** Its side of the island (inward: toward the middle). */
  side: 'left' | 'right';
  asleep: boolean;
  /** Asleep face down on the ground, its head to the left (Gulliver washed up). */
  prone?: boolean;
  /** On a seat: how high its top is (u), or null. */
  seat: number | null;
  /** The way it faces when it looks as drawn (three's yaw; K.K. on his stool, turned with it), else toward the camera. */
  yaw?: number;
  /** Lifted (a pull-up's rep). */
  lift: number;
  motion: Motion | null;
  motionN: number;
  emote: string | null;
  stung: boolean;
  shown: boolean;
  /** What it wears on its head (an asset key: deco/birthday-hat-pink, accessories/party-glasses), or null. */
  hat?: string | null;
  /** What it holds in its right hand (an asset key: tools/rod while fishing), or null; with a rod it stands fishing. */
  tool?: string | null;
  /** In the way of the board's focus (between the camera and the board): faded out. */
  away?: boolean;
  /** Playing a room's instrument outdoors (island/islandPlay.ts), this phone's: its pose held while it lasts. */
  play?: Play | null;
  /** On screen or near it (Island3D's view test, with a margin for the log's bend): off it, it's hidden and not
   *  posed (undefined: on). */
  seen?: boolean;
  /** Its walk asks for the full rate (pace.ts walkFast: fast on screen; undefined: yes); false, a distant walker slow
   *  on screen, it's the ambience (12 a second at rest), as a slow critter is. */
  fast?: boolean;
}

/** A frame's outcome (one object, written over each frame): the slots drawn as cards, whether one moves (the full
 *  rate), whether one's loop is the island's ambience (a gym piece's), and how long (ms) till a still one's face next
 *  changes (a blink: one frame then, Infinity none). */
interface Frame3 {
  cards: Set<string>;
  moving: boolean;
  ambient: boolean;
  wake: number;
}

export interface Villagers3 {
  /** One frame: `active` the island moves (the camera, a walk): the bones are posed. Returns the slots still drawn as
   *  cards (no model, loading, or not drawn yet: in the warm-up) and whether one moves. */
  frame(t: number, specs: readonly VSpec[], active: boolean): Frame3;
  /** The time of day's self-light (look.ts TOD lift). */
  lift(l: number): void;
  /** A villager's head (a balloon's, a hat's anchor), its world position (three's space) or null. */
  head(slot: string): Object3D | null;
  /** The bite's 「！」's spot over a villager's head as it's posed now (biteMark.ts overHead: three's space, unbent),
   *  written to `out`; null while it has no model (a card). */
  overHead(slot: string, out: Vector3): Vector3 | null;
  /** What a villager holds, its far end (a rod's tip: the fishing line's start), world space, or null. */
  tip(slot: string): Vector3 | null;
  /** A villager's tap area (u: its width across, its height over its feet): its body's core, from its head's height
   *  standing (NH's villagers: the head's base ~0.57 up the figure, the head and body ~0.6 as wide as tall), once it's
   *  stood once, or null. Island3D sizes its DOM card to it, not to its art's render. */
  size(slot: string): [number, number] | null;
  /** The way a villager's model faces now (three's yaw: its front along three's (sin, cos)), or null (no model). */
  yaw(slot: string): number | null;
  /** The angler's line up (the e2e's): headings in plan (degrees, world x/z: atan2(dx, −dz)) of its facing, its rod
   *  (hand → tip) and its line (tip → float), or null when it holds no aimed rod. */
  angler(slot: string): { facing: number; rod: number; line: number } | null;
  dispose(): void;
}

/** The director's motions as the 3D villagers' moments (each reaction its own: a dance, a laugh, a bow all played as a
 *  hop or a wave once, review 2026-11-22). */
const ACT: Partial<Record<Motion, Action>> = {
  hop: 'hop', hop2: 'hop', flap: 'hop', squish: 'hop', twirl: 'twirl', dance: 'dance', samba: 'dance', laugh: 'laugh',
  surprise: 'surprise', twitch: 'twitch', nod: 'nod', bow: 'bow', proud: 'proud', wiggle: 'wiggle',
  // group stretching (island/stretching.ts): NH's three, posed
  warmup: 'warmup', sidebend: 'sidebend', leap: 'jump',
  // the visitors' own: Celeste points at a falling star
  point: 'point'
};
/** The small moments in place (a nod, a bow, a wave: K.K.'s beat, the visitors'; a surprise, Gulliver's sleeping
 *  twitch: the user's call 2026-11-13; a hop, a twirl, a dance stay at the full rate), stepped at the ambient rate. */
const SMALL: ReadonlySet<Action> = new Set(['wave', 'surprise', 'twitch', 'nod', 'bow', 'proud', 'point']);
/** A director's motion as a moment: the action it plays (the sting's fright for a stung surprise), how long it keeps
 *  the villager busy (its own length: a flat 1.8 s held a 720 ms hop at the full rate a second past its pose, the
 *  island's rest at ~15 fps, review 2026-11-13; the pose's crossfade after it is `going`'s) and whether it's a small
 *  one in place; null for a motion with no moment. */
export function momentOf(motion: Motion | null, stung: boolean): { a: Action; ms: number; small: boolean } | null {
  const m = motion ? ACT[motion] : undefined;
  if (!m) return null;
  const a: Action = stung && motion === 'surprise' ? 'sting' : m;
  return { a, ms: ACTION_MS[a], small: SMALL.has(m) && !stung };
}
/** How fast a villager standing turns to where it looks (per second: ~0.4 s for a look aside), and how close (rad, 2°)
 *  is there. */
const FACE_K = 9, SNAP = 0.035;
/** The island's seats (world.ts SEATS) on their pieces: which piece, its model (villager3d/seats3d.json) and which of
 *  its seats (left to right). */
const SEAT_ON: Record<string, [piece: string, model: string, n: number]> = {
  seatMaeL: ['bench-mae', 'park-bench', 0], seatMaeR: ['bench-mae', 'park-bench', 1],
  seatPondL: ['bench-pond', 'log-bench', 0], seatPondR: ['bench-pond', 'log-bench', 1],
  stoolW: ['stool-1', 'log-stool', 0], stoolE: ['stool-2', 'log-stool', 0]
};
const MU = ISLAND_MODELS as unknown as Record<string, { mu: [number, number] }>;
/** A seat's anchor (three's space, on the ground at `floor`), as world.ts's island put its piece: the fixed decor at NH's
 *  furniture scale, a stool fitted to its height (the flipped one turned a little), facing the camera. */
function islandSeat(name: string, floor: number): Anchor | null {
  const on = SEAT_ON[name];
  if (!on) return null;
  const [id, model, n] = on, slot = DECOR_SLOTS.find((d) => d.id === id), sc = SCENERY.find((d) => d.id === id);
  const p = slot ?? sc;
  if (!p) return null;
  const s = slot ? DECOR_U : sc!.h / (MU[sc!.key]?.mu[1] ?? 4.2), yaw = sc?.flip ? 0.7 : 0;
  return anchorsOf(shapeOf('island', model), { x: p.x, z: -p.z, y: floor, yaw, s })[n] ?? null;
}
/** A seat on the layout: any piece's of the layout's with a model seat, default or new (island/sitting.ts:
 *  layout/nav.ts seatsOf's names, on its model as placeObjects stands it). */
function layoutSeat(name: string, floor: number): Anchor | null {
  const l = site.layout;
  return l ? seatAnchor(l, name, floor) : null;
}
/** My line's steps as my villager's moments (fishing3d.ts). */
const ANGLE_ACT: Partial<Record<Phase, Action>> = { cast: 'cast', bite: 'tug', reel: 'reel' };
/** Its emote as its face. */
function faceOf(emote: string | null, stung: boolean): Face | null {
  if (stung) return 'sting';
  if (!emote) return null;
  if (/heart|sparkle|glee|love|joy|note/.test(emote)) return 'happy';
  if (/bang|surprise/.test(emote)) return 'surprised';
  if (/sweat|sad|worry/.test(emote)) return 'sad';
  if (/zzz/.test(emote)) return 'sleepy';
  if (/cross|anger/.test(emote)) return 'cross';
  return null;
}
/** A fade out of the board's way, or back (ms). */
const FADE_MS = 220;
/** The weight bench's bar (its model's part: benchBar.ts), lifted off the rack by whoever presses on it. */
const BAR = ASSET_MODELS['decor/weight-bench']?.part ?? null;
/** The gym's barbell pressed in its place (benchBar.ts HELD): its own space into the bar's frame, once. */
const HELD_AT = (() => {
  const m = ASSET_MODELS[HELD];
  return BAR && m ? { model: HELD, inPart: heldIn(new Matrix4(), BAR.axis, m.min, m.max, HELD_SCALE) } : undefined;
})();
/** Lying down onto the bench before the hands go for the bar (villager3d.ts SIT_MS). */
const LIE_MS = 420;

/** What the villagers move of the things' (world3d/things.ts): a piece's part taken off it, and where it rests. */
export interface Parts {
  lift(id: string, part: string, m: Matrix4 | null, held?: { model: string; inPart: Matrix4 }): void;
  rest(id: string, part: string, out: Matrix4): Matrix4 | null;
}

/** `fishing`: anyone may fish here (the island; not the editor's K.K.), so NH's rod is loaded ahead. `ready`: a model
 *  would be drawn now (engine.ts ready: its materials out of the warm-up). */
export function createVillagers(add: (o: Object3D) => () => void, dir: string, kick: () => void, parts: Parts | null = null, fishing = true, ready: (o: Object3D) => boolean = () => true): Villagers3 {
  interface W {
    /** The model's key (person3d's, or the roster id) and, while a new look's loads over the old model, its key. */
    key: string;
    next: string | null;
    v: Villager3D | null;
    /** Its first model drawn (out of the engine's warm-up): its card till then. */
    drawn: boolean;
    loading: boolean;
    off: () => void;
    x: number;
    z: number;
    yaw: number;
    motionN: number;
    busyUntil: number;
    /** Its moment's a small one in place (a nod, a wave: SMALL), stepped at the ambient rate, not the full one; false
     *  for a big one (a hop) and a change of state (sitting down) till its pose has settled. */
    small: boolean;
    alpha: number;
    posing: boolean;
    hat: { key: string; obj: Object3D | null } | null;
    tool: { key: string; obj: Object3D | null } | null;
    /** The fishing step last seen (fishing3d.ts anglerOf(slot).n) and how long the rod stays in hand after the reel. */
    angleN: number;
    rodUntil: number;
    size?: [number, number];
    /** The weight bench's bar in its hands (benchBar.ts): the bench's id, when it goes for it, when it let go (null:
     *  held) and how far off the rack it was then; a piece held whole (`whole`: its grip) and its last frame in the hands. */
    bar: { piece: string; t0: number; off: number | null; kOff: number; whole: Held | null; last: Matrix4 } | null;
    /** In a toilet stall since (its door shut behind, it's hidden: tent/uses.ts HIDE_MS), or 0. */
    stall: number;
    /** The instrument it plays (its play's number, when it began on this clock), and its pose's buffer. */
    play: { n: number; t0: number; buf: Pose } | null;
    /** The piece it rides that moves (poses-ride.ts motionOf: lifted whole off its rest), and its frame as its seat put
     *  it and as carried (the seat puts it back each frame it's posed: carried from its base again, not twice). */
    ride: string | null;
    carry: { base: Matrix4; out: Matrix4 } | null;
  }
  const ws = new Map<string, W>();
  /** The seats' anchors (one object a seat: villager3d sitAt keeps to the one it's on). */
  const seats = new Map<string, Anchor | null>();
  /** The piece a seat is on and its kind (by the seat's anchor: the weight bench's id, for its bar; a piece held, its
   *  own: benchBar.ts HELD_PROPS). */
  const pieceOf = new Map<Anchor, { piece: string; kind: string }>();
  /** A ridden piece that moves (poses-ride.ts RIDE_MOVES) by its seat's anchor: its id, its room code (an outdoor piece's). */
  const ridden = new Map<Anchor, { piece: string; code: string }>();
  let seatsRev = -1;
  const anchorAt = (s: VSpec): Anchor | null => {
    const name = seatAt(Math.round(s.x), Math.round(s.z));
    if (!name) return null;
    // (on the layout, its seats move with it: worked out again on a new revision, the old ones let go of)
    if (seatsRev !== site.rev) (seats.clear(), pieceOf.clear(), ridden.clear(), (seatsRev = site.rev));
    if (!seats.has(name)) {
      const a = layoutSeat(name, s.y) ?? islandSeat(name, s.y), sp = a?.use && site.layout ? seatNamed(site.layout, name) : null;
      seats.set(name, a);
      if (a && sp && (a.use === 'press' || HELD_PROPS[sp.kind])) pieceOf.set(a, { piece: sp.piece, kind: sp.kind });
      else if (a?.use && sp && RIDE_MOVES.has(a.use)) ridden.set(a, { piece: sp.piece, code: outdoorPiece(sp.kind)?.code ?? '' });
    }
    return seats.get(name)!;
  };
  const barM = new Matrix4(), restM = new Matrix4(), handL = new V3(), handR = new V3(), headW = new V3(), fwdW = new V3();
  /** The bar back on its rack (a held piece back where it stands) at once (its presser gone, hidden). */
  const rack = (w: W) => {
    if (w.bar && (BAR || w.bar.whole)) parts?.lift(w.bar.piece, w.bar.whole ? WHOLE : BAR!.name, null);
    w.bar = null;
  };
  /** The bench's bar with its presser (benchBar.ts): off the rack once it's lain down, in its hands while it presses,
   *  back on the rack as it gets up; a piece held for its use (the barbell's curl, the kettlebell's swing, the dumbbell)
   *  off where it stands into the hands and back the same way. True while it's on its way. */
  function press(w: W, v: Villager3D, on: { piece: string; kind: string } | null, t: number): boolean {
    const piece = on?.piece ?? null;
    if (!parts || (!BAR && !(on && HELD_PROPS[on.kind]) && !w.bar?.whole)) return false;
    if (on && piece && (!w.bar || w.bar.piece !== piece || w.bar.off !== null)) {
      // (from where it was: let go of part-way, it comes back to the hands from there)
      const k = w.bar && w.bar.piece === piece ? barK(t, w.bar.t0, w.bar.off, w.bar.kOff) : 0;
      if (w.bar && w.bar.piece !== piece) rack(w);
      const spec = HELD_PROPS[on.kind];
      w.bar = { piece, t0: k > 0 ? t - k * GRAB_MS : t + LIE_MS, off: null, kOff: 0, whole: spec ?? null, last: w.bar?.last ?? new Matrix4() };
    } else if (!piece && w.bar && w.bar.off === null) {
      w.bar.kOff = barK(t, w.bar.t0, null, 0);
      w.bar.off = t;
    }
    const b = w.bar;
    if (!b) return false;
    const k = barK(t, b.t0, b.off, b.kOff);
    if (b.off !== null && k <= 0) {
      rack(w);
      return false;
    }
    if (b.whole) {
      // the piece itself, from where it stands to the hands (its last frame there kept: it goes back from it)
      if (!parts.rest(b.piece, WHOLE, restM)) return false;
      if (b.off === null && v.hands(handL, handR)) {
        const hb = v.head();
        if (hb) hb.getWorldPosition(headW);
        else headW.copy(handL).add(handR).multiplyScalar(0.5).y += 30;
        fwdW.set(Math.sin(v.group.rotation.y), 0, Math.cos(v.group.rotation.y));
        heldAt(b.last, restM, b.whole, handL, handR, headW, fwdW, 1);
      }
      if (k > 0) parts.lift(b.piece, WHOLE, blendFrame(barM, restM, b.last, k));
      return b.off !== null || k < 1;
    }
    // (lying down, the barbell's on the rack in the small bar's place: then off it for the hands)
    if (!BAR || !parts.rest(b.piece, BAR.name, restM) || (k > 0 && !v.hands(handL, handR))) return false;
    parts.lift(b.piece, BAR.name, barAt(barM, restM, BAR.axis, handL, handR, k), HELD_AT);
    return k < 1;
  }
  const rideM = new Matrix4(), rideD = new Matrix4(), rideQ = new Quaternion(), rideE = new Euler(), rideP = new V3(), rideS = new V3(), rideI = new Matrix4();
  /** A ridden piece back on its rest. */
  const unride = (w: W) => {
    if (w.ride) parts?.lift(w.ride, WHOLE, null);
    w.ride = null;
    w.carry = null;
  };
  /** A piece ridden (its rider `v` on `anchor`): moved off its rest by its motion on the loops' clock (the rooms'
   *  alike: tent/rideFx.ts), the rider with it when it carries them. */
  function rideStep(w: W, v: Villager3D, anchor: Anchor | null, on: { piece: string; code: string } | null) {
    if (w.ride && w.ride !== on?.piece) unride(w);
    if (!on || !anchor?.use || !parts || !parts.rest(on.piece, WHOLE, restM)) return;
    const e = restM.elements, m = motionOf(anchor.use, on.code, loopNow(), anchor.yaw - Math.atan2(e[8], e[10]));
    if (!m) return unride(w);
    rideE.set(m.rx, m.ry, m.rz);
    rideQ.setFromEuler(rideE);
    rideM.compose(rideP.set(m.x, m.y, m.z), rideQ, rideS.set(1, m.sy, 1));
    parts.lift(on.piece, WHOLE, rideD.multiplyMatrices(restM, rideM));
    w.ride = on.piece;
    if (!m.carry) return;
    // D = rest · motion · rest⁻¹ (no squash), onto the group as its seat put it
    rideM.compose(rideP, rideQ, rideS.set(1, 1, 1));
    rideD.multiplyMatrices(restM, rideM).multiply(rideI.copy(restM).invert());
    const g = v.group;
    g.updateMatrix();
    const c = w.carry ?? { base: new Matrix4(), out: new Matrix4() };
    if (!w.carry || !g.matrix.equals(c.out)) c.base.copy(g.matrix);
    rideD.multiply(c.base).decompose(g.position, g.quaternion, g.scale);
    g.updateMatrix();
    c.out.copy(g.matrix);
    w.carry = c;
  }
  let lastT = 0, liftL = 0.32, disposed = false;
  /** The frame's outcome and its slots seen (kept from frame to frame: no allocation a frame). */
  const out: Frame3 = { cards: new Set(), moving: false, ambient: false, wake: Infinity }, seenSlots = new Set<string>();
  const headP = new V3(), aimP = new V3(), crownP = new V3();
  const debug = testHooks() ? new Map<string, unknown>() : null;
  const playingFam = new Map<string, string>();

  const keyOf = (s: VSpec) => s.model?.key ?? s.id;
  const make = (s: VSpec): Promise<Villager3D> | null => (s.model ?? villager3(s.id, dir)).create(s.slot.length * 1.3);

  function ensure(s: VSpec): W {
    const key = keyOf(s);
    let w = ws.get(s.slot);
    // another look: drawn as it was till the new model is in, then swapped in place (where it stands, its seat, its
    // hat and rod taken up again); with nothing drawn yet, a new one at once
    if (w && w.key !== key && w.v && w.next !== key) {
      const was = w, p = make(s);
      was.next = key;
      if (p) void p.then((v) => {
        if (disposed || ws.get(s.slot) !== was || was.next !== key) return v.dispose();
        was.off();
        was.v?.dispose();
        Object.assign(was, { key, next: null, v, hat: null, tool: null, posing: true, size: undefined });
        v.lift(liftL);
        was.off = add(v.group);
        kick();
      }, () => was.next === key && (was.next = null));
    } else if (w && w.key !== key && !w.v) {
      w.off();
      ws.delete(s.slot);
      w = undefined;
    } else if (w && w.key === key) w.next = null;
    if (!w) {
      const nw: W = { key, next: null, v: null, drawn: false, loading: false, off: () => {}, x: s.x, z: s.z, yaw: 0, motionN: s.motionN, busyUntil: 0, small: true, alpha: 1, posing: true, hat: null, tool: null, angleN: anglerOf(s.slot).n, rodUntil: 0, bar: null, stall: 0, play: null, ride: null, carry: null };
      ws.set(s.slot, nw);
      const p = make(s);
      if (p) {
        nw.loading = true;
        void p.then((v) => {
          nw.loading = false;
          if (disposed || ws.get(s.slot) !== nw) return v.dispose();
          nw.v = v;
          v.lift(liftL);
          nw.off = add(v.group);
          kick();
        }, () => (nw.loading = false));
      }
      w = nw;
    }
    return w;
  }

  const loader = glbLoader({ ktx2: true });
  const wearBase = new URL('room/world3d/', new URL(document.baseURI)).href;
  /** A worn model (once per key; each villager its own copy), its materials the villagers' Lambert. */
  const worn = new Map<string, Promise<Object3D | null>>();
  const wearOf = (key: string): Promise<Object3D | null> => {
    let p = worn.get(key);
    if (!p) {
      const a = keyModel(key);
      p = !a ? Promise.resolve(null) : loader.loadAsync(`${wearBase}${a.m}.glb?v=${MODELS[a.m]?.v ?? 0}`).then((g) => {
        g.scene.traverse((n) => {
          const m = n as Mesh;
          if (!m.isMesh) return;
          const s0 = m.material as MeshStandardMaterial;
          // (bent with the island, as the villager it's put on: engine.ts add() bent what the villager had then, not
          // what its hand or head takes later; unbent, the rod and a hat were drawn off their hand and head by the
          // bend's drop, more the further from the camera's pivot, and slid as a pinch or a scroll moved the camera)
          m.material = bend(withMaps(nhLambert(s0, { lift: liftL })));
          m.castShadow = false;
          m.frustumCulled = false;
        });
        // (in the head bone's space, model units: the villager's own scale already on it)
        g.scene.scale.setScalar(a.s / VILLAGER_S);
        return g.scene;
      }, () => null);
      worn.set(key, p);
    }
    return p;
  };
  // NH's rod in ahead of the first cast (its model's fetch and parse took seconds on a slow phone and on CI's software
  // GL: the line could be out and gone before it was in hand); after the time of day's lift is set (Island3D, at once)
  if (fishing) setTimeout(() => void (disposed || wearOf('tools/rod')), 0);
  function wear(w: W, key: string | null) {
    if ((w.hat?.key ?? null) === key) return;
    w.v?.wear(null);
    w.hat = key ? { key, obj: null } : null;
    if (!key) return kick();
    const h = w.hat!;
    void wearOf(key).then((src) => {
      const head = w.v?.head();
      if (!src || !head || w.hat !== h || disposed) return;
      h.obj = src.clone();
      w.v!.wear(h.obj);
      w.v!.lift(liftL);
      kick();
    });
  }

  function holdTool(w: W, key: string | null) {
    if ((w.tool?.key ?? null) === key) return;
    w.v?.grip(null);
    w.tool = key ? { key, obj: null } : null;
    if (!key) return kick();
    const h = w.tool!;
    void wearOf(key).then((src) => {
      if (!src || !w.v || w.tool !== h || disposed) return;
      h.obj = src.clone();
      w.v.grip(h.obj);
      w.v.lift(liftL);
      w.posing = true;
      kick();
    });
  }

  function frame(t: number, specs: readonly VSpec[], active: boolean) {
    const dt = lastT ? Math.min(100, t - lastT) : 16;
    lastT = t;
    const cards = out.cards, seen = seenSlots;
    cards.clear();
    seen.clear();
    let moving = false, ambient = false, wake = Infinity;
    for (const s of specs) {
      seen.add(s.slot);
      const w = ensure(s), v = w.v;
      // (a new model's programs wait in the engine's warm-up, held back: it's hidden, its blob of shadow with it, and its
      // card stays till it's drawn, a frame soon to look again; drawn, never a gap with only the blob)
      if (!v || (!w.drawn && !(w.drawn = ready(v.group)))) {
        if (v) (v.group.visible = false), (moving = true);
        cards.add(s.slot);
        continue;
      }
      // (off screen: hidden, not drawn; still placed, its state and moments kept, posed again as it comes into view)
      const inView = s.seen !== false;
      v.group.visible = s.shown && inView;
      if (!s.shown) {
        rack(w);
        continue;
      }
      wear(w, s.hat ?? null);
      // its cast (fishing3d.ts: the critters' steps, mine or as its phone tells them): the rod's swing out, the tug at the
      // bite, the reel (the rod kept in hand till it's over, though the line's gone)
      const ang = anglerOf(s.slot);
      if (ang.n !== w.angleN) {
        w.angleN = ang.n;
        const a = ANGLE_ACT[ang.phase ?? 'wait'];
        if (a) {
          v.act(a);
          w.busyUntil = t + ACTION_MS[a];
          w.small = false;
          if (a === 'reel') w.rodUntil = t + ACTION_MS.reel;
        }
      }
      // (however far its float: the line runs from the rod's tip wherever it stands)
      const rod = s.tool === 'tools/rod' || t < w.rodUntil || (ang.phase !== null && ang.phase !== 'reel');
      holdTool(w, rod ? 'tools/rod' : (s.tool ?? null));
      if (debug) debug.set(s.slot, { t: Math.round(t), x: s.x, z: s.z, shown: s.shown, walking: s.walking, asleep: s.asleep, seat: s.seat, tool: s.tool ?? null, rod, angling: { ...ang } });
      // faded out of the board's way (and back), over FADE_MS
      const aim = s.away ? 0 : 1;
      if (w.alpha !== aim) {
        w.alpha = aim > w.alpha ? Math.min(aim, w.alpha + dt / FADE_MS) : Math.max(aim, w.alpha - dt / FADE_MS);
        v.opacity(w.alpha);
        moving = true;
      }
      // where it is, and how far it walked since the last frame (its stride follows it)
      const dx = s.x - w.x, dz = s.z - w.z, moved = Math.hypot(dx, dz);
      w.x = s.x;
      w.z = s.z;
      // which way: the way it walks; else the director's (left, right, inward), else toward the camera
      // (fishing: toward the float)
      // (face down: its head to the left, along the shore)
      // (playing an instrument: turned to it, island/islandPlay.ts)
      const pl = s.play && !s.walking && s.seat === null ? s.play : null;
      let want = s.prone ? -Math.PI / 2 : s.walking && moved > 0.05 ? Math.atan2(dx, -dz) : pl ? pl.yaw
        : s.face === 'l' ? -1.1 : s.face === 'r' ? 1.1 : s.face === 'in' ? (s.side === 'left' ? 0.6 : -0.6) : (s.yaw ?? 0);
      // (fishing, standing: straight at the float, NH's quick smooth turn as the cast goes out, and kept on it; square
      // on from the rod's hand, so the facing, the rod and the line are one line in plan. Seated or lying: no body
      // turn, the rod the way it faces: facing.ts)
      const angling = rod && !!ang.phase, aiming = angling && s.seat === null;
      if (aiming && !s.walking) {
        const hp = v.hand(), c = Math.cos(-w.yaw), sn = Math.sin(-w.yaw);
        const ox = hp ? hp.x - v.group.position.x : 0, oz = hp ? hp.z - v.group.position.z : 0;
        // (the hand in the body's own frame, three's)
        want = faceFloat(s.x, s.z, ang.x, ang.z, ox * c + oz * sn, -ox * sn + oz * c);
      }
      // on a seat: its anchor's way (a turned chair, the bike and the treadmill side on), so it isn't turning to the
      // front each frame only to be put back (that kept the island at its full rate)
      const anchor = s.seat !== null ? anchorAt(s) : null;
      const to = anchor ? anchor.yaw : s.seat !== null ? (s.yaw ?? 0) : want;
      w.yaw = turn(w.yaw, to, dt, s.walking ? 14 : aiming ? FACE_FLOAT_K : FACE_K);
      // (the last 2° snapped: ~0.3 s of frames a turn that no one could see)
      const turning = Math.abs(wrapAngle(to - w.yaw)) > SNAP;
      if (!turning) w.yaw = to;
      // its state, and its moment (the director's motion, once each)
      // on a seat: on its model's own (villager3d sitAt: the villager sits down there itself), dozing off on it asleep
      // (lying on one, the hammock: asleep it naps there; on a gym piece it uses it: asleep, it dozes there)
      const state: State = anchor
        ? anchor.use && !s.asleep ? anchor.use : anchor.lie ? (s.asleep ? 'nap' : 'lie') : anchor.stand ? 'doze' : 'sit'
        : s.prone ? 'prone' : s.asleep ? (s.seat !== null ? 'nap' : 'doze') : s.seat !== null ? 'sit' : s.walking ? 'walk' : rod ? 'fish' : 'idle';
      if (v.state() !== state) (w.posing = true), (w.small = false);
      v.set(state);
      if (s.motionN !== w.motionN) {
        w.motionN = s.motionN;
        // (the sting's fright: a dizzy wobble; its swollen eye stays on the face for the minute)
        const m = momentOf(s.motion, s.stung);
        if (m) {
          v.act(m.a);
          w.busyUntil = t + m.ms;
          w.small = m.small;
        }
      }
      v.face(faceOf(s.emote, s.stung) ?? (s.seat !== null && s.asleep ? 'sleepy' : null));
      // playing an instrument (tent/playPose.ts, as in the rooms): its pose held over its states till it's over, the
      // full rate while it plays (a few seconds)
      if (pl && w.play?.n !== pl.n) w.play = { n: pl.n, t0: t, buf: w.play?.buf ?? poseBuf() };
      if (debug && pl) playingFam.set(s.slot, pl.fam);
      const playU = pl && w.play ? t - w.play.t0 : Infinity;
      if (pl && playU < pl.ms) {
        v.hold(playPose(pl.fam, playU, pl.ms, 0, w.play!.buf));
        w.posing = true;
        if (inView) moving = true;
      } else if (w.play) {
        if (pl) endPlay(s.slot, pl);
        v.hold(null);
        w.play = null;
        w.posing = true;
      }
      // on its seat: its hips on the seat's top, its feet hanging in front
      if (anchor) {
        v.sitAt(anchor);
        w.yaw = anchor.yaw;
      } else {
        if (v.seat()) v.sitAt(null);
        const lift = s.seat !== null ? s.seat - seatOf(v.rig.body) * VILLAGER_S : s.lift;
        v.group.position.set(s.x, s.y + lift, -s.z + (s.seat !== null ? 2 : 0));
        v.group.rotation.y = w.yaw;
      }
      // the rod: at the float standing, straight ahead seated (its seat's way, once it's on it)
      const hp = angling ? v.hand() : null, at = hp ? rodTarget(!aiming, w.yaw, hp, ang) : null;
      v.aim(at ? aimP.set(at.x, 0, at.z) : null);
      const walks = s.walking || Math.abs(dx) + Math.abs(dz) > 0.01, acting = t < w.busyUntil;
      const busy = walks || acting || turning;
      // (in place, a turn or a small moment: the ambient rate, 12 a second at rest, the user's call 2026-11-11; a walk
      // or a big moment, a hop, the full rate)
      const inPlace = !walks && (!acting || w.small) && !aiming;
      // (a distant walk, slow on screen, the ambient rate too: walkFast; perf review 12-07, `vil` 38-53 % of the phones'
      // resting frames)
      const slowWalk = walks && s.fast === false && !acting && !aiming;
      if (busy && inView) {
        if (inPlace || slowWalk) ambient = true;
        else moving = true;
      }
      // posed (its breathing, its moment, its walk) while anything moves; still, it holds its pose and only its face
      // changes (a blink: a texture's offset and one redraw), so the island idles as it did
      // (out of view it isn't posed, but for an angler with its line out: the float in view draws its line from the
      // rod's tip, which holds where it last was otherwise; as the bench's bar below)
      if (!inView && !angling) w.posing = true;
      else if (active || busy || w.posing) {
        // (posed till it settles: a state's crossfade, an action, and once more after it stops)
        const going = v.step(t, s.walking ? moved : 0, s.walking ? (moved / Math.max(1, dt)) * 1000 : 0);
        w.posing = active || busy || going;
        // (a gym piece's loop alone is the island's ambience: its ambient rate, the frames it draws anyway while a
        // villager shows, not the full one)
        if (going && !v.looping() && !(inPlace && w.small && !active) && !(slowWalk && !active)) moving = true;
        else if (going) ambient = true;
        if (!going && !acting) w.small = true;
      } else {
        // still: only its face changes (a blink, a snore), one frame when it does: its next change asked for, not the
        // ambient rate's frames for as long as it stands there
        v.blink(t);
        wake = Math.min(wake, v.nextBlink(t));
      }
      // the weight bench's bar: in its hands while it presses on it (asleep there, it's on the rack); a piece held for its
      // use (the curl's barbell, the kettlebell, the dumbbell) the same
      const using = anchor?.use && v.state() === anchor.use ? (pieceOf.get(anchor) ?? null) : null;
      if ((using || w.bar) && press(w, v, using, t)) moving = true;
      // in a toilet stall: hidden once its door's shut behind (the portable toilet, a closed booth)
      // (and boarded into a rocket, the saucer, a closed cab: poses-ride.ts hidesIn)
      const rideOn = anchor?.use && v.state() === anchor.use ? (ridden.get(anchor) ?? null) : null, boarded = hidesIn(anchor?.use, rideOn?.code ?? '');
      const inStall = (anchor?.use === 'stall' || boarded) && v.state() === anchor?.use;
      if (inStall && !w.stall) w.stall = t;
      else if (!inStall) w.stall = 0;
      v.show(!(w.stall && t - w.stall >= (boarded ? BOARD_HIDE_MS : STALL_HIDE_MS)));
      // a piece ridden: its turn, rumble or squash (poses-ride.ts motionOf), its rider carried round with it
      rideStep(w, v, anchor, rideOn);
    }
    for (const [slot, w] of ws) if (!seen.has(slot)) {
      rack(w);
      unride(w);
      w.off();
      w.v?.dispose();
      ws.delete(slot);
    }
    out.moving = moving;
    out.ambient = ambient;
    out.wake = wake;
    return out;
  }

  // the e2e's (dev builds, test mode and the logic tier): a 3D villager's state, what it holds and its tip (three's space), and what its
  // last frame saw (its spec, the rod)
  const hook = debug && {
    last: (slot: string) => debug.get(slot) ?? null,
    state: (slot: string) => ws.get(slot)?.v?.state() ?? null,
    /** Its facing (radians, three's yaw), null till one is in. */
    yaw: (slot: string) => (ws.get(slot)?.v ? ws.get(slot)!.yaw : null),
    /** The model drawn (person3d's key: `v:<roster id>` a villager, `p:…` a human player), null till one is in. */
    model: (slot: string) => (ws.get(slot)?.v ? ws.get(slot)!.key : null),
    /** What stands for it in the last frame: its card, its model drawn (shown and out of the warm-up). */
    figure: (slot: string) => {
      const v = ws.get(slot)?.v;
      return { card: out.cards.has(slot), body: !!v && v.group.visible && ready(v.group) };
    },
    /** Its tap area (u: width, height), once measured. */
    size: (slot: string) => ws.get(slot)?.size ?? null,
    /** A human player drawn (player3d's: it has dress()), not a villager (a stand-in's too). */
    player: (slot: string) => !!ws.get(slot)?.v && 'dress' in ws.get(slot)!.v!,
    tool: (slot: string) => (ws.get(slot)?.tool?.obj ? ws.get(slot)!.tool!.key : null),
    tip: (slot: string) => ws.get(slot)?.v?.tip()?.toArray() ?? null,
    /** The weight bench's bar with it (benchBar.ts): the bench, how far off the rack (0 … 1), and its hands now and
     *  their middle (three's space), or null. */
    bar: (slot: string) => {
      const w = ws.get(slot), v = w?.v;
      if (!w?.bar || !v || !v.hands(handL, handR)) return null;
      return { piece: w.bar.piece, k: barK(lastT, w.bar.t0, w.bar.off, w.bar.kOff), l: handL.toArray(), r: handR.toArray(), hands: handL.add(handR).multiplyScalar(0.5).toArray() };
    },
    /** The materials on it drawn unbent (engine.ts bend: off the island it stands on), what it took up since included. */
    unbent: (slot: string) => {
      const out: string[] = [];
      ws.get(slot)?.v?.group.traverse((o) => {
        const m = (o as Mesh).material as Material | Material[] | undefined;
        for (const x of m ? (Array.isArray(m) ? m : [m]) : []) if (!x.userData.bent) out.push(o.name || o.type);
      });
      return out;
    },
    /** The instrument it plays now (islandPlay.ts: its family), or null. */
    playing: (slot: string) => (ws.get(slot)?.play ? (playingFam.get(slot) ?? null) : null),
    /** Its sting's swollen eye showing (the lump on its head bone). */
    stung: (slot: string) => !!ws.get(slot)?.v?.group.getObjectByName('sting-lump')?.visible
  };
  if (hook) window.__villagers3 = hook;

  return {
    frame,
    lift(l) {
      liftL = l;
      for (const w of ws.values()) w.v?.lift(l);
    },
    head: (slot) => ws.get(slot)?.v?.head() ?? null,
    overHead(slot, out) {
      const v = ws.get(slot)?.v, hb = v?.head();
      if (!v || !hb || !v.crown(crownP)) return null;
      // (crown() brought the bone's matrices up to date)
      return overHead(headP.setFromMatrixPosition(hb.matrixWorld), crownP, out);
    },
    tip: (slot) => ws.get(slot)?.v?.tip() ?? null,
    yaw: (slot) => (ws.get(slot)?.v ? ws.get(slot)!.yaw : null),
    angler(slot) {
      const w = ws.get(slot), v = w?.v, tip = v?.tip(), hand = v?.hand(), a = anglerOf(slot);
      if (!w || !v || !tip || !hand || !a.phase) return null;
      const deg = (r: number) => (r * 180) / Math.PI;
      // (three's z is the world's −z)
      return { facing: deg(w.yaw), rod: deg(Math.atan2(tip.x - hand.x, tip.z - hand.z)), line: deg(Math.atan2(a.x - tip.x, -(a.z + tip.z))) };
    },
    size(slot) {
      const w = ws.get(slot), v = w?.v;
      if (!w || !v) return null;
      // (measured standing: seated or lying its head is elsewhere)
      if (!w.size && v.state() === 'idle' && !v.seat()) {
        // (a human player: NH's taller figure, its head higher up it and narrower than a villager's: from its crown)
        if ('dress' in v) {
          // (its core, as a villager's: the head's crown a little over the box, which an oak's canopy then covers)
          const top = v.crown(crownP), h = top ? (top.y - v.group.position.y) * 0.88 : 0;
          if (h > 10) w.size = [Math.round(h * 0.5), Math.round(h)];
        } else {
          const hb = v.head(), h = hb ? (hb.getWorldPosition(headP).y - v.group.position.y) * 1.75 : 0;
          if (h > 10) w.size = [Math.round(h * 0.6), Math.round(h)];
        }
      }
      return w.size ?? null;
    },
    dispose() {
      disposed = true;
      for (const w of ws.values()) {
        w.off();
        w.v?.dispose();
      }
      ws.clear();
      // (the hook holds this island: gone with it)
      if (hook && window.__villagers3 === hook) delete window.__villagers3;
    }
  };
}
