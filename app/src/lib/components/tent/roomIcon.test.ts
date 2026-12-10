import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The observers made, and what each watches. */
class FakeIO {
  static made: FakeIO[] = [];
  watched = new Set<Element>();
  constructor(readonly cb: (es: { target: Element; isIntersecting: boolean }[]) => void) {
    FakeIO.made.push(this);
  }
  observe(el: Element) {
    this.watched.add(el);
  }
  unobserve(el: Element) {
    this.watched.delete(el);
  }
  disconnect() {
    this.watched.clear();
  }
}

beforeEach(() => {
  vi.resetModules();
  FakeIO.made = [];
  vi.stubGlobal('IntersectionObserver', FakeIO);
});
afterEach(() => vi.unstubAllGlobals());

describe('the tray’s icons (one observer for them all)', () => {
  it('a loose icon is watched by none; the packed ones by one observer, each till it nears the view or goes', async () => {
    const { BLANK_PX, roomIcon } = await import('./roomIcon.ts');
    const img = () => ({ src: '' }) as HTMLImageElement;
    const loose = Array.from({ length: 200 }, () => img());
    for (const i of loose) roomIcon(i, 'f4081');
    expect(FakeIO.made).toHaveLength(0);
    expect(loose[0].src).toMatch(/4081/);
    const packed = Array.from({ length: 50 }, () => img());
    const uses = packed.map((i) => roomIcon(i, 'f646'));
    expect(FakeIO.made).toHaveLength(1);
    const io = FakeIO.made[0];
    expect(io.watched.size).toBe(50);
    expect(packed[0].src).toBe(BLANK_PX);
    io.cb([{ target: packed[0], isIntersecting: true }]); // near the view: cut from its pack, watched no more
    expect(io.watched.has(packed[0])).toBe(false);
    uses[1].destroy();
    expect(io.watched.size).toBe(48);
    // a loose icon given a packed code later is watched then
    roomIcon(loose[1], 'f4081').update('f646');
    expect(io.watched.size).toBe(49);
  });
});
