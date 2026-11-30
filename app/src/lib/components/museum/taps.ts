// What a tap on the museum hits (types.ts Hit): a villager, a visitor, a seat, a creature, the door, a doorway (always
// through it), or the floor (a room not drawn: through its doorway from here). And the room drawn's doorways on the
// screen (the e2e's, the greeting's).
import { Plane, Raycaster, Vector3, type Box3, type Mesh, type Object3D } from 'three';
import { VILLAGER_H, type roomScreen } from '../rooms/view.ts';
import { DOORMAT, OPENINGS, PLAQUE_H, PLAQUE_W, TILE, inRect, roomIdAt, roomOf, walkable, type Nav, type Pt, type Rect, type RoomId } from './plan.ts';
import { fingerQuad, inPoly, segDist, type Px } from './hud.ts';
import { KICK, type Doorway } from './walls.ts';
import { spotOf, type Walker } from './walkers.ts';
import type { Ctx, Hit, Who } from './types.ts';

const FINGER = 44;
/** A tap toward a room not drawn: a walk through the doorway between it and the room one's in, THROUGH past its line. */
const THROUGH = 15;
const DORMAT_PAD: Rect = { x0: DOORMAT.x0 - 2, x1: DOORMAT.x1 + 2, z0: DOORMAT.z0, z1: DOORMAT.z1 + 4 };

/** From room `cur` toward room `r`: a walk THROUGH past the line of the doorway between them (null: none). Pure. */
export function through(cur: RoomId, r: RoomId): Hit | null {
  const o = OPENINGS.find((o) => (o.room === cur && o.next === r) || (o.room === r && o.next === cur));
  if (!o) return null;
  const mid = (o.from + o.to) / 2, k = (o.axis === 'x' ? roomIdAt(o.at + 5, mid) : roomIdAt(mid, o.at + 5)) === r ? 1 : -1;
  return o.axis === 'x' ? { kind: 'floor', x: o.at + k * THROUGH, z: mid } : { kind: 'floor', x: mid, z: o.at + k * THROUGH };
}

/** `sh` the shell's tap targets (shell.ts), `standing` the walk's grid and the seats (bakeFloors.ts). */
export function museumTaps(c: Ctx, screen: ReturnType<typeof roomScreen>, villagers: ReadonlyMap<Who, Walker>, sh: { occluders: Object3D[]; portals: Mesh[]; frontDoor: Mesh; doorways: readonly Doorway[] }, standing: () => { nav: Nav; seatBoxes: { id: string; box: Box3; room: RoomId }[] }) {
  const { camera, fp, exhibits, room, followed } = c, { client, project, inView } = screen;
  const ray = new Raycaster();
  const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
  const hitV = new Vector3();
  function hit(cx: number, cy: number): Hit | null {
    const cur = room();
    screen.aim(ray, cx, cy);
    // at the eyes: what's tapped is nearer than the first wall (a cornice, a lintel, the door, a ceiling) on the ray;
    // not my own villager (the camera is in its head)
    const eyes = fp.inside();
    // (only what's drawn: the room one is in; a doorway's card in either view)
    const wall = (eyes ? ray.intersectObjects(sh.occluders, false) : ray.intersectObjects(sh.portals, false)).find((i) => i.object.visible) ?? null, wallD = wall?.distance ?? Infinity;
    const nearer = (x: number, y: number, z: number) => !eyes || camera.position.distanceTo(hitV.set(x, y, z)) < wallD;
    // a villager (its body on screen: a box round its feet to its head)
    for (const [who, w] of villagers) {
      const [px, pz] = spotOf(w);
      if (!w.shadow.visible || (eyes && (who === followed() || !inView(px, VILLAGER_H / 2, pz) || !nearer(px, VILLAGER_H / 2, pz)))) continue;
      const [fx, fy] = client(px, 0, pz), [, hy] = client(px, VILLAGER_H, pz);
      const half = Math.max(10, (fy - hy) * 0.32);
      if (cx >= fx - half && cx <= fx + half && cy >= hy - 4 && cy <= fy + 4) return { kind: 'villager', who };
    }
    // a visitor (crowd3d.ts: the nearest body round the finger)
    for (const e of exhibits) {
      if (!e.people || e.room !== cur) continue;
      const p = e.pick(project, cx, cy), at = p && e.where(p.id);
      if (p && at && nearer(at[0], at[1] / 2, at[2])) return { kind: 'visitor', id: p.id };
    }
    // a seat (the nearest box on the ray, nearer than the first wall)
    let seat: string | null = null, seatD = Infinity;
    // (at the eyes, not the bench I'm sitting on, nor the one the eye is still over just after getting up: the ray from
    // my head to the floor in front of it may cross its seat, more so the further back the eyes sit (a human player's):
    // a tap there is a step off it)
    const me = eyes ? villagers.get(followed()) : undefined, on = me?.seat ? spotOf(me) : null, eye = eyes ? camera.position : null;
    const over = (b: Box3, p: { x: number; z: number } | null) => !!p && p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
    const { nav, seatBoxes } = standing();
    for (const s of seatBoxes) {
      if (s.room !== cur) continue;
      if (over(s.box, on && { x: on[0], z: on[1] }) || over(s.box, eye)) continue;
      const p = ray.ray.intersectBox(s.box, hitV), d = p ? camera.position.distanceTo(p) : Infinity;
      if (d < seatD && nearer(hitV.x, hitV.y, hitV.z)) (seat = s.id), (seatD = d);
    }
    // a creature (the nearest drawn within a finger's reach; not one behind the seat the ray meets)
    let best: { id: string; d: number } | null = null;
    for (const e of exhibits) {
      if (e.people || e.room !== cur) continue;
      const p = e.pick(project, cx, cy), at = p && e.where(p.id);
      if (p && (!best || p.d < best.d) && (!at || (nearer(at[0], at[1], at[2]) && camera.position.distanceTo(hitV.set(at[0], at[1], at[2])) < seatD))) best = p;
    }
    if (best) return { kind: 'creature', id: best.id };
    if (seat) return { kind: 'seat', id: seat };
    if (wall?.object === sh.frontDoor) return { kind: 'door' };
    // a doorway (its card, its plaque, a tile of floor before it: at least a finger's 44 px round), always through it
    const door = eyes ? null : doorwayAt(cx, cy);
    if (door) return through(cur, door);
    if (wall?.object.userData.portal) return through(cur, wall.object.userData.portal.into);
    if (!ray.ray.intersectPlane(floorPlane, hitV) || camera.position.distanceTo(hitV) > wallD) {
      // a wall's foot: walk up to it (a little short, on this side); a ceiling, the sky: nowhere
      if (!wall || wall.object.userData.ceiling) return null;
      const dx = ray.ray.direction.x, dz = ray.ray.direction.z, l = Math.hypot(dx, dz) || 1;
      hitV.set(wall.point.x - (dx / l) * 4, 0, wall.point.z - (dz / l) * 4);
    }
    if (inRect(DORMAT_PAD, hitV.x, hitV.z)) return { kind: 'door' };
    if (!roomIdAt(hitV.x, hitV.z) && !walkable(nav, hitV.x, hitV.z)) return null;
    // (a room not drawn: through its doorway from here, if it has one, a step and a half in; the floor past a doorway's
    // line its room beyond's, even within the opening)
    const there = roomIdAt(hitV.x, hitV.z) ?? roomOf(hitV.x, hitV.z) ?? cur;
    if (there !== cur) return through(cur, there);
    return { kind: 'floor', x: hitV.x, z: hitV.z };
  }
  /** The room beyond the doorway whose tap area holds (cx, cy) (client px): its opening (its card as it stands, or cut
   *  to the wall's foot), its apron (a tile of floor on this side) and its plaques read from here (a finger's 44 px
   *  round at least), each tested as the quad it's drawn as, never their box (a side arch's tall card and flag spanned
   *  a back arch's floor; a side doorway's box ate the room's floor along its wall). Where two hold it, the one whose
   *  floor line is nearest the finger. */
  function doorwayAt(cx: number, cy: number): RoomId | null {
    let best: RoomId | null = null, bestD = Infinity;
    for (const d of doorwaysOnScreen()) {
      if (!d.quads.some((q) => inPoly(q, cx, cy))) continue;
      const dd = segDist(cx, cy, d.line[0], d.line[1]);
      if (dd < bestD) (bestD = dd), (best = d.to);
    }
    return best;
  }
  /** The room drawn's doorways on the screen (client px): the room beyond, its floor line, its tap quads (the opening,
   *  the apron, the plaques grown to a finger), its plaques as drawn; and on the floor its middle and the way into this
   *  room (model units: the e2e's). */
  function doorwaysOnScreen(): { to: RoomId; line: [Px, Px]; quads: Px[][]; plaques: Px[][]; at: Pt; inward: Pt }[] {
    const cur = room();
    const out: ReturnType<typeof doorwaysOnScreen> = [];
    for (const d of sh.doorways) {
      const o = d.o;
      if (o.room !== cur && o.next !== cur) continue;
      const mid = (o.from + o.to) / 2, k = (o.axis === 'x' ? roomIdAt(o.at + 5, mid) : roomIdAt(mid, o.at + 5)) === cur ? 1 : -1;
      const top = d.cut ? KICK : d.top;
      const P = (t: number, y: number, off: number): Px => (o.axis === 'x' ? client(o.at + off, y, t) : client(t, y, o.at + off));
      const a = P(o.from, 0, 0), b = P(o.to, 0, 0);
      const quads = [[a, b, P(o.to, top, 0), P(o.from, top, 0)], [a, b, P(o.to, 0, k * TILE), P(o.from, 0, k * TILE)]], plaques: Px[][] = [];
      for (const bd of d.boards) {
        if (bd.room !== cur) continue;
        const g = bd.g.position, cs = Math.cos(bd.g.rotation.y), s = Math.sin(bd.g.rotation.y), w = PLAQUE_W / 2, h = PLAQUE_H / 2;
        const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([u, v]) => client(g.x + u * cs, g.y + v, g.z - u * s));
        plaques.push(q);
        quads.push(fingerQuad(q, FINGER));
      }
      out.push({ to: o.room === cur ? o.next : o.room, line: [a, b], quads, plaques, at: o.axis === 'x' ? [o.at, mid] : [mid, o.at], inward: o.axis === 'x' ? [k, 0] : [0, k] });
    }
    return out;
  }
  return { hit, doorwaysOnScreen };
}
