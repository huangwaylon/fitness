// What stands in the tent (engine.ts): the pieces by id, each its model's clone in a root placed on its tiles (a wall
// thing in its wall's frame, a small thing on a table's top, a ceiling piece hanging), popping in as it loads; what
// they do drawn (toggles.ts, pieceFx.ts: the switched ones on or off, the moving ones' few at a time, a one-off move, a
// jiggle, a lid shutting over who lies in it: lid.ts); the tall ones the first person's eye keeps out of.
import { Group, Vector3, type Mesh, type MeshLambertMaterial } from 'three';
import { cubicOut } from '#lib/math.ts';
import { HALF, TILE, centreOf, isCeiling, isWallItem, wallMid, wallSpot, type Spot } from './grid.ts';
import { ITEMS, footprint } from './items.ts';
import { LIDS, lidK, lidMoving, lidOpen, lidWant } from './lid.ts';
import { MOVING, activeOf, familyOf, isSwitched, onOf } from './toggles.ts';
import { fxOf, reaction, setOn, still as stillBody, stepFx, stepReaction, type Move } from './pieceFx.ts';
import type { Rect } from '../rooms/firstPerson.ts';
import { EYE_H, WALL_H, now, type Ctx, type Live, type Walker } from './ctx.ts';
import type { Placed } from './types.ts';

const POP_MS = 320, BUMP_MS = 360, GYROID_MS = 2400;

/** Where a piece stands (a light's switch apart: the room's one shadow is the key light's, no lamp casts). */
export const standsAt = (s: Placed) => `${s.x},${s.z},${s.f},${s.on ?? ''},${s.y ?? ''},${s.at ?? ''}`;

export type Pieces = ReturnType<typeof createPieces>;

/** `lights`: the lamps again (lighting.ts); `settled`: every piece asked for is in (the warm-up's cue: loop.ts). */
export function createPieces(c: Ctx, d: { lights: () => void; settled: () => void }) {
  const { live, scene } = c;
  /** Pieces not drawn where they stand: the one I'm moving, the ones the partner holds. */
  let hidden = new Set<string>();
  let pending = 0;
  const placeRoot = (root: Group, s: Spot & { y?: number; at?: readonly [number, number] }, lift = 0) => {
    // a wall thing in its wall's own frame (the wall's group: it goes with the wall when the wall is cut away)
    if (isWallItem(s.item)) {
      const [u, y] = c.sh && s.at ? [s.at[0] + wallMid(s.f, c.bounds), s.y ?? 20] : wallSpot(s);
      root.position.set(u - wallMid(s.f, c.bounds), y, 0.2 + lift * 0.3);
      root.rotation.set(0, 0, 0);
      return;
    }
    const [cx, cz] = s.at ?? centreOf(s);
    // (a ceiling piece hangs from the ceiling: its model's origin is its top; held, a little lower)
    root.position.set(cx, isCeiling(s.item) ? WALL_H - lift : (s.y ?? 0) + lift, cz);
    root.rotation.y = (s.f * Math.PI) / 2;
  };
  const letGo = (l: Live) => {
    l.root.removeFromParent();
    for (const m of l.lit) m.dispose();
    l.fx?.dispose();
  };
  function pieces(list: readonly Placed[]) {
    const ids = new Set(list.map((p) => p.id));
    // (the shadow map redrawn only when a piece came, went or moved: a light switched alone redrew it)
    let moved = false;
    for (const [id, l] of live) if (!ids.has(id)) {
      letGo(l);
      live.delete(id);
      moved = true;
    }
    for (const s of list) {
      const was = live.get(s.id);
      if (was && was.spot.item === s.item && (!isWallItem(s.item) || was.spot.f === s.f)) {
        if (standsAt(was.spot) !== standsAt(s)) moved = true;
        was.spot = s;
        placeRoot(was.root, s);
        continue;
      }
      moved = true;
      if (was) {
        // (another item in its place: the old one's lamp materials too)
        letGo(was);
        live.delete(s.id);
      }
      const root = new Group();
      root.userData.id = s.id;
      placeRoot(root, s);
      root.visible = !hidden.has(s.id);
      const l: Live = { spot: s, root, body: null, pop: 0, bump: 0, on: null, lit: [], glow: -1, lid: null, fx: null, re: null, moved: false };
      live.set(s.id, l);
      (isWallItem(s.item) ? c.walls[s.f]?.g ?? scene : scene).add(root);
      pending++;
      void c.model(s.item).then((g) => {
        if (!--pending) d.settled();
        if (c.disposed || live.get(s.id) !== l || !g) return;
        const body = g.scene.clone(true);
        // a lamp's own material, so one lamp turns on or off alone
        if (ITEMS[s.item]?.lit) body.traverse((n) => {
          const m = n as Mesh;
          if (!m.isMesh) return;
          const x = m.material as MeshLambertMaterial;
          if (x.emissiveMap) {
            const cl = x.clone();
            l.lit.push(cl);
            m.material = cl;
          }
        });
        body.traverse((n) => (n.userData.id = s.id));
        // a screen, a fan, a tap… (toggles.ts): its glow, its moving part, its water or steam
        const fam = familyOf(s.item);
        if (isSwitched(fam)) l.fx = fxOf(fam, s.item, body, root, l.lit);
        const pivot = LIDS[s.item] ? body.getObjectByName('lid') : undefined;
        l.lid = pivot ? { pivot, run: lidOpen() } : null;
        l.body = body;
        l.pop = now();
        root.add(body);
        d.lights();
        switched();
        c.shadowsDirty = true;
        c.invalidate();
      });
    }
    d.lights();
    switched();
    tallOnes();
    if (moved) c.shadowsDirty = true;
    c.invalidate();
  }
  function hide(ids: readonly string[]) {
    const was = hidden;
    hidden = new Set(ids);
    for (const [id, l] of live) l.root.visible = !hidden.has(id);
    tallOnes();
    d.lights();
    switched();
    if (hidden.size !== was.size || [...hidden].some((id) => !was.has(id))) c.shadowsDirty = true;
    c.invalidate();
  }
  function pieceTop(id: string): [number, number, number] | null {
    const l = live.get(id);
    if (!l) return null;
    l.root.updateWorldMatrix(true, false);
    const p = l.root.getWorldPosition(new Vector3()), m = ITEMS[l.spot.item];
    // (a wall thing's origin is its middle)
    return [p.x, p.y + (isWallItem(l.spot.item) ? (m?.h ?? 5) / 2 : (m?.h ?? 8)), p.z];
  }
  function bump(id: string) {
    const l = live.get(id);
    if (!l) return;
    l.bump = now();
    c.invalidate();
  }

  // ---- what the pieces do (toggles.ts, pieceFx.ts): the switched ones on or off, the moving ones' few at a time ----
  /** The moving switched pieces animated now (toggles.ts activeOf: the nearest the camera's middle, ACTIVE_MAX). */
  let animated = new Set<string>();
  /** The baths someone soaks in (their steam on). */
  let soaking = new Set<string>();
  /** Each switched piece's state as its spot says (its switch, a screen's channel), the moving ones chosen again. */
  function switched() {
    const on: { id: string; at: readonly [number, number] }[] = [];
    for (const l of live.values()) {
      if (!l.fx) continue;
      // (a bath steams while someone soaks in it, as switched otherwise: tent/uses.ts)
      const lamp = !!ITEMS[l.spot.item]?.lt, o = onOf(l.spot.l, lamp) || soaking.has(l.spot.id);
      setOn(l.fx, o, l.spot.ch ?? 0, (m) => lamp && l.lit.includes(m));
      if (o && MOVING.has(l.fx.fam as never) && l.root.visible) on.push({ id: l.spot.id, at: l.spot.at ?? centreOf(l.spot) });
    }
    const next = new Set(activeOf(on, [c.target.x, c.target.z]).map((x) => x.id));
    for (const id of animated) if (!next.has(id)) {
      const l = live.get(id);
      if (l?.fx?.pts) l.fx.pts.visible = false;
    }
    animated = next;
    c.invalidate();
  }
  /** The baths soaked in now (tent/uses.ts): their steam switched on or off when that changed. */
  function soak(ids: readonly string[]) {
    if (ids.length !== soaking.size || ids.some((id) => !soaking.has(id))) (soaking = new Set(ids)), switched();
  }
  function react(id: string, move: Move) {
    const l = live.get(id);
    if (!l) return;
    l.re = reaction(move, now());
    c.invalidate();
  }

  // ---- the first person's eye: kept off the pieces taller than it ----
  let tall: Rect[] = [];
  function tallOnes() {
    tall = [];
    for (const l of live.values()) {
      const m = ITEMS[l.spot.item];
      if (!m || m.rug || m.cl || l.spot.on || isWallItem(l.spot.item) || !l.root.visible || (l.spot.y ?? 0) + (m.h ?? 0) < EYE_H - 2) continue;
      const [w, dd] = footprint(l.spot.item, l.spot.f), x0 = -HALF + l.spot.x * TILE, z0 = -HALF + l.spot.z * TILE;
      tall.push({ x0, x1: x0 + w * TILE, z0, z1: z0 + dd * TILE });
    }
  }

  /** A frame of the pieces (`t` now): popping in, a jiggle (a gyroid's dance), a switched one's moving part, a
   *  one-off move. True while any wants frames. */
  function step(t: number): boolean {
    let more = false;
    for (const l of live.values()) {
      if (!l.body) continue;
      let sx = 1, sy = 1;
      if (l.pop) {
        const k = (t - l.pop) / POP_MS;
        if (k >= 1) l.pop = 0;
        else {
          // a little overshoot: popping in
          const e = 1 + Math.sin(k * Math.PI) * 0.12 * (1 - k);
          sx = sy = 0.7 + 0.3 * cubicOut(k);
          sy *= e;
          more = true;
        }
      }
      if (l.bump) {
        // a gyroid bobs to its beat a while (NH's: it plays and dances; here silent), the rest jiggle
        const gy = ITEMS[l.spot.item]?.gy, k = (t - l.bump) / (gy ? GYROID_MS : BUMP_MS);
        if (k >= 1) l.bump = 0;
        else {
          const s = gy ? Math.abs(Math.sin(k * Math.PI * 8)) * 0.1 * Math.min(1, (1 - k) * 4) : Math.sin(k * Math.PI * 3) * 0.07 * (1 - k);
          sx *= 1 + (gy ? -s / 2 : s);
          sy *= 1 + (gy ? s : -s);
          more = true;
        }
      }
      l.body.scale.set(sx, sy, sx);
      // a switched piece moving (its ambient frames), a one-off move (each frame); back at rest once both are over
      const anim = animated.has(l.spot.id) && !!l.fx;
      if (anim || l.re || l.moved) {
        stillBody(l.body);
        if (anim) stepFx(l.fx!, l.spot.item, l.body, t);
        if (l.re && !stepReaction(l.re, l.body, ITEMS[l.spot.item]?.h ?? 8, t)) l.re = null;
        if (l.re) more = true;
        l.moved = anim || !!l.re;
      }
    }
    return more;
  }
  /** A frame of the lids (lid.ts): getting up from under one once it's open; one shut while someone lies in it (and not
   *  getting up), the sleeper a little deeper under it. True while any moves. */
  function stepLids(t: number): boolean {
    let more = false;
    for (const w of c.villagers.values()) if (w.upAt && t >= w.upAt) {
      w.upAt = 0;
      w.pose = null;
    }
    for (const l of live.values()) {
      if (!l.lid) continue;
      const id = l.spot.id, spec = LIDS[l.spot.item], lies = (w: Walker) => !!w.pose?.lie && w.pose.id === id;
      let lying = false;
      for (const w of c.villagers.values()) if (lies(w) && !w.upAt) lying = true;
      l.lid.run = lidWant(l.lid.run, lying, t);
      const k = lidK(l.lid.run, t), z = spec.shut * k;
      if (lidMoving(l.lid.run, t)) more = true;
      if (z === l.lid.pivot.rotation.z) continue;
      l.lid.pivot.rotation.z = z;
      c.shadowsDirty = more = true;
      // (the sleeper a little deeper under it, posed while it moves)
      for (const w of c.villagers.values()) if (lies(w) && w.v3) (w.v3.lower(spec.sink * k), (w.posing = true));
    }
    return more;
  }
  return {
    placeRoot, pieces, hide, pieceTop, bump, react, switched, soak, tallOnes, step, stepLids,
    /** The pieces taller than the eye (the first person's: rooms/firstPerson.ts). */
    tall: () => tall,
    animated: () => animated,
    loading: () => pending,
    /** Pieces still popping, jiggling or moving once (their shadows change). */
    moving: () => [...live.values()].some((l) => l.pop || l.bump || l.re),
    /** A piece as drawn, for what its use moves of it. */
    drawn: (id: string) => ((l) => (l ? { item: l.spot.item, root: l.root, body: l.body } : null))(live.get(id))
  };
}
