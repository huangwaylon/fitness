// The museum's shell (docs/design.md "The museum"), built once: each room's floor (a warm apron past its front edge:
// under the cut front wall, never the void), the doorways' sills, the carpets, the owl's medallion, the doormat; the
// walls and doorways (walls.ts); the first person's ceilings, the front lintel and door; the hall's furnishing
// (banners, Blathers' desk, the plants); NH's lamps and their halo cards. Each piece its rooms' (`shell`: drawn only
// while one is in one of them: show), the garden's glass dusk-blue at night. Built in this order: the materials' ids
// are the draw order's.
import {
  Box3, BoxGeometry, BufferGeometry, CircleGeometry, Color, DataTexture, Float32BufferAttribute, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace,
  type Material, type MeshLambertMaterial, type Object3D
} from 'three';
import { staticUrl } from '#lib/staticUrl.ts';
import { BUG_WING, CARPETS, CORNICE, DESK, DOOR_H, DOOR_HALF, DOORMAT, G1, HALL, HALL_PLANTS, ISLAND_RUG, OPENING, OPENINGS, ROOMS, WALLS, WALL_T, WING_H, roomIdAt, wallDistance, wingOfRoom, type Rect, type RoomId, type Wing } from './plan.ts';
import { GAIN, LAMP_MODELS, TINT } from './look.ts';
import { cardsMesh, type Card } from './bake.ts';
import { carpetGeometry, carpetTexture } from './carpet.ts';
import { coffers, doorTex, glassRoof, grass, medallion } from './textures.ts';
import { buildDoorways, buildWalls, doorwayShown, wallShown } from './walls.ts';
import type { Ctx } from './types.ts';
import type { MuseumKit } from './kit.ts';
import type { MuseumLights } from './lighting.ts';

/** The owl's medallion's middle on the hall's runner (z): between the side arches, its pool's too. */
export const MED_Z = (OPENING.z0 + OPENING.z1) / 2;
const T = WALL_T;
/** A wall lamp's back on its wall's face. */
const FACE = T / 2;
const APRON = 60;
/** Each wing's floor texture and its tile (model units); the garden's is its grass. */
const FLOOR_TINT = 0.35;
const FLOOR: Record<Exclude<Wing, 'bug'>, [string, number]> = { hall: ['hall-floor', 40], fish: ['fossil-floor', 50], fossil: ['fossil-floor', 50], art: ['art-floor', 30] };
/** The garden's glass at night. */
const NIGHT_GLASS = new Color(0x2c3358);
const tw = (r: Rect, u: number): [number, number] => [(r.x1 - r.x0) / u, (r.z1 - r.z0) / u];

/** A lamp: its model (code, version), where it stands (a wall's: its back on the wall's face, toward the room; else its
 *  foot), its turn, its scale, its room, whether it's on a wall. */
export interface Lamp { code: string; v: string; x: number; y: number; z: number; yaw: number; s: number; room: RoomId; wall: boolean }
/** A room's floor (the bake's: bakeFloors.ts). */
export interface Floor { room: RoomId; r: Rect; mat: MeshLambertMaterial }

export function buildShell(c: Ctx, kit: MuseumKit, lights: MuseumLights) {
  const { scene, disposables } = c, { tex, texCopy, lambert, load, prop, cardMap } = kit;
  // ---- the rooms: only the one my villager is in is drawn (its shell, its exhibits, who's in it); what each piece of
  //      the shell belongs to (a wall, a doorway's: both its rooms), shown by showRoom ----
  const shell = new Map<Object3D, readonly RoomId[]>();
  const inRooms = <T extends Object3D>(o: T, rs: readonly RoomId[]): T => (shell.set(o, rs), o);

  // ---- the floors ----
  const floor = (r: Rect, mat: Material, ws: readonly RoomId[], y = 0) => {
    const m = new Mesh(new PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
    m.userData.floor = true;
    scene.add(inRooms(m, ws));
    return m;
  };
  const grassTex = grass();
  grassTex.repeat.set(...tw(BUG_WING, 50));
  disposables.push(grassTex);
  const grassMat = lambert({ map: grassTex });
  /** Each room's floor (a wing's passage and room each a rect, tiled from the world's origin so they meet unseen),
   *  `dim` times its tint (the apron's). */
  const floorOf = (wing: Wing, r: Rect, dim = 1, out = 0): MeshLambertMaterial => {
    if (wing === 'bug' && dim === 1) return grassMat;
    const [name, u] = wing === 'bug' ? [] : FLOOR[wing];
    const t = name && u ? texCopy(name) : grassTex;
    if (name && u) t.repeat.set(...tw(r, u)), t.offset.set(r.x0 / u, -r.z1 / u);
    // (lifted past white: look.ts GAIN)
    const m = lambert({ map: t });
    m.color.set(TINT[wing].floor).multiplyScalar(dim * GAIN[wing].floor);
    return lights.tintable(m, FLOOR_TINT, out);
  };
  /** The floors baked (bake.ts: the garden's grass is lit as outdoors), each its room's. */
  const floors: Floor[] = [];
  for (const { id, wing, r } of ROOMS) {
    const fm = floorOf(wing, r);
    if (wing !== 'bug') floors.push({ room: id, r, mat: fm });
    floor(r, fm, [id]);
    // (below the floors: under a neighbour's, hidden with it)
    const apron = { x0: r.x0, x1: r.x1, z0: r.z1, z1: r.z1 + APRON };
    floor(apron, floorOf(wing, apron, 0.8, 1), [id], -1);
  }
  // the openings' thresholds: a walnut sill through the wall, a hand past it either side (a doorway reads as a way
  // through, not a painted panel; both rooms')
  const sill = lambert({ color: 0x5b3f2a, layer: 4 });
  for (const o of OPENINGS) {
    const r = o.axis === 'x' ? { x0: o.at - 3, x1: o.at + 3, z0: o.from, z1: o.to } : { x0: o.from, x1: o.to, z0: o.at - 3, z1: o.at + 3 };
    floor(r, sill, [o.room, o.next], 0.01);
  }
  // the carpets (plan.ts CARPETS; carpet.ts: each room's strips one seamless carpet, its border round them all): the
  // hall's runner from the door to the desk, the fossils' and the gallery's ways in; the
  // T. rex's island its own green rug
  const carpets: { room: RoomId; rects: readonly Rect[]; pile?: 'green' }[] = [...CARPETS, { room: 'F2', rects: [ISLAND_RUG], pile: 'green' }];
  for (const { room, rects: strips, pile } of carpets) {
    const ct = carpetTexture(strips, pile), g = carpetGeometry(strips, ct);
    const t = new DataTexture(ct.data, ct.w, ct.h);
    t.colorSpace = SRGBColorSpace;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    disposables.push(t);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(g.position, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(new Float32Array(g.position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new Float32BufferAttribute(g.uv, 2));
    geo.setIndex(g.index);
    const m = new Mesh(geo, lambert({ map: t, layer: 2 }));
    m.position.y = 0.05;
    m.userData.floor = true;
    scene.add(inRooms(m, [room]));
  }
  // the owl's medallion on the runner between the side arches (3.8 tiles across: a mark, not a pit; MED_Z)
  const medTex = medallion();
  disposables.push(medTex);
  const med = new Mesh(new CircleGeometry(19, 48), lambert({ map: medTex, layer: 3 }));
  med.rotation.x = -Math.PI / 2;
  med.position.set(0, 0.08, MED_Z);
  med.userData.floor = true;
  scene.add(med);
  // the doormat inside the front door (a tap on it goes back out)
  const mat = new Mesh(new PlaneGeometry(DOORMAT.x1 - DOORMAT.x0, DOORMAT.z1 - DOORMAT.z0 - 1), lambert({ color: 0x6b4a33, layer: 4 }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(0, 0.1, (DOORMAT.z0 + DOORMAT.z1) / 2);
  mat.userData.door = true;
  scene.add(mat);

  // ---- the walls (walls.ts) ----
  const { walls, wallMat, outMat, capMat } = buildWalls(c, kit, lights);

  // ---- the first person's (fpvOnly: shown only then): the ceilings, facing down (from above, their backs: culled, so the
  //      glide down past them shows nothing), the front doorway's lintel and its closed door ----
  const fpvOnly: Mesh[] = [];
  const fpvMesh = (m: Mesh, rs: readonly RoomId[]) => {
    m.visible = false;
    m.userData.fpv = true;
    fpvOnly.push(m);
    scene.add(inRooms(m, rs));
    return m;
  };
  const ceil = (r: Rect, y: number, m: Material, room: RoomId) => {
    const cm = fpvMesh(new Mesh(new PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), m), [room]);
    cm.rotation.x = Math.PI / 2;
    cm.position.set((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
    cm.userData.ceiling = true;
  };
  // (unlit: the lights all shine down, so a lit ceiling was a muddy brown; each its own colour)
  const cofferTex = coffers(), roofTex = glassRoof();
  cofferTex.repeat.set(...tw(HALL, 20));
  roofTex.repeat.set(...tw(BUG_WING, 40));
  // (the hall's coffers, the aquarium's and the sea creatures' dark blue, the garden's glass, the fossils' dim vault, the
  // gallery's coffers warmer)
  const CEIL_DAY = [0xe6dccb, TINT.fish.ceil!, 0xffffff, TINT.fossil.ceil!, 0xf0dcc0];
  const galleryTex = cofferTex.clone();
  galleryTex.repeat.set(...tw(G1, 24));
  const ceilMats = [new MeshBasicMaterial({ map: cofferTex }), new MeshBasicMaterial(), new MeshBasicMaterial({ map: roofTex }), new MeshBasicMaterial(), new MeshBasicMaterial({ map: galleryTex })];
  ceilMats.forEach((m, i) => m.color.set(CEIL_DAY[i]));
  disposables.push(cofferTex, roofTex, galleryTex, ...ceilMats);
  ceil(HALL, CORNICE, ceilMats[0], 'hall');
  // (the rooms' from the far face of the hall's walls: the hall's lintels' undersides lie at WING_H too, over the wall)
  const CEIL_OF: Record<Exclude<Wing, 'hall'>, MeshBasicMaterial> = { fish: ceilMats[1], bug: ceilMats[2], fossil: ceilMats[3], art: ceilMats[4] };
  for (const { id, wing, r } of ROOMS) {
    if (wing === 'hall') continue;
    const cr = { ...r };
    if (cr.x0 === HALL.x1) cr.x0 += T / 2;
    if (cr.x1 === HALL.x0) cr.x1 -= T / 2;
    if (cr.z1 === HALL.z0) cr.z1 -= T / 2;
    ceil(cr, WING_H, CEIL_OF[wing], id);
  }
  const frontLintel = fpvMesh(new Mesh(new BoxGeometry(DOOR_HALF * 2, CORNICE - DOOR_H, T), lambert({ map: tex('hall-wall', [(DOOR_HALF * 2) / 30, (CORNICE - DOOR_H) / 32]) })), ['hall']);
  frontLintel.position.set(0, (CORNICE + DOOR_H) / 2, HALL.z1);
  const doorT = doorTex();
  disposables.push(doorT);
  const frontDoor = fpvMesh(new Mesh(new PlaneGeometry(DOOR_HALF * 2, DOOR_H), lambert({ map: doorT })), ['hall']);
  frontDoor.position.set(0, DOOR_H / 2, HALL.z1 + 0.5);
  frontDoor.rotation.y = Math.PI;

  // ---- the doorways (walls.ts) ----
  const { doorways, portals, dots } = buildDoorways(c, kit, lights, inRooms, walls, wallMat);
  /** What a tap's ray stops at, at the eyes: the walls, their cornices, the lintels, the door, the ceilings, the doorways' cards. */
  const occluders: Object3D[] = [...walls.flatMap((w) => (w.trim ? [w.mesh, w.trim] : [w.mesh])), ...doorways.map((d) => d.lintel), ...fpvOnly, ...portals];

  // ---- the hall's furnishing: banners, Blathers' desk at the back in the middle, the plants ----
  const wood0 = lambert({ color: 0x7a5234 });
  const redTex = tex('hall-red', [1, 2]);
  // (a banner either side of the desk, on the back wall)
  for (const x of [DESK.x0 - 4, DESK.x1 + 4]) {
    const b = new Mesh(new PlaneGeometry(7, 36), lambert({ map: redTex }));
    b.position.set(x, 30, HALL.z0 + 2);
    scene.add(b);
  }
  // Blathers' desk, NH's: wood, a green top; Blathers behind it (curator.ts, an exhibit)
  const desk = new Group();
  const top = new Mesh(new BoxGeometry(DESK.x1 - DESK.x0, 1.6, DESK.z1 - DESK.z0), lambert({ color: 0x3f6b4a }));
  top.position.y = DESK.h - 0.8;
  const body = new Mesh(new BoxGeometry(DESK.x1 - DESK.x0 - 2, DESK.h - 1.6, DESK.z1 - DESK.z0 - 2), wood0);
  body.position.y = (DESK.h - 1.6) / 2;
  desk.add(top, body);
  desk.position.set((DESK.x0 + DESK.x1) / 2, 0, (DESK.z0 + DESK.z1) / 2);
  scene.add(desk);
  /** What stands on the hall's floor (the desk, the plants): the walk keeps off it. */
  const BLOCKS: Rect[] = [{ x0: DESK.x0 - 1, x1: DESK.x1 + 1, z0: DESK.z0, z1: DESK.z1 }, { x0: DESK.x0 - 2, x1: DESK.x1 + 2, z0: HALL.z0, z1: DESK.z0 }];
  for (const [name, x, z, sc] of HALL_PLANTS) {
    prop(name, x, z, { s: sc });
    BLOCKS.push({ x0: x - 4, x1: x + 4, z0: z - 4, z1: z + 4 });
  }
  // ---- the lamps: NH's own (tent/items.json: the floral sconce, the elegant lamp, the wall-mounted candle; their glow
  //      nhLambert's lamp, the look's strength), a halo card on the wall round each (one mesh a room) and a pool of light
  //      on the floor under it (the floor's bake). No real lights: all static ----
  const { sconce: SCONCE, desk: DESK_LAMP, candle: CANDLE } = LAMP_MODELS;
  const LAMP_S = 1.9;
  const lamps: Lamp[] = [];
  const onWall = ([code, v]: readonly [string, string], room: RoomId, axis: 'x' | 'z', at: number, along: number, y: number, k: 1 | -1) => {
    // (none in or beside a doorway)
    if (OPENINGS.some((o) => o.axis === axis && Math.abs(o.at - at) < 1 && along > o.from - 12 && along < o.to + 12)) return;
    // (nor where a room's two rects meet: no wall there)
    const [ax, az] = axis === 'x' ? [at, along] : [along, at];
    if (!WALLS.some((w) => wallDistance(w, ax, az) < 1)) return;
    const yaw = axis === 'z' ? (k > 0 ? 0 : Math.PI) : (k * Math.PI) / 2;
    lamps.push({ code, v, x: axis === 'x' ? at + k * FACE : along, y, z: axis === 'z' ? at + k * FACE : along, yaw, s: LAMP_S, room, wall: true });
  };
  // the hall: sconces either side of Blathers on the back wall and on the side walls, lamps on the desk's ends
  for (const x of [-14, 14]) onWall(SCONCE, 'hall', 'z', HALL.z0, x, 36, 1);
  for (const z of [HALL.z0 + 20, OPENING.z1 + 15, HALL.z1 - 22]) (onWall(SCONCE, 'hall', 'x', HALL.x0, z, 36, 1), onWall(SCONCE, 'hall', 'x', HALL.x1, z, 36, -1));
  for (const x of [DESK.x0 + 4, DESK.x1 - 4]) lamps.push({ code: DESK_LAMP[0], v: DESK_LAMP[1], x, y: DESK.h, z: (DESK.z0 + DESK.z1) / 2 - 2, yaw: 0, s: 1.2, room: 'hall', wall: false });
  // the fossil rooms: candles along the back and long walls
  for (const { id, wing, r } of ROOMS) {
    if (wing !== 'fossil') continue;
    for (let x = r.x0 + 30; x <= r.x1 - 30; x += 50) onWall(CANDLE, id, 'z', r.z0, x, 32, 1);
    for (let z = r.z0 + 35; z <= r.z1 - 25; z += 55) (onWall(CANDLE, id, 'x', r.x0, z, 32, 1), onWall(CANDLE, id, 'x', r.x1, z, 32, -1));
  }
  for (const l of lamps) {
    const holder = new Group();
    holder.position.set(l.x, l.y, l.z);
    holder.rotation.y = l.yaw;
    holder.scale.setScalar(l.s);
    scene.add(inRooms(holder, [l.room]));
    void load(`m:${staticUrl(`room/models/${l.code}.glb`)}?v=${l.v}`).then((g) => {
      if (!g || !c.alive()) return;
      const lampBody = g.scene.clone(true), b = new Box3().setFromObject(lampBody);
      // (a wall's: its back on the wall, its middle at y; a lamp on the desk: its foot there)
      lampBody.position.set(-(b.min.x + b.max.x) / 2, l.wall ? -(b.min.y + b.max.y) / 2 : -b.min.y, l.wall ? -b.min.z : -(b.min.z + b.max.z) / 2);
      lampBody.traverse((n) => {
        const m = (n as Mesh).material as MeshLambertMaterial | undefined;
        if (m?.emissiveMap) (lights.lampMats.add(m), (m.emissiveIntensity = lights.lookNow().lamp));
      });
      holder.add(lampBody);
      c.invalidate();
    });
  }
  /** The halo cards, each room's one mesh (on the wall round a wall lamp, a little over it; round a desk lamp's shade,
   *  toward the room: at night Blathers' desk the brightest place in the hall). */
  const haloBy = new Map<RoomId, Card[]>();
  for (const l of lamps) {
    const n = [Math.sin(l.yaw), Math.cos(l.yaw)];
    const list = haloBy.get(l.room) ?? haloBy.set(l.room, []).get(l.room)!;
    if (!l.wall) {
      list.push({ x: l.x, y: l.y + 7, z: l.z + 2, w: 30, h: 26, yaw: l.yaw });
      continue;
    }
    const k = l.code === CANDLE[0] ? 1.5 : 1;
    list.push({ x: l.x + n[0] * 0.3, y: l.y + 3 * k, z: l.z + n[1] * 0.3, w: 26 * k, h: 34 * k, yaw: l.yaw });
  }
  // (and their glow on the wall behind Blathers)
  haloBy.get('hall')?.push({ x: (DESK.x0 + DESK.x1) / 2, y: DESK.h + 14, z: HALL.z0 + FACE + 0.3, w: 56, h: 44, yaw: 0 });
  for (const [room, list] of haloBy) {
    const h = cardsMesh('halo', list, cardMap);
    disposables.push(h.mesh.geometry, h.mesh.material as Material);
    lights.halos.push(h.cards);
    scene.add(inRooms(h.mesh, [room]));
  }
  /** Only room `cur` shown: its shell (the first person's pieces only while `fpv`), its walls, its doorways; the walls'
   *  outside faces `bg` (the room's background, look.ts). */
  function show(cur: RoomId, fpv: boolean, bg: number) {
    for (const [ob, ws] of shell) ob.visible = ws.includes(cur) && (!ob.userData.fpv || fpv);
    for (const wm of walls) {
      wm.here = wm.rooms.includes(cur);
      // (a cut wall's foot: the room's own face inside, stone toward the next room as toward the outside)
      const ms = wm.kick.material as Material[];
      wm.sides.forEach((r, k) => (ms[1 + k] = r === cur ? wallMat[wingOfRoom(r)] : capMat));
      wallShown(wm, cur, doorways);
    }
    for (const d of doorways) doorwayShown(d, cur);
    outMat.color.setHex(bg);
    for (const wm of walls) for (const m of wm.mats) if (m.userData.of === outMat) m.color.copy(outMat.color);
  }
  /** The garden's glass at night `n` (0 … 1): its sky and palms dusk-blue, its grass with them, the glass roof as its
   *  walls. */
  function nightGlass(n: number) {
    wallMat.bug.color.set(0xffffff).lerp(NIGHT_GLASS, n * 0.75);
    for (const wm of walls) for (const m of wm.mats) if (m.userData.of === wallMat.bug) m.color.copy(wallMat.bug.color);
    grassMat.color.set(0xffffff).lerp(NIGHT_GLASS, n * 0.35);
    ceilMats[2].color.set(CEIL_DAY[2]).lerp(NIGHT_GLASS, n * 0.75);
  }
  // (the rest of the shell, the furnishing: the room each stands in)
  for (const n of scene.children) if (!shell.has(n) && !(n as { isLight?: boolean }).isLight && !walls.some((w) => w.mesh === n || w.trim === n || w.kick === n)) shell.set(n, [roomIdAt(n.position.x, n.position.z) ?? 'hall']);
  return { shell, floors, walls, fpvOnly, frontDoor, doorways, portals, dots, occluders, BLOCKS, lamps, show, nightGlass };
}
