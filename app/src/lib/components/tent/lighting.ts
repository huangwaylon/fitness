// The tent's light (engine.ts): the warm interior (a soft sky over a warm floor bounce, the key from the upper front
// left with the room's one shadow, an ambient, a fill from the camera's side), dimmer and warmer at night or with the
// room's light switched off, and the lamps: a lamp's glow while it's on, and in the dark a few point lights at the
// lamps that are on (lampLights.ts), each faded in and out.
import { AmbientLight, Color, DirectionalLight, HemisphereLight, PointLight, Vector3 } from 'three';
import { FULL, emitterOf, isWallItem, rectOf } from './grid.ts';
import { assign, eased, fade, spread, type Slot } from './lampLights.ts';
import { ITEMS } from './items.ts';
import { WALL_H, midX, midZ, type Ctx, type Live } from './ctx.ts';

/** How many lamps light the room in the dark (a point light each, spread over the room from its middle; lampLights.ts
 *  spread). 8, not 4:
 *  a night tent of 20 lamps in WebKit at 393×659 ×2 drew a frame (read back) in 1.05 ms, not 0.83, on an M5 Max (~+3 ms
 *  of 33 on an iPhone 15's GPU), with the same 25 programs and the same entry and longest frame. */
const LIGHTS_MAX = 8;

/** `dim`: the room's own surfaces to the light now (roomShell.ts: the ceiling's shade, the wallpaper's glow). */
export function createLighting(c: Ctx, d: { dim: () => void }) {
  const { scene, sh } = c;
  const hemi = new HemisphereLight(0xfff3dc, 0x9a7656, 1.5);
  const key = new DirectionalLight(0xfff0d6, 2.1);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  /** How far a room's floor and walls reach from its middle in the key light's view (across, up), the light over the
   *  middle, from the upper front left. */
  const reach = (r: readonly [number, number, number, number]): [number, number] => {
    const [x0, x1, z0, z1] = r, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, cam = key.shadow.camera;
    cam.position.set(mx - 34, 90, mz + 60);
    cam.lookAt(mx, 0, mz);
    cam.updateMatrixWorld();
    let rx = 0, ry = 0;
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, WALL_H]) {
      const v = new Vector3(x, y, z).applyMatrix4(cam.matrixWorldInverse);
      rx = Math.max(rx, Math.abs(v.x));
      ry = Math.max(ry, Math.abs(v.y));
    }
    return [rx, ry];
  };
  /** The key light over a room's floor's middle, its shadow's view the 8 × 8's ±60 grown by as much as this room
   *  reaches past the 8 × 8 (10 × 10 ±74 × ±71, the long room ±80 × ±88: the same 1024 texels, a little softer). */
  const reach8 = reach(rectOf(FULL));
  const keyOver = (r: readonly [number, number, number, number]) => {
    const [x0, x1, z0, z1] = r, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, [rx, ry] = reach(r), cam = key.shadow.camera;
    key.position.set(mx - 34, 90, mz + 60);
    key.target.position.set(mx, 0, mz);
    const a = 60 + Math.max(0, rx - reach8[0]), b = 60 + Math.max(0, ry - reach8[1]);
    Object.assign(cam, { left: -a, right: a, top: b, bottom: -b, near: 10, far: 260 });
    cam.updateProjectionMatrix();
    c.shadowsDirty = true;
  };
  if (sh) {
    // (a building's inside: its whole floor in the shadow's view, from over the middle)
    const r = Math.max(60, ...sh.rect.map(Math.abs)) + 8;
    key.position.set(-34, 90, 60);
    Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 10, far: 260 });
  }
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.4;
  const amb = new AmbientLight(0xffe8cc, 0.35);
  // a soft fill from the camera's side, so the back wall and the fronts of things aren't in the dark
  const fill = new DirectionalLight(0xfff4e6, 0.9);
  fill.position.set(10, 50, 140);
  scene.add(hemi, key, key.target, amb, fill);

  // ---- night: dimmer, warmer, and the lamps lit ----
  // (always all of them in the scene, dark at 0: their count never changes the programs)
  const slots = Array.from({ length: LIGHTS_MAX }, (): Slot & { p: PointLight } => {
    const p = new PointLight(0xffc27a, 0, 42, 1.6);
    scene.add(p);
    return { p, id: null, k: 0, to: 0 };
  });
  /** A light or a lamp's glow on its way (frames wanted); the first frame not yet drawn (all set at once till then). */
  let fading = false, unseen = true;
  const lampOn = (l: Live) => ((l.spot.l ?? 1) === 1 ? 1 : 0);
  /** A lamp's point light where it glows (grid.ts emitterOf: NH's light locator or its emissive part, turned with the
   *  piece; a wall thing's through its wall's frame), in the room's frame. */
  function emitterAt(l: Live): Vector3 {
    const wall = isWallItem(l.spot.item);
    const at = new Vector3(...emitterOf(l.spot.item, wall ? 0 : l.spot.f)).add(l.root.position);
    const g = l.root.parent;
    if (wall && g) {
      g.updateWorldMatrix(true, false);
      g.localToWorld(at);
    }
    return at;
  }
  function lights() {
    // a light glows while it's switched on (NH's lamps: at any hour); in the dark (night, or the room's light off) the
    // ones on light the room round them (a few point lights: the phone's budget)
    // (each faded in and out: a switch, the dusk, a lamp come or gone; a light only to a lamp once it's dark)
    const dark = c.nightN > 0.5 || !c.roomOn;
    const lamps = [...c.live.values()].filter((l) => ITEMS[l.spot.item]?.lt && l.root.visible).map((l) => {
      const on = lampOn(l);
      if (l.glow < 0 || unseen) l.glow = on;
      if (l.glow !== on) fading = true;
      return { id: l.spot.id, at: on ? emitterAt(l) : null };
    }).filter((x) => x.at);
    const want = dark ? spread(lamps, (l) => [l.at!.x, l.at!.z], [midX(c), midZ(c)], LIGHTS_MAX, (l) => l.id) : [];
    assign(slots, want.map((x) => x.id));
    for (const s of slots) {
      const x = s.to ? want.find((w) => w.id === s.id) : undefined;
      if (x) s.p.position.copy(x.at!);
      if (unseen) s.k = s.to;
      if (s.k !== s.to) fading = true;
    }
    shine();
    if (fading) c.invalidate();
  }
  /** The lights and the lamps' glow as far as their fades have them. */
  function shine() {
    for (const s of slots) s.p.intensity = 900 * eased(s.k);
    for (const l of c.live.values()) if (l.glow >= 0) for (const m of l.lit) m.emissiveIntensity = 1.4 * eased(l.glow);
  }
  /** A frame of the fades (`dt` ms): true while any is on its way. A light faded out frees it for a lamp waiting. */
  function fadeLights(dt: number): boolean {
    if (!fading) return false;
    fading = false;
    let freed = false;
    for (const s of slots) {
      const was = s.k;
      s.k = fade(s.k, s.to, dt);
      if (s.k !== s.to) fading = true;
      else if (was && !s.k) freed = true;
    }
    for (const l of c.live.values()) if (l.glow >= 0 && ITEMS[l.spot.item]?.lt) {
      l.glow = fade(l.glow, lampOn(l), dt);
      if (l.glow !== lampOn(l)) fading = true;
    }
    if (freed) lights();
    else shine();
    return fading;
  }
  /** The villagers' models' own light (villager3d lift): less at night, less with the room's light off. */
  const v3Lift = () => (0.3 - 0.18 * c.nightN) * (c.roomOn ? 1 : 0.5);
  function night(n: number) {
    c.nightN = Math.max(0, Math.min(1, n));
    const k = c.nightN, dim = c.roomOn ? 1 : 0.32;
    hemi.intensity = (1.5 - 0.75 * k) * dim;
    hemi.color.set(0xfff3dc).lerp(new Color(0xc9c4e8), k * 0.6);
    key.intensity = (2.1 - 1.3 * k) * dim;
    key.color.set(0xfff0d6).lerp(new Color(0xffd29a), k);
    amb.intensity = (0.35 - 0.1 * k) * (c.roomOn ? 1 : 0.6);
    fill.intensity = (0.9 - 0.4 * k) * dim;
    d.dim();
    for (const v of c.villagers.values()) {
      v.mat.color.set(0xffffff).lerp(new Color(0xd8cfe8), k * 0.35);
      v.v3?.lift(v3Lift());
    }
    lights();
    c.invalidate();
  }
  /** NH's room light switch: off, the room's own light goes down (the lamps that are on light it). */
  function room(on: boolean) {
    c.roomOn = on;
    night(c.nightN);
  }
  return {
    keyOver, lights, fadeLights, night, room, v3Lift,
    /** The first frame drawn: the fades from now on (till then all set at once). */
    seen: () => void (unseen = false),
    /** The test hook's: each light's fade, and how many are wanted. */
    lamps: () => slots.map((x) => x.k),
    lampsWanted: () => slots.filter((x) => x.to).length
  };
}
