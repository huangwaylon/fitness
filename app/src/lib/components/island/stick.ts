// The island's stick (docs/design.md "The stick"): a touch starting in the screen's lower left (clear of every control)
// puts a stick under the thumb and walks my villager as it's pushed, up the screen away from me; a still one lifted at
// once is a tap. Any other touch stays the island's (a pan, a tap). A lazy chunk, made while it's on (IslandScene).
import { TAP_MS } from '#lib/touch.ts';
import { livePos, shareSteer, steer, steerStop, steeringNow } from '../motion/director.svelte.ts';
import { steered } from './avatar.ts';
import { DEAD, FULL, LOOK_MS, RUN_AT, push, shareWhen, speedOf, stepOn, wayOf, type Told } from './stickWalk.ts';
import type { Pt } from '#lib/world/world.ts';

/** The zone a stick's touch starts in: the left and the bottom of the scene, as shares of it (down to the floor: above
 *  the home bar and しずえ's box). */
const ZONE_W = 0.45, ZONE_H = 0.55;
/** What's never the stick's, under the touch (the controls, the pickers, a sheet). */
const NOT_MINE = 'button, a, input, textarea, select, label, [role="button"], [role="switch"], [data-say-stack], .farm-dock, .say-dock, dialog';
/** A drag's click this long after its lift is swallowed (ms: iOS's after a move, the mouse's at once). */
const SWALLOW_MS = 400;
/** …and within this of where it lifted (px: iOS's click lands at the touch's end). */
const SWALLOW_PX = 30;
/** How far ahead a building's footprint is looked for when the walk's blocked (u), how near its door my villager is for
 *  a push into it to go in (doorWalk's TENT_NEAR_U), and how square to the door the push is (cos 45°): pushed at its
 *  door, in; slid along its front, not. */
const DOOR_U = 24, DOOR_NEAR = 36, DOOR_COS = Math.SQRT1_2;
/** The base's radius (px: 112 across): held, kept whole on screen. */
const BASE_R = 56;
/** The ghost's base this far over the zone's floor (px: the hint's words fit under it). */
const GHOST_LIFT = 48;
/** The hint goes after this long if not used (ms). */
const HINT_MS = 8000;

export interface StickCtx {
  /** The island's scene (the stick drawn in it, its zone of it). */
  scene: HTMLElement;
  /** Taking touches now (nothing over the island, my villager awake). */
  enabled: () => boolean;
  /** Whether a straight walk from a to b is clear (tap-walk's: nav.ts clear). */
  clear: (a: Pt, b: Pt) => boolean;
  /** The building whose footprint (x, z) is in, else null; its door (world x, z) and the way in through it (unit). */
  buildingAt: (x: number, z: number) => string | null;
  door: (id: string) => { at: Pt; inward: Pt } | null;
  /** Going into it (doorWalk's). */
  enter: (id: string) => void;
  /** The partner's on the island (a steered walk is told as it goes; away, only where it stops). */
  partnerHere: () => boolean;
  /** Where the camera is (world x, z; null: no 3D island), and keeping it at a point (while the stick's held it follows
   *  my villager: the one exception, with the board's focus, to "only the finger moves the camera"). */
  camAt: () => { x: number; z: number } | null;
  follow: (x: number, z: number) => void;
  /** The island's frames kept coming (the engine's one pacer: world.moveStart) till the returned stop is called: the
   *  stick's steps run in them (step), only while it's pushed. */
  frames: () => () => void;
  /** Whether the DOM keeps a touch at client (x, y) (an overlay, a plate, a balloon: route3d's 'dom'). */
  domKeeps: (x: number, y: number) => boolean;
  /** The hint's words (null: shown before on this phone, then kept as shown). */
  hint: () => string | null;
}
export interface Stick {
  /** A touch the stick takes (world3d/gestures.ts claim): true, it's the stick's from start to lift. */
  claim(e: PointerEvent): boolean;
  /** One island frame's step (IslandScene's tick: `t` the frame's time): the walk steered while pushed. */
  step(t: number): void;
  dispose(): void;
}

export function createStick(c: StickCtx): Stick {
  // the stick: a ghost base and knob at rest, under the thumb held; drawn by transforms only (no layout as it moves).
  // The floor: a zero-size mark at the zone's foot (its CSS: above the home bar and しずえ's box)
  const el = document.createElement('div');
  el.className = 'stick';
  el.setAttribute('aria-hidden', 'true');
  el.dataset.stick = '';
  el.dataset.state = 'idle';
  el.innerHTML = '<i class="stick-floor"></i><i class="stick-base"></i><i class="stick-knob"></i>';
  const [floor, base, knob] = [...el.children] as HTMLElement[];
  c.scene.append(el);
  /** The thumb on the stick: where it came down, its push (px), whether it moved past the dead zone, when it came down,
   *  dead (let go by the island till it lifts), and the camera less my villager's place as it came down (kept so: null,
   *  no camera). */
  let held: { id: number; x0: number; y0: number; dx: number; dy: number; moved: boolean; t0: number; dead: boolean; cam: Pt | null } | null = null;
  let frames: (() => void) | null = null, told: Told = null, door: string | null = null, swallowUntil = 0, swallowAt: Pt = [0, 0];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (f: () => void, ms: number) => {
    const t = setTimeout(() => (timers.delete(t), f()), ms);
    timers.add(t);
  };

  /** The zone (scene px): its right edge, its top, its floor. */
  function zone() {
    const r = c.scene.getBoundingClientRect();
    return { r, right: r.width * ZONE_W, top: r.height * (1 - ZONE_H), floor: floor.getBoundingClientRect().top - r.top };
  }
  /** At rest: the ghost at the zone's middle-low spot (room under it for the hint's words); held: under the thumb (kept
   *  whole on screen), the knob pushed. */
  function place(at: [number, number] | null, kx = 0, ky = 0): [number, number] {
    const z = zone(), [x, y] = at ?? [Math.max(BASE_R + 12, z.right / 2), z.floor - BASE_R - GHOST_LIFT];
    const bx = Math.max(BASE_R, Math.min(z.r.width - BASE_R, x)), by = Math.max(BASE_R, Math.min(z.floor - BASE_R / 2, y));
    base.style.transform = `translate(${bx}px, ${by}px)`;
    knob.style.transform = `translate(${bx + kx}px, ${by + ky}px)`;
    return [bx, by];
  }
  const ghost = place(null);

  // the hint, once a phone: 「ひだりで あるく」 under the ghost, gone on the first walk or after HINT_MS
  let hint: HTMLElement | null = null;
  const words = c.hint();
  if (words) {
    hint = document.createElement('span');
    hint.className = 'stick-hint';
    hint.dataset.stickHint = '';
    hint.textContent = words;
    hint.style.transform = `translate(${ghost[0]}px, ${ghost[1] + BASE_R + 8}px) translateX(-50%)`;
    el.append(hint);
    later(unhint, HINT_MS);
  }
  function unhint() {
    hint?.remove();
    hint = null;
  }

  /** The steered walk over: told where it stopped, the camera (`cam`: the held thumb's offset) on it there. */
  function stop(cam?: Pt | null) {
    if (!steeringNow('mine')) return;
    const p = steerStop('mine');
    shareSteer(p, p, 0);
    told = null;
    if (cam) c.follow(p[0] + cam[0], p[1] + cam[1]);
  }
  /** The building pushed into from `at` along (ux, uz): my villager by its door and pushing square into it; else null. */
  function doorAhead(at: Pt, ux: number, uz: number): string | null {
    const b = c.buildingAt(at[0] + ux * DOOR_U, at[1] + uz * DOOR_U), d = b && c.door(b);
    return d && Math.hypot(d.at[0] - at[0], d.at[1] - at[1]) <= DOOR_NEAR && ux * d.inward[0] + uz * d.inward[1] >= DOOR_COS ? b : null;
  }
  /** The island's frames let go (the stick still or gone). */
  function still() {
    frames?.();
    frames = null;
  }
  function step(t: number) {
    if (!held || !frames) return;
    // (over the island now, a sheet, the picker, a line being said: released and hidden; the thumb dead till it lifts)
    if (!c.enabled()) {
      held.dead = true;
      stop();
      still();
      el.dataset.state = 'idle';
      el.hidden = true;
      return;
    }
    const p = push(held.dx, held.dy);
    el.dataset.state = p.share === 0 ? 'held' : p.share >= RUN_AT ? 'run' : 'walk';
    if (p.share > 0) {
      unhint();
      const [ux, uz] = wayOf(p.sx, p.sy), speed = speedOf(p.share), from = livePos('mine'), dist = (speed * LOOK_MS) / 1000;
      const inTo = c.clear(from, [from[0] + ux * dist, from[1] + uz * dist]) ? null : doorAhead(from, ux, uz);
      const to = inTo ? null : stepOn(c.clear, from, ux, uz, dist);
      if (inTo) {
        // blocked by a building, square at its door: in (once a push)
        stop(held.cam);
        if (inTo !== door) c.enter((door = inTo));
      } else if (to) {
        steer('mine', to, LOOK_MS, t);
        steered.mine = Date.now();
        // (the camera with my villager, as far off as when the thumb came down)
        if (held.cam) ((m) => c.follow(m[0] + held!.cam![0], m[1] + held!.cam![1]))(livePos('mine', t));
        door = null;
        if (shareWhen(t, told, ux, uz, c.partnerHere())) {
          const ahead = stepOn(c.clear, from, ux, uz, speed * 0.6) ?? to;
          shareSteer(from, ahead, Math.round((Math.hypot(ahead[0] - from[0], ahead[1] - from[1]) / speed) * 1000));
          told = { t, ux, uz };
        }
      } else stop(held.cam);
    } else stop(held.cam);
    // (the island's frames only while pushed: in the dead zone they go, move() asks for them again)
    if (p.share === 0) still();
  }
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id || held.dead) return;
    let dx = e.clientX - held.x0, dy = e.clientY - held.y0;
    const d = Math.hypot(dx, dy);
    if (d > DEAD) held.moved = true;
    // (the knob held at the base's rim; the base never chases the thumb)
    if (d > FULL) (dx *= FULL / d), (dy *= FULL / d);
    held.dx = dx;
    held.dy = dy;
    const r = c.scene.getBoundingClientRect();
    place([held.x0 - r.left, held.y0 - r.top], dx, dy);
    if (!frames && push(dx, dy).share > 0) frames = c.frames();
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    // (a push, a dead thumb or a press held past a tap: its click is no tap; a quick still one is)
    if (held.moved || held.dead || e.timeStamp - held.t0 >= TAP_MS) (swallowUntil = performance.now() + SWALLOW_MS), (swallowAt = [e.clientX, e.clientY]);
    const cam = held.dead ? null : held.cam;
    held = null;
    door = null;
    stop(cam);
    still();
    el.dataset.state = 'idle';
    el.hidden = false;
    place(null);
  };
  /** A drag's click: no tap (the island's router never sees it); only the lifted thumb's own, where it lifted (another
   *  finger's tap on a button meanwhile is its). */
  const click = (e: MouseEvent) => {
    if (performance.now() < swallowUntil && Math.hypot(e.clientX - swallowAt[0], e.clientY - swallowAt[1]) < SWALLOW_PX) {
      swallowUntil = 0;
      e.stopPropagation();
      e.preventDefault();
    }
  };
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('click', click, true);

  return {
    claim(e) {
      if (held || !c.enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return false;
      const z = zone(), x = e.clientX - z.r.left, y = e.clientY - z.r.top;
      if (x > z.right || y < z.top || y > z.floor) return false;
      if ((e.target instanceof Element && e.target.closest(NOT_MINE)) || c.domKeeps(e.clientX, e.clientY)) return false;
      held = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, t0: e.timeStamp, dead: false, cam: ((v, m) => (v ? ([v.x - m[0], v.z - m[1]] as Pt) : null))(c.camAt(), livePos('mine')) };
      el.dataset.state = 'held';
      place([x, y]);
      return true;
    },
    step,
    dispose() {
      held = null;
      stop();
      still();
      timers.forEach(clearTimeout);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('click', click, true);
      el.remove();
    }
  };
}
