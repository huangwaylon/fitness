// The villagers in the museum: NH's own 3D models (villager3d/), walking as in the rooms (rooms/roomCore.ts), or a
// villager with no model its render standing as a card, facing the camera; each its blob shadow, its seat, its hop.
// And the first person's eye: my villager's (its model's eyes), kept off the walls and what stands on the floors.
import { CircleGeometry, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, TextureLoader, type Vector3 } from 'three';
import { swallowed } from '#lib/quiet.ts';
import { turn, wrapAngle } from '#lib/math.ts';
import type { Villager3D } from '../villager3d/villager3d.ts';
import type { Anchor } from '../villager3d/seats3d.ts';
import { VILLAGER_H, along, walkOf, type Walk } from '../rooms/view.ts';
import { eyeFollow, modelHead, poseStep, stateTo, stride, type entryHold } from '../rooms/roomCore.ts';
import { softDisc } from '../world3d/cards.ts';
import { decal } from './geometry.ts';
import { ENTRANCE, OPENINGS, ROOMS, type Pt, type Rect } from './plan.ts';
import type { Ctx, Look, Who } from './types.ts';

const now = () => performance.now();
const V3_SCALE = VILLAGER_H / 80;

export interface Walker {
  look: Look;
  v3: Villager3D | null;
  /** Its render standing on the floor, facing the camera (a villager with no model), or null. */
  card: Mesh<PlaneGeometry, MeshBasicMaterial> | null;
  shadow: Mesh;
  pos: [number, number];
  was: [number, number];
  yaw: number;
  path: Walk | null;
  hop: number;
  posing: boolean;
  /** Its seat (villager3d sitAt: the model sits itself there; `pos` is its step in front), or null standing. */
  seat: Anchor | null;
}

/** Where a villager is on the floor: seated, its seat's middle (its body there), else where it stands. Pure. */
export const spotOf = (w: Pick<Walker, 'pos' | 'seat'>): [number, number] => {
  const a = w.seat;
  if (!a) return w.pos;
  const out = a.depth * 0.45;
  return [a.x + Math.sin(a.yaw) * out, a.z + Math.cos(a.yaw) * out];
};

/** The floors the eye may be over: the rooms and their doorways. */
const FLOORS: Rect[] = [
  ...ROOMS.map(({ r }) => r),
  ...OPENINGS.map((o) => (o.axis === 'x' ? { x0: o.at - 10, x1: o.at + 10, z0: o.from, z1: o.to } : { x0: o.from, x1: o.to, z0: o.at - 10, z1: o.at + 10 }))
];

/** `hold` the first frame's wait for the models, `lookCam` whether heads turn to the camera, `standing` what the eye
 *  keeps off (bakeFloors.ts). */
export function museumWalkers(c: Ctx, hold: ReturnType<typeof entryHold>, lookCam: () => boolean, standing: () => { solids: Rect[]; solidsSeated: Rect[] }) {
  const { scene, camera, fp, disposables, invalidate, alive } = c;
  const villagers = new Map<Who, Walker>();
  const disc = softDisc('40,24,14', 4, false);
  disposables.push(disc);
  const shadowGeo = new CircleGeometry(4.6, 20);
  const shadowMat = decal(new MeshBasicMaterial({ map: disc, transparent: true, depthWrite: false }), 5);
  disposables.push(shadowGeo, shadowMat);
  const cardGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0), cardTex = new TextureLoader();
  disposables.push(cardGeo);
  /** Its card (a villager with no model: its look's card, its render) put up, or the one it had taken down. A render that
   *  fails to load (`swallow:museum.card`) leaves it a shadow, as before its picture's in. */
  function card3(who: Who, w: Walker, on = true) {
    if (w.card) (scene.remove(w.card), w.card.material.map?.dispose(), w.card.material.dispose(), (w.card = null));
    const cd = w.look.card;
    if (!on || !cd || w.look.has3d) return;
    const mat = new MeshBasicMaterial({ alphaTest: 0.5, side: DoubleSide, visible: false });
    const m = new Mesh(cardGeo, mat);
    m.scale.set(VILLAGER_H * cd.aspect, VILLAGER_H, 1);
    m.userData.who = who;
    w.card = m;
    scene.add(m);
    const look = w.look;
    cardTex.loadAsync(cd.url).then((t) => {
      if (!alive() || w.card !== m || w.look !== look) return t.dispose();
      t.colorSpace = SRGBColorSpace;
      mat.map = t;
      mat.visible = true;
      mat.needsUpdate = true;
      place(w);
      invalidate();
    }, () => swallowed('museum.card'));
  }
  /** Its 3D model up (`look`), placed where the walker is, once loaded; over the one it had (another look: swapped in
   *  place, the walk and the seat going on with the new model). */
  function model3(who: Who, w: Walker, look: Look) {
    const p = look.create(who.charCodeAt(0) * 0.7);
    if (p) void hold.track(p).then((v) => {
      if (!alive() || villagers.get(who) !== w || w.look !== look) return v.dispose();
      w.v3?.dispose();
      w.v3 = v;
      v.group.scale.setScalar(V3_SCALE);
      v.lift(0.32);
      v.group.traverse((n) => (n.userData.who = who));
      // (where it stands first: one already seated sits down from its step, not from the middle of the floor)
      v.group.position.set(w.pos[0], 0, w.pos[1]);
      v.group.rotation.set(0, w.yaw, 0);
      scene.add(v.group);
      w.posing = true;
      place(w);
      invalidate();
    }, () => {});
  }
  function villager(who: Who, look: Look | null) {
    const was = villagers.get(who);
    if (was && look && was.look.key !== look.key) {
      // another look (theirs or mine changed): the model swapped where it is
      was.look = look;
      // (to a villager with no model: its card in the model's place)
      if (!look.has3d && was.v3) (scene.remove(was.v3.group), was.v3.dispose(), (was.v3 = null));
      card3(who, was);
      return model3(who, was, look);
    }
    if (was && !look) {
      scene.remove(was.shadow);
      if (was.v3) (scene.remove(was.v3.group), was.v3.dispose());
      card3(who, was, false);
      villagers.delete(who);
      invalidate();
    }
    if (!look || villagers.has(who)) return;
    const shadow = new Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 2;
    const w: Walker = { look, v3: null, card: null, shadow, pos: [...ENTRANCE], was: [...ENTRANCE], yaw: Math.PI, path: null, hop: 0, posing: true, seat: null };
    villagers.set(who, w);
    scene.add(shadow);
    card3(who, w);
    model3(who, w, look);
    place(w);
    invalidate();
  }
  function place(w: Walker) {
    const [sx, sz] = spotOf(w);
    w.shadow.position.set(sx, 0.15, sz);
    if (w.card) {
      // standing where it is (seated: on its seat's middle, a little sunk), turned to the camera about its upright
      const lift = w.hop ? Math.max(0, Math.sin(Math.min(1, (now() - w.hop) / 420) * Math.PI)) * 4 : 0;
      w.card.position.set(sx, w.seat ? Math.max(0, w.seat.y - VILLAGER_H * 0.3) : lift, sz);
      w.card.rotation.set(0, Math.atan2(camera.position.x - sx, camera.position.z - sz), 0);
    }
    if (!w.v3) return;
    // on its seat: the model sits down there itself (the group is its own till it gets up)
    if (w.seat) return w.v3.sitAt(w.seat);
    if (w.v3.seat()) w.v3.sitAt(null);
    const lift = w.hop ? Math.max(0, Math.sin(Math.min(1, (now() - w.hop) / 420) * Math.PI)) * 4 : 0;
    w.v3.group.position.set(w.pos[0], lift, w.pos[1]);
    w.v3.group.rotation.set(0, w.yaw, 0);
  }
  /** A villager drawn or not (another's, in another room). */
  function shownIn(w: Walker, on: boolean) {
    w.shadow.visible = on;
    if (w.v3) w.v3.group.visible = on;
    if (w.card) w.card.visible = on;
  }
  function walk(who: Who, pts: readonly Pt[], p: { from?: Pt; ago?: number; ms?: number } = {}): number {
    const w = villagers.get(who);
    if (!w || !pts.length) return 0;
    const { path, ms } = walkOf(p.from ?? [w.pos[0], w.pos[1]], pts, p);
    w.seat = null;
    w.path = path;
    invalidate();
    return ms;
  }
  function headPoint(who: Who): [number, number, number] | null {
    const w = villagers.get(who);
    if (!w) return null;
    return modelHead(w.v3, VILLAGER_H * 0.5) ?? [w.pos[0], VILLAGER_H, w.pos[1]];
  }
  let lastV = 0;
  /** One villager's frame at t (its walk, its turn, its pose): whether it's still moving. */
  function step(w: Walker, t: number, camMoved: boolean): boolean {
    const dt = lastV ? Math.min(100, t - lastV) : 16;
    let busy = false;
    if (w.path) {
      const a = along(w.path!, t);
      w.pos = a.p;
      if (Math.hypot(a.d[0], a.d[1]) > 0.01) w.yaw = turn(w.yaw, Math.atan2(a.d[0], a.d[1]), dt, 14);
      if (a.done) w.path = null;
      busy = true;
    } else if (!w.seat && fp.on && w === villagers.get(c.followed()) && Math.abs(wrapAngle(fp.yaw - w.yaw)) > 0.01) {
      // at its eyes, standing: its (hidden) body turns to where it looks (seated, only its head: the seat holds the body);
      // never the other way round (the head is the finger's alone: rooms/firstPerson.ts)
      w.yaw = turn(w.yaw, fp.yaw, dt, 6);
      busy = true;
    }
    const moved = stride(w);
    if (w.hop && t - w.hop < 1400) busy = true;
    else w.hop = 0;
    place(w);
    const v = w.v3;
    if (!v) return busy;
    stateTo(v, w, w.seat ? (w.seat.lie ? 'lie' : 'sit') : w.path ? 'walk' : 'idle');
    return poseStep(v, w, t, dt, moved, V3_SCALE, busy, camMoved, lookCam() && !fp.on && !fp.mix ? camera.position : null);
  }
  const eyeAt = eyeFollow();
  /** My villager's eyes at t (the first person's camera), kept off the walls and what stands. */
  function eyeOf(w: Walker, t: number): Vector3 {
    const S = w.seat, st = standing();
    return eyeAt(t, w.path ? null : [w.pos[0], w.pos[1], w.yaw, w.posing ? 1 : 0, S ? S.yaw : -1e9], w.v3, (e) => e.set(w.pos[0], VILLAGER_H * 0.7, w.pos[1]), FLOORS, S ? st.solidsSeated : st.solids);
  }
  return {
    villagers, villager, place, shownIn, walk, headPoint, step, eyeOf,
    /** The frame's villagers all stepped (their next dt from t). */
    stepped: (t: number) => void (lastV = t),
    dispose: () => {
      for (const w of villagers.values()) w.v3?.dispose();
    }
  };
}
