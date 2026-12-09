// The island's water as the 3D island reads it (world3d/waterAt.ts islandWaters): the sea's level, a pond put down's
// own water and bed, and what a line passes over.
import { describe, expect, it } from 'vitest';
import { defaultLayout, withChanges } from '#lib/layout/model.ts';
import { fieldOf, SEA_Y } from '#lib/layout/height.ts';
import { pondOval, pondPlaces } from '#lib/layout/ponds.ts';
import { islandWaters } from './waterAt.ts';
import { POND_Y } from './pond.ts';

describe('islandWaters', () => {
  const base = defaultLayout();

  it("the sea's level over a seabed; dry ground isn't water, and a line passes over the higher of the two", () => {
    const f = fieldOf(base);
    let sea: [number, number] | null = null;
    for (let z = 0; z < 5000 && !sea; z += 30) for (let x = -300; x < 700 && !sea; x += 30) if (f.surfaceAt(x, z) === 'sea') sea = [x, z];
    expect(sea).not.toBeNull();
    const [x, z] = sea!;
    const deep = islandWaters(() => base, () => -10);
    expect(deep.waterY(x, z)).toBeCloseTo(SEA_Y + 0.2);
    expect(deep.isWater(x, z)).toBe(true);
    expect(deep.bedY(x, z)).toBe(-10);
    expect(deep.overOf(x, z)).toBeCloseTo(SEA_Y + 0.2);
    // ground above the sea's surface: no water there
    const high = islandWaters(() => base, () => 50);
    expect(high.isWater(x, z)).toBe(false);
    expect(high.overOf(x, z)).toBe(50);
  });

  it("a pond put down: its water POND_Y over the grass it stands on, its bed under that, read from the layout at each call", () => {
    let l = base;
    const w = islandWaters(() => l, () => 3);
    l = withChanges(base, { set: [{ id: 'p1', k: 'pond', x: 8, z: 20, f: 0 }] });
    const o = pondOval(pondPlaces(l)[0]);
    expect(w.waterY(o.x, o.z)).toBeCloseTo(3 + POND_Y + 0.2);
    expect(w.bedY(o.x, o.z)).toBeCloseTo(3 + POND_Y - 0.4);
    expect(w.isWater(o.x, o.z)).toBe(true);
    // past its rim: the ground again
    expect(w.bedY(o.x + o.rx + 30, o.z)).toBe(3);
  });
});
