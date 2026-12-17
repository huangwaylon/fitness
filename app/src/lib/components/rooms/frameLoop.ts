// The room engines' frames (tent/loop.ts: the tent, the homes, the shop; museum/engine.ts): drawn on demand, a frame
// only when something changed or moves, at the next display frame and at most FPS a second (world3d/pace.ts, せってい's
// rate), the first held for the villagers' models (roomCore.ts entryHold). Each engine's `frame` does its step and its
// draw (and counts its cost: `log.drew`, the budget checks' own measure); then another frame at once (`more`), else
// its rest rate (`ambient` frames a second; 0: none) and `idle` (what changes while still: the faces' blinks, a timer).
// Shown again or a lost context back: a frame, and the engine's own (`shown`, `restored`). Paused (a full-height sheet
// or the harvest overlay over the room: rooms/roomScreen.svelte.ts, as the island's engine.ts pause): no frame at all,
// none asked for, the engines' timers (the faces' blinks, the warm-up) held by `off`; unpaused, a frame and `shown`.
import { FPS } from '#lib/ui-state/frameRate.ts';
import { pacer, type PaceClock } from '../world3d/pace.ts';
import { watchContext } from '../world3d/stage.ts';
import { onShown } from '#lib/onReturn.ts';
import { entryHold, frameLog } from './roomCore.ts';

const now = () => performance.now();

export function frameLoop(d: {
  alive: () => boolean;
  /** The first frame waits for this too (the tent's programs made ready first: loop.ts primed). */
  primed?: () => boolean;
  /** A frame (`t` now, `dt` ms since the last, 16 the first, at most 100). */
  frame: (t: number, dt: number) => { more: boolean; ambient: number };
  idle: (t: number, ambient: boolean) => void;
  canvas: HTMLCanvasElement;
  gl: Parameters<typeof watchContext>[1];
  shown: () => void;
  restored: () => void;
}, clock?: PaceClock) {
  const log = frameLog();
  const pace = pacer((vsync) => frame(vsync), clock);
  /** The first frame waits for the villagers' models (rooms/roomCore.ts entryHold). */
  const hold = entryHold(() => invalidate());
  let lastT = 0, paused = false;
  function invalidate() {
    if (d.alive() && !paused) pace.kick();
  }
  function frame(vsync = now()) {
    // (the first frame's programs made ready while it holds for the villagers too)
    if (!d.alive() || paused || (!log.frames && (!(d.primed?.() ?? true) || hold.holding(log.frames))) || !pace.due(vsync, FPS)) return;
    const t = now();
    const { more, ambient } = d.frame(t, lastT ? Math.min(100, t - lastT) : 16);
    lastT = t;
    if (more) return invalidate();
    // (one rest-rate timer at a time: a frame for anything else in between brings it forward)
    if (ambient) pace.later(ambient);
    d.idle(t, ambient > 0);
  }
  const offShown = onShown(() => {
    if (!d.alive() || paused) return;
    invalidate();
    d.shown();
  });
  // a lost context (iOS taking a backgrounded room's memory back): three restores what it can, drawn again once back
  const unwatchGL = watchContext(d.canvas, d.gl, () => {
    d.restored();
    invalidate();
  });
  return {
    invalidate, hold, log, pace,
    /** Nothing is drawn for now (the page hidden, or paused): the engines' own timers wait for `shown`. */
    off: () => document.hidden || paused,
    pause(on: boolean) {
      if (on === paused) return;
      paused = on;
      if (on) pace.stop();
      else if (d.alive()) (invalidate(), d.shown());
    },
    dispose() {
      pace.stop();
      hold.dispose();
      offShown();
      unwatchGL();
    }
  };
}
