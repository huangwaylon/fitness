// The island's first person (docs/design.md "First person"): the island's camera taken to my villager's eyes and back
// (rooms/firstPerson.ts's look, lens and glide), the log flattened and the haze brought in as it comes; a lazy chunk,
// loaded on the first switch (engine.ts setEyes takes it).
import { Vector3, type Fog, type PerspectiveCamera } from 'three';
import { hermite, wrapAngle } from '#lib/math.ts';
import { firstPerson, headAnchor, lookPerPx, type FirstPerson } from '../rooms/firstPerson.ts';
import { bendU } from './bend.ts';
import { FOV, NEAR } from './islandCam.ts';
import type { Cam } from './gestures.ts';
import type { EyesHook, EyesSky, EyesView } from './island3.ts';

/** The log at the eyes: flat (its radius past anything in view), eased in its curvature (1 / R) through the glide. */
export const FLAT_R = 1e7;
/** The haze at the eyes (u from the eye): it starts at FOG_NEAR and is the sky's horizon colour by FOG_FAR, where the
 *  ground's bands stop (P0: flat, the far sea the island's own, fog 520–1300). */
export const FOG_NEAR = 520, FOG_FAR = 1300;
/** The near plane at the eyes and how far ahead the glide looks (u: a villager is 80); the eyes over the feet with no
 *  model posed there. */
const EYE_NEAR = 3, LOOK_AHEAD = 90, EYE_H = 66;
/** The far plane at the eyes (u): the horizon sea (engine.ts) drawn out to where its gap under the horizon is under a
 *  pixel. */
const EYE_FAR = 100_000;
/** The head's tilt as the eyes come on (radians, down −): the ground in view from ~43 u, what's within reach (pick3d
 *  REACH) on screen (the rooms' −12° shows it from ~62 u: all of it below the screen). */
export const EYE_PITCH = (-22 * Math.PI) / 180;
/** How far behind my villager the island's own camera is kept while at the eyes (u: doorOut's), so the glide out lands
 *  over it and what follows the camera's pivot (the shadow's box, the lights, the bakes) follows me. */
export const BEHIND = 120;

/** My villager as the island stands it: where (world x, z) and its yaw (three's), null before it's in. */
export interface Mine { x: number; z: number; y: number; yaw: number; walking: boolean }

export interface IslandEyes extends EyesHook {
  /** Wanted on (the glide may be under way). */
  readonly on: boolean;
  /** On or off: in, looking `yaw` (a villager's: the island's camera's way by default, no turn; out of a door, my
   *  villager's facing out of it); `snap`: there at once. */
  set(on: boolean, now: number, snap?: boolean, yaw?: number): void;
  /** The finger's camera: a drag looks, a pinch is the lens, no fling, the scroll left alone while on; else `cam`. */
  finger(cam: Cam): Cam;
  /** The head turned to look at world point (x, y, z) (the e2e's: as a drag would, through look()). */
  aimAt(x: number, z: number, y: number): void;
  /** For the sky (Island3D oneyes): the blend, the head's yaw and pitch, the lens and the canvas as last drawn; null off. */
  sky(): Omit<EyesSky, 'horizonPx'> | null;
  /** The e2e's view of it. */
  state(): { on: boolean; mix: number; inside: boolean; yaw: number; pitch: number; fov: number; eye: [number, number, number] };
  dispose(): void;
}

/** The island's camera's heading as a villager's yaw (rooms/firstPerson.ts: forward (sin, cos), three's): into the
 *  island, three's −z. */
export const ISLAND_YAW = Math.PI;

/** The curvature eased: the log's radius at blend `k` (0 the island's `r0`, 1 flat). */
export const radiusAt = (r0: number, k: number): number => 1 / ((1 - k) / r0 + k / FLAT_R);

/** Where the horizon of a flat sea is on screen (px from the top) for `camera` (its full height `h`): the point far
 *  along its heading, level with it. */
export function flatHorizon(camera: PerspectiveCamera, h: number, tmp: Vector3): number {
  camera.getWorldDirection(tmp);
  const l = Math.hypot(tmp.x, tmp.z) || 1;
  tmp.set(camera.position.x + (tmp.x / l) * 1e6, camera.position.y, camera.position.z + (tmp.z / l) * 1e6).project(camera);
  return ((1 - tmp.y) / 2) * h;
}

export function createIslandEyes(o: {
  mine: () => Mine | null;
  /** My villager's eyes as posed (three's space), null without a model. */
  eyes: (out: Vector3) => Vector3 | null;
  /** My villager's body shown (its eyes are the camera: hidden past half the glide; what it holds kept). */
  body: (shown: boolean) => void;
  /** Keep the island's own camera at this z (world). */
  follow: (camZ: number) => void;
  kick: () => void;
  /** Made ready once at the eyes, after the glide (the pick's depth programs: their first compile ~25 ms, never in a tap). */
  warm?: () => void;
}): IslandEyes {
  const fp: FirstPerson = firstPerson({ near: EYE_NEAR, lookAt: LOOK_AHEAD, pitch: EYE_PITCH });
  const anchor = headAnchor(), eye = new Vector3(), guess = new Vector3(), target = new Vector3(), tmp = new Vector3();
  const r0 = bendU.uBendR.value;
  /** The camera was taken this frame or the last (put back once the glide is out). */
  let applied = false, hidden = false, followed = NaN, width = 390, height = 844, warmed = false, drawnFov = FOV, far0 = 0;
  const view: EyesView = { pivot: 0, z: 0, far: FOG_FAR, inside: false, horizon: 0, k: 0 };

  function eyeNow(t: number): Vector3 | null {
    const m = o.mine();
    if (!m) return null;
    // (the model's eyes, where it stands: else, as it's put elsewhere and not posed there yet, an eye over its feet)
    return anchor(t, m.walking ? null : [m.x, m.z, m.yaw], () => {
      const e = o.eyes(guess);
      return e && Math.hypot(e.x - m.x, e.z + m.z) < 30 ? e : guess.set(m.x, m.y + EYE_H, -m.z);
    });
  }
  function showBody(shown: boolean) {
    if (shown === !hidden) return;
    hidden = !shown;
    o.body(shown);
  }

  return {
    get on() {
      return fp.on;
    },
    blend: () => hermite(fp.mix),
    set(on, now, snap = false, yaw = ISLAND_YAW) {
      fp.set(on, now, yaw, snap);
      o.kick();
    },
    step(t, dt) {
      if (!fp.on && fp.mix === 0) return false;
      const at = eyeNow(t);
      if (!at) return false;
      eye.copy(at);
      const moved = fp.step(t, dt, eye);
      if (!warmed && fp.inside()) (warmed = true), setTimeout(() => o.warm?.(), 0);
      // (the island's camera kept behind me: what follows its pivot follows the eyes)
      const z = -fp.eye.z - BEHIND;
      if (fp.on && !(Math.abs(z - followed) < 1)) o.follow((followed = z));
      // (hidden again each frame while hidden: a model swapped in, dressed anew)
      const k = hermite(fp.mix);
      if (k > 0.5) (hidden = false), showBody(false);
      else showBody(true);
      return moved || fp.busy();
    },
    aim(camera: PerspectiveCamera, fog: Fog, camZ: number, camX: number): EyesView | null {
      width = camera.view?.fullWidth ?? width;
      height = camera.view?.fullHeight ?? height;
      if (!fp.on && fp.mix === 0) {
        if (applied) {
          // (the glide out done: the island's camera as it was)
          applied = false;
          camera.fov = FOV;
          camera.near = NEAR;
          camera.far = far0;
          camera.updateProjectionMatrix();
          bendU.uBendR.value = r0;
          showBody(true);
          followed = NaN;
        }
        return null;
      }
      if (!applied) far0 = camera.far;
      applied = true;
      const k = hermite(fp.mix);
      // (out to the horizon sea as it comes: apply() updates the projection)
      camera.far = far0 + (EYE_FAR - far0) * k;
      // (the island's camera looks at its pivot: (camX, 0, three's −camZ))
      fp.apply(camera, FOV, NEAR, target.set(camX, 0, -camZ));
      drawnFov = camera.fov;
      view.k = k;
      view.z = -fp.eye.z;
      view.pivot = camZ + (view.z - camZ) * k;
      view.inside = fp.inside();
      bendU.uBendZ.value = -view.pivot;
      bendU.uBendR.value = radiusAt(r0, k);
      fog.near += (FOG_NEAR - fog.near) * k;
      fog.far += (FOG_FAR - fog.far) * k;
      view.horizon = flatHorizon(camera, camera.view?.fullHeight ?? 1, tmp);
      return view;
    },
    finger(cam) {
      return {
        pan: (dy, dx = 0) => (fp.on ? fp.look(dx, dy, width) : cam.pan(dy, dx)),
        zoom: (f, sy, sx) => (fp.on ? fp.lens(fp.fov / f) : cam.zoom(f, sy, sx)),
        fling: (vy, vx) => void (fp.on || cam.fling(vy, vx)),
        touching: (on) => cam.touching(on),
        rushing: () => !fp.on && !!cam.rushing?.(),
        view: () => cam.view(),
        go: (z, k, free, x) => void (fp.on || cam.go(z, k, free, x))
      };
    },
    aimAt(x, z, y) {
      // (three's: the target at (x, y, −z); a villager's yaw looks along (sin, cos))
      const dx = x - fp.eye.x, dy = y - fp.eye.y, dz = -z - fp.eye.z, k = lookPerPx(width, fp.fov);
      const yaw = Math.atan2(dx, dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
      fp.look(wrapAngle(yaw - fp.yaw) / k, (pitch - fp.pitch) / k, width);
      o.kick();
    },
    sky: () => (!fp.on && fp.mix === 0 ? null : { mix: hermite(fp.mix), yaw: fp.yaw, pitch: fp.pitch, fovY: drawnFov, w: width, h: height }),
    state: () => ({ on: fp.on, mix: fp.mix, inside: fp.inside(), yaw: fp.yaw, pitch: fp.pitch, fov: fp.fov, eye: [fp.eye.x, fp.eye.y, fp.eye.z] }),
    dispose() {
      bendU.uBendR.value = r0;
      showBody(true);
    }
  };
}
