import { describe, expect, it, vi } from 'vitest';
import { aimOf, followOf, tailOf, watchSpeaker } from './balloonFollow.ts';

const box = { left: 100, top: 200, right: 160, bottom: 300 };

describe('a balloon through a camera move (balloonFollow)', () => {
  it('aims where the tail does: the head from above, the feet from below, the facing edge’s upper part beside', () => {
    expect(aimOf(box, 'top')).toEqual([130, 200]);
    expect(aimOf(box, 'bottom')).toEqual([130, 300]);
    expect(aimOf(box, 'left')).toEqual([100, 224]);
    expect(aimOf(box, 'right')).toEqual([160, 224]);
  });

  it('a speaker (a box from the camera) is asked again each frame; gone, nothing', () => {
    const rect = (x: number, y: number) => ({ left: x, top: y, right: x + 60, bottom: y + 100 }) as DOMRect;
    let r = rect(100, 200);
    const speaker = { isConnected: true, getBoundingClientRect: () => r };
    const f = followOf(speaker, r, 'top');
    expect(f.aim).toEqual([130, 200]);
    r = rect(150, 180);
    expect(f.now()).toEqual([180, 180]);
    speaker.isConnected = false;
    expect(f.now()).toBeNull();
  });
});

describe('a balloon by its speaker: its tail, its watch', () => {
  it('the tail at the head from above, the upper part from beside, kept 20 px from the corners', () => {
    expect(tailOf(200, 60, box, { x: 150, y: 150, side: 'top' })).toBe(-20); // the head's middle (130), 20 left of centre
    expect(tailOf(200, 60, box, { x: 400, y: 150, side: 'top' })).toBe(-80); // (kept off the corner)
    expect(tailOf(200, 60, box, { x: 280, y: 220, side: 'right' })).toBe(4); // the upper part (224)
  });
  it('follows a move that lasts three looks; a hop, or the camera moving, doesn’t; gone, it closes; another balloon, it stops', () => {
    vi.useFakeTimers();
    try {
      const rect = (x: number) => ({ left: x, top: 200, right: x + 60, bottom: 300, width: 60 }) as DOMRect;
      let r = rect(100), held = false, live = true;
      const speaker = { isConnected: true, getBoundingClientRect: () => r }, seen = rect(100);
      const moved = vi.fn(), gone = vi.fn();
      watchSpeaker({ live: () => live, speaker: () => speaker, seen: () => seen, held: () => held, gone, moved });
      r = rect(120);
      vi.advanceTimersByTime(400);
      r = rect(100); // a hop, back
      vi.advanceTimersByTime(400);
      expect(moved).not.toHaveBeenCalled();
      r = rect(140);
      vi.advanceTimersByTime(600);
      expect(moved).toHaveBeenCalledTimes(1);
      held = true;
      vi.advanceTimersByTime(1000);
      expect(moved).toHaveBeenCalledTimes(1);
      held = false;
      speaker.isConnected = false;
      vi.advanceTimersByTime(200);
      expect(gone).toHaveBeenCalled();
      live = false;
      vi.advanceTimersByTime(1000);
      expect(gone).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
