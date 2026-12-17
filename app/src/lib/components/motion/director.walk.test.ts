// director.svelte.ts walkTo: each segment on the walk's own clock, from its start. A segment's timer that fires late
// (a busy main thread, a stepped test clock) has the feet where the walk has them by then; it stamped the firing's
// time before, so a phone that watched fell behind one that jumped to the schedule (e2e/ambient-sync, 12-17).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { livePos, place, walkTo } from './director.svelte.ts';

let clock = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  clock = 0;
  place('visitor', 0, 0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('walkTo: the segments on the walk’s clock', () => {
  it('a segment begun late is where the walk has it by then; on time, from its start', () => {
    // two segments of 100u, 1000 ms each: the second due at 1000
    walkTo('visitor', [[100, 0], [100, 100]], { ms: 2000, from: [0, 0] });
    expect(livePos('visitor')).toEqual([0, 0]);
    clock = 500;
    expect(livePos('visitor')).toEqual([50, 0]);
    // the second segment's timer fires 500 ms late: halfway down it at once, not at its start
    clock = 1500;
    vi.advanceTimersByTime(1000);
    expect(livePos('visitor')).toEqual([100, 50]);
    clock = 2000;
    expect(livePos('visitor')).toEqual([100, 100]);
  });

  it('on time: the second segment from its start', () => {
    walkTo('visitor', [[100, 0], [100, 100]], { ms: 2000, from: [0, 0] });
    clock = 1000;
    vi.advanceTimersByTime(1000);
    expect(livePos('visitor')).toEqual([100, 0]);
    clock = 1250;
    expect(livePos('visitor')).toEqual([100, 25]);
  });
});
