// The rooms' frames under a sheet (frameLoop.ts; memory idle-30fps: steady 30 while something moves, none when still,
// hidden or under a sheet): paused, no frame and none asked for; unpaused, the rest rate again (review ISL-03). On a
// simulated page clock: timers on time, a rAF at the display's next 60 Hz vsync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaceClock } from '../world3d/pace.ts';
import { frameLoop } from './frameLoop.ts';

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
});
