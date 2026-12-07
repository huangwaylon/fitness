// What keeps the 3D island's frames coming for the island's own life drawn by its models' `live` positions (a critter
// swimming, darting, fading: critters.svelte.ts), read by the effects' frame (effects.ts) each frame: `ambient` > 0 the
// ambient rate at least (a shadow drifting: the engine's 30 a second), any of `full` > 0 the full rate, by kind (a
// fish's dart, a bug's move, the tarantula rearing: perf.rest's crit-fish, crit-bug, crit-rear). `slow`: a slow move (under SLOW_PX on screen) or one off screen may be ambience (Island3D: not where the
// ambience is a software renderer's few frames). Plain values, no dependencies (the island's chunk imports this, not three.js).
export const pace = { ambient: 0, full: { fish: 0, bug: 0, rear: 0 }, slow: true };
export type CritKind = keyof typeof pace.full;
/** A move slower than this on screen (px/s) is ambience: drawn at the ambient rate, not the full one. */
export const SLOW_PX = 60;

/** A point on screen (px from the scene's top-left) and whether it's in front of the camera. */
interface OnScreen { sx: number; sy: number; visible: boolean }
/** Whether a move is drawn at the full rate: a fled one (a startled bug) with an end on screen; else one with an end on
 *  screen (an 80 px margin) going at least SLOW_PX a second there (`from`: where its model is now, or with no model yet
 *  where its move starts, `to`: where it goes, in `ms`). One with no time (a spawn's placing, a jump) is the frame it's
 *  drawn in, never the full rate's 200 ms; one with no start to judge it by, the ambience (a bug spawned asked for the
 *  full rate till its model was in: perf review 12-07, the phones' resting island at 14-18 frames a second, crit-bug
 *  20-60 % of them). A dart or a hop is judged by its speed too: these never pause, and forced to the full rate they
 *  held the resting island at 30 frames a second, not 12-20, while most crossed under 60 px a second. */
export function moveFast(ms: number, fled: boolean, from: OnScreen | null, to: OnScreen, view: { vw: number; vh: number }): boolean {
  const on = (s: OnScreen) => s.visible && s.sx > -80 && s.sx < view.vw + 80 && s.sy > -80 && s.sy < view.vh + 80;
  if (fled) return on(to) || (!!from && on(from));
  if (ms <= 0 || !from) return false;
  return (on(from) || on(to)) && (Math.hypot(from.sx - to.sx, from.sy - to.sy) / ms) * 1000 >= SLOW_PX;
}
/** Whether a walk is drawn at the full rate, by its speed on screen (`pxPerS`, its feet's): at least SLOW_PX a second,
 *  or not judged (`pace.slow` false: a software renderer's few ambient frames). A distant walker, small and slow on
 *  screen, is ambience (the ambient rate: 12 a second at rest), as a slow critter is. */
export const walkFast = (pxPerS: number): boolean => !pace.slow || pxPerS >= SLOW_PX;

/** No finger for this long (ms), a critter's dart or move asks for the ambient rate only (12 fps at rest), not the full
 *  one; the next touch brings the full rate back (the user, 2026-11-14: perf.rest had the critters at ~24% of the
 *  resting island's full-rate frames). */
export const CRIT_CALM_MS = 15_000;
/** What `n` critter moves of a kind (pace.full) ask of a frame, `idleMs` after the last touch: the full rate, the ambient
 *  rate once untouched CRIT_CALM_MS, or nothing. */
export const critWant = (n: number, idleMs: number): boolean | 'ambient' => (n <= 0 ? false : idleMs >= CRIT_CALM_MS ? 'ambient' : true);

/** The display frames the pacers have asked for, all told (the log's perf.rest: wake-ups a second at rest). */
export const wakes = { n: 0 };
/** Half a 60 Hz vsync's slack (ms): a display frame this early is on time. */
const SLACK = 6;
/** What the pacer runs on (the page's; a test's own clock). */
export interface PaceClock {
  raf(fn: (t: number) => void): number;
  caf(id: number): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}
const PAGE: PaceClock = {
  raf: (fn) => requestAnimationFrame(fn),
  caf: (id) => cancelAnimationFrame(id),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  now: () => performance.now()
};
/** A 3D engine's frames (the island's, the tent's, the museum's and the small stages': docs/design.md "Frame rate"). `kick()`: a frame at
 *  the next display frame it may draw on (a change from outside; something moving: the full rate's next, checked by
 *  `due`): after a frame drawn at a cap (`due`'s fps), a timer to just before the next is due, then the display frame;
 *  else the next display frame. `later(fps)`: the ambience's next, `1000 / fps` after the last ambient one was due, the
 *  same way. No display frame is woken in between: the full rate at 30 used to ask for every vsync and draw on every
 *  other (62 wake-ups a second for 30 drawn on a drag, review 11-20 P4). In the frame, `due(vsync, fps)` says whether
 *  to draw on this display frame (else the next is asked for): a kick at `fps` after the last drawn (0: at once), a
 *  timed one at its own time. The times run on from each other's due time, not from the frame drawn: a page with
 *  nothing else drawing has its rAF at once after the timer, not at a vsync, so frames timed from the last drawn came
 *  27-30 ms apart (the museum drew 33.5 a second, not 30); timed from the last one's due time they average the rate
 *  exactly. */
export function pacer(frame: (vsync: number) => void, clock: PaceClock = PAGE) {
  let raf = 0, timer: unknown = 0, last = 0, paced = false, timed = false;
  /** When the next timed frame is due and its period, when the last one was (its due time, not its vsync); the last
   *  drawn frame's cap (ms: 1000 / its fps; 0, none). */
  let target = 0, period = 0, anchor = 0, cap = 0;
  const tick = (vsync: number) => {
    raf = 0;
    frame(vsync);
  };
  const ask = () => {
    if (raf) return;
    raf = clock.raf(tick);
    wakes.n++;
  };
  const unTime = () => {
    if (timer) clock.clearTimeout(timer);
    timer = 0;
  };
  /** The next frame `ms` after the last one's due (or the last drawn, less the slack: a late one): a timer to just
   *  inside the slack, then the display frame (a rAF at once after the timer is on time, one at a vsync is on the vsync
   *  due; 10 ms early, the rAF at once came before the slack and asked for another: two wake-ups a frame); one within
   *  4 ms asked for at once. */
  const after = (ms: number) => {
    period = ms;
    target = Math.max(anchor + ms, last + ms - SLACK);
    timed = true;
    const wait = target - clock.now() - (SLACK - 1);
    if (wait <= 4) ask();
    else timer = clock.setTimeout(() => {
      timer = 0;
      ask();
    }, wait);
  };
  return {
    kick() {
      // (a change's frame already coming draws this one's too)
      if (!paced && (raf || timer)) return;
      paced = false;
      unTime();
      if (cap && last) after(cap);
      else (timed = false), ask();
    },
    later(fps: number) {
      if (raf || timer) return;
      paced = true;
      after(1000 / fps);
    },
    due(vsync: number, fps: number): boolean {
      const ok = timed ? vsync >= target - SLACK : !fps || !last || vsync - last >= 1000 / fps - SLACK;
      if (!ok) {
        if (timed) ask();
        else after(1000 / fps);
        return false;
      }
      // (a timed frame late by over half its period starts the times afresh: after a pause, a busy main thread)
      anchor = timed && vsync - target < period / 2 ? target : vsync;
      paced = timed = false;
      last = vsync;
      cap = fps > 0 ? 1000 / fps : 0;
      return true;
    },
    /** A frame is coming for a change (a kick, or one put off by `due`), not the ambience's own (its timer, or the
     *  display frame it's due on: a slow frame's ambience at 30 a second asks for the next at once, and the museum,
     *  only its tanks moving, never read as still in WebKit drawn). */
    asked: () => (!!raf || !!timer) && !paced,
    /** A frame of either kind is coming. */
    queued: () => !!raf || !!timer,
    stop() {
      if (raf) clock.caf(raf);
      raf = 0;
      unTime();
    }
  };
}
