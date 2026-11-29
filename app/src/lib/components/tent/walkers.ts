// The tent's villagers (engine.ts): NH's own 3D models where they have one (villager3d/: walking, sitting, lying, a hop,
// their blinks; a play's or a one-off's pose held), else billboards of their official renders standing at their feet,
// turned to the camera about the up axis only (and leaning back a little toward it, so a steep view doesn't squash
// them), cut out by alpha (depth sorted with the furniture: behind a table it hides them, in front of it they cover
// it), a soft round shadow. The card stays as a 3D villager's tap area, undrawn.
import { CircleGeometry, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, SRGBColorSpace } from 'three';
import { turn, wrapAngle } from '#lib/math.ts';
import type { Pt } from './grid.ts';
import { VILLAGER_S, createVillager } from '../villager3d/villager3d.ts';
import { seatOf, poseBuf, idle as idlePose } from '../villager3d/poses.ts';
import { lidOpenIn, lidWant } from './lid.ts';
import { playPose, playSpin } from './playPose.ts';
import { HELD_PLAY } from './heldPlay.ts';
import { actPose, onceMs } from '../villager3d/poses-stand.ts';
import { softDisc } from '../world3d/cards.ts';
import { VILLAGER_H, along, walkOf } from '../rooms/view.ts';
import { modelHead, poseStep, stateTo, stride, type entryHold } from '../rooms/roomCore.ts';
import { BLANK_PX, loadTexture } from './textures.ts';
import { now, type Ctx, type Walker } from './ctx.ts';
import type { Actor, Look, Pose, Who } from './types.ts';

const HOP_MS = 420;
/** The villagers' models are in the island's units (80 u tall): the room's are VILLAGER_H. */
const V3_SCALE = VILLAGER_H / 80;
/** Its 3D model's seed (poses.ts: its loops' phase; standFx.ts times a use's fx off it): staggered, a person's by
 *  their letter, the place's own characters each by their name. */
export const seedOf = (who: Actor) => (who.length > 1 ? [...who].reduce((a, c) => a + c.charCodeAt(0), 0) * 0.37 : who.charCodeAt(0) * 0.7);
/** Left (-1) or right (1) on screen for a heading (x, z) in the room, as the camera looks from heading `az` (0: neither,
 *  near enough straight toward or away). */
export const screenSide = (az: number, dx: number, dz: number) => {
  const s = dx * Math.cos(az) - dz * Math.sin(az);
  return Math.abs(s) < 0.3 ? 0 : s > 0 ? 1 : -1;
};

export type Walkers = ReturnType<typeof createWalkers>;

/** `hold`: the first frame's wait for the models (loop.ts); `v3Lift`, `night`: the light now (lighting.ts); `eyes`: the
 *  villager whose eyes the camera is at (camera.ts). */
export function createWalkers(c: Ctx, d: { hold: ReturnType<typeof entryHold>; v3Lift: () => number; night: () => void; eyes: () => Walker | undefined }) {
  const { scene, villagers } = c;
  const disc = softDisc('40,25,10');
  const cardGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const shadowGeo = new CircleGeometry(4.2, 24);
  const shadowMat = new MeshBasicMaterial({ map: disc, transparent: true, depthWrite: false });
  const side = (dx: number, dz: number) => screenSide(c.az, dx, dz);
  /** Its 3D model up (`look`'s person), placed where the walker is, once loaded; over the one it had (another look:
   *  swapped in place, the walk, the seat and the first person going on with the new model). */
  function model3(who: Actor, w: Walker, look: Look) {
    const p = look.person?.create(seedOf(who));
    if (p) void d.hold.track(p).then((v) => {
      if (c.disposed || villagers.get(who) !== w || w.look !== look) return v.dispose();
      if (w.v3) w.v3.dispose();
      // (seated already, posed before its model came: the seat's way, as pose() set it)
      else w.yaw = w.pose ? w.heading : c.az + w.face * 0.5;
      w.v3 = v;
      v.group.scale.setScalar(V3_SCALE);
      v.lift(d.v3Lift());
      scene.add(v.group);
      // the card stays as its tap area, undrawn; the model has its own shadow
      w.mat.visible = false;
      w.shadow.visible = false;
      w.posing = true;
      place(w);
      c.invalidate();
    }, () => {});
  }
  function villager(who: Actor, look: Look | null) {
    const was = villagers.get(who);
    // the same render, another model (a look changed: theirs or mine): swapped in place
    if (was && look && was.look.url === look.url && (was.look.person?.key ?? null) !== (look.person?.key ?? null)) {
      was.look = look;
      return model3(who, was, look);
    }
    if (was && (!look || was.look.url !== look.url)) {
      scene.remove(was.card, was.shadow);
      was.v3?.dispose();
      was.mat.map?.dispose();
      was.mat.dispose();
      villagers.delete(who);
      c.invalidate();
    }
    // (the same look again, or none again: nothing to draw; the frames stay on demand)
    if (!look || villagers.has(who)) return;
    const mat = new MeshBasicMaterial({ alphaTest: 0.5, side: DoubleSide });
    mat.visible = false;
    const card = new Mesh(cardGeo, mat);
    card.rotation.order = 'YXZ';
    card.userData.who = who;
    const shadow = new Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 2;
    const w: Walker = { look, card, mat, shadow, pos: [who === 'A' ? -6 : who === 'B' ? 6 : 0, 20], face: who === 'A' ? 1 : -1, path: null, hop: 0, alpha: null, pose: null, v3: null, was: [0, 0], yaw: 0, posing: true, heading: Math.PI, upAt: 0 };
    w.was = [...w.pos];
    villagers.set(who, w);
    scene.add(card, shadow);
    model3(who, w, look);
    // (a render that fails to load: the card stays undrawn, its box the tap area; counted: textures.ts)
    void loadTexture(look.url).then((t) => {
      if (!t) return;
      if (c.disposed || villagers.get(who) !== w) return t.dispose();
      t.colorSpace = SRGBColorSpace;
      mat.map = t;
      mat.visible = !w.v3 && !w.look.cardless;
      mat.needsUpdate = true;
      const img = t.image as CanvasImageSource & { width: number; height: number };
      const ah = 48, aw = Math.max(1, Math.round((ah * img.width) / img.height));
      const cv = document.createElement('canvas');
      cv.width = aw;
      cv.height = ah;
      const g = cv.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(img, 0, 0, aw, ah);
        const px = g.getImageData(0, 0, aw, ah).data, a = new Uint8ClampedArray(aw * ah);
        for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
        w.alpha = { w: aw, h: ah, a };
      }
      d.night();
      place(w);
      c.invalidate();
    });
    place(w);
  }
  /** One of the place's own characters (the shop's twins): its model only (no render: till it's in, its card's box is
   *  its tap area), standing at `at`. */
  function npc(id: string, m: { id: string; url: string } | null, at?: Pt) {
    const key = `n:${id}` as const;
    if (!m) return villager(key, null);
    const person = { key, kind: 'villager' as const, villager: m.id, has3d: true, create: (seed: number) => createVillager(m.id, m.url, seed) };
    villager(key, { url: BLANK_PX, aspect: 0.62, looksRight: false, noMirror: true, person, cardless: true });
    const w = villagers.get(key);
    if (w && at) {
      w.pos = [at[0], at[1]];
      w.was = [at[0], at[1]];
      place(w);
      c.invalidate();
    }
  }
  /** As drawn the render looks left (most) or right; mirrored to face the other way (never a no-mirror one). The
   *  facing is on screen: left and right as the camera sees them. */
  function place(w: Walker, bob = 0, squash = 0) {
    const P = w.pose;
    // seated, it faces the piece's front as the camera sees it
    if (P) w.face = side(P.front[0], P.front[1]) || w.face;
    const flip = !w.look.noMirror && (w.face > 0) !== w.look.looksRight;
    if (w.v3) {
      placeCard(w, P, flip, bob, squash);
      const g = w.v3.group;
      // on its model's own seat: the villager sits down there itself (and the group is its own till it gets up)
      if (P?.a) return w.v3.sitAt(P.a);
      if (w.v3.seat()) w.v3.sitAt(null);
      if (P) {
        // its hips on the seat's top (lying: its middle on the bed), facing the piece's front
        g.position.set(P.at[0], P.lie ? P.y : P.y - seatOf(w.v3.rig.body) * VILLAGER_S * V3_SCALE, P.at[1]);
        g.rotation.set(0, Math.atan2(P.front[0], P.front[1]), 0);
      } else {
        g.position.set(w.pos[0], 0, w.pos[1]);
        g.rotation.set(0, w.yaw, 0);
      }
      return;
    }
    if (P) {
      // the renders have no sitting or lying art: sitting, the billboard sinks into the seat to the hips, a little
      // shorter; lying, it lies back along the bed, its head toward the bed's back, facing up at the camera
      w.card.position.set(P.at[0], P.lie ? P.y + 0.3 : P.y - VILLAGER_H * 0.22, P.at[1]);
      w.card.rotation.set(P.lie ? -Math.PI / 2 + 0.35 : c.lean, c.az, 0);
      w.card.scale.set(VILLAGER_H * w.look.aspect * (flip ? -1 : 1), VILLAGER_H * (P.lie ? 0.95 : 0.92), 1);
      w.shadow.visible = false;
      return;
    }
    w.shadow.visible = true;
    w.card.position.set(w.pos[0], bob, w.pos[1]);
    w.card.rotation.set(c.lean, c.az, 0);
    w.card.scale.set(VILLAGER_H * w.look.aspect * (flip ? -1 : 1) * (1 + squash), VILLAGER_H * (1 - squash), 1);
    w.shadow.position.set(w.pos[0], 0.1, w.pos[1]);
    const s = 1 - Math.min(0.3, bob / 8);
    w.shadow.scale.set(s, s, s);
  }
  /** The card as the 3D villager's tap area: where its render would be (undrawn). */
  function placeCard(w: Walker, P: Pose | null, flip: boolean, bob: number, squash: number) {
    w.card.position.set(P ? P.at[0] : w.pos[0], P ? P.y - VILLAGER_H * 0.22 : bob, P ? P.at[1] : w.pos[1]);
    w.card.rotation.set(c.lean, c.az, 0);
    w.card.scale.set(VILLAGER_H * w.look.aspect * (flip ? -1 : 1) * (1 + squash), VILLAGER_H * (1 - squash), 1);
  }
  function pose(who: Who, p: Pose | null) {
    const w = villagers.get(who);
    if (!w) return;
    w.pose = p;
    w.upAt = 0;
    if (p) {
      w.path = null;
      // facing the seat's own way (its model's seat's, else the piece's front), whatever it faced before: the same on
      // every phone, and where it turns from as it gets up
      w.heading = w.yaw = p.a ? p.a.yaw : Math.atan2(p.front[0], p.front[1]);
      // (sat on its model's seat: it gets up a step in front, where it walks off from)
      w.pos = p.a ? [p.a.from[0], p.a.from[1]] : [p.at[0], p.at[1]];
    }
    place(w);
    c.invalidate();
  }
  /** Lying under a lid that's shut (or shutting): it opens, and `w` stays lying till it has (upAt). The ms that takes. */
  function rise(w: Walker): number {
    const l = w.pose?.lie && w.pose.id ? c.live.get(w.pose.id)?.lid : null;
    if (!l) return 0;
    const t = now();
    if (w.upAt) return Math.max(0, w.upAt - t);
    l.run = lidWant(l.run, false, t);
    const wait = lidOpenIn(l.run, t);
    if (wait > 0) w.upAt = t + wait;
    c.invalidate();
    return wait;
  }
  function walk(who: Who, pts: readonly Pt[], o: { from?: Pt; ago?: number; ms?: number } = {}): number {
    const w = villagers.get(who);
    if (!w || !pts.length) return 0;
    const from: [number, number] = o.from ? [o.from[0], o.from[1]] : [...w.pos];
    // (a lid over it opens first: the walk starts once it has)
    const wait = rise(w);
    if (!wait) w.pose = null;
    endPlay(w);
    endAct(w);
    const { path, ms } = walkOf(from, pts, o, wait);
    w.path = path;
    c.invalidate();
    return ms;
  }
  function put(who: Who, p: Pt, f?: number) {
    const w = villagers.get(who);
    if (!w) return;
    w.path = null;
    if (!rise(w)) w.pose = null;
    w.pos = [p[0], p[1]];
    if (f) w.face = f;
    place(w);
    c.invalidate();
  }
  function face(who: Actor, toward: Pt, holdMs = 0) {
    const w = villagers.get(who);
    if (!w) return;
    w.heading = Math.atan2(toward[0] - w.pos[0], toward[1] - w.pos[1]);
    w.lookTill = holdMs ? now() + holdMs : 0;
    const s = side(toward[0] - w.pos[0], toward[1] - w.pos[1]);
    if (!s) return;
    w.face = s;
    place(w);
    c.invalidate();
  }
  /** A play put down (a walk, its end): the model's own states again. */
  function endPlay(w: Walker) {
    if (!w.play) return;
    w.play = null;
    w.v3?.hold(null);
    w.posing = true;
    c.invalidate();
  }
  const playBuf = poseBuf();
  /** A one-off put down (a walk, its end). */
  function endAct(w: Walker) {
    if (!w.act) return;
    w.act = null;
    w.v3?.hold(null);
    w.posing = true;
    c.invalidate();
  }
  const actBuf = poseBuf();
  function hop(who: Actor) {
    const w = villagers.get(who);
    if (!w) return;
    w.hop = now();
    w.v3?.act('hop');
    c.invalidate();
  }
  const headV = new Vector3();
  function headPoint(who: Actor): [number, number, number] | null {
    const w = villagers.get(who);
    if (!w) return null;
    // a 3D villager: over its head bone (its top about half the villager's height above), upright whatever its pose
    const top = modelHead(w.v3, w.pose?.lie ? VILLAGER_H * 0.2 : VILLAGER_H * 0.5);
    if (top) return top;
    // the card's top middle as it stands now (a hop, a seat, the camera's turn): its geometry is 0…1 up
    w.card.updateMatrixWorld();
    const p = w.card.localToWorld(headV.set(0, 1, 0));
    return [p.x, p.y, p.z];
  }

  /** A 3D villager's frame: its walk (its heading turned to, the stride by the distance), its seat, its hop; posed
   *  only while it moves (or the camera does), else only its face (a blink). True while it wants frames, 'ambient' while
   *  only a use's loop does (the idle rate). */
  function stepV3(w: Walker, t: number, dt: number): boolean | 'ambient' {
    const v = w.v3!;
    let busy = false;
    if (w.path) {
      const a = along(w.path, t);
      w.pos = a.p;
      if (Math.hypot(a.d[0], a.d[1]) > 0.01) {
        w.heading = Math.atan2(a.d[0], a.d[1]);
        w.yaw = turn(w.yaw, w.heading, dt, 14);
      }
      const s = side(a.d[0], a.d[1]);
      if (s) w.face = s;
      if (a.done) w.path = null;
      busy = true;
    }
    else if (w.play) {
      // playing: turned to the instrument, its play's pose held (playPose.ts), then its own states again
      const u = t - w.play.t0;
      if (u >= w.play.ms) endPlay(w);
      else {
        // (a mirror's twirl: a whole turn on top of the facing)
        const spin = playSpin(w.play.fam, u, w.play.ms);
        w.yaw = spin ? w.heading + spin : turn(w.yaw, w.heading, dt, 10);
        v.hold(playPose(w.play.fam, u, w.play.ms, 0, playBuf, HELD_PLAY[c.live.get(w.play.id)?.spot.item ?? '']?.how));
      }
      busy = true;
    }
    else if (w.act) {
      // a one-off at a piece stood at: turned to it, its pose held (poses-stand.ts), then its own states again
      const u = t - w.act.t0;
      if (u >= onceMs(w.act.a)) endAct(w);
      else {
        w.yaw = turn(w.yaw, w.heading, dt, 10);
        v.hold(actPose(w.act.a, u, v.rig.body, idlePose(u), actBuf));
      }
      busy = true;
    }
    else if (!w.pose) {
      // standing: it turns to the camera, a little to the side it last faced (NH's); at its own eyes, to where it looks
      // (a look held at a piece: its heading till then)
      const to = w === d.eyes() ? c.fp.yaw : (w.lookTill ?? 0) > t ? w.heading : c.az + w.face * 0.45;
      if (Math.abs(wrapAngle(to - w.yaw)) > 0.01) {
        w.yaw = turn(w.yaw, to, dt, 6);
        busy = true;
      }
    }
    const moved = stride(w);
    // (on a piece used, its use: the treadmill's run, the bench's press, a bath's soak)
    stateTo(v, w, w.pose ? (w.pose.a?.use ?? (w.pose.lie ? 'lie' : 'sit')) : w.path ? 'walk' : 'idle');
    if (w.hop && t - w.hop < 1400) busy = true;
    else w.hop = 0;
    place(w);
    const going = poseStep(v, w, t, dt, moved, V3_SCALE, busy, c.cameraMoving, c.lookCam && !c.fp.on && !c.fp.mix ? c.camera.position : null);
    // (a use's loop alone, nothing else of it moving: the idle rate's frames, not the full one)
    return going && v.looping() && !busy && !c.cameraMoving ? 'ambient' : going;
  }
  /** A card's frame (no model): NH's trot on a walk, a hop, a bob to a play's beat or through a one-off. */
  function stepCard(w: Walker, t: number): boolean {
    let bob = 0, squash = 0, more = false;
    if (w.path) {
      const a = along(w.path, t);
      w.pos = a.p;
      if (Math.hypot(a.d[0], a.d[1]) > 0.01) w.heading = Math.atan2(a.d[0], a.d[1]);
      const s = side(a.d[0], a.d[1]);
      if (s) w.face = s;
      if (a.done) w.path = null;
      else {
        // NH's trot: a bob a step and a little squash as each foot lands (the renders have no walk frames)
        const ph = ((t - w.path.t0) / 1000) * Math.PI * 4.2;
        bob = Math.abs(Math.sin(ph)) * 0.9;
        squash = Math.max(0, Math.cos(ph * 2)) * 0.04;
        more = true;
      }
    }
    if (w.hop) {
      const k = (t - w.hop) / HOP_MS;
      if (k >= 1) w.hop = 0;
      else {
        bob += Math.sin(k * Math.PI) * 3.2;
        more = true;
      }
    }
    if (w.play) {
      // a card plays: a bob to the beat
      if (t - w.play.t0 >= w.play.ms) w.play = null;
      else {
        bob += Math.abs(Math.sin((t - w.play.t0) / 150)) * 0.8;
        more = true;
      }
    }
    if (w.act) {
      // (a card's one-off: a bob till its end)
      if (t - w.act.t0 >= onceMs(w.act.a)) w.act = null;
      else {
        bob += Math.abs(Math.sin((t - w.act.t0) / 300)) * 0.6;
        more = true;
      }
    }
    place(w, bob, squash);
    return more;
  }
  /** A frame of every villager (`t` now, `dt` since the last): what wants frames, and whether only a use's loop does
   *  (the idle rate). */
  function step(t: number, dt: number): { more: boolean; ambient: boolean } {
    let more = false, ambient = false;
    for (const w of villagers.values()) {
      if (w.v3) {
        const r = stepV3(w, t, dt);
        if (r === 'ambient') ambient = true;
        else if (r) more = true;
        continue;
      }
      if (stepCard(w, t)) more = true;
    }
    return { more, ambient };
  }
  return {
    villager, npc, place, pose, walk, put, face, hop, headPoint, step,
    dispose: () => disc.dispose()
  };
}
