// The island's stick (docs/design.md "First person"): at my eyes, a touch starting in the screen's lower left (clear of
// every control) puts a stick under the thumb and walks my villager as it's pushed; a still one lifted at once is a
// tap. Any other touch stays the island's (a look, a tap). A lazy chunk, made while the eyes are on (IslandScene).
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
/** How far ahead a building's footprint is looked for when the walk's blocked (u), how near its door my villager is for
 *  a push into it to go in (doorWalk's TENT_NEAR_U), and how square to the door the push is (cos 45°): pushed at its
 *  door, in; slid along its front, not. */
const DOOR_U = 24, DOOR_NEAR = 36, DOOR_COS = Math.SQRT1_2;
/** The base's radius (px: 112 across): held, kept whole on screen. */
const BASE_R = 56;
/** The ghost's base this far over the zone's floor (px: the hint's words fit under it). */
const GHOST_LIFT = 48;
/** The hint's labels go after this long if not used (ms). */
const HINT_MS = 8000;
/** 「とどかない」's ring and its words (ms). */
const MISS_MS = 1000;
/** A look: another finger moved this far (px: the rooms' SLOP). */
const LOOK_PX = 10;

export interface StickCtx {
  /** The island's scene (the stick drawn in it, its zone of it). */
  scene: HTMLElement;
  /** Taking touches now (at my eyes, nothing over the island, my villager awake). */
  enabled: () => boolean;
  /** Where my eyes look (a villager's yaw), null without them: up the screen. */
  yaw: () => number | null;
  /** Whether a straight walk from a to b is clear (tap-walk's: nav.ts clear). */
  clear: (a: Pt, b: Pt) => boolean;
  /** The building whose footprint (x, z) is in, else null; its door (world x, z) and the way in through it (unit). */
  buildingAt: (x: number, z: number) => string | null;
  door: (id: string) => { at: Pt; inward: Pt } | null;
  /** Going into it (doorWalk's). */
  enter: (id: string) => void;
  /** The partner's on the island (a steered walk is told as it goes; away, only where it stops). */
  partnerHere: () => boolean;
  /** Whether the DOM keeps a touch at client (x, y) (an overlay, a plate, a balloon: route3d's 'dom'). */
  domKeeps: (x: number, y: number) => boolean;
  /** The hint's words (null: shown before on this phone, then kept as shown). */
  hint: () => { walk: string; look: string } | null;
  /** 「とどかない」. */
  missWord: string;
}
export interface Stick {
  /** A touch the stick takes (world3d/gestures.ts claim): true, it's the stick's from start to lift. */
  claim(e: PointerEvent): boolean;
  /** A tap on the ground at my eyes: the resting knob nods up once (the stick walks, a tap doesn't). */
  nudge(): void;
  /** A tap on a thing out of reach (client px): a small ring there and 「とどかない」. */
  miss(cx: number, cy: number): void;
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
  let held: { id: number; x0: number; y0: number; dx: number; dy: number; moved: boolean; t0: number; dead: boolean } | null = null;
  let raf = 0, told: Told = null, door: string | null = null, swallowUntil = 0;
  const looks = new Map<number, [number, number]>();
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

  // the hint, once a phone: 「ひだりで あるく」 under the ghost, 「ドラッグで みまわす」 at the right middle; each gone on its
  // first use (a walk, a look), both after HINT_MS
  const words = c.hint(), hints = new Map<'walk' | 'look', HTMLElement>();
  if (words) {
    for (const k of ['walk', 'look'] as const) {
      const h = document.createElement('span');
      h.className = `stick-hint ${k}`;
      h.dataset.fpvHint = k;
      h.textContent = words[k];
      el.append(h);
      hints.set(k, h);
    }
    hints.get('walk')!.style.transform = `translate(${ghost[0]}px, ${ghost[1] + BASE_R + 8}px) translateX(-50%)`;
    later(() => [...hints.keys()].forEach(unhint), HINT_MS);
  }
  function unhint(k: 'walk' | 'look') {
    hints.get(k)?.remove();
    hints.delete(k);
  }

  function stop() {
    if (!steeringNow('mine')) return;
    const p = steerStop('mine');
    shareSteer(p, p, 0);
    told = null;
  }
  /** The building pushed into from `at` along (ux, uz): my villager by its door and pushing square into it; else null. */
  function doorAhead(at: Pt, ux: number, uz: number): string | null {
    const b = c.buildingAt(at[0] + ux * DOOR_U, at[1] + uz * DOOR_U), d = b && c.door(b);
    return d && Math.hypot(d.at[0] - at[0], d.at[1] - at[1]) <= DOOR_NEAR && ux * d.inward[0] + uz * d.inward[1] >= DOOR_COS ? b : null;
  }
  function frame(t: number) {
    raf = 0;
    if (!held) return;
    // (over the island now, a sheet, the eyes gone: released and hidden; the thumb dead till it lifts)
    if (!c.enabled()) {
      held.dead = true;
      stop();
      el.dataset.state = 'idle';
      el.hidden = true;
      return;
    }
    const p = push(held.dx, held.dy);
    el.dataset.state = p.share === 0 ? 'held' : p.share >= RUN_AT ? 'run' : 'walk';
    if (p.share > 0) {
      unhint('walk');
      const [ux, uz] = wayOf(p.sx, p.sy, c.yaw()), speed = speedOf(p.share), from = livePos('mine'), dist = (speed * LOOK_MS) / 1000;
      const inTo = c.clear(from, [from[0] + ux * dist, from[1] + uz * dist]) ? null : doorAhead(from, ux, uz);
      const to = inTo ? null : stepOn(c.clear, from, ux, uz, dist);
      if (inTo) {
        // blocked by a building, square at its door: in (once a push)
        stop();
        if (inTo !== door) c.enter((door = inTo));
      } else if (to) {
        steer('mine', to, LOOK_MS, t);
        steered.mine = Date.now();
        door = null;
        if (shareWhen(t, told, ux, uz, c.partnerHere())) {
          const ahead = stepOn(c.clear, from, ux, uz, speed * 0.6) ?? to;
          shareSteer(from, ahead, Math.round((Math.hypot(ahead[0] - from[0], ahead[1] - from[1]) / speed) * 1000));
          told = { t, ux, uz };
        }
      } else stop();
    } else stop();
    raf = requestAnimationFrame(frame);
  }
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) {
      // another finger moving: a look (the hint's other half goes)
      const l = looks.get(e.pointerId);
      if (l && hints.has('look') && Math.hypot(e.clientX - l[0], e.clientY - l[1]) > LOOK_PX) unhint('look');
      return;
    }
    if (held.dead) return;
    let dx = e.clientX - held.x0, dy = e.clientY - held.y0;
    const d = Math.hypot(dx, dy);
    if (d > DEAD) held.moved = true;
    // (the knob held at the base's rim; the base never chases the thumb)
    if (d > FULL) (dx *= FULL / d), (dy *= FULL / d);
    held.dx = dx;
    held.dy = dy;
    const r = c.scene.getBoundingClientRect();
    place([held.x0 - r.left, held.y0 - r.top], dx, dy);
  };
  const down = (e: PointerEvent) => void looks.set(e.pointerId, [e.clientX, e.clientY]);
  const up = (e: PointerEvent) => {
    looks.delete(e.pointerId);
    if (!held || e.pointerId !== held.id) return;
    // (a push, a dead thumb or a press held past a tap: its click is no tap; a quick still one is)
    if (held.moved || held.dead || e.timeStamp - held.t0 >= TAP_MS) swallowUntil = performance.now() + SWALLOW_MS;
    held = null;
    door = null;
    stop();
    el.dataset.state = 'idle';
    el.hidden = false;
    place(null);
  };
  /** A drag's click: no tap (the island's router never sees it). */
  const click = (e: MouseEvent) => {
    if (performance.now() < swallowUntil) {
      swallowUntil = 0;
      e.stopPropagation();
      e.preventDefault();
    }
  };
  window.addEventListener('pointerdown', down, { capture: true, passive: true });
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
      held = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, t0: e.timeStamp, dead: false };
      looks.delete(e.pointerId);
      el.dataset.state = 'held';
      place([x, y]);
      raf ||= requestAnimationFrame(frame);
      return true;
    },
    nudge() {
      if (held) return;
      // (restarted: the class off, a reflow, on)
      el.classList.remove('nudge');
      void el.offsetWidth;
      el.classList.add('nudge');
    },
    miss(cx, cy) {
      const r = c.scene.getBoundingClientRect(), m = document.createElement('span');
      m.className = 'stick-miss';
      m.dataset.reachMiss = '';
      m.style.transform = `translate(${cx - r.left}px, ${cy - r.top}px)`;
      m.innerHTML = '<i></i><b></b>';
      m.lastElementChild!.textContent = c.missWord;
      el.append(m);
      later(() => m.remove(), MISS_MS);
    },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      held = null;
      stop();
      timers.forEach(clearTimeout);
      window.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('click', click, true);
      el.remove();
    }
  };
}
