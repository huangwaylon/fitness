// The island at rest for the log (`perf.rest`, docs/ops/observability.md): each second up, in front and untouched for
// REST_MS, its frames, wake-ups and what asked for them counted; at a hide with MIN_S or more of it, one event (the
// seconds, the rates a second, the top three reasons, the scene's size). Sampled in the island's frames. No three.js.
import { log } from '#lib/sync/log.ts';
import { LOG_FULL_WHY } from '#lib/contract/log.ts';
import { wakes } from './pace.ts';

/** The engine's rest (engine.ts REST_MS: no finger for this long). */
export const REST_MS = 2000;
/** A second at a time at least, in the island's frames; IDLE_TICK_MS with none drawn; a hide with less than MIN_S of
 *  rest logs nothing. */
const TICK_MS = 1000, IDLE_TICK_MS = 5000, MIN_S = 3;

interface Stats {
  frames: number;
  input: number;
  sceneCalls: number;
  sceneTris: number;
  dpr: number;
  /** What asked for each frame (the engine's: the full rate's and the ambience's). */
  fullWhy: Readonly<Record<string, number>>;
}
interface RestSource {
  stats(): Stats;
  /** Up and in front: loaded, the page shown, the island not paused under a sheet. */
  ok(): boolean;
  /** `fn` after each frame the island draws (the engine's onDrawn); the stop. */
  onFrame(fn: () => void): () => void;
}

/** What it runs on (the page's; a test's own clock and hides). */
export interface RestClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  /** `fn(hidden)` at each hide and show, before the log's own hide sends its batch; the stop. */
  onHide(fn: (hidden: boolean) => void): () => void;
}
const PAGE: RestClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  onHide(fn) {
    // (on the window, capturing: ahead of sync/log.ts's own, which sends the batch as the page hides)
    const vis = () => fn(document.hidden), gone = () => fn(true);
    addEventListener('visibilitychange', vis, true);
    addEventListener('pagehide', gone, true);
    return () => (removeEventListener('visibilitychange', vis, true), removeEventListener('pagehide', gone, true));
  }
};

/** Count the island's rest from now; the stop (the island going: what's counted is logged). */
export function watchRest(o: RestSource, clock: RestClock = PAGE): () => void {
  let timer: unknown = 0, prev: (Stats & { t: number; w: number }) | null = null;
  let ms = 0, frames = 0, wk = 0, why: Record<string, number> = {};
  const tick = () => {
    const s = o.stats(), t = clock.now(), w = wakes.n;
    // the second just gone was at rest: untouched since REST_MS before it began, and up and in front throughout
    if (prev && o.ok() && s.input === prev.input && prev.t - s.input >= REST_MS) {
      ms += t - prev.t;
      frames += s.frames - prev.frames;
      wk += w - prev.w;
      add(why, s.fullWhy, prev.fullWhy);
    }
    prev = o.ok() ? { ...s, fullWhy: { ...s.fullWhy }, t, w } : null;
    // (drawing none: the next at the rest's start, if it's still to come, else IDLE_TICK_MS on)
    const toRest = s.input + REST_MS - t;
    clock.clearTimeout(timer);
    timer = clock.setTimeout(tick, toRest > 0 ? Math.min(IDLE_TICK_MS, toRest) : IDLE_TICK_MS);
  };
  let on = true;
  // (a second gone, or the rest's start just passed: the window starts there, not up to a second later)
  const offFrame = o.onFrame(() => {
    const t = clock.now();
    if (on && (!prev || t - prev.t >= TICK_MS || (prev.t - prev.input < REST_MS && t - prev.input >= REST_MS))) tick();
  });
  const flush = () => {
    const s = ms / 1000;
    if (s >= MIN_S) {
      const st = o.stats(), per = (n: number) => Math.round((n / s) * 10) / 10;
      const pct = (n: number) => Math.round((n / Math.max(1, frames)) * 100);
      log('perf.rest', { s: Math.round(s), fps: per(frames), wakes: per(wk), calls: st.sceneCalls, tris: st.sceneTris, dpr: st.dpr, ...top(why, pct) });
    }
    ms = frames = wk = 0;
    why = {};
  };
  const pause = () => {
    clock.clearTimeout(timer);
    timer = 0;
    prev = null;
  };
  // (at a hide and the stop, the part second since the last sample counted too)
  const offHide = clock.onHide((hidden) => {
    if (hidden && on && prev) tick();
    pause();
    on = !hidden;
    if (hidden) flush();
    else tick();
  });
  tick();
  return () => {
    if (on && prev) tick();
    offHide();
    offFrame();
    on = false;
    pause();
    flush();
  };
}

/** A count's growth over the second into its sum. */
const add = (sum: Record<string, number>, now: Readonly<Record<string, number>>, was: Readonly<Record<string, number>>) => {
  for (const [k, v] of Object.entries(now)) if (v > (was[k] ?? 0)) sum[k] = (sum[k] ?? 0) + v - (was[k] ?? 0);
};

const WHY: readonly string[] = LOG_FULL_WHY;
/** The three names that asked for the most frames (`why1`…, an unknown one `other`), and each's share (`w1`…). */
function top(counts: Readonly<Record<string, number>>, pct: (n: number) => number): Record<string, string | number> {
  const n = new Map<string, number>();
  for (const [k, d] of Object.entries(counts)) {
    const base = k.split(':')[0], name = WHY.includes(base) ? base : 'other';
    n.set(name, (n.get(name) ?? 0) + d);
  }
  const out: Record<string, string | number> = {};
  [...n].sort((x, y) => y[1] - x[1]).slice(0, 3).forEach(([k, v], i) => ((out[`why${i + 1}`] = k), (out[`w${i + 1}`] = pct(v))));
  return out;
}
