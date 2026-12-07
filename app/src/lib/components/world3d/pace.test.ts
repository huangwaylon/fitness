import { describe, expect, it } from 'vitest';
import { CRIT_CALM_MS, critWant, moveFast, pace, pacer, SLOW_PX, walkFast, type PaceClock } from './pace.ts';

/** A page's clock, simulated: timers fire on time (+ `late` ms), and a rAF asked for at `t` runs on the display's next
 *  vsync (60 Hz), or at once (`atOnce`: WebKit with nothing else drawing, its first rAF after an idle spell). */
function sim(atOnce: boolean, late = 1) {
  let t = 0;
  const q: { at: number; fn: (t: number) => void; id: number; raf?: true }[] = [];
  let id = 0, lastRaf = -1e9;
  const clock: PaceClock = {
    raf(fn) {
      const vsync = Math.ceil((t + 0.01) / (1000 / 60)) * (1000 / 60);
      // (at once only after an idle spell: a rAF asked for from a rAF waits for the vsync)
      const at = atOnce && t - lastRaf > 20 ? t + 0.5 : vsync;
      q.push({ at, fn, id: ++id, raf: true });
      return id;
    },
    caf: (i) => void q.splice(q.findIndex((e) => e.id === i) >>> 0, 1),
    setTimeout(fn, ms) {
      q.push({ at: t + Math.max(0, ms) + late, fn: () => fn(), id: ++id });
      return id;
    },
    clearTimeout: (i) => void q.splice(q.findIndex((e) => e.id === i) >>> 0, 1),
    now: () => t
  };
  return {
    clock,
    run(ms: number) {
      while (q.length) {
        q.sort((a, b) => a.at - b.at);
        if (q[0].at > ms) break;
        const e = q.shift()!;
        t = e.at;
        if (e.raf) lastRaf = t;
        e.fn(t);
      }
      t = Math.max(t, ms);
    }
  };
}

describe('pacer', () => {
  it('the ambience at 30 a second, never faster, the rAF at once or at a vsync', () => {
    const bad: string[] = [];
    for (const atOnce of [false, true]) for (const late of [0, 1, 4]) {
      const s = sim(atOnce, late), drawn: number[] = [];
      const p = pacer((v) => {
        if (!p.due(v, 30)) return;
        drawn.push(v);
        p.later(30);
      }, s.clock);
      p.kick();
      s.run(6000);
      const fps = (drawn.length - 1) / ((drawn[drawn.length - 1] - drawn[0]) / 1000);
      const gaps = drawn.slice(1).map((d, i) => d - drawn[i]);
      if (Math.abs(fps - 30) > 0.3 || Math.min(...gaps) < 26) bad.push(`atOnce ${atOnce} late ${late}: ${fps.toFixed(2)} fps, min gap ${Math.min(...gaps).toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it('one display frame asked for an ambient frame, the rAF at once or at a vsync (not one early and another)', () => {
    for (const atOnce of [false, true]) for (const fps of [12, 15, 30]) {
      const s = sim(atOnce), drawn: number[] = [];
      let asked = 0;
      const raf = s.clock.raf;
      s.clock.raf = (fn) => (asked++, raf(fn));
      const p = pacer((v) => {
        if (!p.due(v, fps)) return;
        drawn.push(v);
        p.later(fps);
      }, s.clock);
      p.kick();
      s.run(5000);
      expect(asked / drawn.length, `atOnce ${atOnce} at ${fps}`).toBeLessThan(1.05);
    }
  });

  it('a kick draws on the next display frame; at the full rate every other vsync at 30', () => {
    const s = sim(false), drawn: number[] = [];
    let n = 0;
    const p = pacer((v) => {
      if (!p.due(v, 30)) return;
      drawn.push(v);
      if (++n < 30) p.kick();
    }, s.clock);
    p.kick();
    s.run(2000);
    const gaps = drawn.slice(1).map((d, i) => Math.round(d - drawn[i]));
    expect([drawn.length, [...new Set(gaps)]]).toEqual([30, [33]]);
  });

  it('the full rate at 30 wakes one display frame a frame drawn, a finger\'s kicks in between none (review 11-20 P4: 62 a second for 30)', () => {
    const bad: string[] = [];
    for (const atOnce of [false, true]) for (const late of [0, 1, 4]) {
      const s = sim(atOnce, late), drawn: number[] = [];
      let asked = 0;
      const raf = s.clock.raf;
      s.clock.raf = (fn) => (asked++, raf(fn));
      const p = pacer((v) => {
        if (!p.due(v, 30)) return;
        drawn.push(v);
        p.kick();
      }, s.clock);
      p.kick();
      // (a touchmove every 8 ms meanwhile: each a kick from outside)
      for (let t = 4; t < 3000; t += 8) {
        s.run(t);
        p.kick();
      }
      s.run(3000);
      const fps = (drawn.length - 1) / ((drawn[drawn.length - 1] - drawn[0]) / 1000);
      const gaps = drawn.slice(1).map((d, i) => d - drawn[i]);
      if (Math.abs(fps - 30) > 0.5 || Math.min(...gaps) < 26 || Math.max(...gaps) > 40 || asked / drawn.length > 1.02) bad.push(`atOnce ${atOnce} late ${late}: ${fps.toFixed(2)} fps, gaps ${Math.min(...gaps).toFixed(1)}-${Math.max(...gaps).toFixed(1)}, ${(asked / drawn.length).toFixed(2)} asked a frame`);
    }
    expect(bad).toEqual([]);
  });

  it('a kick after a frame with no cap (fps 0) is the next display frame; one inside a cap waits for its due (a timer, no display frame in between)', () => {
    const s = sim(false), drawn: number[] = [];
    let fps = 0;
    const p = pacer((v) => {
      if (p.due(v, fps)) drawn.push(v);
    }, s.clock);
    p.kick();
    s.run(20);
    p.kick();
    s.run(40);
    fps = 30;
    // (put off by due at 50: its timer to just before 67)
    p.kick();
    s.run(60);
    p.kick();
    s.run(70);
    p.kick();
    s.run(200);
    expect(drawn.map(Math.round)).toEqual([17, 33, 67, 100]);
  });

  it('a kick brings the ambience forward; stop() asks for nothing more', () => {
    const s = sim(false), drawn: number[] = [];
    const p = pacer((v) => {
      if (!p.due(v, 0)) return;
      drawn.push(v);
      p.later(30);
    }, s.clock);
    p.kick();
    s.run(20);
    p.kick();
    s.run(40);
    const early = drawn.length;
    p.stop();
    s.run(1000);
    expect([early, drawn.length, p.queued()]).toEqual([2, 2, false]);
  });

  it('asked() is a change’s frame, never the ambience’s, a slow frame’s at once too', () => {
    // (a clock by hand: a rAF waits to be run, a frame takes 25 ms)
    let t = 0, raf: ((v: number) => void) | null = null;
    const clock: PaceClock = { raf: (fn) => ((raf = fn), 1), caf: () => (raf = null), setTimeout: () => 1, clearTimeout: () => {}, now: () => t };
    const p = pacer((v) => {
      if (!p.due(v, 30)) return;
      t += 25;
      p.later(30);
    }, clock);
    const run = () => {
      const fn = raf!;
      raf = null;
      fn(t);
    };
    p.kick();
    expect(p.asked()).toBe(true);
    run();
    // (the ambience's next due within 4 ms: its display frame asked for at once)
    expect([p.queued(), p.asked()]).toEqual([true, false]);
    p.kick();
    expect(p.asked()).toBe(true);
  });
});

describe('moveFast (a critter move at the full rate or the ambience)', () => {
  const view = { vw: 390, vh: 660 };
  const at = (sx: number, sy = 300, visible = true) => ({ sx, sy, visible });
  it('a move under SLOW_PX a second on screen is ambience, whatever the flight (a dart or a hop never pauses)', () => {
    // a dart's 40 px in a second, as the darts measured at zoom 1
    expect(moveFast(1000, false, at(100), at(140), view)).toBe(false);
    expect(moveFast(1000, false, at(100), at(100 + SLOW_PX), view)).toBe(true);
  });
  it('a startled flight on screen is at the full rate; one with no time or no start to judge it by, the ambience', () => {
    expect(moveFast(1000, true, at(100), at(101), view)).toBe(true);
    expect(moveFast(800, true, null, at(101), view)).toBe(true);
    expect(moveFast(800, true, at(-300), at(-200), view)).toBe(false);
    // (a spawn's placing, a jump: the frame it's drawn in, not 200 ms of the full rate; perf review 12-07)
    expect(moveFast(0, false, at(100), at(101), view)).toBe(false);
    expect(moveFast(0, false, null, at(101), view)).toBe(false);
    // (no model yet: judged from where its itinerary starts, the caller's; with none, the ambience)
    expect(moveFast(1000, false, null, at(101), view)).toBe(false);
  });
  it('a distant walker slow on screen is ambience; at SLOW_PX or more, or not judged (a software renderer), the full rate', () => {
    expect(walkFast(SLOW_PX - 1)).toBe(false);
    expect(walkFast(SLOW_PX)).toBe(true);
    pace.slow = false;
    expect(walkFast(1)).toBe(true);
    pace.slow = true;
  });
  it('a fast move off screen (both ends past the margin, or behind the camera) is ambience', () => {
    expect(moveFast(100, false, at(-200), at(-100), view)).toBe(false);
    expect(moveFast(100, false, at(100, 300, false), at(200, 300, false), view)).toBe(false);
    expect(moveFast(100, false, at(-200), at(100), view)).toBe(true);
  });
});

describe('critWant (a critter move: the full rate, the ambient rate once untouched CRIT_CALM_MS)', () => {
  it('a dart 1 s, 14.9 s after a touch: the full rate; at 15 s and on: the ambient rate (12 fps at rest); none moving: nothing; a touch: the full rate again', () => {
    expect(CRIT_CALM_MS).toBe(15_000);
    // (a clock: the touch at 1000 ms, the frames at these times)
    let touch = 1000;
    const at = (t: number, n = 1) => critWant(n, t - touch);
    expect([at(2000), at(15_900), at(16_000), at(60_000), at(60_000, 0)]).toEqual([true, true, 'ambient', 'ambient', false]);
    touch = 60_000;
    expect([at(60_016), at(74_999), at(75_000)]).toEqual([true, true, 'ambient']);
  });
});
