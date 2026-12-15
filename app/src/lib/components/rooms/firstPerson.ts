// The rooms' first-person view (docs/design.md "First person"), shared by the tent's and the museum's engines: the
// camera at my villager's eyes, a finger turning the head (yaw and pitch, clamped, smoothed: the player's alone, a walk
// never turns it), and the short glide between it and the room's own camera. Its math is plain; the camera's blend is three's.
// The engine places the room's camera first (its orbit), then apply() takes it toward the eyes by the blend.
import { Euler, Vector3, type PerspectiveCamera } from 'three';
import { hermite, wrapAngle } from '#lib/math.ts';
import { FOV, clampFov } from './lens.svelte.ts';

export { FOV };
/** How far the head tilts up or down (radians): about 60°. */
export const PITCH_LIMIT = (60 * Math.PI) / 180;
/** Looking a little down to start with (the floor to tap on in view). */
export const START_PITCH = (-12 * Math.PI) / 180;
/** A finger's px → radians: a drag across the whole canvas turns the head the lens's angle (70°: 0.18° a px on a 390
 *  px phone; a narrow canvas counts as 240 px). */
export const lookPerPx = (width: number, fov = FOV): number => (fov * Math.PI) / 180 / Math.max(240, width);
/** The widest the lens is across (degrees): a landscape canvas's vertical lens narrowed to it (a tall phone's never is). */
export const ACROSS_MAX = 120;
/** The vertical lens drawn for `fov` on a canvas `aspect` (width / height) wide: across, never past ACROSS_MAX. */
const fovFor = (fov: number, aspect: number): number => {
  const r = Math.PI / 360, cap = Math.atan(Math.tan(ACROSS_MAX * r) / Math.max(1e-3, aspect)) / r;
  return Math.min(fov, cap);
};
/** The near plane at the eyes (model units: a villager is 16): the eye is kept EYE_MARGIN off anything (the near
 *  plane's corner at the widest lens, 130° on a 390 × 844 phone: 2.6 units off; 120° across a 2:1 canvas: 2.2; still
 *  inside the margin). */
export const NEAR = 1;
/** How far the eye stays from a wall or a tall thing (model units). */
export const EYE_MARGIN = 3;
/** The glide between the room's camera and the eyes (ms). */
export const BLEND_MS = 450;
/** The head's smoothing (ms: light, no inertia), the eye's following it (ms: across, and up and down: the walk's bob
 *  damped). */
const LOOK_TC = 45, EYE_TC = 40, EYE_TC_Y = 140;

export interface Rect { x0: number; x1: number; z0: number; z1: number }

export const clampPitch = (p: number): number => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));

/**
 * The eye (x, z) kept off what it could see into: out of each `solid` rect grown by `m` (by its nearest side), and in
 * one of the `inside` rects shrunk by `m` (the rooms' floors and the openings between them; none: anywhere), to the
 * nearest point of the nearest when out of all. `out` is written and returned (no allocation in a frame).
 */
export function clampEye(x: number, z: number, inside: readonly Rect[], solid: readonly Rect[], m: number, out: [number, number]): [number, number] {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const r of solid) {
      const x0 = r.x0 - m, x1 = r.x1 + m, z0 = r.z0 - m, z1 = r.z1 + m;
      if (x <= x0 || x >= x1 || z <= z0 || z >= z1) continue;
      const l = x - x0, rr = x1 - x, n = z - z0, f = z1 - z, k = Math.min(l, rr, n, f);
      if (k === l) x = x0;
      else if (k === rr) x = x1;
      else if (k === n) z = z0;
      else z = z1;
      moved = true;
    }
    if (inside.length) {
      let best = Infinity, bx = x, bz = z;
      for (const r of inside) {
        const cx = Math.max(r.x0 + m, Math.min(r.x1 - m, x)), cz = Math.max(r.z0 + m, Math.min(r.z1 - m, z));
        const d = (cx - x) ** 2 + (cz - z) ** 2;
        if (d < best) (best = d), (bx = cx), (bz = cz);
        if (!d) break;
      }
      if (best > 0) (x = bx), (z = bz), (moved = true);
    }
    if (!moved) break;
  }
  out[0] = x;
  out[1] = z;
  return out;
}

/** How long a villager's head is followed after it last moved (ms: the walk's end into its idle, a sit down), before
 *  the eye is held. */
export const SETTLE_MS = 900;

/**
 * The eye's anchor: the head as posed while my villager walks (or turns, sits, gets up) and for SETTLE_MS after, then
 * held while it stays put, so the idle's breath and sway never move the camera (at rest the eyes draw nothing). `rest`
 * is what it stands as (x, z, yaw, its seat or pose: any number), null while walking; `head` reads the posed head.
 */
export function headAnchor(): (now: number, rest: readonly number[] | null, head: () => Vector3) => Vector3 {
  const held = new Vector3(), key: number[] = [];
  let since = -Infinity, fresh = false;
  return (now, rest, head) => {
    const same = !!rest && fresh && rest.length === key.length && rest.every((v, i) => Math.abs(v - key[i]) < 1e-3);
    if (!same) {
      since = now;
      key.length = 0;
      if (rest) key.push(...rest);
      fresh = !!rest;
    }
    if (!same || now - since < SETTLE_MS) held.copy(head());
    return held;
  };
}

export interface FirstPerson {
  /** Wanted on (the glide may be under way). */
  readonly on: boolean;
  /** 0 the room's camera … 1 at the eyes. */
  readonly mix: number;
  /** Where the head looks (radians: yaw as a villager's, its forward (sin, cos); pitch up +). */
  readonly yaw: number;
  readonly pitch: number;
  /** The lens at the eyes now (vertical degrees, eased to the one wanted). */
  readonly fov: number;
  /** The lens wanted (rooms/lens.svelte.ts: clamped); `snap`: there at once. */
  lens(deg: number, snap?: boolean): void;
  /** The eye where the camera stands (once on). */
  readonly eye: Vector3;
  /** On or off; `yaw` the way to look on (the villager's facing); `snap`: there at once (coming in through the door). */
  set(on: boolean, now: number, yaw: number, snap?: boolean): void;
  /** A finger's move (px, on a canvas `width` px wide): the head turns (drag the world: right turns left, down looks
   *  up). Once on, the only thing that turns it. */
  look(dx: number, dy: number, width: number): void;
  /** One frame: the glide, the head eased to where it's wanted, the eye toward `eye` (already kept off the walls; a
   *  walk moves the eye, never turns the head). True while the camera moves (a frame wanted). */
  step(now: number, dt: number, eye: Vector3): boolean;
  /** Fully at the eyes (the walls all stand, the ceilings show). */
  inside(): boolean;
  /** The glide, the head still easing or the eye still on its way to the head (a seated villager getting up: its eye
   *  rises and steps out to where it stands for most of a second after the head's turn is done). */
  busy(): boolean;
  /** The room's camera (as its engine placed it, looking at `target`, lens `room`, near plane `near`) taken toward the
   *  eyes by the blend: its place eased to the eye, what it looks at to where the eyes look (the room stays in view on
   *  the way), its lens and its near plane with them. */
  apply(camera: PerspectiveCamera, room: number, near: number, target: Vector3): void;
}

/** How far ahead of the eyes the glide's camera looks (model units: about the room's middle from a wall). */
const LOOK_AT = 30;

/** `near` the near plane at the eyes, `lookAt` how far ahead the glide looks and `pitch` the head's tilt as it comes
 *  on (the rooms' NEAR, LOOK_AT and START_PITCH; the island's, its own: world3d/islandEyes.ts). */
export function firstPerson(o: { near?: number; lookAt?: number; pitch?: number } = {}): FirstPerson {
  const near1 = o.near ?? NEAR, ahead = o.lookAt ?? LOOK_AT, pitch0 = o.pitch ?? START_PITCH;
  let on = false, mix = 0, from = 0, t0 = 0, yaw = 0, pitch = pitch0, wantYaw = 0, wantPitch = pitch0;
  let fov = FOV, wantFov = FOV, placed = false, easing = false, gliding = false;
  const eye = new Vector3();
  const e = new Euler(0, 0, 0, 'YXZ'), at = new Vector3();
  return {
    get on() {
      return on;
    },
    get mix() {
      return mix;
    },
    get yaw() {
      return yaw;
    },
    get pitch() {
      return pitch;
    },
    get fov() {
      return fov;
    },
    lens(deg, snap = false) {
      wantFov = clampFov(deg);
      if (snap) fov = wantFov;
      else if (wantFov !== fov) easing = true;
    },
    eye,
    set(v, now, y, snap = false) {
      if (v && !on) {
        yaw = wantYaw = wrapAngle(y);
        pitch = wantPitch = pitch0;
        if (mix === 0) placed = false;
      }
      on = v;
      from = mix;
      t0 = now;
      if (snap) mix = from = v ? 1 : 0;
    },
    look(dx, dy, width) {
      if (!on) return;
      const k = lookPerPx(width, fov);
      wantYaw = wrapAngle(wantYaw + dx * k);
      wantPitch = clampPitch(wantPitch + dy * k);
      easing = true;
    },
    step(now, dt, to) {
      let moved = false;
      const goal = on ? 1 : 0;
      if (mix !== goal) {
        const k = Math.min(1, (now - t0) / (BLEND_MS * Math.max(0.2, Math.abs(goal - from))));
        mix = k >= 1 ? goal : from + (goal - from) * k;
        moved = true;
      }
      gliding = false;
      if (!on && !mix) return moved;
      if (easing) {
        const a = 1 - Math.exp(-dt / LOOK_TC), dy = wrapAngle(wantYaw - yaw), dp = wantPitch - pitch, df = wantFov - fov;
        if (Math.abs(dy) < 1e-4 && Math.abs(dp) < 1e-4 && Math.abs(df) < 1e-2) {
          yaw = wantYaw;
          pitch = wantPitch;
          fov = wantFov;
          easing = false;
        } else {
          yaw = wrapAngle(yaw + dy * a);
          pitch += dp * a;
          fov += df * a;
        }
        moved = true;
      }
      if (!placed) {
        eye.copy(to);
        placed = moved = true;
      } else {
        const dx = to.x - eye.x, dy = to.y - eye.y, dz = to.z - eye.z;
        if (dx * dx + dy * dy + dz * dz > 1e-4) {
          const a = 1 - Math.exp(-dt / EYE_TC), b = 1 - Math.exp(-dt / EYE_TC_Y);
          eye.x += dx * a;
          eye.y += dy * b;
          eye.z += dz * a;
          moved = gliding = true;
        } else eye.copy(to);
      }
      return moved;
    },
    inside: () => on && mix >= 1,
    busy: () => mix !== (on ? 1 : 0) || easing || gliding,
    apply(camera, room, near, target) {
      const k = hermite(mix);
      if (k >= 1) {
        camera.position.copy(eye);
        camera.quaternion.setFromEuler(e.set(pitch, yaw + Math.PI, 0));
      } else if (k > 0) {
        // (where the eyes look: LOOK_AT ahead of them)
        const c = Math.cos(pitch);
        at.set(eye.x + Math.sin(yaw) * c * ahead, eye.y + Math.sin(pitch) * ahead, eye.z + Math.cos(yaw) * c * ahead);
        camera.position.lerp(eye, k);
        camera.lookAt(at.sub(target).multiplyScalar(k).add(target));
      }
      camera.fov = room + (fovFor(fov, camera.aspect) - room) * k;
      // (the near plane comes in geometrically: halfway down, still far enough for the depth's precision)
      camera.near = near ** (1 - k) * near1 ** k;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }
  };
}

/** The camera's heading about the up axis (the rooms' az: it looks along −(sin, cos)), for what turns to face it. */
export function camAz(camera: PerspectiveCamera, tmp: Vector3): number {
  camera.getWorldDirection(tmp);
  return Math.atan2(-tmp.x, -tmp.z);
}
