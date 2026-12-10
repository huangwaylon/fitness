// The tent's edit mode drawn (engine.ts; the screen: TentEdit.svelte): what the partner holds (lifted where their
// finger has it, a soft yellow footprint, eased between updates); the ghost of what I hold (lifted, its footprint
// green or red, a handle bobbing over it, a head-shake when a tap on another piece is refused); a red footprint flashed
// where a tap can't put it; what a shrink would leave outside pulsing red.
import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  PlaneGeometry, Sprite, SpriteMaterial, Vector3, type Object3D
} from 'three';
import { cubicOut, wrapAngle } from '#lib/math.ts';
import { TILE, centreOf, isWallItem, onTop, wallMid, wallSpot, type Facing, type Spot } from './grid.ts';
import { ITEMS, footprint } from './items.ts';
import { handleTexture } from './textures.ts';
import { now, type Ctx } from './ctx.ts';
import type { Ghost } from './types.ts';

const POP_MS = 320;
const WARN_MS = 2600;

/** A footprint's outline (w × d tiles), a hair inside its tiles, just over the floor. */
const rect = (w: number, d: number) => {
  const hw = (w * TILE) / 2 - 0.4, hd = (d * TILE) / 2 - 0.4, y = 0.6;
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
    -hw, y, -hd, hw, y, -hd, hw, y, -hd, hw, y, hd, hw, y, hd, -hw, y, hd, -hw, y, hd, -hw, y, -hd
  ], 3));
};

/** `placeRoot`: a root on its spot (pieces.ts); `unload`: a model tried and let go of, handed back (models.ts). */
export function createEditing(c: Ctx, d: { placeRoot: (root: Group, s: Spot & { y?: number; at?: readonly [number, number] }, lift?: number) => void; unload: (code: string) => void }) {
  const { scene, live } = c;
  // ---- what the partner holds: lifted where their finger has it, a soft yellow footprint, eased between updates ----
  interface Held {
    item: string;
    root: Group;
    ring: LineSegments;
    to: [number, number];
    at: [number, number];
    f: Facing;
    t: number;
  }
  const heldBy = new Map<string, Held>();
  const heldMat = new LineBasicMaterial({ color: 0xffd84d, transparent: true, opacity: 0.95, depthWrite: false });
  function held(list: readonly { id: string; item: string; x: number; z: number; f: Facing }[]) {
    const ids = new Set(list.map((h) => h.id));
    for (const [id, h] of heldBy) if (!ids.has(id) || h.item !== list.find((x) => x.id === id)?.item) {
      scene.remove(h.root, h.ring);
      h.ring.geometry.dispose();
      heldBy.delete(id);
      tryOut(h.item); // (its preview's model handed back once nothing here uses it: sweep)
    }
    for (const x of list) {
      let h = heldBy.get(x.id);
      if (!h) {
        const root = new Group();
        const [w, dd] = footprint(x.item, x.f);
        const ring = new LineSegments(rect(w, dd), heldMat);
        ring.renderOrder = 4;
        // from where the piece stands (or straight where the finger is, a new one)
        const from = live.get(x.id)?.root.position;
        h = { item: x.item, root, ring, to: [x.x, x.z], at: from ? [from.x, from.z] : [x.x, x.z], f: x.f, t: now() };
        heldBy.set(x.id, h);
        scene.add(root, ring);
        const hh = h;
        void c.model(x.item).then((g) => {
          if (!g || c.disposed || heldBy.get(x.id) !== hh) return;
          root.add(g.scene.clone(true));
          c.invalidate();
        });
      }
      if (h.f !== x.f) {
        const [w, dd] = footprint(x.item, x.f);
        h.ring.geometry.dispose();
        h.ring.geometry = rect(w, dd);
      }
      h.to = [x.x, x.z];
      h.f = x.f;
    }
    c.invalidate();
  }

  // ---- the ghost: what's held, lifted, its footprint green or red ----
  const ghostRoot = new Group();
  // (over a rug: rugs sit a little over the floor, drawn nearer by their polygon offset)
  const footMat = new MeshBasicMaterial({ color: 0x78dc78, transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const foot = new Mesh(new PlaneGeometry(1, 1), footMat);
  foot.rotation.x = -Math.PI / 2;
  foot.renderOrder = 3;
  const ring = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0xffffff }));
  ring.renderOrder = 4;
  scene.add(ghostRoot, foot, ring);
  foot.visible = ring.visible = false;
  let ghostKey = '';
  let ghostBody: Object3D | null = null;
  let ghostT = 0, ghostY = 0, ghostKidsKey = '[]', wallGhost = false;
  const ghostKids = new Group();
  ghostRoot.add(ghostKids);
  let ghostTurn: { from: number; to: number; t0: number } | null = null;
  /** Previews tried and let go of (the ghost's item changed or gone): a second later, the ones nothing in the room
   *  uses (no piece, held or ghost; a preview placed is a piece by then) handed back, their GPU copies with them
   *  (もようがえ's catalogue: a texture and a geometry a rug tried, else kept till the room is left). */
  const tried = new Set<string>();
  let sweepT = 0;
  const sweep = () => {
    sweepT = 0;
    if (c.disposed) return;
    const inUse = new Set([ghostKey, ...[...live.values()].map((l) => l.spot.item), ...[...heldBy.values()].map((h) => h.item)]);
    for (const k of tried) if (!inUse.has(k)) d.unload(k);
    tried.clear();
  };
  const tryOut = (k: string) => {
    if (!k) return;
    tried.add(k);
    clearTimeout(sweepT);
    sweepT = window.setTimeout(sweep, 1000);
  };
  function ghost(g: Ghost | null) {
    foot.visible = ring.visible = ghostRoot.visible = handle.visible = !!g;
    if (!g) {
      tryOut(ghostKey);
      ghostKey = '';
      ghostKidsKey = '[]';
      ghostKids.clear();
      if (ghostBody) ghostRoot.remove(ghostBody);
      ghostBody = null;
      c.invalidate();
      return;
    }
    if (isWallItem(g.item)) {
      // on its wall: the ghost and its footprint (an outline on the wallpaper) in the wall's frame
      const wg = c.walls[g.f]?.g ?? scene, m = ITEMS[g.item], w = (m?.w ?? 1) * TILE, h = m?.h ?? 5;
      const [u, y] = wallSpot(g);
      for (const o of [ghostRoot, foot, ring]) if (o.parent !== wg) wg.add(o);
      const um = u - wallMid(g.f, c.bounds);
      ghostRoot.position.set(um, y, 0.2);
      ghostRoot.rotation.set(0, 0, 0);
      ghostY = y;
      foot.rotation.set(0, 0, 0);
      foot.scale.set(w - 0.8, h + 1, 1);
      foot.position.set(um, y, 0.25);
      footMat.color.set(g.ok ? 0x78dc78 : 0xf05a50);
      ring.geometry.dispose();
      const hw = w / 2 - 0.4, hh = (h + 1) / 2;
      ring.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-hw, -hh, 0, hw, -hh, 0, hw, -hh, 0, hw, hh, 0, hw, hh, 0, -hw, hh, 0, -hw, hh, 0, -hw, -hh, 0], 3));
      ring.position.set(um, y, 0.3);
      ring.rotation.set(0, 0, 0);
      if (ghostKey !== g.item) {
        tryOut(ghostKey);
        ghostKey = g.item;
        if (ghostBody) ghostRoot.remove(ghostBody);
        ghostBody = null;
        void c.model(g.item).then((mm) => {
          if (!mm || c.disposed || ghostKey !== g.item) return;
          ghostBody = mm.scene.clone(true);
          ghostRoot.add(ghostBody);
          ghostT = now();
          c.invalidate();
        });
      }
      wallGhost = true;
      c.invalidate();
      return;
    }
    if (wallGhost) {
      // back on the floor: the ghost and its footprint in the room again
      for (const o of [ghostRoot, foot, ring]) scene.add(o);
      foot.rotation.set(-Math.PI / 2, 0, 0);
      wallGhost = false;
    }
    const [w, dd] = footprint(g.item, g.f);
    const [cx, cz] = g.at ?? centreOf(g);
    foot.scale.set(w * TILE - 0.8, dd * TILE - 0.8, 1);
    foot.position.set(cx, (g.y ?? 0) + 0.5, cz);
    footMat.color.set(g.ok ? 0x78dc78 : 0xf05a50);
    ring.geometry.dispose();
    ring.geometry = rect(w, dd);
    ring.position.set(cx, g.y ?? 0, cz);
    const was = ghostRoot.rotation.y, same = ghostKey === g.item;
    d.placeRoot(ghostRoot, g, 3);
    ghostY = g.y ?? 0;
    // its things ride with it, each on its slot (the table's own frame: they turn with it)
    const kidsKey = JSON.stringify(g.kids ?? []);
    if (kidsKey !== ghostKidsKey) {
      ghostKidsKey = kidsKey;
      ghostKids.clear();
      for (const k of g.kids ?? []) {
        const holder = new Group();
        holder.position.set(...onTop(g.item, k));
        holder.rotation.y = (k.f * Math.PI) / 2;
        ghostKids.add(holder);
        void c.model(k.item).then((mm) => {
          if (mm && !c.disposed && ghostKids.children.includes(holder)) (holder.add(mm.scene.clone(true)), c.invalidate());
        });
      }
    }
    // a quarter turn eases round (the shortest way), the footprint already where it lands
    const to = ghostRoot.rotation.y;
    if (same && Math.abs(wrapAngle(to - was)) > 0.01) {
      ghostTurn = { from: was, to: was + wrapAngle(to - was), t0: now() };
      ghostRoot.rotation.y = was;
    }
    if (ghostKey !== g.item) {
      tryOut(ghostKey);
      ghostKey = g.item;
      if (ghostBody) ghostRoot.remove(ghostBody);
      ghostBody = null;
      ghostT = now();
      void c.model(g.item).then((m) => {
        if (!m || c.disposed || ghostKey !== g.item) return;
        ghostBody = m.scene.clone(true);
        ghostRoot.add(ghostBody);
        ghostT = now();
        c.invalidate();
      });
    }
    c.invalidate();
  }
  // ---- what I hold, made plain: a handle bobbing over it (NH's raised piece), a head-shake when a tap on another piece
  //      is refused, and a red footprint flashed where a tap can't put it ----
  const handle = new Sprite(new SpriteMaterial({ map: handleTexture(), depthTest: false, transparent: true }));
  handle.scale.set(4.2, 4.2, 1);
  handle.renderOrder = 6;
  handle.visible = false;
  scene.add(handle);
  let nudgeT = 0;
  function nudge() {
    if (!ghostRoot.visible) return;
    nudgeT = now();
    c.invalidate();
  }
  const nopeMat = new MeshBasicMaterial({ color: 0xf05a50, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const nope = new Mesh(new PlaneGeometry(1, 1), nopeMat);
  nope.rotation.x = -Math.PI / 2;
  nope.renderOrder = 3;
  nope.visible = false;
  scene.add(nope);
  let nopeT = 0;
  function flash(g: Omit<Ghost, 'ok' | 'kids'> | null) {
    if (!g || isWallItem(g.item)) return void (nope.visible = false);
    const [w, dd] = footprint(g.item, g.f), [cx, cz] = g.at ?? centreOf(g);
    nope.scale.set(w * TILE - 0.8, dd * TILE - 0.8, 1);
    nope.position.set(cx, (g.y ?? 0) + 0.55, cz);
    nope.visible = true;
    nopeT = now();
    c.invalidate();
  }
  /** What a shrink would leave outside: each one's footprint (a wall thing's outline on its wall) pulsing red a while. */
  // (drawn over the piece itself: its footprint is under it, and it's the piece that's being pointed at)
  const warnMat = nopeMat.clone();
  warnMat.depthTest = false;
  const warned: Mesh[] = [];
  let warnT = 0;
  function warn(list: readonly Spot[]) {
    for (const m of warned.splice(0)) m.removeFromParent();
    for (const s of list) {
      const m = new Mesh(nope.geometry, warnMat);
      m.renderOrder = 3;
      if (isWallItem(s.item)) {
        const it = ITEMS[s.item], [u, y] = wallSpot(s);
        m.scale.set((it?.w ?? 1) * TILE - 0.8, (it?.h ?? 5) + 1, 1);
        m.position.set(u - wallMid(s.f, c.bounds), y, 0.35);
        (c.walls[s.f]?.g ?? scene).add(m);
      } else {
        const [w, dd] = footprint(s.item, s.f), [cx, cz] = centreOf(s);
        m.rotation.x = -Math.PI / 2;
        m.scale.set(w * TILE - 0.8, dd * TILE - 0.8, 1);
        m.position.set(cx, 0.6, cz);
        m.renderOrder = 4;
        scene.add(m);
      }
      warned.push(m);
    }
    warnT = now();
    c.invalidate();
  }

  /** A frame of the edit mode's drawing (`t` now): the partner's held pieces eased, the ghost's turn, pop and
   *  head-shake, its handle, the warnings' pulse, the flash fading. True while any wants frames. */
  function step(t: number): boolean {
    let more = false;
    for (const h of heldBy.values()) {
      // eased toward the latest spot heard (updates come ~10 a second): a glide, not a jump
      const dt = Math.min(100, t - h.t);
      h.t = t;
      const k = 1 - Math.exp(-dt / 70);
      h.at = [h.at[0] + (h.to[0] - h.at[0]) * k, h.at[1] + (h.to[1] - h.at[1]) * k];
      h.root.position.set(h.at[0], 3 + Math.sin(t / 260) * 0.6, h.at[1]);
      h.root.rotation.y = (h.f * Math.PI) / 2;
      h.ring.position.set(h.to[0], 0, h.to[1]);
      more = true;
    }
    if (ghostTurn) {
      const k = Math.min(1, (t - ghostTurn.t0) / 160);
      ghostRoot.rotation.y = ghostTurn.from + (ghostTurn.to - ghostTurn.from) * cubicOut(k);
      if (k >= 1) ghostTurn = null;
      else more = true;
    }
    if (ghostBody) {
      const k = Math.min(1, (t - ghostT) / POP_MS);
      if (wallGhost) ghostRoot.position.z = 0.2 + 1.5 + Math.sin(k * Math.PI) * 1.2;
      else ghostRoot.position.y = ghostY + 3 + Math.sin(k * Math.PI) * 2.5;
      if (k < 1) more = true;
    }
    if (ghostRoot.visible) {
      // the head-shake: a few quick turns either way, dying out
      const k = nudgeT ? (t - nudgeT) / 420 : 1;
      if (k >= 1) nudgeT = 0;
      else more = true;
      ghostRoot.rotation.z = k < 1 ? Math.sin(k * Math.PI * 6) * 0.09 * (1 - k) : 0;
      // the handle over its top (on a wall: over the thing); still (frames stay on demand)
      ghostRoot.updateMatrixWorld();
      handle.position.copy(ghostRoot.localToWorld(new Vector3(0, wallGhost ? (ITEMS[ghostKey]?.h ?? 5) / 2 + 3 : (ITEMS[ghostKey]?.h ?? 8) + 3.2, wallGhost ? 1 : 0)));
      handle.visible = !!ghostBody;
    }
    if (warned.length) {
      const k = (t - warnT) / WARN_MS;
      warnMat.opacity = k < 1 ? 0.35 + 0.3 * Math.cos(k * Math.PI * 6) ** 2 : 0;
      if (k >= 1) for (const m of warned.splice(0)) m.removeFromParent();
      else more = true;
    }
    if (nope.visible) {
      const k = (t - nopeT) / 700;
      nopeMat.opacity = k < 1 ? 0.6 * (1 - k * k) : 0;
      if (k >= 1) nope.visible = false;
      else more = true;
    }
    return more;
  }
  return {
    held, ghost, nudge, flash, warn, step,
    /** What I hold (picking.ts onHeld: on it, near it), and its parts that may hang on a wall (roomShell.ts shell). */
    ghostRoot,
    parts: [foot, ring] as const,
    dispose: () => clearTimeout(sweepT)
  };
}
