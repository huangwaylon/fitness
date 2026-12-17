import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FACE_H, FACE_W, drawFace } from './face.ts';

/** A 2D context that counts what it's asked (the cork's speckles are arcs) and a canvas that counts its resizes. */
const counts = { arcs: 0, sized: 0, copies: 0 };
function fakeCanvas() {
  const c = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => {
      if (k in o) return o[k as string];
      if (k === 'arc') return () => void counts.arcs++;
      if (k === 'drawImage') return () => void counts.copies++;
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return (t: string) => ({ width: t.length * 10 });
      return () => {};
    },
    set: (o, k, v) => ((o[k as string] = v), true)
  });
  let w = 300, h = 150;
  return {
    getContext: () => c,
    get width() { return w; },
    set width(v: number) { (w = v), counts.sized++; },
    get height() { return h; },
    set height(v: number) { (h = v), counts.sized++; }
  } as unknown as HTMLCanvasElement;
}

const had = (globalThis as { document?: unknown }).document;
beforeAll(() => ((globalThis as { document?: unknown }).document = { createElement: fakeCanvas }));
afterAll(() => ((globalThis as { document?: unknown }).document = had));

describe('the face drawn again (a keystroke while writing)', () => {
  it('paints the cork once, copied after; sizes the canvas once (a resize clears and may reallocate its 5.4 MB)', () => {
    const canvas = fakeCanvas(), o = { posts: [], author: () => ({ name: '', head: null }), date: () => '', empty: 'まだ なにも ないよ', redraw() {} } as unknown as Parameters<typeof drawFace>[1];
    drawFace(canvas, o);
    expect([canvas.width, canvas.height]).toEqual([FACE_W, FACE_H]);
    const first = { ...counts };
    expect(first.arcs).toBeGreaterThanOrEqual(2600);
    for (let i = 0; i < 5; i++) drawFace(canvas, o);
    expect(counts.arcs - first.arcs).toBeLessThan(10); // (the empty board's note only, no speckles)
    expect(counts.sized).toBe(4); // (the face once, the cork's own canvas once)
    expect(counts.copies).toBe(6);
  });
});
