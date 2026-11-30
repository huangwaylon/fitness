// What a finger on the tent hits (engine.ts): a tap's villager, piece, door or floor point, in front first (a render's
// drawn part only, a human player's posed meshes; a rug is floor to walk on, a piece's own tiles the piece); the edit
// mode's pick (a rug too), the wall and the surface top under it, and whether it's on what I hold.
import { Box3, Plane, Raycaster, Vector3, type Group, type Object3D } from 'three';
import { HALF, TILE, isCeiling, isSurface, isWallItem, underArch, wallMid, type Spot } from './grid.ts';
import { ITEMS, footprint } from './items.ts';
import { usable } from './seats.ts';
import { hitsSkinned } from '../player3d/hit.ts';
import type { Villager3D } from '../villager3d/villager3d.ts';
import type { roomScreen } from '../rooms/view.ts';
import type { Ctx, Walker } from './ctx.ts';
import type { Room } from './roomShell.ts';
import type { Actor, Hit, Who } from './types.ts';

/** A small thing on a top this near client px (px) is picked before its table: a near miss on a lamp is the lamp. */
const KID_SLOP = 10;
/** A finger's reach round a human player's meshes (px). */
const FINGER = 12;

/** `screen`: client px to the camera's ray (rooms/view.ts roomScreen); `ghostRoot`: what I hold (editing.ts); `eyes`:
 *  the villager whose eyes the camera is at (camera.ts: not a tap's). */
export function createPicking(c: Ctx, d: { screen: ReturnType<typeof roomScreen>; room: Room; ghostRoot: Group; eyes: () => Walker | undefined }) {
  const { scene, camera, canvas, live, villagers, walls } = c;
  const { room, screen } = d;
  const ray = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const toNdc = (cx: number, cy: number) => {
    // what changed since the last frame (a piece just placed, a frame not drawn yet) is where it is
    scene.updateMatrixWorld();
    screen.aim(ray, cx, cy);
  };
  function floorAt(cx: number, cy: number): [number, number] | null {
    toNdc(cx, cy);
    const p = ray.ray.intersectPlane(ground, new Vector3()), r = c.floorRect;
    if (!p || p.x < r[0] || p.x > r[1] || p.z < r[2] || p.z > r[3]) return null;
    return [p.x, p.z];
  }
  /** The wall under client px (one that shows), and where on it: across from its left end and up (model units). */
  function wallAt(cx: number, cy: number): { wall: number; u: number; y: number } | null {
    toNdc(cx, cy);
    const faces: Object3D[] = [];
    for (const w of walls) if (w.g.visible) w.g.children.forEach((o) => o.userData.wall !== undefined && faces.push(o));
    const h = ray.intersectObjects(faces, false)[0];
    if (!h) return null;
    const wi = h.object.userData.wall as number, local = walls[wi].g.worldToLocal(h.point.clone());
    return { wall: wi, u: local.x + wallMid(wi, c.bounds), y: local.y };
  }
  /** Drawn: not hidden, and (a wall thing) its wall not cut away. */
  const shown = (l: { root: Group; spot: Spot }) => l.root.visible && (!isWallItem(l.spot.item) || !!walls[l.spot.f]?.g.visible);
  function pick(cx: number, cy: number): string | null {
    toNdc(cx, cy);
    let rug: string | null = null;
    for (const h of ray.intersectObjects([...live.values()].filter(shown).map((l) => l.root), true)) {
      const id = h.object.userData.id as string | undefined;
      if (!id) continue;
      if (!ITEMS[live.get(id)?.spot.item ?? '']?.rug) return kidNear(cx, cy, id) ?? id;
      rug ??= id;
    }
    return rug ?? onTiles(cx, cy);
  }
  /** A small thing on `parent`'s top near client px (KID_SLOP). */
  function kidNear(cx: number, cy: number, parent: string): string | null {
    for (const l of live.values()) if (l.spot.on === parent && shown(l) && onScreen(l.root, cx, cy, KID_SLOP)) return l.spot.id;
    return null;
  }
  /** The piece whose tiles are under client px (a tap between a model's legs, a piece still popping in): furniture
   *  before a rug. `walk`: not under an arch (its way through is floor to walk to: grid.ts underArch). */
  function onTiles(cx: number, cy: number, walk = false): string | null {
    const p = floorAt(cx, cy);
    if (!p) return null;
    const tx = Math.floor((p[0] + HALF) / TILE), tz = Math.floor((p[1] + HALF) / TILE);
    let rug: string | null = null;
    // what stands highest first: a lamp on a table before the table
    for (const l of [...live.values()].sort((a, b) => (b.spot.y ?? 0) - (a.spot.y ?? 0))) {
      if (!l.root.visible || isWallItem(l.spot.item) || isCeiling(l.spot.item)) continue;
      const [w, dd] = footprint(l.spot.item, l.spot.f);
      if (tx < l.spot.x || tz < l.spot.z || tx >= l.spot.x + w || tz >= l.spot.z + dd) continue;
      if (walk && underArch(l.spot, p[0], p[1])) continue;
      if (!ITEMS[l.spot.item]?.rug) return l.spot.id;
      rug ??= l.spot.id;
    }
    return rug;
  }
  /** Whether a 3D model is drawn under client px, or within a finger of it (a human player has no render to read its
   *  outline off: its meshes as posed, boxed by joint, player3d/hit.ts; the ray put back as it was). */
  function modelUnder(v: Villager3D, cx: number, cy: number): boolean {
    const at = ray.ray.clone();
    let on = false;
    for (const [dx, dy] of [[0, 0], [FINGER, 0], [-FINGER, 0], [0, FINGER], [0, -FINGER]]) {
      screen.aim(ray, cx + dx, cy + dy);
      if (hitsSkinned(v.group, ray.ray)) { on = true; break; }
    }
    ray.ray.copy(at);
    return on;
  }
  function hit(cx: number, cy: number): Hit | null {
    toNdc(cx, cy);
    // (at my villager's eyes, not itself; the closed door in the doorway goes out as the doormat does)
    const me = d.eyes(), { mat, door } = room;
    // (what hangs from the ceiling isn't in the way of a tap: the floor under it is; もようがえ picks it: pick)
    const objs: Object3D[] = [...[...villagers.values()].filter((v) => v !== me).map((v) => v.card), ...[...live.values()].filter((l) => shown(l) && !isCeiling(l.spot.item)).map((l) => l.root), mat, ...(door.visible ? [door] : [])];
    for (const h of ray.intersectObjects(objs, true)) {
      if (h.object === mat || h.object === door) return { kind: 'door' };
      if (h.object.userData.who) {
        // only where the render is drawn (a little grown: a 44 px finger); a player's (no render drawn) its card's box
        const actor = h.object.userData.who as Actor, w = villagers.get(actor);
        if (w?.alpha && h.uv && !w.look.cardless) {
          const { w: aw, h: ah, a } = w.alpha;
          const px = Math.round(h.uv.x * (aw - 1)), py = Math.round((1 - h.uv.y) * (ah - 1));
          let solid = false;
          for (let dy = -3; dy <= 3 && !solid; dy++) for (let dx = -3; dx <= 3 && !solid; dx++) {
            const x = px + dx, y = py + dy;
            if (x >= 0 && y >= 0 && x < aw && y < ah && a[y * aw + x] > 40) solid = true;
          }
          if (!solid) continue;
        } else if (w?.v3 && w.look.cardless && !modelUnder(w.v3, cx, cy)) continue;
        return actor.startsWith('n:') ? { kind: 'npc', id: actor.slice(2) } : { kind: 'villager', who: actor as Who };
      }
      const id = h.object.userData.id as string | undefined;
      // (a rug one uses, an exercise mat's yoga, is a piece out of the edit mode)
      if (id && (!ITEMS[live.get(id)?.spot.item ?? '']?.rug || (!room.gridLines.visible && usable(live.get(id)!.spot.item)))) return { kind: 'piece', id };
      if (id) {
        // a rug is floor to walk on (but a piece of its own in the edit mode: the screen asks pick() for that)
        const p = floorAt(cx, cy);
        return p ? { kind: 'floor', x: p[0], z: p[1] } : null;
      }
    }
    // a tap on a piece's own tiles (between its legs, or before its model is in) is the piece; under an arch, floor
    const on = onTiles(cx, cy, true);
    if (on && !ITEMS[live.get(on)?.spot.item ?? '']?.rug) return { kind: 'piece', id: on };
    const p = floorAt(cx, cy);
    return p ? { kind: 'floor', x: p[0], z: p[1] } : null;
  }
  function onHeld(cx: number, cy: number, slop: number): 'on' | 'near' | null {
    if (!d.ghostRoot.visible) return null;
    toNdc(cx, cy);
    if (ray.intersectObject(d.ghostRoot, true).length) return 'on';
    return onScreen(d.ghostRoot, cx, cy, slop) ? 'near' : null;
  }
  /** Whether client px is on a thing's drawn shape (its bounds projected to the screen), grown by `slop` px. */
  function onScreen(o: Object3D, cx: number, cy: number, slop: number): boolean {
    o.updateMatrixWorld();
    const b = new Box3().setFromObject(o);
    if (b.isEmpty()) return false;
    const r = canvas.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      const v = new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
      const sx = r.left + ((v.x + 1) / 2) * r.width, sy = r.top + ((1 - v.y) / 2) * r.height;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    return cx >= x0 - slop && cx <= x1 + slop && cy >= y0 - slop && cy <= y1 + slop;
  }
  function surfacePoint(cx: number, cy: number, except?: string): [number, number] | null {
    toNdc(cx, cy);
    const tops = [...live.values()].filter((l) => shown(l) && !l.spot.on && l.spot.id !== except && isSurface(l.spot.item));
    const h = ray.intersectObjects(tops.map((l) => l.root), true)[0];
    if (!h) return null;
    const id = h.object.userData.id as string | undefined, l = id ? live.get(id) : undefined;
    if (!l) return null;
    // kept on its tiles (a hit on its front face is at its edge)
    const [w, dd] = footprint(l.spot.item, l.spot.f), x0 = -HALF + l.spot.x * TILE, z0 = -HALF + l.spot.z * TILE;
    return [Math.min(x0 + w * TILE - 1, Math.max(x0 + 1, h.point.x)), Math.min(z0 + dd * TILE - 1, Math.max(z0 + 1, h.point.z))];
  }
  return { hit, pick, wallAt, floorAt, onHeld, surfacePoint };
}
