import { describe, expect, it } from 'vitest';
import { Fog, PerspectiveCamera, Vector3 } from 'three';
import { bendU } from './bend.ts';
import { FOV, NEAR } from './islandCam.ts';
import { BEHIND, EYE_PITCH, FLAT_R, FOG_FAR, FOG_NEAR, ISLAND_YAW, createIslandEyes, flatHorizon, radiusAt, type Mine } from './islandEyes.ts';
import type { Cam } from './gestures.ts';

const R0 = 1300;

function rig(start: Mine = { x: 100, z: 300, y: 0, yaw: 0, walking: false }) {
  bendU.uBendR.value = R0;
  let mine: Mine | null = { ...start };
  const shown: boolean[] = [], followed: number[] = [];
  const eyes = createIslandEyes({
    mine: () => mine,
    eyes: (out) => (mine ? out.set(mine.x, 66, -mine.z) : null),
    body: (s) => void shown.push(s),
    follow: (z) => void followed.push(z),
    kick: () => {}
  });
  const camera = new PerspectiveCamera(FOV, 390 / 844, NEAR, 6000);
  camera.setViewOffset(390, 844, 0, 0, 390, 844);
  const fog = new Fog(0xffffff, 1400, 3200);
  /** One engine frame: the island's camera posed high over its pivot, then the eyes' step and aim. */
  const frame = (t: number) => {
    camera.position.set(195, 900, -(300 - 600));
    camera.lookAt(195, 0, -300);
    camera.updateMatrixWorld();
    fog.near = 1400;
    fog.far = 3200;
    eyes.step(t, 16);
    return eyes.aim(camera, fog, 300, 195);
  };
  return { eyes, camera, fog, frame, shown, followed, move: (m: Partial<Mine>) => void (mine = { ...mine!, ...m }), gone: () => void (mine = null) };
}

describe('islandEyes: the log and the horizon', () => {
  it('eases the log flat by its curvature: the island’s radius at 0, flat at 1, halfway in 1/R', () => {
    expect(radiusAt(R0, 0)).toBeCloseTo(R0);
    expect(radiusAt(R0, 1)).toBeCloseTo(FLAT_R);
    expect(1 / radiusAt(R0, 0.5)).toBeCloseTo((1 / R0 + 1 / FLAT_R) / 2, 12);
  });
  it('puts a flat sea’s horizon at the middle looking level, lower looking up, higher looking down', () => {
    const c = new PerspectiveCamera(70, 0.5, 3, 6000), v = new Vector3();
    c.position.set(0, 66, 0);
    c.rotation.set(0, 0.7, 0, 'YXZ');
    c.updateMatrixWorld();
    expect(flatHorizon(c, 800, v)).toBeCloseTo(400, 3);
    c.rotation.set(0.2, 0.7, 0, 'YXZ');
    c.updateMatrixWorld();
    expect(flatHorizon(c, 800, v)).toBeGreaterThan(400);
    c.rotation.set(-0.2, 0.7, 0, 'YXZ');
    c.updateMatrixWorld();
    expect(flatHorizon(c, 800, v)).toBeLessThan(400);
  });
});

describe('islandEyes: the glide to my eyes and back', () => {
  it('off: nothing taken (no view, the camera and the log as the island set them)', () => {
    const r = rig();
    expect(r.frame(0)).toBeNull();
    expect(r.camera.fov).toBe(FOV);
    expect(bendU.uBendR.value).toBe(R0);
  });

  it('in: at my eyes looking the island’s way, the log flat, the haze in, my body hidden, the island’s camera kept behind me', () => {
    const r = rig();
    r.eyes.set(true, 0);
    let v = null;
    for (let t = 16; t <= 1200; t += 16) v = r.frame(t);
    expect(v).toMatchObject({ k: 1, inside: true, z: 300, pivot: 300, far: FOG_FAR });
    expect(r.camera.position.toArray()).toEqual([100, 66, -300]);
    expect(r.eyes.state().yaw).toBeCloseTo(ISLAND_YAW);
    expect(bendU.uBendR.value).toBeCloseTo(FLAT_R);
    expect([r.fog.near, r.fog.far]).toEqual([FOG_NEAR, FOG_FAR]);
    expect(r.camera.near).toBeCloseTo(3);
    // (hidden again each frame while at the eyes: a model swapped in)
    expect(r.shown.length).toBeGreaterThan(0);
    expect(r.shown.every((x) => !x)).toBe(true);
    expect(r.followed).toEqual([300 - BEHIND]);
  });

  it('a walk moves the eyes, never turns the head; the island’s camera follows behind', () => {
    const r = rig();
    r.eyes.set(true, 0, true);
    r.frame(0);
    const yaw = r.eyes.state().yaw;
    r.move({ z: 420, yaw: 1.2, walking: true });
    for (let t = 16; t < 800; t += 16) r.frame(t);
    expect(r.eyes.state().yaw).toBe(yaw);
    expect(r.camera.position.z).toBeCloseTo(-420, 0);
    // (followed once it's moved a unit)
    expect(Math.abs(r.followed.at(-1)! - (420 - BEHIND))).toBeLessThan(1);
  });

  it('out: back to the island’s camera, its lens and near plane, the log and my body as they were', () => {
    const r = rig();
    r.eyes.set(true, 0, true);
    r.frame(0);
    r.eyes.set(false, 100);
    for (let t = 116; t <= 1500; t += 16) r.frame(t);
    expect(r.frame(1516)).toBeNull();
    expect([r.camera.fov, r.camera.near]).toEqual([FOV, NEAR]);
    expect(bendU.uBendR.value).toBe(R0);
    expect(r.shown.at(-1)).toBe(true);
  });

  it('looks the way it’s told (out of a door: my villager’s facing), else the island’s camera’s (no turn)', () => {
    const r = rig();
    r.eyes.set(true, 0, true, 1.1);
    r.frame(16);
    expect(r.eyes.state()).toMatchObject({ mix: 1, inside: true });
    expect(r.eyes.state().yaw).toBeCloseTo(1.1);
    const o = rig();
    o.eyes.set(true, 0);
    o.frame(16);
    expect(o.eyes.state().yaw).toBeCloseTo(ISLAND_YAW);
  });

  it('the sky’s view: off none; at the eyes the blend, the head and the lens as drawn; none again once out', () => {
    const r = rig();
    expect(r.eyes.sky()).toBeNull();
    r.eyes.set(true, 0, true);
    r.frame(16);
    expect(r.eyes.sky()).toMatchObject({ mix: 1, yaw: ISLAND_YAW, pitch: EYE_PITCH, fovY: r.camera.fov });
    r.eyes.set(false, 100, true);
    r.frame(116);
    expect(r.eyes.sky()).toBeNull();
  });

  it('waits for my villager (no model yet: no glide, nothing taken)', () => {
    const r = rig();
    r.gone();
    r.eyes.set(true, 0);
    expect(r.eyes.step(16, 16)).toBe(false);
  });
});

describe('islandEyes: the finger', () => {
  const island = () => {
    const calls: string[] = [];
    const cam: Cam = {
      pan: (dy) => void calls.push(`pan ${dy}`), zoom: (f) => void calls.push(`zoom ${f}`), fling: () => void calls.push('fling'),
      touching: (on) => void calls.push(`touch ${on}`), view: () => ({ camZ: 0, zoom: 1 }), go: () => void calls.push('go')
    };
    return { cam, calls };
  };
  it('on: a drag looks (the head turns), a pinch is the lens, no fling or scroll; the touch still told', () => {
    const r = rig(), { cam, calls } = island(), f = r.eyes.finger(cam);
    r.eyes.set(true, 0, true);
    r.frame(0);
    const yaw = r.eyes.state().yaw;
    f.touching(true);
    f.pan(0, -40);
    f.zoom(2);
    f.fling(1);
    f.go(10);
    for (let t = 16; t < 600; t += 16) r.frame(t);
    expect(calls).toEqual(['touch true']);
    expect(r.eyes.state().yaw).not.toBeCloseTo(yaw);
    expect(r.eyes.state().fov).toBeLessThan(70);
  });
  it('off: the island’s camera as ever', () => {
    const r = rig(), { cam, calls } = island(), f = r.eyes.finger(cam);
    f.pan(5);
    f.zoom(1.5);
    f.fling(1);
    f.go(10);
    expect(calls).toEqual(['pan 5', 'zoom 1.5', 'fling', 'go']);
  });
});
