// The room engines' turn and zoom (tent/camera.ts: the tent, the homes, the shop; museum/engine.ts): NH's room view
// ({az, pitch, k}: the turn round the room, the angle down, the zoom × the framed distance), a drag turning it, a pinch
// zooming it about the fingers (the two-finger pan's: rooms/view.ts roomView), ↺ easing it back to NH's view and the pan
// home. Within limits: hard, or `soft` (a little past them under a finger, eased back inside when it lets go: settle).
// The engine aims its camera from `view` (`aim`) and steps the ease each frame (`step`).
import { cubicOut, wrapAngle } from '#lib/math.ts';
import { HOME_MS, PITCH_MAX, PITCH_MIN, atAim, type roomView } from './view.ts';

export interface OrbitView {
  az: number;
  pitch: number;
  k: number;
}

const now = () => performance.now();
/** How long settle's ease back inside the limits takes. */
const SETTLE_MS = 240;

/** Inside the limits, or a little past them under a finger (a soft give, eased back when it lets go). */
export const soft = (v: number, lo: number, hi: number, give: number) =>
  v < lo ? lo - give * (1 - Math.exp(-(lo - v) / give)) : v > hi ? hi + give * (1 - Math.exp(-(v - hi) / give)) : v;

/** `def`: NH's view (the engine may retune it: kept by reference). */
export function orbitCam(o: { def: OrbitView; kMin: number; kMax: number; soft?: boolean; rview: ReturnType<typeof roomView>; aim: () => void; invalidate: () => void }) {
  const { def, kMin, kMax, rview } = o;
  const view: OrbitView = { ...def };
  let easing: { from: OrbitView; t0: number; to?: OrbitView } | null = null;
  const clamp = () => {
    view.pitch = o.soft ? soft(view.pitch, PITCH_MIN, PITCH_MAX, 0.06) : Math.min(PITCH_MAX, Math.max(PITCH_MIN, view.pitch));
    view.k = o.soft ? soft(view.k, kMin, kMax, 0.06) : Math.min(kMax, Math.max(kMin, view.k));
    view.az = wrapAngle(view.az);
  };
  return {
    view,
    orbit(dAz: number, dPitch: number) {
      easing = null;
      view.az += dAz;
      view.pitch += dPitch;
      clamp();
      o.aim();
      o.invalidate();
    },
    zoom(f: number) {
      easing = null;
      view.k /= f;
      clamp();
      o.aim();
      o.invalidate();
    },
    pinch(scale: number, dx: number, dy: number, mx: number, my: number) {
      easing = null;
      const k0 = view.k;
      view.k /= scale;
      clamp();
      o.aim();
      rview.pinch(dx, dy, k0 / view.k, mx, my);
      o.invalidate();
    },
    fling(vx: number, vy: number) {
      rview.pan.fling(vx, vy);
      o.invalidate();
    },
    /** Back inside the limits, eased (a pinch let go past one). */
    settle() {
      const want = { ...view, k: Math.min(kMax, Math.max(kMin, view.k)), pitch: Math.min(PITCH_MAX, Math.max(PITCH_MIN, view.pitch)) };
      if (want.k === view.k && want.pitch === view.pitch) return;
      easing = { from: { ...view }, t0: now(), to: want };
      o.invalidate();
    },
    /** Back to NH's view, eased (the shortest way round), and the pan home. */
    resetView() {
      easing = { from: { ...view }, t0: now() };
      rview.pan.home(now(), HOME_MS);
      o.invalidate();
    },
    isDefault: () => atAim(view, def) && rview.pan.isHome(),
    /** An ease under way. */
    easing: () => !!easing,
    /** A frame's step of the ease (`t` now): whether the view moved (the last step's too). */
    step(t: number): boolean {
      if (!easing) return false;
      const k = Math.min(1, (t - easing.t0) / (easing.to ? SETTLE_MS : HOME_MS)), e = cubicOut(k), f = easing.from, to = easing.to ?? def;
      view.az = f.az + wrapAngle(to.az - f.az) * e;
      view.pitch = f.pitch + (to.pitch - f.pitch) * e;
      view.k = f.k + (to.k - f.k) * e;
      if (k >= 1) easing = null;
      return true;
    }
  };
}
