// The tent's room itself (engine.ts): the floor on its base and four walls (the front one with the door), each with its
// cut top, in NH's wallpaper and flooring; a wall between the camera and the room cut away (NH's Happy Home Paradise),
// so the room shows from any side. Or a building's own inside in its place (Shell: the shop). The first person's
// ceiling and closed door, the doormat, the edit mode's grid.
import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Vector3, type MeshStandardMaterial, type Object3D
} from 'three';
import { HALF, TILE, dimsOf, rectOf, type Bounds } from './grid.ts';
import { freeTexUrl, glowUrl, texUrl } from './items.ts';
import { shells, toLambert } from './models.ts';
import { beams, loadTexture, matTexture, swatch } from './textures.ts';
import { quiet } from '#lib/quiet.ts';
import { WALL_H, midX, midZ, type Ctx, type Wall } from './ctx.ts';
import type { Shell } from './types.ts';

/** The walls' thickness (their cut top and the dark frame behind it). */
const T = 2;

export type Room = ReturnType<typeof createRoom>;

/** `keyOver`: the key light over a floor's rect (lighting.ts); `ghostParts`: what of the edit mode's ghost may hang on a
 *  wall (editing.ts: moved onto the new wall when the walls are rebuilt). */
export function createRoom(c: Ctx, d: { keyOver: (r: readonly [number, number, number, number]) => void; ghostParts: () => readonly Object3D[] }) {
  const { scene, sh } = c;
  /** The building's inside as loaded, this room's use of it (handed back on dispose). */
  const shellModels = shells.user();
  const floorMat = new MeshLambertMaterial({ map: swatch(0xd8c4a0) });
  const wallMat = new MeshLambertMaterial({ map: swatch(0xe8dcc6) });
  const trimMat = new MeshLambertMaterial({ color: 0x5b4330 });
  const capMat = new MeshLambertMaterial({ color: 0xf1e6cf });
  const gridMat = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
  /** A wall's face from u0 to u1 along it (its own middle at 0, `l` long) and y0 to y1 up, its UVs the wallpaper's
   *  (two tiles across from the wall's left end, the wall's height). */
  const wallFace = (l: number, u0: number, u1: number, y0: number, y1: number) => {
    const g = new PlaneGeometry(u1 - u0, y1 - y0);
    g.translate((u0 + u1) / 2, (y0 + y1) / 2, 0);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + l / 2) / (2 * TILE), p.getY(i) / WALL_H);
    return g;
  };
  const { walls } = c;
  /** A wall along u (its middle at 0: the back and front ones Lx long, the sides Lz), facing in; `door`: the front
   *  one's opening (two tiles wide, three high, in its middle: the front wall's middle is the 8 × 8's in every size). */
  function wall(n: [number, number], door = false): Wall {
    const g = new Group();
    const L = n[0] ? c.Lz : c.Lx, h = L / 2, dd = (n[0] ? c.Lx : c.Lz) / 2;
    const faces = door ? [wallFace(L, -h, -TILE, 0, WALL_H), wallFace(L, TILE, h, 0, WALL_H), wallFace(L, -TILE, TILE, 30, WALL_H)] : [wallFace(L, -h, h, 0, WALL_H)];
    const index = walls.length;
    for (const f of faces) {
      const m = new Mesh(f, wallMat);
      m.receiveShadow = true;
      m.userData.wall = index;
      g.add(m);
    }
    // its cut top and the dark frame just outside it (a hair off: their faces never fight the wallpaper's)
    const top = new Mesh(new BoxGeometry(L + T * 2, 1, T), capMat);
    top.position.set(0, WALL_H + 0.5, -T / 2 - 0.15);
    const back = new Mesh(new BoxGeometry(L + T * 2, WALL_H, T), trimMat);
    back.position.set(0, WALL_H / 2, -T / 2 - 0.15);
    g.add(top, back);
    // placed on its side of the room, turned to face in
    g.position.set(midX(c) + n[0] * dd, 0, midZ(c) + n[1] * dd);
    g.rotation.y = Math.atan2(-n[0], -n[1]);
    const w = { g, n };
    walls.push(w);
    scene.add(g);
    return w;
  }
  const floor = new Mesh(new PlaneGeometry(1, 1), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const base = new Mesh(new BoxGeometry(1, 4, 1), trimMat);
  const mat = new Mesh(new PlaneGeometry(18, 6.5), new MeshLambertMaterial({ map: matTexture(), transparent: true }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(sh ? sh.door[0] : 0, 0.06, (sh ? sh.front : HALF) - 3.6);
  mat.receiveShadow = true;
  mat.renderOrder = 1;
  scene.add(floor, base, mat);
  // the ceiling at the walls' top (facing down) and a closed door in the doorway (facing in): the first person's only
  // (unlit: the room's lights all shine down, so a lit ceiling was a muddy brown; dimmed with the room's light)
  const ceilingMat = new MeshBasicMaterial({ map: beams() });
  const ceiling = new Mesh(new PlaneGeometry(1, 1), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = c.wallH;
  const door = new Mesh(new PlaneGeometry(sh ? sh.door[1] : 2 * TILE, 30), new MeshLambertMaterial({ color: 0x7a5234 }));
  door.position.set(sh ? sh.door[0] : 0, 15, (sh ? sh.front : HALF) + 0.08);
  door.rotation.y = Math.PI;
  ceiling.visible = door.visible = false;
  scene.add(ceiling, door);
  // ---- the grid (edit mode) ----
  const gridLines = new LineSegments(new BufferGeometry(), gridMat);
  gridLines.visible = false;
  gridLines.renderOrder = 2;
  scene.add(gridLines);
  /** The room's shell for its size: the floor, its base and the ceiling sized, the walls built round it (what hangs on
   *  them moved onto the new ones), the grid over its tiles. */
  function shell(b: Bounds) {
    c.bounds = b;
    if (sh) return shellOf(sh);
    c.floorRect = rectOf(b);
    [c.Lx, c.Lz] = dimsOf(b).map((n) => n * TILE);
    const { Lx, Lz } = c;
    const [x0, x1, z0, z1] = c.floorRect;
    d.keyOver(c.floorRect);
    floor.scale.set(Lx, Lz, 1);
    floor.position.set(midX(c), 0, midZ(c));
    base.scale.set(Lx + T * 2 + 0.6, 1, Lz + T * 2 + 0.6);
    base.position.set(midX(c), -2.01, midZ(c));
    ceiling.scale.set(Lx + 0.2, Lz + 0.2, 1);
    ceiling.position.set(midX(c), WALL_H, midZ(c));
    const was = walls.splice(0), ghost = d.ghostParts();
    for (const [i, [n, dr]] of ([[[0, -1], false], [[-1, 0], false], [[1, 0], false], [[0, 1], true]] as [[number, number], boolean][]).entries()) {
      const w = wall(n, dr);
      const old = was[i];
      if (!old) continue;
      w.g.visible = old.g.visible;
      // its wall things and a ghost on it, in the new wall's frame (their u is the largest room's: placeRoot)
      for (const o of [...old.g.children]) if (o.userData.wall === undefined && !(o as Mesh).isMesh) w.g.add(o);
      for (const o of [...old.g.children]) if (ghost.includes(o)) w.g.add(o);
      old.g.removeFromParent();
      old.g.traverse((o) => (o as Mesh).geometry?.dispose());
    }
    const v: number[] = [];
    for (let i = b.x0; i <= b.x1; i++) v.push(-HALF + i * TILE, 0.4, z0, -HALF + i * TILE, 0.4, z1);
    for (let i = b.z0; i <= b.z1; i++) v.push(x0, 0.4, -HALF + i * TILE, x1, 0.4, -HALF + i * TILE);
    gridLines.geometry.dispose();
    gridLines.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(v, 3));
    tileFloor();
  }
  /** A floor is four tiles to a texture's repeat, its picture's and its glow's both, at the room's size now (a 広さ
   *  re-tiled the picture only; a load landing after one took the size it was asked at). */
  function tileFloor() {
    for (const t of [floorMat.map, floorMat.emissiveMap]) t?.repeat.set(c.Lx / (4 * TILE), c.Lz / (4 * TILE));
  }
  /**
   * A building's inside (`sh`) in the room's place, once: its model's triangles split by side into the walls' groups
   * (back, left, right: the cutaway's, as the room's own walls), the rest (the floor and what stands on it) in the
   * room; a front wall of its own with the doorway (NH's model has none: seen at the eyes, or from behind). The room's
   * own floor and walls aren't drawn. Its model is kept across visits (shellModels).
   */
  function shellOf(s: Shell) {
    if (walls.length) return;
    const [x0, x1, z0, z1] = s.rect;
    floor.visible = base.visible = false;
    for (const n of [[0, -1], [-1, 0], [1, 0], [0, 1]] as [number, number][]) {
      const g = new Group();
      walls.push({ g, n });
      scene.add(g);
    }
    // the back wall's group on its plane, facing in: what hangs on it at its spot across (placeRoot)
    walls[0].g.position.set(0, 0, z0);
    // the front wall: either side of the door and over it, facing in
    const [dx, dw] = s.door, frontMat = new MeshLambertMaterial({ color: 0xd8b07a });
    // (from world x a to b, y0 to y1: turned to face in, its own x is the world's mirrored)
    const face = (a: number, b: number, y0: number, y1: number) => {
      const m = new Mesh(new PlaneGeometry(b - a, y1 - y0).translate(-(a + b) / 2, (y0 + y1) / 2, 0), frontMat);
      m.rotation.y = Math.PI;
      m.position.z = s.front;
      m.receiveShadow = true;
      walls[3].g.add(m);
    };
    face(x0 - 3, dx - dw / 2, 0, s.h);
    face(dx + dw / 2, x1 + 3, 0, s.h);
    face(dx - dw / 2, dx + dw / 2, 30, s.h);
    c.target.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    ceiling.scale.set(x1 - x0 + 6, z1 - z0 + 6, 1);
    ceiling.position.set((x0 + x1) / 2, s.h, (z0 + z1) / 2);
    void shellModels.load(s.url).then((g) => {
      if (c.disposed || !g) return;
      g.scene.updateMatrixWorld(true);
      const parts: Mesh[] = [];
      g.scene.traverse((n) => void ((n as Mesh).isMesh && parts.push(n as Mesh)));
      const v = new Vector3(), m3 = new Vector3();
      for (const m of parts) {
        const geo = m.geometry, pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count;
        const bins: number[][] = [[], [], [], []];
        for (let t = 0; t < n; t += 3) {
          m3.set(0, 0, 0);
          for (let k = 0; k < 3; k++) m3.add(v.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k));
          m3.multiplyScalar(1 / 3).applyMatrix4(m.matrixWorld);
          const bin = bins[s.side(m3.x, m3.y, m3.z) ?? 3];
          for (let k = 0; k < 3; k++) bin.push(idx ? idx.getX(t + k) : t + k);
        }
        const mt = toLambert(m.material as MeshStandardMaterial);
        bins.forEach((list, b) => {
          if (!list.length) return;
          const part = new BufferGeometry();
          for (const [name, a] of Object.entries(geo.attributes)) part.setAttribute(name, a);
          part.setIndex(list);
          const mesh = new Mesh(part, mt);
          mesh.applyMatrix4(m.matrixWorld);
          mesh.receiveShadow = true;
          // (what stands in the room casts; the walls don't: the cutaway would change the floor's shadows)
          mesh.castShadow = b === 3;
          scene.add(mesh);
          if (b < 3) walls[b].g.attach(mesh);
        });
      }
      c.shadowsDirty = true;
      c.invalidate();
    }, () => {});
  }
  /** The walls between the camera and the room go (its side's outward normal toward the camera, the view's heading
   *  `az`); at the eyes all stand, the ceiling and the door's closed door with them (seen from above the ceiling is its
   *  back: culled, nothing drawn). */
  function cutaway(az: number) {
    const cx = Math.sin(az), cz = Math.cos(az), inside = c.fp.inside();
    let changed = false;
    for (const w of walls) {
      const on = inside || w.n[0] * cx + w.n[1] * cz < 0.25;
      if (w.g.visible !== on) (w.g.visible = on), (changed = true);
    }
    ceiling.visible = door.visible = c.fp.mix > 0;
    // (a wall's things go with it: the shadow map again, the one change of what casts a view makes)
    if (changed) c.shadowsDirty = true;
  }

  const cur = { wall: '', floor: '' };
  function surfaces(wallCode: string, fl: string) {
    const load = async (code: string, kind: 'wall' | 'floor', m: MeshLambertMaterial) => {
      // its picture, and its glow where NH's has one (lit in the dark: night, or the room's light off); a picture that
      // fails leaves the one before (or the swatch)
      const [url, glow] = await quiet(Promise.all([texUrl(kind, code), glowUrl(code)]), 'tex.tent', [null, null] as const);
      const get = (u: string | null) => (u ? loadTexture(u) : Promise.resolve(null));
      const [t, e] = await Promise.all([get(url), get(glow)]);
      freeTexUrl(url);
      freeTexUrl(glow);
      if (c.disposed || cur[kind] !== code) return void (t?.dispose(), e?.dispose());
      for (const x of [t, e]) if (x) {
        x.colorSpace = SRGBColorSpace;
        x.wrapS = x.wrapT = RepeatWrapping;
        x.anisotropy = 4;
      }
      if (t) {
        m.map?.dispose();
        m.map = t;
      }
      m.emissiveMap?.dispose();
      m.emissiveMap = e;
      m.emissive.set(e ? 0xffffff : 0x000000);
      if (kind === 'floor') tileFloor();
      m.needsUpdate = true;
      glows();
      c.invalidate();
    };
    // a wallpaper's tiling is in the walls' UVs (its repeat 1); a floor is four tiles each way (tileFloor)
    if (wallCode !== cur.wall) void load((cur.wall = wallCode), 'wall', wallMat);
    if (fl !== cur.floor) void load((cur.floor = fl), 'floor', floorMat);
  }
  /** A wallpaper's or a floor's glow: on in the dark, as NH's glowing ones (the static look of the moving ones:
   *  docs/world3d-assets.md "Wallpapers and floors"). */
  function glows() {
    const k = c.roomOn ? Math.max(0, (c.nightN - 0.3) / 0.7) : 1;
    for (const m of [wallMat, floorMat]) m.emissiveIntensity = m.emissiveMap ? 0.15 + 0.85 * k : 1;
  }
  /** The room's own surfaces to the light now (lighting.ts night): the ceiling's shade, the glows. */
  function dim() {
    ceilingMat.color.setScalar((0.86 - 0.36 * c.nightN) * (c.roomOn ? 1 : 0.45));
    glows();
  }
  function grid(on: boolean) {
    gridLines.visible = on;
    c.invalidate();
  }
  return {
    mat, door, gridLines, shell, cutaway, surfaces, dim, grid,
    /** The building's inside handed back (dispose: what this room let go of, `seen`). */
    release: (seen: Set<object>) => shellModels.release(seen)
  };
}
