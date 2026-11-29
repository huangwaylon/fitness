// The cutaway: which walls (walls.ts) and screens (the gallery's panels: types.ts Screen) go, and their fades. Two
// rules, each stable as one walks (a wall changes only when the camera turns past it or one passes it, never back and
// forth on the way):
//  - a wall on the far side of its line from where the camera looks (its line between the camera and the target) and
//    turned toward the camera (not edge on: |its normal · the view| ≥ 0.25, the rooms' rule) goes: the front walls, as
//    NH cuts them, and whichever face the camera once it turns;
//  - a wall that would hide my villager (its box on a line from the camera to my villager's feet or head, a body's
//    width either side, the box grown by the walk of a fade) goes: a jamb as one walks through an opening. It comes
//    back only once clear by a wider margin.
// A wall going or coming fades (fade), not pops.
import type { Material, Mesh, Object3D, Vector3 } from 'three';
import type { RoomId } from './plan.ts';
import { VILLAGER_H } from '../rooms/view.ts';
import { doorwayShown, wallShown, type Box, type Doorway, type WallMesh } from './walls.ts';
import type { Ctx, Screen } from './types.ts';

/** How long a wall takes to fade out or in (ms), the cutaway's. */
const WALL_FADE = 220;

let slabT0 = 0, slabT1 = 1;
/** One axis of the slab test: the segment p0 → p1 within lo … hi narrows [slabT0, slabT1]; false once it's empty. */
function slab(p0: number, p1: number, lo: number, hi: number): boolean {
  const d = p1 - p0;
  if (Math.abs(d) < 1e-9) return p0 >= lo && p0 <= hi;
  const u = (lo - p0) / d, v = (hi - p0) / d;
  slabT0 = Math.max(slabT0, Math.min(u, v));
  slabT1 = Math.min(slabT1, Math.max(u, v));
  return slabT0 <= slabT1;
}
/** Whether a wall's box (grown by m) crosses the segment from (ax, ay, az) to (bx, by, bz): the slab test in its frame
 *  (into it: a turn by −yaw about its middle). Nothing allocated: it runs for each wall on every frame the view moves.
 *  Pure. */
export function hides(o: Box, m: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const ux = ax - o.x, uz = az - o.z, wx = bx - o.x, wz = bz - o.z;
  slabT0 = 0;
  slabT1 = 1;
  return slab(ux * o.c - uz * o.s, wx * o.c - wz * o.s, -o.l - m, o.l + m) && slab(ay, by, 0, o.h + m) &&
    slab(ux * o.s + uz * o.c, wx * o.s + wz * o.c, -o.t - m, o.t + m);
}
/** Whether a box (grown by m) hides a body at (mx, mz) from the camera at (cx, cy, cz): its feet or its head, a
 *  body's width (4) either side along (sx, sz). */
const hidesBody = (o: Box, m: number, cx: number, cy: number, cz: number, mx: number, mz: number, sx: number, sz: number) =>
  hides(o, m, cx, cy, cz, mx - sx * 4, 2, mz - sz * 4) || hides(o, m, cx, cy, cz, mx - sx * 4, VILLAGER_H, mz - sz * 4) ||
  hides(o, m, cx, cy, cz, mx + sx * 4, 2, mz + sz * 4) || hides(o, m, cx, cy, cz, mx + sx * 4, VILLAGER_H, mz + sz * 4);

/** `sh` the shell's walls and doorways, the first person's meshes and the rooms each piece is drawn in (shell.ts);
 *  `orbit` where the room's camera is (before the first person's glide moves it: the walls it cut stay cut all the
 *  way down to the eyes), `target` where it looks, `az` its turn, `me` my villager's spot (none: no villager yet). */
export function museumCutaway(c: Ctx, sh: { walls: readonly WallMesh[]; doorways: readonly Doorway[]; fpvOnly: readonly Mesh[]; shell: ReadonlyMap<Object3D, readonly RoomId[]> }, orbit: Vector3, target: Vector3, az: () => number, me: () => [number, number] | undefined) {
  const { fp, room } = c, { walls, doorways } = sh;
  const cutWas = new Float64Array(9).fill(NaN);
  /** Each exhibit's screen's cut and fade (screens()), and its box as a wall's (hides). */
  const screenState = new WeakMap<Screen, { cut: boolean; fade: number; box: Box }>();
  const stateOf = (sc: Screen) => {
    let st = screenState.get(sc);
    if (!st) {
      const r = sc.rect;
      screenState.set(sc, (st = { cut: false, fade: 1, box: { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, l: (r.x1 - r.x0) / 2, t: (r.z1 - r.z0) / 2, h: sc.h, c: 1, s: 0 } }));
    }
    return st;
  };
  /** The screens of the room drawn (looked at twice a frame: kept, made again only once the exhibits or the room
   *  change). */
  let roomScreens: Screen[] | null = null;
  function screens(): readonly Screen[] {
    if (!roomScreens) {
      roomScreens = [];
      for (const e of c.exhibits) if (e.screens && e.room === room()) roomScreens.push(...e.screens);
    }
    return roomScreens;
  }
  function cut() {
    const cur = room();
    for (const m of sh.fpvOnly) m.visible = fp.mix > 0 && sh.shell.get(m)!.includes(cur);
    for (const d of doorways) doorwayShown(d, cur);
    // (at the eyes, inside: every wall stands)
    if (fp.inside()) {
      for (const wm of walls) wm.cut = false;
      for (const sc of screens()) stateOf(sc).cut = false;
      cutWas[0] = NaN;
      return;
    }
    const cx = orbit.x, cy = orbit.y, cz = orbit.z, a = az();
    const mp = me();
    const mx = mp ? mp[0] : 0, mz = mp ? mp[1] : 0, has = mp ? 1 : 0;
    // (the same camera, target and villager as last time: the same walls; a second pass changes nothing, as a cut
    // wall's wider margin only keeps it cut)
    const w = cutWas;
    if (w[0] === cx && w[1] === cy && w[2] === cz && w[3] === target.x && w[4] === target.z && w[5] === a && w[6] === mx && w[7] === mz && w[8] === has) return;
    w[0] = cx, w[1] = cy, w[2] = cz, w[3] = target.x, w[4] = target.z, w[5] = a, w[6] = mx, w[7] = mz, w[8] = has;
    const vx = Math.sin(a), vz = Math.cos(a), sx = vz, sz = -vx;
    for (const wm of walls) {
      const { a, b } = wm.w, dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz);
      const nx = -dz / dl, nz = dx / dl;
      const camSide = (cx - a[0]) * nx + (cz - a[1]) * nz, targetSide = (target.x - a[0]) * nx + (target.z - a[1]) * nz;
      let isCut = camSide * targetSide < 0 && Math.abs(nx * vx + nz * vz) >= 0.25;
      // (ahead by its fade's walk, WALL_FADE at PACE (~10): gone by the time one's behind it; kept a little longer;
      // a body's width either side, its feet and its head)
      if (!isCut && mp) isCut = hidesBody(wm.box, wm.cut ? 18 : 12, cx, cy, cz, mx, mz, sx, sz);
      wm.cut = isCut;
    }
    // (a screen only for my villager: it never stands between the camera and the room's middle)
    for (const sc of screens()) {
      const st = stateOf(sc);
      st.cut = !!mp && hidesBody(st.box, st.cut ? 8 : 4, cx, cy, cz, mx, mz, sx, sz);
    }
  }
  /** The walls faded toward what the cutaway wants (WALL_FADE ms either way: dithered, alphaHash, so they stay opaque
   *  and unsorted; hidden once out, solid once in). Whether one is still fading (the frame goes on). */
  function fade(dt: number, snap: boolean): boolean {
    let busy = false;
    const cur = room();
    for (const wm of walls) {
      const to = wm.cut ? 0 : 1;
      if (wm.fade === to) continue;
      wm.fade = snap ? to : to ? Math.min(1, wm.fade + dt / WALL_FADE) : Math.max(0, wm.fade - dt / WALL_FADE);
      const mid = wm.fade > 0 && wm.fade < 1;
      for (const m of wm.mats) {
        if (m.alphaHash !== mid) {
          m.alphaHash = mid;
          m.needsUpdate = true;
        }
        m.opacity = wm.fade;
      }
      wallShown(wm, cur, doorways);
      if (mid) busy = true;
    }
    for (const sc of screens()) {
      const st = stateOf(sc), to = st.cut ? 0 : 1;
      if (st.fade === to) continue;
      st.fade = snap ? to : to ? Math.min(1, st.fade + dt / WALL_FADE) : Math.max(0, st.fade - dt / WALL_FADE);
      screenFade(sc, st.fade);
      if (st.fade > 0 && st.fade < 1) busy = true;
    }
    return busy;
  }
  /** A screen `k` in (dithered between, hidden out): its materials its own first (a pack's paintings share theirs). */
  function screenFade(sc: Screen, k: number) {
    const mid = k > 0 && k < 1;
    if (sc.foot) sc.foot.visible = k < 1;
    for (const o of sc.objs) {
      o.visible = k > 0;
      o.traverse((n) => {
        const mesh = n as Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.userData.ownFade) {
          mesh.userData.ownFade = true;
          const own = ([] as Material[]).concat(mesh.material).map((m) => m.clone());
          c.disposables.push(...own);
          mesh.material = Array.isArray(mesh.material) ? own : own[0];
        }
        for (const m of ([] as Material[]).concat(mesh.material)) {
          if (m.alphaHash !== mid) (m.alphaHash = mid), (m.needsUpdate = true);
          m.opacity = k;
        }
      });
    }
  }
  return {
    cut, fade, screens, stateOf,
    /** The exhibits or the room changed: the room's screens looked at afresh (`recut`: and the cut redone). */
    changed(recut = false) {
      roomScreens = null;
      if (recut) cutWas[0] = NaN;
    }
  };
}
