import { describe, expect, it } from 'vitest';
import { CHEST_Y, HAND_Y, THROW_RANGE, arcAt, nearest, throwArc, type Block } from './snowThrow.ts';

const flat = () => 0;
const from = [0, HAND_Y, 0] as const;
const at = (x: number, y = CHEST_Y) => [x, y, 0] as const;
/** The arc's lowest clearance over `top` across [x0, x1] (u). */
function clearance(b: readonly [number, number, number], lift: number, x0: number, x1: number, top: number): number {
  let low = Infinity;
  for (let k = 0; k <= 1; k += 0.01) {
    const [x, y] = arcAt(from, b, lift, k);
    if (x >= x0 && x <= x1) low = Math.min(low, y - top);
  }
  return low;
}

describe('throwArc', () => {
  it('lobs over an open lawn, a little higher and longer the farther', () => {
    const near = throwArc(from, at(90), flat, []), far = throwArc(from, at(230), flat, []);
    expect(near).toMatchObject({ ok: true, lift: 16.2, ms: 585 });
    expect(far).toMatchObject({ ok: true, ms: 795 });
    expect(far.ok && far.lift).toBeCloseTo(41.4);
    // (the flight held within 500–800 ms)
    expect(throwArc(from, at(10), flat, [])).toMatchObject({ ok: true, lift: 12, ms: 500 });
  });

  it('is out of range past THROW_RANGE', () => {
    expect(throwArc(from, at(THROW_RANGE + 1), flat, [])).toMatchObject({ ok: false, why: 'far' });
    expect(throwArc(from, at(THROW_RANGE), flat, []).ok).toBe(true);
  });

  it('rises just enough to clear a building or a fence between, by the clearance', () => {
    const museum: Block = { x0: 60, x1: 160, z0: -60, z1: 60, top: 117 };
    const a = throwArc(from, at(220), flat, [museum]);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.lift).toBeGreaterThan(90);
    expect(clearance(at(220), a.lift, 60, 160, 117)).toBeGreaterThanOrEqual(5.5);
    expect(clearance(at(220), a.lift, 60, 160, 117)).toBeLessThan(10);
    const fence: Block = { x0: 55, x1: 65, z0: -15, z1: 15, top: 30 };
    const f = throwArc(from, at(120), flat, [fence]);
    expect(f.ok && f.lift).toBeCloseTo(22, 0);
    // a block off the line changes nothing
    expect(throwArc(from, at(120), flat, [{ ...fence, z0: 40, z1: 60 }])).toEqual(throwArc(from, at(120), flat, []));
  });

  it('is blocked by something tall right in front', () => {
    const cedar: Block = { x0: 15, x1: 45, z0: -15, z1: 15, top: 140 };
    expect(throwArc(from, at(150), flat, [cedar])).toMatchObject({ ok: false, why: 'blocked' });
  });

  it('follows the ground up a cliff tier', () => {
    const tier = (x: number) => (x > 100 ? 40 : 0);
    const a = throwArc(from, at(160, CHEST_Y + 40), tier, []);
    expect(a.ok).toBe(true);
    if (a.ok) expect(clearance(at(160, CHEST_Y + 40), a.lift, 101, 150, 40)).toBeGreaterThanOrEqual(5.5);
  });

  it('arcAt runs from hand to chest, highest at the middle', () => {
    expect(arcAt(from, at(100), 20, 0)).toEqual([0, HAND_Y, 0]);
    expect(arcAt(from, at(100), 20, 1)).toEqual([100, CHEST_Y, 0]);
    expect(arcAt(from, at(100), 20, 0.5)[1]).toBe((HAND_Y + CHEST_Y) / 2 + 20);
  });
});

describe('nearest', () => {
  it('the closest within reach, else none', () => {
    const list = [{ id: 'a', x: 200, z: 0 }, { id: 'b', x: 0, z: 120 }, { id: 'c', x: 300, z: 0 }];
    expect(nearest([0, 0], list)?.id).toBe('b');
    expect(nearest([0, 0], [list[2]])).toBeNull();
  });
});
