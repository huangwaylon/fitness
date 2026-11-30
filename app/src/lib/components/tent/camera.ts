// The tent's camera (engine.ts): NH's room camera to start with (the whole room in view, its floor's middle at the
// middle of what the controls leave of the screen), then the player's to turn round that middle, tilt and zoom,
// within limits (the walls never clip: the near ones cut away); the limits are soft under a pinch and eased back to.
// A building's camera follows a villager (Shell `follow`). The first person's eye: my villager's (its model's eyes,
// else its card's), kept off the walls and the tall pieces (rooms/firstPerson.ts: tap = move or act, drag = camera).
import { Vector3 } from 'three';
import { cubicOut, wrapAngle } from '#lib/math.ts';
import { DPR_MOVING } from '../world3d/stage.ts';
import { HOME_MS, PITCH_MAX, PITCH_MIN, VILLAGER_H, atAim, orbitAt, roomView } from '../rooms/view.ts';
import { eyeFollow } from '../rooms/roomCore.ts';
import { camAz, type Rect } from '../rooms/firstPerson.ts';
import { EYE_H, midX, midZ, now, type Ctx, type Walker } from './ctx.ts';
import type { Room } from './roomShell.ts';
import type { Walkers } from './walkers.ts';
import type { Loop } from './loop.ts';
import type { Actor, Who } from './types.ts';
import type { Insets } from '../rooms/view.ts';

/** Camera: degrees down from the horizontal and the lens (NH's room camera: steep, a long lens). */
const PITCH = 47;
export const FOV = 32;
/** Zoom (× the fitted distance): in to about two and a half tiles across, out to a little past the whole room. */
const K_MIN = 0.3, K_MAX = 1.6;
/** Inside the limits, or a little past them under a finger (a soft give, eased back when it lets go). */
export const soft = (v: number, lo: number, hi: number, give: number) =>
  v < lo ? lo - give * (1 - Math.exp(-(lo - v) / give)) : v > hi ? hi + give * (1 - Math.exp(-(v - hi) / give)) : v;

/** `tall`: the pieces taller than the eye (pieces.ts). */
export function createCamera(c: Ctx, d: { room: Room; walkers: Walkers; loop: Loop; tall: () => readonly Rect[] }) {
  const { camera, canvas, renderer, fp, target, villagers, sh } = c;
  const DEF = { az: 0, pitch: (PITCH * Math.PI) / 180, k: sh?.follow?.k ?? 1 };
  const view = { ...DEF };
  c.az = DEF.az;
  c.lean = DEF.pitch * 0.45;
  let orbitNear = 10;
  const azV = new Vector3();
  /** The default view's distance (fitted to the screen) and the vertical offset (px) that puts the target at the
   *  middle of the usable band; eased to when the band changes (the edit tray opening). */
  let baseD = 300, shiftY = 0;
  let framing: { from: [number, number]; to: [number, number]; t0: number } | null = null;
  let easing: { from: typeof DEF; t0: number; to?: typeof DEF } | null = null;
  /** The room's camera where the view has it (the first person's glide starts from it). */
  function aimOrbit() {
    // a corner-on view of the square room is wider than a side-on one: the camera steps back to keep it in
    const corner = Math.abs(Math.cos(view.az)) + Math.abs(Math.sin(view.az));
    const dd = baseD * view.k * (1 + (corner - 1) * 0.85);
    orbitAt(camera, target, view.az, view.pitch, dd);
    camera.fov = FOV;
    // near enough to see one piece well: the near plane comes in with it
    camera.near = orbitNear = Math.max(1, dd * 0.05);
  }
  function aim() {
    aimOrbit();
    // (then toward the eyes, as far as the first person's glide has it)
    fp.apply(camera, FOV, orbitNear, target);
    c.az = fp.mix > 0 ? camAz(camera, azV) : view.az;
    c.lean = view.pitch * 0.45 * (1 - fp.mix);
    d.room.cutaway(view.az);
    for (const w of villagers.values()) d.walkers.place(w);
  }
  /** The two-finger pan (rooms/view.ts roomView), its range the room's floor and its walls' tops. */
  const rview = roomView(camera, canvas, {
    mix: () => fp.mix, shiftY: () => shiftY, insets: () => c.insets, dprMoving: DPR_MOVING, wake: () => c.invalidate(),
    corners: () => {
      const [x0, x1, z0, z1] = c.floorRect, h = c.wallH;
      return [[x0, 0, z0], [x1, 0, z0], [x0, 0, z1], [x1, 0, z1], [x0, h, z0], [x1, h, z0], [x0, h, z1], [x1, h, z1]];
    }
  });
  const { pan, offset } = rview;
  /** The distance and offset for this screen and these insets (the default view), without moving the camera. */
  function framingFor(): [number, number] {
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    camera.aspect = W / H;
    const [x0, x1, z0, z1] = c.floorRect, wallH = c.wallH;
    const corners = [
      [x0 - 2, 0, z1 + 2], [x1 + 2, 0, z1 + 2], [x0 - 2, wallH + 1, z0 - 2], [x1 + 2, wallH + 1, z0 - 2],
      [x0 - 2, wallH + 1, z1], [x1 + 2, wallH + 1, z1], [midX(c), -4, z1 + 2]
    ].map(([x, y, z]) => new Vector3(x, y, z));
    const bandH = Math.max(0.3 * H, H - c.insets.top - c.insets.bottom);
    const was = { ...view, baseD, shiftY }, aimed = target.clone();
    camera.clearViewOffset();
    // (the whole room at the default's turn and tilt, from its middle: a building's nearer default is a share of it)
    Object.assign(view, DEF, { k: 1 });
    target.set(midX(c), 0, midZ(c));
    // the target projects to the canvas's middle (no offset); the room must fit within half the band either side of it
    const fits = (D: number) => {
      baseD = D;
      aimOrbit();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      let x = 0, y = 0;
      for (const p0 of corners) {
        const p = p0.clone().project(camera);
        x = Math.max(x, Math.abs(p.x));
        y = Math.max(y, Math.abs(p.y));
      }
      return x <= 0.95 && y <= (bandH / H) * 0.96;
    };
    let lo = 40, hi = 2000;
    for (let i = 0; i < 32; i++) {
      const D = (lo + hi) / 2;
      if (fits(D)) hi = D;
      else lo = D;
    }
    // the band's middle (px from the top) is where the target goes: the view moves by the difference from the canvas's
    const mid = c.insets.top + bandH / 2;
    const out: [number, number] = [hi, H / 2 - mid];
    Object.assign(view, { az: was.az, pitch: was.pitch, k: was.k });
    target.copy(aimed);
    baseD = was.baseD;
    shiftY = was.shiftY;
    return out;
  }
  let fitted = false;
  /** Refit (`ease`: to the new framing over a moment, as when the edit tray opens). */
  function fit(ease = false) {
    if (c.disposed) return;
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    renderer.setSize(W, H, false);
    const to = framingFor();
    if (ease && fitted) framing = { from: [baseD, shiftY], to, t0: now() };
    // (at once: an ease under way ends here, else it would land on the framing it was going to: the room's size
    // changed as the edit tray opened, the old size's)
    else (framing = null), ([baseD, shiftY] = to);
    fitted = true;
    offset();
    aim();
    // (the shadow map stays: the key light and its camera are fixed, only the furniture casts; setSize cleared the
    // canvas: drawn again now, not at the next due frame)
    if (d.loop.frames()) d.loop.redraw();
    c.invalidate();
  }
  const still = () => !framing && !easing && !fp.busy() && !followBusy() && !pan.busy();
  function resize(i?: Insets) {
    const changed = !!i && (i.top !== c.insets.top || i.bottom !== c.insets.bottom);
    if (i) c.insets = i;
    fit(changed);
  }
  const clampView = (hard = false) => {
    view.pitch = hard ? Math.min(PITCH_MAX, Math.max(PITCH_MIN, view.pitch)) : soft(view.pitch, PITCH_MIN, PITCH_MAX, 0.06);
    view.k = hard ? Math.min(K_MAX, Math.max(K_MIN, view.k)) : soft(view.k, K_MIN, K_MAX, 0.06);
    view.az = wrapAngle(view.az);
  };
  function orbit(dAz: number, dPitch: number) {
    easing = null;
    view.az += dAz;
    view.pitch += dPitch;
    clampView();
    aim();
    c.invalidate();
  }
  function zoom(f: number) {
    easing = null;
    view.k /= f;
    clampView();
    aim();
    c.invalidate();
  }
  function pinch(scale: number, dx: number, dy: number, mx: number, my: number) {
    easing = null;
    const k0 = view.k;
    view.k /= scale;
    clampView();
    aim();
    rview.pinch(dx, dy, k0 / view.k, mx, my);
    c.invalidate();
  }
  function fling(vx: number, vy: number) {
    pan.fling(vx, vy);
    c.invalidate();
  }
  /** Back inside the limits, eased (a pinch let go past one). */
  function settle() {
    const want = { ...view };
    const k0 = view.k, p0 = view.pitch;
    Object.assign(want, { k: Math.min(K_MAX, Math.max(K_MIN, k0)), pitch: Math.min(PITCH_MAX, Math.max(PITCH_MIN, p0)) });
    if (want.k === k0 && want.pitch === p0) return;
    easing = { from: { ...view }, t0: now(), to: want };
    c.invalidate();
  }
  /** Back to NH's view, eased (the shortest way round). */
  function resetView() {
    easing = { from: { ...view }, t0: now() };
    pan.home(now(), HOME_MS);
    c.invalidate();
  }
  const isDefault = () => atAim(view, DEF) && pan.isHome();
  /** The villager a building's camera follows (Shell `follow`), and where its middle goes for it: where it walks to
   *  (the camera ahead of it, not trailing), set as each walk goes (null: still). */
  let followed: Actor | null = null, chase: [number, number] | null = null;
  const followAt = (p: readonly [number, number]): [number, number] | null => {
    const f = sh?.follow;
    return f ? [Math.min(f.x[1], Math.max(f.x[0], p[0])), Math.min(f.z[1], Math.max(f.z[0], p[1]))] : null;
  };
  /** The camera still on its way after the villager it follows (or that villager walking). */
  function followBusy(): boolean {
    const w = followed ? villagers.get(followed) : undefined;
    return !fp.on && (!!w?.path || (!!chase && Math.abs(chase[0] - target.x) + Math.abs(chase[1] - target.z) > 0.05));
  }
  function follow(who: Actor | null, at?: readonly [number, number]) {
    followed = who;
    const w = who ? villagers.get(who) : undefined, fa = w ? followAt(at ?? w.pos) : null;
    chase = fa;
    // (from where it is now: no glide in)
    if (fa) {
      target.set(fa[0], 0, fa[1]);
      aim();
      c.invalidate();
    }
  }
  /** A gesture under way: drawn at DPR_MOVING (rview.ratio, set in the frame before its draw: a resize clears the
   *  canvas), not a buffer resize, a fit and a draw of their own at each start and end. */
  function moving(on: boolean) {
    rview.hold(on);
    if (on) c.invalidate();
    else settle();
  }
  /** Where the floor's middle is on screen and where the usable band's middle is (client px: the e2e's check). */
  function centre(client: (x: number, y: number, z: number) => [number, number]): { at: [number, number]; band: [number, number] } {
    const r = canvas.getBoundingClientRect();
    const H = canvas.clientHeight || 1;
    const bandH = Math.max(0.3 * H, H - c.insets.top - c.insets.bottom);
    return { at: client(target.x, target.y, target.z), band: [r.left + r.width / 2, r.top + c.insets.top + bandH / 2] };
  }

  // ---- the first person's eye: my villager's (its model's eyes, else its card's), kept off the walls and the tall ----
  /** The floor a wall's depth in from each wall (what hangs on one stands out of it). */
  const roomIn = (): Rect[] => [{ x0: c.floorRect[0] + 1, x1: c.floorRect[1] - 1, z0: c.floorRect[2] + 1, z1: c.floorRect[3] - 1 }], NONE: Rect[] = [];
  const eyeAt = eyeFollow();
  function eyeOf(w: Walker, t: number): Vector3 {
    const P = w.pose;
    // (a card's: its seat's or its standing height; seated, the seat is under it: only the walls)
    return eyeAt(t, w.path ? null : [w.pos[0], w.pos[1], w.yaw, w.posing ? 1 : 0, P ? P.at[0] : -1e9, P ? P.at[1] : -1e9], w.v3,
      (e) => (P ? e.set(P.at[0], P.lie ? P.y + 3 : P.y + VILLAGER_H * 0.45, P.at[1]) : e.set(w.pos[0], EYE_H, w.pos[1])), roomIn(), P ? NONE : d.tall());
  }
  /** The villager whose eyes the camera is at (wanted on). */
  const eyes = () => (c.fpWho && fp.on ? villagers.get(c.fpWho) : undefined);
  function firstPerson(who: Who | null, snap = false) {
    if (who === (fp.on ? c.fpWho : null)) return;
    const w = who ? villagers.get(who) : eyes();
    if (who) c.fpWho = who;
    else if (w) {
      // back out of its eyes, it faces where it looked
      w.heading = w.yaw = fp.yaw;
      w.posing = true;
    }
    fp.set(!!who, now(), w?.heading ?? Math.PI, snap);
    c.invalidate();
  }

  /** The view last frame (az, pitch, k): numbers compared, not a string built each frame. */
  const camWas = [NaN, NaN, NaN];
  /** At a frame's start: whether the view moved since the last (c.cameraMoving). */
  function noteMoved() {
    c.cameraMoving = view.az !== camWas[0] || view.pitch !== camWas[1] || view.k !== camWas[2];
    camWas[0] = view.az, camWas[1] = view.pitch, camWas[2] = view.k;
  }
  /** A frame of the camera (`t` now, `dt` since the last): to a new framing, back to NH's view or inside the limits, after
   *  a followed villager, the first person's glide and eye, the two-finger pan. True while any is under way. */
  function step(t: number, dt: number): boolean {
    let more = false;
    if (framing) {
      // to the new framing (the edit tray opening or closing): the room glides to the middle of what's left
      const k = Math.min(1, (t - framing.t0) / 320), e = cubicOut(k);
      baseD = framing.from[0] + (framing.to[0] - framing.from[0]) * e;
      shiftY = framing.from[1] + (framing.to[1] - framing.from[1]) * e;
      offset();
      aim();
      if (k >= 1) framing = null;
      else more = true;
    }
    if (easing) {
      // back to NH's view, or back inside the limits
      const k = Math.min(1, (t - easing.t0) / (easing.to ? 240 : 420)), e = cubicOut(k), f = easing.from, to = easing.to ?? DEF;
      const dAz = wrapAngle(to.az - f.az);
      view.az = f.az + dAz * e;
      view.pitch = f.pitch + (to.pitch - f.pitch) * e;
      view.k = f.k + (to.k - f.k) * e;
      aim();
      if (k >= 1) easing = null;
      else more = true;
    }
    // a building's camera after the villager it follows (eased; not at the eyes)
    const fw = followed ? villagers.get(followed) : undefined;
    if (fw?.path) chase = followAt(fw.path.pts[fw.path.pts.length - 1]);
    const fa = fp.on ? null : chase;
    if (fa && Math.abs(fa[0] - target.x) + Math.abs(fa[1] - target.z) > 0.05) {
      const k = 1 - Math.exp(-dt / 280);
      target.x += (fa[0] - target.x) * k;
      target.z += (fa[1] - target.z) * k;
      aim();
      c.cameraMoving = more = true;
    }
    // the first person: the glide, the head, the eye following my villager's (kept off the walls and what stands tall)
    if (c.fpWho && (fp.on || fp.mix > 0)) {
      const w = villagers.get(c.fpWho);
      if (w && fp.step(t, dt, eyeOf(w, t))) {
        aim();
        c.cameraMoving = more = true;
      }
      if (w) {
        // (its body hidden once the camera is near its head; its shadow stays)
        const hide = fp.mix > 0.5;
        if (w.v3) w.v3.show(!hide && !c.stalled.has(c.fpWho));
        else if (w.mat.map && !w.look.cardless) w.mat.visible = !hide;
      }
      if (!fp.on && !fp.mix) c.fpWho = null;
    }
    // the two-finger pan: its fling, its ease back inside, its way home (and its range again, the view having moved)
    if (rview.step(t)) more = true;
    return more;
  }
  return {
    aim, fit, still, resize, orbit, zoom, pinch, fling, resetView, isDefault, follow, moving, centre, eyes, firstPerson, noteMoved, step,
    /** The pixel ratio for this frame (a gesture's lighter one: rooms/view.ts). */
    ratio: (dpr: number) => rview.ratio(dpr),
    dispose: () => rview.dispose()
  };
}
