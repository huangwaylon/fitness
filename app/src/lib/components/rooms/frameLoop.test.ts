// The rooms' frames under a sheet (frameLoop.ts; memory idle-30fps: steady 30 while something moves, none when still,
// hidden or under a sheet): paused, no frame and none asked for; unpaused, the rest rate again (review ISL-03). On a
// simulated page clock: timers on time, a rAF at the display's next 60 Hz vsync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaceClock } from '../world3d/pace.ts';
import { frameLoop } from './frameLoop.ts';
import { ENTRY_HOLD_MS } from './view.ts';

function sim() {
  let t = 0, id = 0;
  const q: { at: number; fn: (t: number) => void; id: number }[] = [];
  const clock: PaceClock = {
    raf: (fn) => (q.push({ at: Math.ceil((t + 0.01) / (1000 / 60)) * (1000 / 60), fn, id: ++id }), id),
    caf: (i) => void q.splice(q.findIndex((e) => e.id === i) >>> 0, 1),
    setTimeout: (fn, ms) => (q.push({ at: t + Math.max(0, ms), fn: () => fn(), id: ++id }), id),
    clearTimeout: (i) => void q.splice(q.findIndex((e) => e.id === i) >>> 0, 1),
    now: () => t
  };
  return {
    clock,
    pending: () => q.length,
    run(ms: number) {
      const end = t + ms;
      for (;;) {
        q.sort((a, b) => a.at - b.at);
        if (!q.length || q[0].at > end) break;
        const e = q.shift()!;
        t = e.at;
        e.fn(t);
      }
      t = end;
    }
  };
}

const on = () => {};
beforeEach(() => {
  vi.useFakeTimers(); // (the entry hold's own timer)
  vi.stubGlobal('document', { hidden: false, addEventListener: on, removeEventListener: on });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a room’s frames', () => {
  it('a fan on: 30 a second; under a sheet (paused) none, none asked for, a change neither; uncovered, 30 again and `shown` (review ISL-03)', () => {
    const s = sim(), drawn: number[] = [], idles: number[] = [];
    let shown = 0;
    const loop = frameLoop({
      alive: () => true,
      frame: (t) => (drawn.push(t), { more: false, ambient: 30 }),
      idle: (t) => void idles.push(t),
      canvas: { addEventListener: on, removeEventListener: on } as unknown as HTMLCanvasElement,
      gl: 'tent',
      shown: () => void shown++,
      restored: on
    }, s.clock);
    loop.invalidate();
    s.run(2000);
    expect(drawn.length).toBeGreaterThanOrEqual(59);
    expect(drawn.length).toBeLessThanOrEqual(61);
    loop.pause(true);
    expect(loop.off()).toBe(true);
    const n = drawn.length, i = idles.length;
    s.run(2000);
    loop.invalidate(); // (a piece in, a blink, a walk heard)
    s.run(2000);
    expect([drawn.length - n, idles.length - i, s.pending(), shown]).toEqual([0, 0, 0, 0]);
    loop.pause(false);
    expect([loop.off(), shown]).toEqual([false, 1]);
    s.run(2000);
    expect(drawn.length - n).toBeGreaterThanOrEqual(59);
    expect(drawn.length - n).toBeLessThanOrEqual(61);
    loop.dispose();
  });

  /** A loop on `s`, its frames and calls counted; the page's and the canvas's listeners kept to fire. */
  function room(s: ReturnType<typeof sim>, o: { more?: () => boolean; ambient?: number; primed?: () => boolean } = {}) {
    const ev: Record<string, (() => void)[]> = {};
    const listen = (type: string, fn: () => void) => void (ev[type] ??= []).push(fn);
    vi.stubGlobal('document', { hidden: false, addEventListener: listen, removeEventListener: on });
    const n = { drawn: 0, shown: 0, restored: 0 };
    const loop = frameLoop({
      alive: () => true,
      ...(o.primed ? { primed: o.primed } : {}),
      frame: () => (n.drawn++, { more: o.more?.() ?? false, ambient: o.ambient ?? 0 }),
      idle: on,
      canvas: { addEventListener: listen, removeEventListener: on } as unknown as HTMLCanvasElement,
      gl: 'tent',
      shown: () => void n.shown++,
      restored: () => void n.restored++
    }, s.clock);
    return { loop, n, fire: (type: string) => ev[type]?.forEach((f) => f()) };
  }

  it('moving: 30 a second, never the display\'s 60; still: no frame at all and none asked for; a change: one frame', () => {
    const s = sim();
    let moving = true;
    const { loop, n } = room(s, { more: () => moving });
    loop.invalidate();
    s.run(2000);
    expect(n.drawn).toBeGreaterThanOrEqual(59);
    expect(n.drawn).toBeLessThanOrEqual(61);
    moving = false;
    s.run(100);
    const still = n.drawn;
    s.run(5000);
    expect([n.drawn - still, s.pending()]).toEqual([0, 0]);
    loop.invalidate();
    s.run(1000);
    expect(n.drawn - still).toBe(1);
    loop.dispose();
  });

  it('the first frame waits for the programs (primed) and the villagers\' models, those at most ENTRY_HOLD_MS', async () => {
    const s = sim();
    let primed = false;
    const { loop, n } = room(s, { primed: () => primed });
    loop.invalidate();
    s.run(1000);
    expect(n.drawn).toBe(0);
    primed = true;
    let loaded!: () => void;
    void loop.hold.track(new Promise<void>((r) => (loaded = r)));
    loop.invalidate();
    s.run(1000);
    expect(n.drawn).toBe(0);
    loaded();
    await Promise.resolve();
    await Promise.resolve();
    loop.invalidate();
    s.run(100);
    expect(n.drawn).toBe(1);
    loop.dispose();

    // a model that never comes: the hold's own timer draws the room anyway
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const s2 = sim(), r2 = room(s2);
    void r2.loop.hold.track(new Promise<void>(() => {}));
    r2.loop.invalidate();
    s2.run(100);
    expect(r2.n.drawn).toBe(0);
    vi.advanceTimersByTime(ENTRY_HOLD_MS + 20);
    s2.run(100);
    expect(r2.n.drawn).toBe(1);
    r2.loop.dispose();
  });

  it('shown again or its context restored: a frame and the engine\'s own; under a sheet, shown again draws nothing; a second pause changes nothing', () => {
    const s = sim();
    const { loop, n, fire } = room(s);
    loop.invalidate();
    s.run(100);
    expect(n.drawn).toBe(1);
    fire('visibilitychange');
    s.run(100);
    expect([n.drawn, n.shown]).toEqual([2, 1]);
    fire('webglcontextrestored');
    s.run(100);
    expect([n.drawn, n.restored]).toEqual([3, 1]);
    loop.pause(true);
    fire('visibilitychange');
    s.run(1000);
    expect([n.drawn, n.shown, s.pending()]).toEqual([3, 1, 0]);
    loop.pause(false);
    loop.pause(false);
    s.run(100);
    expect([n.drawn, n.shown]).toEqual([4, 2]);
    loop.dispose();
  });
});
