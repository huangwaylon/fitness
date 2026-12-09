// The gym's own uses and ours that aren't in a registry of their own (poses.ts GymUse, dispatched by base(); poses-stand.ts
// and poses-ride.ts hold the stood-at and the ridden): NH's six (the bench press, the bike, the treadmill, the punching
// bag, the ball, the pull-up bar) and ours (the speed bag, the curl, the kettlebell's swing, the yoga mat, the
// Ring-Con, the climbing wall, a bath's soak, the toilets). Each pose as poses.ts draws its own (its header has the
// axes). Pure: unit-tested (uses.test.ts).
import { smooth01 } from '#lib/math.ts';
import { ARMS, TAU, add, armOf, arms, breathe, cyc, drift, rest, lie, shoulderOf, sitOn, squat, type Body, type Pose, type UseDef } from './poses-kit.ts';
import { YOGA_MS, yoga } from './yoga.ts';
import { walk } from './gait.ts';

/** The uses here (a piece's: villager3d/seats3d.ts Use, looped while it's on its piece). */
export type CoreUse = 'press' | 'pedal' | 'run' | 'punch' | 'speed' | 'bounce' | 'pullup' | 'curl' | 'swing' | 'yoga' | 'ring' | 'climb' | 'soak' | 'stall' | 'urinal' | 'squat';

/** One rep's length (ms) of each (the yoga's four flows one after another: yoga.ts; the climbing wall's round, up and
 *  down: whole reach-and-steps, MOVE_MS). */
const REP: Record<CoreUse, number> = {
  press: 1800, pedal: 760, run: 330, punch: 1100, speed: 180, bounce: 900, pullup: 4200, curl: 2200, swing: 1400, ring: 2600, soak: 3400, stall: 3400,
  urinal: 3200, squat: 3400, yoga: YOGA_MS, climb: 18 * 1300
};

// ---- NH's (its piece's anchor places it; NH's use, looped while it's on it) -------------------------------------------

/** The bench press's arms (lying, the body's forward is up: the arms forward point at the sky): forward at the bottom
 *  and locked out, the elbows' bend at the bottom (the hands over the sternum, not the face). */
export const PRESS = { bottom: -1.0, top: -1.5, elbow: 1.6 } as const;
/** Lying on the weight bench pressing the bar: the arms from the chest (elbows out, bent) straight up and down again,
 *  the knees bent over the bench's end, feet on the ground. */
function press(t: number, seed = 0): Pose {
  const p = lie(t, seed);
  // 0 at the chest, 1 locked out: up quicker than down
  const k = cyc(t, REP.press, seed), up = k < 0.4 ? smooth01(k / 0.4) : k < 0.55 ? 1 : 1 - smooth01((k - 0.55) / 0.45);
  const fwd = PRESS.bottom + (PRESS.top - PRESS.bottom) * up, down = ARMS * (0.45 + 0.45 * up), elbow = PRESS.elbow * (1 - up);
  p.j.Arm_1_L = [fwd, 0, -down];
  p.j.Arm_1_R = [fwd, 0, down];
  p.j.Arm_2_L = [0, -elbow, 0];
  p.j.Arm_2_R = [0, elbow, 0];
  p.j.Leg_1_L = [-0.5, 0, -0.12];
  p.j.Leg_1_R = [-0.5, 0, 0.12];
  p.j.Leg_2_L = [1.1, 0, 0];
  p.j.Leg_2_R = [1.1, 0, 0];
  p.j.Head = [-0.2 + 0.08 * up, 0, 0];
  return p;
}

/** On the exercise bike's saddle (sitOn's legs), pedalling: each thigh rising and falling half a turn from the other,
 *  the knee folding with it, leaning in to the handlebars, the hands on them. */
function pedal(t: number, body: Body, h: number, seed = 0): Pose {
  const p = sitOn(t, body, h, false, seed);
  const a = cyc(t, REP.pedal) * TAU, sL = Math.sin(a), cL = Math.cos(a);
  p.j.Leg_1_L = [-1.15 + 0.38 * sL, 0, -0.08];
  p.j.Leg_1_R = [-1.15 - 0.38 * sL, 0, 0.08];
  p.j.Leg_2_L = [1.25 + 0.4 * cL, 0, 0];
  p.j.Leg_2_R = [1.25 - 0.4 * cL, 0, 0];
  p.j.Ankle_L = [-0.2, 0, 0];
  p.j.Ankle_R = [-0.2, 0, 0];
  p.j.Arm_1_L = [-1.25, 0, -(ARMS - 0.25)];
  p.j.Arm_1_R = [-1.25, 0, ARMS - 0.25];
  p.j.Arm_2_L = [0, -0.35, 0];
  p.j.Arm_2_R = [0, 0.35, 0];
  p.j.Spine_1 = [0.24, 0, 0.04 * sL];
  p.j.Head = [-0.12, 0, 0];
  p.y += 0.06 * Math.abs(sL);
  return p;
}

/** Running in place on the treadmill's belt: the run's own stride (walk at a run's speed), the belt carrying the feet
 *  back under it. */
function run(t: number, body: Body): Pose {
  return walk(t, t / (REP.run * 2), 300, body);
}

/** At the punching bag: the guard up (the fists by the chin), a jab with one hand then the other, the body turning into
 *  each and bobbing on its toes. */
function punch(t: number, seed = 0): Pose {
  const p = arms(rest(), ARMS - 0.15, -1.0, 1.4);
  breathe(p, t, 1800, 1);
  const k = cyc(t, REP.punch, seed), half = k < 0.5 ? 0 : 1, u = (k % 0.5) / 0.5;
  // out fast, back slower
  const hit = u < 0.18 ? smooth01(u / 0.18) : u < 0.45 ? 1 - smooth01((u - 0.18) / 0.27) : 0;
  const L = half ? 0 : hit, R = half ? hit : 0;
  p.j.Arm_1_L = [-1.0 - 0.6 * L, 0, -(ARMS - 0.15) + 0.2 * L];
  p.j.Arm_1_R = [-1.0 - 0.6 * R, 0, ARMS - 0.15 - 0.2 * R];
  p.j.Arm_2_L = [0, -1.4 * (1 - L) - 0.1, 0];
  p.j.Arm_2_R = [0, 1.4 * (1 - R) + 0.1, 0];
  p.j.Spine_1 = [0.12, 0.22 * (R - L), 0];
  p.j.Head = [0.06, -0.1 * (R - L), 0];
  p.j.Leg_1_L = [-0.18, 0, -0.08];
  p.j.Leg_1_R = [0.12, 0, 0.08];
  p.y = 0.12 * Math.abs(Math.sin(k * TAU * 2));
  return p;
}

/** At the speed bag: the fists up by the eyes (as high as the arms go, a short villager's too), circling over each
 *  other in quick small rolls (REP.speed a turn, the two half a turn apart), the elbows out, a bob on the toes. */
function speed(t: number, seed = 0): Pose {
  const p = rest();
  breathe(p, t, 1600, 1);
  const a = cyc(t, REP.speed, seed) * TAU, s = Math.sin(a), c = Math.cos(a);
  // (the upper arms forward and up, out a little; the forearms folded up in front of the face, rolling)
  p.j.Arm_1_L = [-1.75 + 0.16 * s, 0, -(ARMS - 0.75) + 0.1 * c];
  p.j.Arm_1_R = [-1.75 - 0.16 * s, 0, ARMS - 0.75 + 0.1 * c];
  p.j.Arm_2_L = [0, -1.45 - 0.25 * c, 0];
  p.j.Arm_2_R = [0, 1.45 - 0.25 * c, 0];
  p.j.Spine_1 = [-0.05, 0, 0];
  p.j.Head = [-0.12, 0, 0];
  p.j.Leg_1_L = [-0.12, 0, -0.08];
  p.j.Leg_1_R = [0.08, 0, 0.08];
  p.y = 0.08 * Math.abs(Math.sin(cyc(t, REP.speed * 4, seed) * Math.PI));
  return p;
}

/** Bouncing on the exercise ball: seated on its top, a little hop up and the squash back down, the arms out for
 *  balance, the feet on the floor all through (BOUNCE_FEET): the knees bend as the hips rise, and a ball higher than the
 *  shins (a player's short legs on the island's 7.6) has the thighs sloping down to them, not the feet dangling. */
/** The ball's thigh off level (radians, + up) for hips `h` over the floor: the shin straight down from the knee to
 *  the floor (sitOn's reach), the thigh up when the seat's low, down when it's high. */
export function bounceThigh(body: Body, h: number): number {
  const k = (body.shin + 0.25 - h) / Math.max(0.5, body.thigh);
  return Math.max(-1.1, Math.min(1.05, Math.asin(Math.max(-1, Math.min(1, k)))));
}
function bounce(t: number, body: Body, h: number, seed = 0): Pose {
  const p = sitOn(t, body, h, false, seed);
  const b = Math.abs(Math.sin(cyc(t, REP.bounce * 2) * TAU));
  p.y += 0.55 * b;
  p.sq *= 1 - 0.05 * (1 - b);
  const th = bounceThigh(body, h + 0.55 * b);
  p.j.Leg_1_L = [-1.5 - th, 0, -0.14];
  p.j.Leg_1_R = [-1.5 - th, 0, 0.14];
  p.j.Leg_2_L = [1.5 + th, 0, 0];
  p.j.Leg_2_R = [1.5 + th, 0, 0];
  p.j.Arm_1_L = [-0.35, 0, -(ARMS - 0.55)];
  p.j.Arm_1_R = [-0.35, 0, ARMS - 0.55];
  p.j.Head = [-0.05 * b, 0, 0];
  return p;
}

/** How far up a pull-up is (0 hanging … 1 at the top) at `t`: two pull-ups, a rest (the island's old rhythm, Island3D's
 *  pullLift). */
export function pullAt(t: number, seed = 0): number {
  const k = cyc(t, REP.pullup, seed);
  const step = (a: number, b: number, c: number, d: number) => (k < a || k > d ? 0 : k < b ? smooth01((k - a) / (b - a)) : k <= c ? 1 : 1 - smooth01((k - c) / (d - c)));
  return Math.max(step(0, 0.08, 0.16, 0.24), step(0.32, 0.4, 0.48, 0.56));
}

/** One arm reaching from its shoulder to a point (x out from the shoulder, y up, z forward; model units) with its upper
 *  arm `u` and forearm `f` long, the elbow out to the side and down: the upper arm's and the forearm's turns, the left's
 *  (the right's mirrors z). The arm's plane tilted forward or back to the point (x), the elbow's bend in it (z). */
export function reachTo(x: number, y: number, z: number, u: number, f: number): { a1: [number, number, number]; a2: [number, number, number] } {
  const v = Math.hypot(y, z), tilt = Math.atan2(z, y), d = Math.max(Math.abs(u - f) + 1e-3, Math.min(u + f - 1e-4, Math.hypot(x, v)));
  const cl = (c: number) => Math.min(1, Math.max(-1, c));
  const alpha = Math.acos(cl((u * u + d * d - f * f) / (2 * u * d))), bend = Math.PI - Math.acos(cl((u * u + f * f - d * d) / (2 * u * f)));
  return { a1: [tilt, 0, Math.atan2(v, x) - alpha], a2: [0, 0, bend] };
}

/** The pull-up's hands on its bar (`grip` up, `bar` where on it: out from the middle and forward of the feet, the
 *  anchor's; none: as wide as the arms go, over the shoulders; model units): hanging from it on straight arms, the feet
 *  off the ground as far as the body's arms are short of it, pulled up till the hands are `top` of the arm from the
 *  shoulders, each arm's turns from the body's own measures (PULL: how straight hanging, how high at the top, how wide
 *  and how far forward or back the arms reach). */
const PULL = { hang: 0.97, top: 0.5, wide: 0.45, reach: 0.85 } as const;
function pullupBar(t: number, body: Body, grip: number, bar: readonly [number, number] = [Infinity, 0], seed = 0): Pose {
  const p = rest();
  const up = pullAt(t, seed);
  const [sx, u, f] = body.limb ?? [0.5 * body.hip, 0.5 * armOf(body), 0.5 * armOf(body)], sy = shoulderOf(body), L = u + f;
  // the hands along the bar as wide as the arms allow (at most its grips'); a grip further back or forward than the
  // arms reach brings the body under it (`z`)
  const x = Math.min(Math.max(0.05, bar[0] - sx), PULL.wide * L), zMax = Math.sqrt(Math.max(0, (PULL.reach * L) ** 2 - x * x));
  const z = Math.max(-zMax, Math.min(zMax, bar[1]));
  p.z = bar[1] - z;
  // hanging: the arms all but straight; at the top: the hands `top` of the arm from the shoulders (never lower down)
  const hang = grip - sy - Math.sqrt(Math.max(0, (PULL.hang * L) ** 2 - x * x - z * z)), top = Math.max(hang, grip - sy - Math.sqrt(Math.max(0, (PULL.top * L) ** 2 - x * x - z * z)));
  p.y = Math.max(0, hang + (top - hang) * up);
  const r = reachTo(x, grip - sy - p.y, z, u, f);
  p.j.Arm_1_L = r.a1;
  p.j.Arm_1_R = [r.a1[0], 0, -r.a1[2]];
  p.j.Arm_2_L = r.a2;
  p.j.Arm_2_R = [0, 0, -r.a2[2]];
  // the legs hanging, the knees tucking a little at the top (bent back further while the feet would touch the ground)
  const tuck = 0.45 * up + (p.y < 0.6 * body.shin ? 0.9 * (1 - p.y / (0.6 * body.shin)) : 0);
  p.j.Leg_1_L = [-0.15 * up, 0, -0.04];
  p.j.Leg_1_R = [-0.15 * up, 0, 0.04];
  p.j.Leg_2_L = [tuck, 0, 0];
  p.j.Leg_2_R = [tuck, 0, 0];
  p.j.Ankle_L = [0.35, 0, 0];
  p.j.Ankle_R = [0.35, 0, 0];
  p.j.Head = [-0.12 - 0.1 * up, 0, 0];
  breathe(p, t, 2600, 0.6);
  return p;
}

/** At a pull-up bar with no grip of its own (the island's stand: its pullLift): its hands up and forward toward the
 *  bar, pulled up by the arms' bend, the legs hanging and tucking a little at the top. */
function pullup(t: number, seed = 0): Pose {
  const p = rest();
  const up = pullAt(t, seed);
  // (out wide, up and forward to the bar's ends beside its head; the elbows bend as it pulls)
  p.j.Arm_1_L = [-2.0 + 0.3 * up, 0, -0.6 + 0.3 * up];
  p.j.Arm_1_R = [-2.0 + 0.3 * up, 0, 0.6 - 0.3 * up];
  p.j.Arm_2_L = [0, -0.9 * up, 0];
  p.j.Arm_2_R = [0, 0.9 * up, 0];
  p.j.Leg_2_L = [0.45 * up, 0, 0];
  p.j.Leg_2_R = [0.45 * up, 0, 0];
  p.j.Head = [-0.15, 0, 0];
  // (its chin over the bar at the top: 16u, in model units at the villagers' 5.4u)
  p.y = 3 * up;
  breathe(p, t, 2600, 0.6);
  return p;
}

// ---- ours: a held prop's lifts, the mat's yoga, the climbing wall, the bath, the stall --------------------------------


/** A curl (the barbell's, the dumbbell's), standing: the arms down holding it at the thighs, the elbows folding it up to
 *  the shoulders and lowering it slower, a little lean back at the top. The prop rides the hands (benchBar.ts). */
function curl(t: number, seed = 0): Pose {
  const p = rest();
  breathe(p, t, 2400, 0.8);
  const k = cyc(t, REP.curl, seed), up = k < 0.35 ? smooth01(k / 0.35) : k < 0.45 ? 1 : 1 - smooth01((k - 0.45) / 0.55);
  // (forward a touch as it comes up, the elbows by the sides)
  p.j.Arm_1_L = [-0.2 - 0.25 * up, 0, -(ARMS + 0.22)];
  p.j.Arm_1_R = [-0.2 - 0.25 * up, 0, ARMS + 0.22];
  p.j.Arm_2_L = [0, -0.15 - 1.95 * up, 0];
  p.j.Arm_2_R = [0, 0.15 + 1.95 * up, 0];
  p.j.Spine_1 = [0.04 - 0.08 * up, 0, 0];
  p.j.Head = [0.08 - 0.05 * up, 0, 0];
  p.j.Leg_1_L = [0, 0, -0.1];
  p.j.Leg_1_R = [0, 0, 0.1];
  return p;
}

/** The kettlebell's swing (a rep REP.swing): feet wider than the hips, two hands on the handle. From the bottom
 *  (hinged at the hips ~55°, the knees soft, the forearms against the inner thighs, the bell hiked back between the
 *  legs) the hips snap through, the torso comes upright and the straight arms float the bell up to the chest; a beat
 *  there, it falls, the arms come down first and the hips hinge back as the bell passes between the legs. The head in
 *  line with the spine. The bell hangs from the hands (benchBar.ts HELD_PROPS: along the arms). */
const SWING = {
  /** the torso's hinge at the bottom (radians off upright, the legs leaning back from the heels a part of it) */
  hinge: 1.0,
  /** the arms off hanging (forward −): down and back between the thighs at the bottom, a little over level at the top */
  armLow: 0.1, armTop: -1.55,
  /** the feet apart (each leg out), the hands in to the body's middle (the arms past hanging, toward each other) */
  stance: 0.24, inward: 0.22
} as const;
/** The swing's phase at k (0 … 1 of a rep): the hips' extension (0 hinged … 1 upright) and the bell's height (0 back
 *  between the legs … 1 at the chest). The hip snap and the arms move together: the hips open as the bell comes
 *  forward through hip height and are upright once it's there (HIPS), so the bell is never low with the torso
 *  upright; up quick, a float at the chest, the fall, a beat hinged with the bell back between the legs. Both start and
 *  end at 0 with no jump (the loop's seam). */
export function swingAt(k: number): { hips: number; bell: number } {
  const e = (a: number, b: number) => smooth01((k - a) / (b - a));
  // up 0 … 0.36, the float to 0.5, down 0.5 … 0.9, the bottom to 1
  const bell = k < 0.5 ? e(0, 0.36) : 1 - e(0.5, 0.9);
  return { hips: smooth01((bell - HIPS[0]) / (HIPS[1] - HIPS[0])), bell };
}
/** Where along the bell's arc the hips open, from hinged to upright: from the bell swinging forward past the knees to
 *  it out in front at the hips' height (the arms ~50° forward). */
const HIPS = [0.25, 0.75] as const;
function swing(t: number, body: Body, seed = 0): Pose {
  const p = rest();
  breathe(p, t, REP.swing, 0.6);
  const { hips, bell } = swingAt(cyc(t, REP.swing, seed)), h = 1 - hips;
  // the legs wide and soft at the bottom, the hips sent back (the legs lean back from the heels, the torso forward)
  squat(p, body, 0.16 * h * body.thigh);
  const back = 0.2 * h;
  p.pitch = -back;
  p.j.Leg_1_L = add(p.j.Leg_1_L, [0, 0.12, -SWING.stance]);
  p.j.Leg_1_R = add(p.j.Leg_1_R, [0, -0.12, SWING.stance]);
  p.j.Ankle_L = add(p.j.Ankle_L, [back, 0, SWING.stance * 0.8]);
  p.j.Ankle_R = add(p.j.Ankle_R, [back, 0, -SWING.stance * 0.8]);
  const hinge = (SWING.hinge + back) * h - 0.04 * hips;
  p.j.Spine_1 = [0.62 * hinge, 0, 0];
  p.j.Spine_2 = [0.25 * hinge, 0, 0];
  p.j.Spine_3 = [0.13 * hinge, 0, 0];
  // (the head along the spine, the eyes a little ahead)
  p.j.Head = [-0.15 * h, 0, 0];
  // straight arms, the hands together on the handle at the body's middle: from back between the thighs to the chest
  const fwd = SWING.armLow + (SWING.armTop - SWING.armLow) * bell;
  const inn = ARMS + 0.35 + SWING.inward;
  p.j.Arm_1_L = [fwd, 0, -inn];
  p.j.Arm_1_R = [fwd, 0, inn];
  p.j.Arm_2_L = [0, -0.06, 0];
  p.j.Arm_2_R = [0, 0.06, 0];
  return p;
}

/** The Ring-Con: held in both hands out in front of the chest (its ring clear of the body: a player's deep chest), a
 *  squat each rep, the ring squeezed (the hands in) at the bottom, every other rep pressed out at arm's length instead. */
function ring(t: number, body: Body, seed = 0): Pose {
  const p = rest();
  breathe(p, t, 2000, 1);
  const k = cyc(t, REP.ring, seed), press = cyc(t, REP.ring * 2, seed) >= 0.5;
  const down = k < 0.45 ? smooth01(k / 0.45) : k < 0.55 ? 1 : 1 - smooth01((k - 0.55) / 0.45);
  squat(p, body, 0.55 * down * body.thigh);
  const out = press ? down : 0, squeeze = press ? 0 : down;
  p.j.Arm_1_L = [-1.3 - 0.2 * out, 0, -(ARMS - 0.5) + 0.12 * squeeze];
  p.j.Arm_1_R = [-1.3 - 0.2 * out, 0, ARMS - 0.5 - 0.12 * squeeze];
  p.j.Arm_2_L = [0, -0.8 * (1 - out) - 0.1, 0];
  p.j.Arm_2_R = [0, 0.8 * (1 - out) + 0.1, 0];
  p.j.Spine_1 = [0.12 + 0.18 * down, 0, 0];
  p.j.Head = [-0.12 * down, 0, 0];
  return p;
}

/** The climbing wall's round (fractions of REP.climb): up its face till `up`, a look round at the top till `top`,
 *  back down till `down`, a rest at its foot. */
export const CLIMB = { up: 0.42, top: 0.52, down: 0.9 } as const;
/** One reach and step (ms): a hand up to the next hold, the other side's knee up after it; the body's bob with each pull
 *  (model units). */
const MOVE_MS = 1300, CLIMB_BOB = 0.5;
/** How far up the climber's feet are (0 … 1) at `t`, and whether it's going up (1), down (−1) or still (0). */
export function climbAt(t: number, seed = 0): { h: number; dir: -1 | 0 | 1 } {
  const k = cyc(t, REP.climb, seed);
  if (k < CLIMB.up) return { h: smooth01(k / CLIMB.up), dir: 1 };
  if (k < CLIMB.top) return { h: 1, dir: 0 };
  if (k < CLIMB.down) return { h: 1 - smooth01((k - CLIMB.top) / (CLIMB.down - CLIMB.top)), dir: -1 };
  return { h: 0, dir: 0 };
}
/** Climbing, facing the wall (its feet `top` villager units up at the top): a hand reaching up to a hold while the other
 *  pulls down to the shoulder, the opposite knee up onto the next foothold, side after side, the body rising (or sinking)
 *  with each pull; still at the top and the foot, both hands up on holds, looking about. */
function climb(t: number, top: number, seed = 0): Pose {
  const p = rest();
  breathe(p, t, 1700, 1);
  const { h, dir } = climbAt(t, seed), go = dir !== 0 ? 1 : 0;
  const tt = t + seed * 137, m = (((tt % MOVE_MS) + MOVE_MS) % MOVE_MS) / MOVE_MS, side = Math.floor(tt / MOVE_MS) % 2 ? 1 : -1;
  const reach = go * Math.sin(m * Math.PI), L = side < 0 ? reach : -0.6 * reach, R = side > 0 ? reach : -0.6 * reach;
  // the arms up the wall to the holds, clearly over the head (+z raises the left one from the T, −z the right), the
  // elbows bent, the reaching one straightening
  // (raised, +x tips them forward onto the wall's face)
  p.j.Arm_1_L = [0.25, 0, 1.2 + 0.3 * L];
  p.j.Arm_1_R = [0.25, 0, -1.2 - 0.3 * R];
  p.j.Arm_2_L = [0, -0.5 + 0.4 * L, 0];
  p.j.Arm_2_R = [0, 0.5 - 0.4 * R, 0];
  // the knee opposite the reaching hand up onto a hold
  const kL = Math.max(0, R), kR = Math.max(0, L);
  p.j.Leg_1_L = [-0.35 - 0.9 * kL, 0, -0.22];
  p.j.Leg_1_R = [-0.35 - 0.9 * kR, 0, 0.22];
  p.j.Leg_2_L = [0.55 + 1.1 * kL, 0, 0];
  p.j.Leg_2_R = [0.55 + 1.1 * kR, 0, 0];
  p.j.Ankle_L = [-0.3, 0, 0];
  p.j.Ankle_R = [-0.3, 0, 0];
  p.j.Spine_1 = [0.12, 0.08 * side * go, 0];
  p.j.Head = [dir < 0 ? -0.2 : -0.35, 0.15 * Math.sin(t / 1900 + seed) * (1 - go), 0];
  // (a bob up with each pull)
  p.y = top * h + CLIMB_BOB * reach;
  return p;
}

/** Soaking in a bath (the hips on the tub's inner floor: the anchor's), the legs out along it, the knees up a little,
 *  leaning back against its end, the hands on the knees, the head tipped back, slow deep breaths. In a narrow tub
 *  (`upright`: the oil barrel's, scripts/inner-floor.ts) upright in its middle instead, the knees drawn up to the chest, the arms round them, up
 *  on its board till the head's over the `rim` (a big head is wider than the barrel). */
function soak(t: number, body: Body, seed = 0, upright = false, rim = 0): Pose {
  const p = sitOn(t, body, 0.25 * body.shin, true, seed);
  breathe(p, t, 3400, 0.8);
  if (upright) {
    // the thighs up past the seat's knees-up, the shins folded back under them
    p.j.Leg_1_L = [-2.35, 0, -0.12];
    p.j.Leg_1_R = [-2.35, 0, 0.12];
    p.j.Leg_2_L = [2.55, 0, 0];
    p.j.Leg_2_R = [2.55, 0, 0];
    p.j.Ankle_L = [-0.3, 0, 0];
    p.j.Ankle_R = [-0.3, 0, 0];
    p.j.Spine_1 = [0, 0, 0.03 * Math.sin(t / 3100 + seed)];
    arms(p, ARMS + 0.1, -1.0, 0.8);
    p.j.Head = [0.06, 0.18 * drift(t * 0.4, seed), 0];
    p.y = Math.max(0, rim - (shoulderOf(body) - body.hip) + 0.15);
    return p;
  }
  p.j.Spine_1 = [-0.4, 0, 0.04 * Math.sin(t / 3100 + seed)];
  // (the hands in on the knees, not out on the rim: a player's long arms went through a drum-can's or a claw-foot's sides)
  arms(p, ARMS + 0.05, -0.75, 0.55);
  p.j.Head = [-0.28, 0.18 * drift(t * 0.4, seed), 0];
  return p;
}

/** In the toilet stall: sat on the seat (sitOn's legs), the hands on the knees; hidden once the door's shut. */
function stall(t: number, body: Body, h: number, seed = 0): Pose {
  const p = sitOn(t, body, h, true, seed);
  p.j.Arm_1_L = [-0.75, 0, -(ARMS + 0.05)];
  p.j.Arm_1_R = [-0.75, 0, ARMS + 0.05];
  return p;
}

/** At the standing toilet: stood facing it (its wall), the hands in front, the head bowed a little, the weight shifting
 *  now and then. */
function urinal(t: number, seed = 0): Pose {
  const p = arms(rest(), ARMS + 0.1, -0.5, 0.6);
  const b = breathe(p, t, 3200, 1);
  const shift = drift(t * 0.8, seed);
  p.j.Head = [0.22 + 0.02 * b, 0.12 * drift(t * 0.5, seed + 3), 0];
  p.j.Spine_1 = [0.04, 0, 0.03 * shift];
  p.j.Leg_1_L = [0, 0, -0.06];
  p.j.Leg_1_R = [0, 0, 0.06];
  p.j.TailRoot = [0, 0.2 * Math.sin(t / 900 + seed), 0];
  return p;
}

/** Squatting over the squat toilet (stood on its sides, facing its hood): down on the heels a whole thigh's length
 *  (squat(): the soles flat), the knees apart, leaning forward a little, the forearms on the knees. */
function squatOver(t: number, body: Body, seed = 0): Pose {
  const p = rest();
  breathe(p, t, 3400, 0.8);
  const a = squat(p, body, body.thigh);
  p.j.Leg_1_L = add(p.j.Leg_1_L, [0, 0, -0.28]);
  p.j.Leg_1_R = add(p.j.Leg_1_R, [0, 0, 0.28]);
  p.j.Spine_1 = [0.18 + 0.15 * a, 0, 0];
  arms(p, ARMS + 0.05, -0.55 - 0.2 * a, 1.0);
  p.j.Head = [-0.1 - 0.1 * a, 0.2 * drift(t * 0.5, seed), 0];
  return p;
}

/** Each use's rep (ms) and pose (the registries' UseDef but how it's got onto: seats3d.ts has theirs). */
export const CORE_USES: Readonly<Record<CoreUse, Omit<UseDef, 'on'>>> = {
  press: { ms: REP.press, pose: (t, o) => press(t, o.seed) },
  pedal: { ms: REP.pedal, pose: (t, o) => pedal(t, o.body, o.seatH ?? o.body.hip, o.seed) },
  run: { ms: REP.run, pose: (t, o) => run(t, o.body) },
  punch: { ms: REP.punch, pose: (t, o) => punch(t, o.seed) },
  speed: { ms: REP.speed, pose: (t, o) => speed(t, o.seed) },
  bounce: { ms: REP.bounce, pose: (t, o) => bounce(t, o.body, o.seatH ?? o.body.hip, o.seed) },
  pullup: { ms: REP.pullup, pose: (t, o) => (o.grip !== undefined ? pullupBar(t, o.body, o.grip, o.bar, o.seed) : pullup(t, o.seed)) },
  curl: { ms: REP.curl, pose: (t, o) => curl(t, o.seed) },
  swing: { ms: REP.swing, pose: (t, o) => swing(t, o.body, o.seed) },
  yoga: { ms: REP.yoga, pose: (t, o) => yoga(t, o.body, o.seed) },
  ring: { ms: REP.ring, pose: (t, o) => ring(t, o.body, o.seed) },
  climb: { ms: REP.climb, pose: (t, o) => climb(t, o.climb ?? 0, o.seed) },
  soak: { ms: REP.soak, pose: (t, o) => soak(t, o.body, o.seed, !!o.upright, o.rim) },
  stall: { ms: REP.stall, pose: (t, o) => stall(t, o.body, o.seatH ?? o.body.hip, o.seed) },
  urinal: { ms: REP.urinal, pose: (t, o) => urinal(t, o.seed) },
  squat: { ms: REP.squat, pose: (t, o) => squatOver(t, o.body, o.seed) }
};
