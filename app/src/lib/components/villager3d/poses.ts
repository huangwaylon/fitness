// NH's villagers in motion (villager3d): NH's files have no animation clips, so every motion is drawn here, on the
// skeleton, procedurally: small, bouncy, simple, as NH's are. Pure functions of time → a pose (joint rotations and the
// body's lift, squash and pitch); rig.ts puts a pose on the bones. Unit-tested.
//   Rotations are about the model's own axes at rest (y up, z the way it faces, x to its left), applied z, then y, then
//   x: +x pitches a part forward and down (a bow, a head's droop, a hanging leg or arm swung back), +y turns it to the
//   villager's left, +z rolls it toward its right. A child's rotation is in its parent's rest frame (the parent's turn
//   carries it): so a forearm bends about y (+y folds the right one forward, −y the left), as it would from NH's bind
//   pose, a T, whatever the upper arm does. The arms are lowered from the T by ARMS (each pose says how far).
//   Base states loop (idle, walk, sit, lie, nap, doze, prone); actions play once over a base (hop, wave, high five, the
//   surprise, the sting's wobble, a sleeper's twitch) and hand back; a state change crossfades over FADE_MS.
import { clamp01, smooth01 } from '#lib/math.ts';
import { ARMS, TAU, add, arms, breathe, drift, knees, lie, rest, sitOn, type BaseOpts, type Body, type Pose, type UseDef } from './poses-kit.ts';
import { STAND_USES } from './poses-stand.ts';
import { RIDE_USES } from './poses-ride.ts';
import { CORE_USES, type CoreUse } from './poses-gym.ts';
import { walk } from './gait.ts';

export { JOINTS, mix, over, poseBuf, seatOf, sitOn, type Body, type Joint, type Pose } from './poses-kit.ts';
export { strideOf, walk } from './gait.ts';

export type State = 'idle' | 'walk' | 'sit' | 'lie' | 'nap' | 'doze' | 'fish' | 'prone' | GymUse;
/** The uses kept in their own registries (a UseDef each): the ones stood at (poses-stand.ts: a stove's cooking, a desk's
 *  typing …) and the ones ridden or sat in (poses-ride.ts). */
export const MORE_USES: Readonly<Record<string, UseDef>> = { ...STAND_USES, ...RIDE_USES };
/** A piece's use (villager3d/seats3d.ts Use), each a base state looped while it's on its piece: the gym's six NH lets
 *  one use and ours (poses-gym.ts), the stood-at and the ridden (MORE_USES). */
export type GymUse = CoreUse | keyof typeof STAND_USES | keyof typeof RIDE_USES;
export const GYM_USES: readonly GymUse[] = [...(Object.keys(CORE_USES) as CoreUse[]), ...(Object.keys(MORE_USES) as GymUse[])];
/** One rep's length (ms) of each. */
export const REP_MS = Object.fromEntries(GYM_USES.map((u) => [u, (MORE_USES[u] ?? CORE_USES[u as CoreUse]).ms])) as Record<GymUse, number>;
export const isGym = (s: State): s is GymUse => (GYM_USES as readonly string[]).includes(s);
export type Action = 'hop' | 'wave' | 'highfive' | 'surprise' | 'sting' | 'cast' | 'tug' | 'reel' | 'warmup' | 'sidebend' | 'jump' | 'twitch'
  // the director's reactions, each its own (world3d/villagers.ts ACT: they all played as a hop or a wave)
  | 'nod' | 'bow' | 'proud' | 'laugh' | 'twirl' | 'dance' | 'wiggle' | 'point';
export const ACTION_MS: Record<Action, number> = {
  hop: 720, wave: 1700, highfive: 1000, surprise: 650, sting: 1400, cast: 620, tug: 420, reel: 700, twitch: 460,
  // group stretching's three (island/stretching.ts POSE_MS each, a beat less: each hands over to the next)
  warmup: 1950, sidebend: 1950, jump: 1950,
  nod: 700, bow: 1100, proud: 1100, laugh: 900, twirl: 900, dance: 1600, wiggle: 800, point: 1400
};
export const FADE_MS = 150;
/** The quickest back-and-forth a moment has (ms a cycle: a laugh's shake, a wiggle's sway): ten frames at the island's
 *  30 fps, so it reads as a motion, not a buzz (poses.test: no moment's joint turns back faster). */
export const SHAKE_MS = 330;
/** The high five's raised arm and the warm-up's top (forward, up past level: radians) for a villager: its arms are
 *  short under a big head, so up and well forward, beside the head and in front of it, where the island's camera
 *  sees them. A player's reach higher (player3d/tune.ts). */
export const HIGH5 = [0.9, 0.9] as const, WARM_UP = [0.3, 0.45] as const;

// ---- the base states -------------------------------------------------------------------------------------------------

/** Standing: breathing, the head looking about now and then, the tail and the arms barely moving. */
export function idle(t: number, seed = 0): Pose {
  const p = arms(rest());
  const b = breathe(p, t, 3200, 1);
  const look = drift(t, seed);
  p.j.Head = [0.06 * drift(t * 0.7, seed + 3), 0.42 * look * Math.abs(look), 0.04 * drift(t * 1.3, seed + 5)];
  p.j.Neck = [0, 0.12 * look, 0];
  p.j.Arm_1_L = add(p.j.Arm_1_L, [0, 0, 0.03 * b]);
  p.j.Arm_1_R = add(p.j.Arm_1_R, [0, 0, -0.03 * b]);
  p.j.TailRoot = [0, 0.25 * Math.sin(t / 700 + seed), 0];
  return p;
}

/** Sitting (a bench, a stool, a chair): thighs level, shins down, hands in the lap, the feet swinging a little. Its
 *  hips sink by its thigh's length, so its feet stay where they stood. */
export function sit(t: number, body: Body, seed = 0): Pose {
  const p = arms(rest(), ARMS + 0.12, -0.55, 0.7);
  breathe(p, t, 3400, 1);
  const kick = Math.sin(t / 520 + seed);
  p.j.Leg_1_L = [-1.5, 0, -0.06];
  p.j.Leg_1_R = [-1.5, 0, 0.06];
  p.j.Leg_2_L = [1.5 + 0.22 * kick, 0, 0];
  p.j.Leg_2_R = [1.5 - 0.22 * kick, 0, 0];
  p.j.Spine_1 = [-0.05, 0, 0];
  const look = drift(t, seed);
  p.j.Head = [0.05, 0.35 * look, 0.05 * drift(t * 1.2, seed + 2)];
  p.y = -body.thigh;
  return p;
}


/** Asleep lying down: slower, deeper breaths, the head rolled to one side (the knees drawn up on a short bed). */
function nap(t: number, seed = 0, short = 0, body?: Body): Pose {
  const p = arms(rest(), ARMS + 0.25);
  breathe(p, t, 5200, 2.2);
  p.pitch = -Math.PI / 2;
  p.j.Head = [-0.1, 0.5, 0.1];
  p.j.Arm_1_L = add(p.j.Arm_1_L, [-0.4, 0, 0.3]);
  knees(p, short, body);
  void seed;
  return p;
}

/** Asleep face down on the ground (Gulliver washed up on the beach, NH): flat on its front, the arms limp out by its
 *  sides, the legs straight, the head turned a little to one side, slow snoring breaths. */
function prone(t: number, seed = 0): Pose {
  const p = arms(rest(), ARMS * 0.55);
  breathe(p, t, 4000, 2.4);
  p.pitch = Math.PI / 2;
  p.j.Head = [0.05, 0.18 + 0.03 * Math.sin(t / 2600 + seed), 0];
  p.j.Leg_1_L = [0, 0, -0.08];
  p.j.Leg_1_R = [0, 0, 0.08];
  p.j.Ankle_L = [0.5, 0, 0];
  p.j.Ankle_R = [0.5, 0, 0];
  return p;
}

/** Dozing on its feet (NH's villagers nodding off at night): the head drooping, slow deep breaths, a sway, and now
 *  and then the nod as it catches itself. */
function doze(t: number, seed = 0): Pose {
  const p = arms(rest(), ARMS + 0.06);
  const b = breathe(p, t, 4600, 2);
  const cyc = ((t + seed * 1000) % 7000) / 7000;
  // the droop deepens over the cycle and snaps back at its end (the nod)
  const nod = cyc < 0.92 ? smooth01(cyc / 0.92) : 1 - smooth01((cyc - 0.92) / 0.08);
  p.j.Head = [0.28 + 0.22 * nod + 0.03 * b, 0, 0.06 * Math.sin(t / 2300)];
  p.j.Spine_1 = [0.08 + 0.05 * nod, 0, 0.03 * Math.sin(t / 2300)];
  p.y = -0.05 * nod;
  return p;
}

/** The rod's arm forward while fishing (radians about x): its hand at the chest. */
const ROD_X = -1.05;
/** Fishing (NH's): standing at the water, the rod's hand forward at the chest, the other at its side, watching the
 *  float, the rod's tip bobbing a touch with the breath. */
function fish(t: number, seed = 0): Pose {
  const p = arms(rest());
  const b = breathe(p, t, 3000, 1);
  p.j.Arm_1_R = [ROD_X + 0.03 * b, 0.25, ARMS - 0.55];
  p.j.Arm_2_R = [0, 0.75, 0];
  p.j.Hand_R = [-0.2, 0, 0];
  p.j.Arm_1_L = [-0.15, 0, -ARMS];
  p.j.Head = [0.18, 0.04 * drift(t * 0.6, seed), 0];
  p.j.Spine_1 = [0.05, 0, 0];
  return p;
}

export function base(state: State, t: number, o: BaseOpts): Pose {
  const use = MORE_USES[state] ?? CORE_USES[state as CoreUse];
  if (use) return use.pose(t, o);
  switch (state) {
    case 'fish': return fish(t, o.seed);
    case 'walk': return walk(t, o.phase, o.speed, o.body);
    case 'sit': return o.seatH !== undefined ? sitOn(t, o.body, o.seatH, !!o.back, o.seed, !!o.ride) : sit(t, o.body, o.seed);
    case 'lie': return lie(t, o.seed, o.short, o.body);
    case 'nap': return nap(t, o.seed, o.short, o.body);
    case 'doze': return doze(t, o.seed);
    case 'prone': return prone(t, o.seed);
    default: return idle(t, o.seed);
  }
}

/** A rocking seat's rock (radians: + forward) at `t` (the uses' loop clock, so both phones rock together) where the
 *  piece rocks with its rider about its rocking point (Anchor.rock: the rooms', tent/uses.ts and villager3d.ts). */
export const ROCK = { a: 0.12, ms: 650 } as const;
export const rockAt = (t: number): number => ROCK.a * Math.sin(t / ROCK.ms);

// ---- the actions: once, over a base ----------------------------------------------------------------------------------

/** An action's pose `u` ms in, and how much of it shows (its envelope: in and out over FADE_MS). Joints it names
 *  replace the base's (by its weight); its lift adds, its squash multiplies. */
export function action(a: Action, u: number): { p: Pose; w: number } {
  const T = ACTION_MS[a], p = rest();
  const w = Math.min(smooth01(u / FADE_MS), smooth01((T - u) / FADE_MS));
  switch (a) {
    case 'hop': {
      // a squash to gather, up (stretched, legs tucked, arms flung up), a squash on landing, back
      const k = u / T;
      if (k < 0.17) p.sq = 1 - 0.2 * smooth01(k / 0.17);
      else if (k < 0.66) {
        const f = (k - 0.17) / 0.49;
        p.y = 3.4 * 4 * f * (1 - f);
        p.sq = 1.1 - 0.1 * Math.abs(2 * f - 1);
        arms(p, ARMS - 0.95 * Math.sin(f * Math.PI), 0, 0.3);
        p.j.Leg_1_L = [-0.45 * Math.sin(f * Math.PI), 0, 0];
        p.j.Leg_1_R = [-0.45 * Math.sin(f * Math.PI), 0, 0];
        p.j.Leg_2_L = [0.9 * Math.sin(f * Math.PI), 0, 0];
        p.j.Leg_2_R = [0.9 * Math.sin(f * Math.PI), 0, 0];
        p.j.Side_Ear_1_L = [-0.4 * Math.sin(f * Math.PI), 0, 0];
        p.j.Side_Ear_1_R = [-0.4 * Math.sin(f * Math.PI), 0, 0];
      } else {
        const f = (k - 0.66) / 0.34;
        p.sq = 1 - 0.18 * Math.sin(f * Math.PI);
      }
      return { p, w: 1 };
    }
    case 'wave': {
      // the right arm raised up and out over the head (NH's villagers' heads are big: straight up, it would hide behind)
      // and swung side to side in an arc there, the hand flapping with it, three times
      const up = Math.min(smooth01(u / 240), smooth01((T - u) / 280));
      // (the upper arm out a little over level, the forearm up from it, the hand sweeping over the head's side: from
      // the island's high camera an arm up behind the head is lost, one out to the side reads)
      const wag = Math.sin((u / 420) * TAU) * up;
      p.j.Arm_1_R = [0.3 * up, 0.1 * up, ARMS - (ARMS + 0.5) * up + 0.4 * wag];
      p.j.Arm_2_R = [0, 0, -0.2 * up + 0.25 * wag];
      p.j.Hand_R = [0, 0, 0.4 * wag];
      p.j.Head = [-0.1 * up, -0.12 * up, 0.06 * up];
      p.j.Spine_1 = [0, 0, -0.06 * up + 0.04 * wag];
      return { p, w };
    }
    case 'highfive': {
      // up on its toes, the right arm straight up over the head (a little out: clear of the big head), a crouch to
      // gather, a hop up into the slap at 45 % (the knees tucked), down
      const up = Math.min(smooth01(u / 180), smooth01((T - u) / 240));
      const k = u / T, hop = k > 0.3 && k < 0.62 ? Math.sin(((k - 0.3) / 0.32) * Math.PI) : 0;
      const gather = Math.exp(-(((k - 0.26) / 0.05) ** 2)), slap = Math.exp(-(((u - 0.45 * T) / 70) ** 2));
      // (forward a little: in front of the head's side, where the island's high camera sees it)
      p.j.Arm_1_R = [HIGH5[0] * up, 0.1 * up, ARMS - (ARMS + HIGH5[1]) * up];
      p.j.Arm_2_R = [0, 0, -0.1 * up + 0.2 * slap];
      p.j.Hand_R = [0.6 * slap, 0, 0];
      p.j.Arm_1_L = [0, 0, -ARMS + 0.25 * hop];
      p.j.Spine_1 = [-0.14 * up + 0.1 * slap, 0, -0.08 * up];
      p.j.Head = [-0.22 * up, 0, 0];
      p.j.Leg_1_L = [-0.35 * hop, 0, 0];
      p.j.Leg_1_R = [-0.35 * hop, 0, 0];
      p.j.Leg_2_L = [0.7 * hop, 0, 0];
      p.j.Leg_2_R = [0.7 * hop, 0, 0];
      p.y = 0.25 * up + 2.8 * hop;
      p.sq = 1 - 0.12 * gather + 0.06 * hop;
      return { p, w };
    }
    case 'surprise': {
      // a start: a little jump back, arms flung out, leaning back
      const k = u / T, jump = Math.sin(clamp01(k / 0.5) * Math.PI);
      arms(p, ARMS - 0.6 * jump, 0, 0.2);
      p.j.Spine_1 = [-0.22 * jump, 0, 0];
      p.j.Head = [-0.15 * jump, 0, 0];
      p.y = 1.2 * jump;
      p.sq = 1 + 0.08 * jump;
      return { p, w };
    }
    case 'cast': {
      // the cast (NH's): the rod's arm up and back over the shoulder, then the whip forward and out, the body with it
      const k = u / T, back = k < 0.4 ? smooth01(k / 0.4) : 1 - smooth01((k - 0.4) / 0.3), out = k < 0.4 ? 0 : Math.sin(clamp01((k - 0.4) / 0.6) * Math.PI);
      p.j.Arm_1_R = [ROD_X - 1.3 * back + 0.3 * out, 0.25, ARMS - 0.55];
      p.j.Arm_2_R = [0, 0.75 - 0.4 * back, 0];
      p.j.Spine_1 = [-0.12 * back + 0.12 * out, 0.12 * back, 0];
      p.j.Head = [0.1 * out, 0, 0];
      return { p, w };
    }
    case 'tug': {
      // the bite: the float goes under and the rod's tip is yanked down with it, a start
      const k = u / T, dip = Math.sin(clamp01(k / 0.35) * Math.PI) * (1 - k);
      p.j.Arm_1_R = [ROD_X + 0.45 * dip, 0.25, ARMS - 0.55];
      p.j.Arm_2_R = [0, 0.75, 0];
      p.j.Spine_1 = [0.12 * dip, 0, 0];
      p.j.Head = [0.22 + 0.1 * dip, 0, 0];
      return { p, w };
    }
    case 'reel': {
      // the reel: the rod pulled up and back, leaning back with it, then down again
      const k = u / T, up = Math.sin(clamp01(k / 0.75) * Math.PI);
      p.j.Arm_1_R = [ROD_X - 1.0 * up, 0.25, ARMS - 0.55];
      p.j.Arm_2_R = [0, 0.75 - 0.3 * up, 0];
      p.j.Spine_1 = [-0.18 * up, 0, 0];
      p.j.Head = [-0.12 * up, 0, 0];
      p.y = 0.3 * up;
      return { p, w };
    }
    case 'warmup': {
      // NH's Posture Warm-Up (group stretching): the arms swung up out to the sides and down again, twice, a little
      // bend of the knees at the bottom of each
      // (up to a V over the shoulders and forward, in front of the head: straight overhead they went behind NH's big
      // head, lost from the island's camera, and level they read as a T; a player's go higher, tune.ts)
      const s = 0.5 - 0.5 * Math.cos((u / T) * 2 * TAU);
      arms(p, ARMS - (ARMS + WARM_UP[1]) * s, WARM_UP[0] * s, 0.1);
      p.j.Spine_1 = [-0.06 * s, 0, 0];
      p.j.Head = [-0.12 * s, 0, 0];
      p.sq = 1 - 0.06 * (1 - s);
      return { p, w };
    }
    case 'sidebend': {
      // NH's Side Bends: the arms up, the body bent to one side and the other, twice
      const up = Math.min(smooth01(u / 300), smooth01((T - u) / 300)), bend = Math.sin((u / T) * 2 * TAU) * up;
      arms(p, ARMS - (ARMS + 0.5) * up, 0.1 * up, 0.15);
      p.j.Spine_1 = [0, 0, 0.3 * bend];
      p.j.Spine_2 = [0, 0, 0.12 * bend];
      p.j.Head = [0, 0, 0.1 * bend];
      return { p, w };
    }
    case 'jump': {
      // NH's Jump: two hops on the spot, the arms flung out and up at the top of each
      const k = ((u / T) * 2) % 1;
      if (k < 0.2) p.sq = 1 - 0.16 * smooth01(k / 0.2);
      else if (k < 0.72) {
        const f = (k - 0.2) / 0.52;
        p.y = 3 * 4 * f * (1 - f);
        p.sq = 1.08 - 0.08 * Math.abs(2 * f - 1);
        arms(p, ARMS - 1.5 * Math.sin(f * Math.PI), 0, 0.2);
        p.j.Leg_1_L = [-0.35 * Math.sin(f * Math.PI), 0, -0.12 * Math.sin(f * Math.PI)];
        p.j.Leg_1_R = [-0.35 * Math.sin(f * Math.PI), 0, 0.12 * Math.sin(f * Math.PI)];
      } else p.sq = 1 - 0.14 * Math.sin(((k - 0.72) / 0.28) * Math.PI);
      return { p, w };
    }
    case 'twitch': {
      // a sleeper's twitch (Gulliver nudged): a kick of the feet and a jerk of a wing, no lift (the head the sleep's)
      const k = Math.sin(clamp01(u / T) * Math.PI) * Math.sin((u / T) * 3 * Math.PI);
      p.j.Leg_2_L = [0.5 * k, 0, 0];
      p.j.Leg_2_R = [-0.3 * k, 0, 0];
      p.j.Arm_2_L = [0, -0.5 * k, 0];
      return { p, w };
    }
    case 'nod': {
      // two nods, the head (and the neck a little) down and up
      const n = Math.sin(((u / T) * 2 % 1) * Math.PI) * Math.min(1, Math.sin((u / T) * Math.PI) * 2);
      p.j.Head = [0.3 * n, 0, 0];
      p.j.Neck = [0.1 * n, 0, 0];
      return { p, w };
    }
    case 'bow': {
      // a bow from the hips: down, held, up; the hands in front, the head with it
      const k = u / T, b = k < 0.35 ? smooth01(k / 0.35) : k < 0.6 ? 1 : 1 - smooth01((k - 0.6) / 0.4);
      p.j.Spine_1 = [0.22 * b, 0, 0];
      p.j.Spine_2 = [0.06 * b, 0, 0];
      p.j.Head = [0.06 * b, 0, 0];
      arms(p, ARMS + 0.1 * b, -0.35 * b, 0.4 * b);
      return { p, w };
    }
    case 'proud': {
      // chest out, the hands on the hips (the elbows out), the head up, a little bounce on it
      const on = Math.min(smooth01(u / 220), smooth01((T - u) / 240)), bob = Math.sin((u / T) * 2 * TAU) * on;
      p.j.Arm_1_L = [0.25 * on, 0.5 * on, -ARMS + 0.55 * on];
      p.j.Arm_1_R = [0.25 * on, -0.5 * on, ARMS - 0.55 * on];
      p.j.Arm_2_L = [0, -1.5 * on, 0];
      p.j.Arm_2_R = [0, 1.5 * on, 0];
      p.j.Spine_1 = [-0.18 * on, 0, 0];
      p.j.Spine_2 = [-0.1 * on, 0, 0];
      p.j.Head = [-0.2 * on, 0, 0];
      p.y = 0.25 * Math.abs(bob);
      return { p, w };
    }
    case 'laugh': {
      // the head back, the shoulders shaking with it, the hands at the belly: a chuckle a SHAKE_MS (a 110 ms shake and
      // its 18 Hz bob were a buzz at the island's 30 fps, a violent jitter on a tall body: the user, 2026-11-25)
      const on = Math.min(smooth01(u / 160), smooth01((T - u) / 220)), ph = (u / SHAKE_MS) * TAU, sh = Math.sin(ph) * on;
      p.j.Head = [-0.3 * on, 0, 0.03 * sh];
      p.j.Spine_1 = [-0.12 * on + 0.04 * sh, 0, 0];
      p.j.Clavicle_L = [0, 0, -0.1 * sh];
      p.j.Clavicle_R = [0, 0, -0.1 * sh];
      arms(p, ARMS - 0.05 * sh, -0.5 * on, 0.9 * on);
      p.y = 0.12 * (0.5 - 0.5 * Math.cos(ph)) * on;
      return { p, w };
    }
    case 'twirl': {
      // a spin on the spot, the arms out, a little hop to start and land
      const k = u / T, e = smooth01(clamp01((k - 0.05) / 0.85));
      p.yaw = TAU * e;
      arms(p, ARMS - 0.7 * Math.sin(e * Math.PI), 0, 0.1);
      p.y = 0.8 * Math.sin(e * Math.PI);
      return { p, w: 1 };
    }
    case 'dance': {
      // a little dance: a step side to side on the beat (four), the arms up and swinging the other way, a bounce on each
      const on = Math.min(smooth01(u / 200), smooth01((T - u) / 260)), ph = (u / T) * 4, beat = Math.sin(ph * Math.PI);
      const b = Math.abs(Math.sin(ph * Math.PI));
      p.j.Spine_1 = [0, 0.15 * beat * on, 0.12 * beat * on];
      p.j.Head = [0, -0.1 * beat * on, -0.15 * beat * on];
      p.j.Arm_1_L = [-0.3 * on, 0, -ARMS + (ARMS + 0.4) * on - 0.35 * beat * on];
      p.j.Arm_1_R = [-0.3 * on, 0, ARMS - (ARMS + 0.4) * on - 0.35 * beat * on];
      p.j.Arm_2_L = [0, -0.6 * on, 0];
      p.j.Arm_2_R = [0, 0.6 * on, 0];
      p.j.Leg_1_L = [-0.2 * Math.max(0, beat) * on, 0, 0];
      p.j.Leg_1_R = [-0.2 * Math.max(0, -beat) * on, 0, 0];
      p.j.Leg_2_L = [0.4 * Math.max(0, beat) * on, 0, 0];
      p.j.Leg_2_R = [0.4 * Math.max(0, -beat) * on, 0, 0];
      p.y = 0.5 * b * on;
      p.sq = 1 - 0.05 * (1 - b) * on;
      return { p, w };
    }
    case 'wiggle': {
      // a wiggle: the body rocking side to side and settling, as the 2D sprite's (±7°, dying away), the arms out a
      // little; a sway a SHAKE_MS (a 200 ms one, the body twisted 0.45 rad, shook a tall player or visitor's head 24 u
      // side to side at 5 Hz: the user, 2026-11-25)
      const on = Math.min(smooth01(u / 140), smooth01((T - u) / 200)), s = Math.sin((u / SHAKE_MS) * TAU) * on * (1 - 0.6 * (u / T));
      p.j.Spine_1 = [0, 0.06 * s, 0.15 * s];
      p.j.Spine_2 = [0, 0.03 * s, 0.06 * s];
      p.j.Head = [0, -0.04 * s, -0.08 * s];
      p.j.TailRoot = [0, 0.4 * s, 0];
      arms(p, ARMS - 0.35 * on, 0, 0.3 * on);
      return { p, w };
    }
    case 'point': {
      // pointing up and out with the right arm (Celeste at a falling star), the head tipped up after it
      const on = Math.min(smooth01(u / 260), smooth01((T - u) / 300)), jab = Math.exp(-(((u - 0.3 * T) / 90) ** 2));
      p.j.Arm_1_R = [0.35 * on, 0.2 * on, ARMS - (ARMS + 0.45) * on];
      p.j.Arm_2_R = [0, 0.08 * on, 0];
      p.j.Hand_R = [0, 0, 0.15 * jab];
      p.j.Head = [-0.35 * on, -0.15 * on, 0];
      p.j.Spine_1 = [-0.08 * on, -0.06 * on, 0];
      p.y = 0.2 * jab;
      return { p, w };
    }
    case 'sting': {
      // stung: a dizzy wobble, a hand to the swollen eye
      const wob = Math.sin((u / 340) * TAU);
      p.j.Spine_1 = [0.05, 0, 0.12 * wob];
      p.j.Head = [0.08, 0, -0.18 * wob];
      p.j.Arm_1_L = [0, -0.5, 0.3];
      p.j.Arm_2_L = [0, 0, 1.0];
      return { p, w };
    }
  }
}
