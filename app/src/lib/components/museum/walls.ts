// The museum's walls and doorways (plan.ts WALLS, OPENINGS). Each wall a slab, each side the look of the room it faces
// (the outside's dark), its top a cap, its own copies of its materials (it fades out and in on its own: the cutaway,
// cutaway.ts), its foot standing while it's cut. Each doorway a lintel over it, a plaque on it naming the room beyond
// and a card in the opening (the room beyond isn't drawn: its mood, look.ts PORTAL), all standing with its wall.
import { BoxGeometry, CanvasTexture, CircleGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Material, type MeshLambertMaterial, type Object3D } from 'three';
import { CORNICE, HALL_H, OPENINGS, PLAQUE, PLAQUE_H, PLAQUE_W, WALLS, WALL_T, WING_H, doorTop, roomIdAt, wallEnds, wingOfRoom, type Opening, type Pt, type RoomId, type Wall, type Wing } from './plan.ts';
import { GAIN, LOOK, PORTAL, TINT, WALL_GLOW } from './look.ts';
import { wallRamps } from './bake.ts';
import { plaqueOf } from './camera.ts';
import { HALL_NAME } from './hud.ts';
import { plaque, portalGlow } from './textures.ts';
import type { MuseumKit } from './kit.ts';
import type { MuseumLights } from './lighting.ts';
import type { Ctx } from './types.ts';

const T = WALL_T;
/** A cut wall's foot's height. */
export const KICK = 5;
/** A plaque's middle at a cut wall's foot: over its kick, the doorway's card cut to it. */
const PLAQUE_FOOT_Y = KICK + 3 + PLAQUE_H / 2;

/** A wall: its slab and its cornice, their own materials, its box (the cutaway's test: its middle, its yaw's cos and
 *  sin, its half length, height and thickness), whether it's cut away and how far faded in (1: all there). */
export interface WallMesh {
  w: Wall;
  /** The rooms either side (drawn while one's in either), and whether that's now. */
  rooms: RoomId[];
  /** The room on its +z face and on its −z (its local frame), or the outside. */
  sides: [RoomId | null, RoomId | null];
  here: boolean;
  mesh: Mesh;
  trim: Mesh | null;
  /** Its foot (KICK high, solid), standing while the wall's cut away: NH's cut wall, the room's edge still drawn. */
  kick: Mesh;
  mats: MeshLambertMaterial[];
  box: Box;
  cut: boolean;
  fade: number;
}
/** A wall's (or a screen's) box: its middle, its yaw's cos and sin, its half length, height, half thickness. */
export type Box = { x: number; z: number; c: number; s: number; l: number; h: number; t: number };

/** A slab's draws (BoxGeometry's faces, 6 indices each: +x, −x, +y, −y, +z, −z): its ends and top one, the cap's
 *  (material 0); its bottom never seen, so not drawn; its two faces (materials 1, 2), one draw when they're the same.
 *  2-3 draws a wall, not 6. */
const slabGroups = (g: BoxGeometry, same: boolean) => {
  g.clearGroups();
  g.addGroup(0, 18, 0);
  if (same) g.addGroup(24, 12, 1);
  else (g.addGroup(24, 6, 1), g.addGroup(30, 6, 2));
  return g;
};
/** A slab along a wall from a to b, its ends run on or held back at the joints (plan.ts wallEnds: no two slabs
 *  overlap, so no faces share a plane), its middle and its yaw. */
const span = (i: number, run: number, free: number) => {
  const wl = WALLS[i], [e0, e1] = wallEnds(WALLS, i);
  const dx = wl.b[0] - wl.a[0], dz = wl.b[1] - wl.a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const s0 = e0 ? e0 * run : free, s1 = e1 ? e1 * run : free;
  return { len: len + s0 + s1, x: (wl.a[0] + wl.b[0]) / 2 + (ux * (s1 - s0)) / 2, z: (wl.a[1] + wl.b[1]) / 2 + (uz * (s1 - s0)) / 2, yaw: Math.atan2(-dz, dx) };
};

/** The walls (WALLS' order) and the materials they're copied from: each wing's face, the outside's, the caps'. */
export function buildWalls(c: Ctx, kit: MuseumKit, lights: MuseumLights) {
  const { scene, disposables } = c, { lambert, tex } = kit, { baked, tinted, tintable } = lights;
  const wallMat: Record<Wing, MeshLambertMaterial> = {
    hall: lambert({ map: tex('hall-wall', [4, 2]) }),
    fish: lambert({ map: tex('hall-wall', [4, 1.5]) }),
    bug: lambert({ map: tex('bug-outside', [1, 1]) }),
    fossil: lambert({ map: tex('fossil-wall', [5, 1]) }),
    art: lambert({ map: tex('hall-red', [8, 1.6]) })
  };
  // (each wall's foot darker and an uplight under its top, bake.ts's ramps: the floors' program; not the garden's glass)
  const ramps = wallRamps();
  disposables.push(ramps.ao, ramps.light);
  for (const [w, m] of Object.entries(wallMat) as [Wing, MeshLambertMaterial][]) {
    m.color.set(TINT[w].wall).multiplyScalar(GAIN[w].wall);
    m.emissive.setHex(WALL_GLOW[w] ?? 0);
    if (w !== 'bug') (m.aoMap = ramps.ao), (m.lightMap = ramps.light), baked.push(m), tintable(m);
  }
  /** The walls' outside faces: the room's background (look.ts), so a cut wall's back never shows near-black. */
  const outMat = lambert({ color: LOOK.hall.bg });
  const capMat = lambert({ color: 0xe9dcc2 });
  const trim = lambert({ color: 0xc9a24a });
  const walls: WallMesh[] = [];
  lights.retint = () => {
    for (const wm of walls) for (const m of wm.mats) if (tinted.has(m.userData.of)) m.color.copy(m.userData.of.color);
  };
  const own = (mats: Map<Material, MeshLambertMaterial>, m: MeshLambertMaterial) => {
    let cm = mats.get(m);
    if (!cm) {
      cm = m.clone();
      cm.userData.of = m;
      if (cm.lightMap) baked.push(cm);
      mats.set(m, cm);
      disposables.push(cm);
    }
    return cm;
  };
  WALLS.forEach((wl, i) => {
    const s = span(i, T / 2, 0);
    // its two sides: +z of the slab (its local frame) and −z, each facing a room or the outside
    const len = Math.hypot(wl.b[0] - wl.a[0], wl.b[1] - wl.a[1]), nx = -(wl.b[1] - wl.a[1]) / len, nz = (wl.b[0] - wl.a[0]) / len;
    const mx = (wl.a[0] + wl.b[0]) / 2, mz = (wl.a[1] + wl.b[1]) / 2;
    const side = (k: number) => roomIdAt(mx + nx * k * 4, mz + nz * k * 4);
    // BoxGeometry's faces: +x, −x, +y, −y, +z, −z; turned by the yaw below, its local +z is the wall's normal (nx, nz)
    // (the bug wing's backdrop: one picture across each wall, its sky and palms, not tiled)
    const mats = new Map<Material, MeshLambertMaterial>();
    const matFor = (r: RoomId | null) => own(mats, r ? wallMat[wingOfRoom(r)] : outMat), cap = own(mats, capMat);
    const front = matFor(side(1)), back = matFor(side(-1));
    const mesh = new Mesh(slabGroups(new BoxGeometry(s.len, wl.h, T), front === back), [cap, front, back]);
    mesh.position.set(s.x, wl.h / 2, s.z);
    mesh.rotation.y = s.yaw;
    scene.add(mesh);
    // its foot: the face toward the room drawn its wall (the bottom of its texture, not squashed), the cap's stone
    // elsewhere (the outside, or the next room's side: kickFaces), a little proud of the slab (seen only while the slab
    // is cut or fading)
    const kg = new BoxGeometry(s.len, KICK, T + 0.3), uv = kg.attributes.uv;
    for (let k = 16; k < 24; k++) uv.setY(k, uv.getY(k) * (KICK / wl.h));
    const kick = new Mesh(slabGroups(kg, false), [capMat, capMat, capMat]);
    kick.position.set(s.x, KICK / 2, s.z);
    kick.rotation.y = s.yaw;
    kick.visible = false;
    scene.add(kick);
    // a cornice round the hall's top, gold (NH's lobby trim: a little proud of the wall, its corners one piece's)
    let trimMesh: Mesh | null = null;
    if (wl.h === HALL_H) {
      const t = span(i, 2.5, 1);
      trimMesh = new Mesh(new BoxGeometry(t.len, 2.5, 5), own(mats, trim));
      trimMesh.position.set(t.x, wl.h + 1.2, t.z);
      trimMesh.rotation.y = t.yaw;
      scene.add(trimMesh);
    }
    const rooms = [...new Set([side(1), side(-1)].filter((r): r is RoomId => !!r))];
    walls.push({
      w: wl, rooms, sides: [side(1), side(-1)], here: rooms.includes(c.room()), mesh, trim: trimMesh, kick, mats: [...mats.values()], cut: false, fade: 1,
      box: { x: s.x, z: s.z, c: Math.cos(s.yaw), s: Math.sin(s.yaw), l: s.len / 2, h: wl.h + 2.5, t: T / 2 }
    });
  });
  return { walls, wallMat, outMat, capMat };
}

/** A doorway's plaque: its board, the room it's read from, where it hangs (x, y, z, yaw) with the wall standing and
 *  with it cut away. */
interface Board { g: Group; room: RoomId; up: number[]; down: number[] }
/** A doorway: its lintel, plaques (the room beyond's on this side; on the far side the room behind's, the hall's
 *  name over every way back to it) and cards, its jambs (the walls it's in), its top, and whether it's cut now. */
export interface Doorway { o: Opening; jambs: WallMesh[]; lintel: Mesh; boards: Board[]; cards: Mesh[]; top: number; cut: boolean }

/** Each doorway: a lintel over it (its wall's stone, from the doorway's top up to the wall's), a plaque on it naming
 *  the room beyond (spaced kana, toward the room it's read from; in a side wall standing out from it, turned most of
 *  the way toward the camera, so the room view reads it too), and a card in the opening: the room beyond isn't drawn,
 *  so its opening shows that room's mood (look.ts PORTAL), a glow brighter at the floor; one card a side, each seen
 *  from its own room; a tap on it goes through. Each stands with its doorway's wall: once that's cut away (a front
 *  wall in the room view) the lintel goes, the card drops to the wall's foot and the plaque stands just over it. The
 *  hall's plaques' NEW dots by wing (`dots`). `inRooms` marks a piece its rooms' (shell.ts). */
export function buildDoorways(c: Ctx, kit: MuseumKit, lights: MuseumLights, inRooms: <T extends Object3D>(o: T, rs: readonly RoomId[]) => T, walls: readonly WallMesh[], wallMat: Record<Wing, MeshLambertMaterial>) {
  const { scene, disposables } = c, { lambert, tex } = kit;
  const glows = new Map<Wing, CanvasTexture>();
  const glowOf = (w: Wing) => {
    let t = glows.get(w);
    if (!t) glows.set(w, (t = portalGlow(w))), disposables.push(t);
    return t;
  };
  const portals: Mesh[] = [];
  const doorways: Doorway[] = [];
  const plaqueGeo = new PlaneGeometry(PLAQUE_W, PLAQUE_H);
  disposables.push(plaqueGeo);
  // (a hall plaque's NEW dot: gold in a cream ring at its right end, shown while its wing has a new find)
  const dotGeo = new CircleGeometry(1.4, 20), ringGeo = new CircleGeometry(1.95, 20);
  const dotMat = new MeshBasicMaterial({ color: 0xf2c14e }), ringMat = new MeshBasicMaterial({ color: 0xfbf2dc });
  disposables.push(dotGeo, ringGeo, dotMat, ringMat);
  const dots = new Map<Wing, Group>();
  /** A plaque: `text` on two faces back to back (a turned one is seen from either side). */
  function plaqueBoard(text: string): Group {
    const pm = new MeshBasicMaterial({ map: plaque(text, c.invalidate), transparent: true });
    disposables.push(pm.map!, pm);
    const board = new Group(), front = new Mesh(plaqueGeo, pm), back = new Mesh(plaqueGeo, pm);
    back.rotation.y = Math.PI;
    front.position.z = 0.05;
    back.position.z = -0.05;
    board.add(front, back);
    return board;
  }
  for (const o of OPENINGS) {
    const mid = (o.from + o.to) / 2, len = o.to - o.from, top = doorTop(o);
    const along = (w: Wall) => (o.axis === 'x' ? w.a[0] === o.at && w.b[0] === o.at : w.a[1] === o.at && w.b[1] === o.at);
    const onEdge = (p: Pt) => (o.axis === 'x' ? p[1] === o.from || p[1] === o.to : p[0] === o.from || p[0] === o.to);
    const jambs = walls.filter((w) => along(w.w) && (onEdge(w.w.a) || onEdge(w.w.b)));
    const h = Math.max(WING_H, ...jambs.map((w) => w.w.h)), wallTop = h === HALL_H ? CORNICE : h;
    const wing = wingOfRoom(o.room), stone = wing === 'hall' || wing === 'bug';
    const lm = lambert({ map: stone ? tex('hall-wall', [len / 30, (wallTop - top) / 32]) : wallMat[wing].map });
    if (!stone) (lm.color.copy(wallMat[wing].color), lm.emissive.copy(wallMat[wing].emissive));
    lights.tintable(lm);
    const lintel = new Mesh(o.axis === 'x' ? new BoxGeometry(T, wallTop - top, len) : new BoxGeometry(len, wallTop - top, T), lm);
    lintel.position.set(o.axis === 'x' ? o.at : mid, (wallTop + top) / 2, o.axis === 'x' ? mid : o.at);
    scene.add(inRooms(lintel, [o.room, o.next]));
    // its plaques (two faces back to back: a turned one is seen from either side): the room beyond's, read from its
    // room; on the way back, the room behind's on its other side (the hall's name, the chip's, over every way back to
    // it). In a back or front wall: over the arch with the wall standing, at its foot once it's cut away (a front wall)
    const boards: Board[] = [];
    for (const side of ['room', 'next'] as const) {
      const reads = side === 'room' ? o.room : o.next, names = side === 'room' ? o.next : o.room;
      const p = plaqueOf(o, side), up = [p.x, p.y, p.z, p.yaw];
      const down = o.axis === 'z' ? [mid, PLAQUE_FOOT_Y, p.z, p.yaw] : up;
      // (read from the hall, a wing's arch names the wing: 「か せ き」 at both fossil arches, never 「か せ き 3」 by the
      // NEW dot, which read as a count beside the chip's 「あたらしい 3」; the wing's own arches number its rooms)
      const board = plaqueBoard(names === 'hall' ? HALL_NAME : reads === 'hall' ? PLAQUE[names].replace(/ \d$/, '') : PLAQUE[names]);
      board.position.set(up[0], up[1], up[2]);
      board.rotation.y = up[3];
      scene.add(inRooms(board, [reads]));
      boards.push({ g: board, room: reads, up, down });
      if (reads === 'hall') {
        const dot = new Group(), ring = new Mesh(ringGeo, ringMat), core = new Mesh(dotGeo, dotMat);
        core.position.z = 0.05;
        dot.add(ring, core);
        dot.position.set(PLAQUE_W / 2 - 3, 0, 0.15);
        dot.visible = false;
        board.add(dot);
        dots.set(wingOfRoom(o.next), dot);
      }
    }
    const cards: Mesh[] = [];
    for (const kk of [1, -1]) {
      const near = o.axis === 'x' ? roomIdAt(o.at + kk * 5, mid) : roomIdAt(mid, o.at + kk * 5), far = near === o.room ? o.next : o.room;
      if (!near) continue;
      const card = new Mesh(new PlaneGeometry(len, top), new MeshBasicMaterial({ map: glowOf(wingOfRoom(far)), color: PORTAL[wingOfRoom(far)] }));
      disposables.push(card.material);
      lights.portalMats.push({ m: card.material, c: card.material.color.clone() });
      card.position.set(o.axis === 'x' ? o.at : mid, top / 2, o.axis === 'x' ? mid : o.at);
      card.rotation.y = o.axis === 'x' ? (kk * Math.PI) / 2 : kk > 0 ? 0 : Math.PI;
      card.userData.portal = { o, into: far };
      scene.add(inRooms(card, [near]));
      portals.push(card);
      cards.push(card);
    }
    doorways.push({ o, jambs, lintel, boards, cards, top, cut: false });
  }
  return { doorways, portals, dots };
}

/** A doorway's dressing with its wall: standing, or cut away (the lintel gone, the card at the wall's foot, the plaque
 *  just over it). `cur` the room drawn. */
export function doorwayShown(d: Doorway, cur: RoomId) {
  const cut = d.jambs.some((w) => w.fade < 0.5);
  d.lintel.visible = (d.o.room === cur || d.o.next === cur) && !cut;
  if (cut === d.cut) return;
  d.cut = cut;
  for (const card of d.cards) {
    card.scale.y = cut ? KICK / d.top : 1;
    card.position.y = (cut ? KICK : d.top) / 2;
  }
  for (const b of d.boards) {
    const at = cut ? b.down : b.up;
    b.g.position.set(at[0], at[1], at[2]);
    b.g.rotation.set(0, at[3], 0);
  }
}

/** A wall drawn while it's of the room one's in: its slab while not all faded out, its foot while not all in. */
export function wallShown(wm: WallMesh, cur: RoomId, doorways: readonly Doorway[]) {
  wm.mesh.visible = wm.here && wm.fade > 0;
  if (wm.trim) wm.trim.visible = wm.mesh.visible;
  wm.kick.visible = wm.here && wm.fade < 1;
  for (const d of doorways) if (d.jambs.includes(wm)) doorwayShown(d, cur);
}
