import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { createProjection } from './project.ts';
import { FOV, PIVOT_DROP, backAt, dropPivot, focalOf, pitchAt, pose } from './islandCam.ts';
import { bendU } from './bend.ts';

/** The island's camera at pivot `camZ`, as engine.ts aims it (zoom 1, flat ground, a 390 × 844 canvas). */
function rig(camZ: number, height = (_x: number, _z: number) => 0) {
  bendU.uBendR.value = 1300;
  const W = 390, H = 844, camera = new PerspectiveCamera(FOV, W / H, 20, 6000);
  dropPivot(camera, W, H, PIVOT_DROP);
  const pitch = pitchAt(1);
  pose(camera, 0, 0, camZ, backAt(camera.aspect), pitch);
  const outline = new Map<string, Vector3[]>();
  const proj = createProjection(camera, height, height, (id, fn) => {
    const ps = outline.get(id);
    ps?.forEach(fn);
    return !!ps;
  });
  proj.sync(camZ, W, H, focalOf(H));
  return { proj, outline, W, H };
}

describe('project', () => {
  it('a ground point projected comes back off the screen to itself', () => {
    const { proj } = rig(300);
    for (const [x, z] of [[0, 300], [-80, 250], [60, 420], [0, 520]]) {
      const p = proj.at(x, z, 0);
      expect(p.visible).toBe(true);
      const g = proj.groundAt(p.sx, p.sy)!;
      expect(g.x).toBeCloseTo(x, 1);
      expect(g.z).toBeCloseTo(z, 1);
    }
  });
  it('writes into `out` the same as it returns, nearer is bigger, the horizon above what stands far off', () => {
    const { proj } = rig(300);
    const out = { sx: 0, sy: 0, k: 0, up: 0, ground: 0, depth: 0, visible: false };
    expect(proj.at(10, 320, 5, out)).toBe(out);
    expect(out).toEqual(proj.at(10, 320, 5));
    const near = proj.at(0, 260, 0), far = proj.at(0, 600, 0);
    expect(near.k).toBeGreaterThan(far.k);
    expect(near.sy).toBeGreaterThan(far.sy);
    expect(proj.horizon()).toBeLessThan(far.sy);
  });
  it('follows the pivot on sync (the horizon cached till then)', () => {
    const a = rig(300), b = rig(500);
    const h = a.proj.horizon();
    expect(a.proj.at(0, 500, 0).sy).toBeLessThan(b.proj.at(0, 500, 0).sy);
    a.proj.sync(300, a.W, a.H, focalOf(a.H));
    expect(a.proj.horizon()).toBe(h);
  });
  it('an outline: its points on screen, null for no model', () => {
    const { proj, outline } = rig(300);
    outline.set('a', [new Vector3(0, 0, -300), new Vector3(10, 0, -300), new Vector3(10, 20, -300)]);
    const s = proj.outline('a')!;
    expect(s).toHaveLength(3);
    expect(s[1][0]).toBeGreaterThan(s[0][0]);
    expect(s[2][1]).toBeLessThan(s[1][1]);
    expect(proj.outline('none')).toBeNull();
  });
  it('a card stretches between 1 and 2.2', () => {
    const { proj } = rig(300);
    for (const z of [260, 300, 500, 800]) {
      const s = proj.stretch(0, 0, z, 0.3);
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(2.2);
    }
  });
});
