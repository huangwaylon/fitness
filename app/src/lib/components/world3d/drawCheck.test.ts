// The user's island as the record has it (2026-11-03: the editor's afternoon, anonymised: the new pieces' ids and the
// times shifted), folded as the phones fold it, and what the 3D island draws of it ("trees or bushes are sometimes
// missing"): every plain oak and every month's bush and hedge stood invisible on the phones (their look's key, `oak`
// and `month-bush-a|b`, has no model: placeObjects made a card of 2D art the 3D island never loads), and the
// decorations' kinds were cards (the brick well floated over the campfire in front of it).
import { describe, expect, test, vi } from 'vitest';
import RECORD from '#lib/layout/record-2026-11-03.json' with { type: 'json' };
import { layoutOpOf, mergeLayout, type LayoutEntry } from '#lib/contract/layout.ts';
import { defaultLayout, layoutOf } from '#lib/layout/model.ts';
import { validate } from '#lib/layout/validate.ts';
import { placeObjects } from './objects.ts';
import { phoneDays, undrawn } from './drawCheck.ts';
import { modelBounds } from './models3d.ts';

const entries = (RECORD as Record<string, unknown>[]).map((r) => {
  const { who, ...d } = r;
  const op = layoutOpOf(d);
  return op ? ({ ...op, who } as LayoutEntry) : null;
});
/** Where the user put the museum and the shop (the live record, 2026-11-05: the editor's moves), clearing what stood
 *  there first: two oaks and four flowers off the museum's spot and a bench off its door, the campfire, its firewood and
 *  a lantern off the shop's, the other lantern moved aside. Without the shop's op it stands at its default, on ウェイ's
 *  home. */
const PLACED: LayoutEntry[] = [
  ...['oak-m1', 'ofix008', 'ofix023', 'ofix024', 'ofix025', 'ofix026', 'ofix072', 'campfire', 'lantern-4', 'ofix075'].map((id, i) => ({ who: 'A', sc: 'o', id, at: 1.8e12 + i, rm: true }) as LayoutEntry),
  { who: 'A', sc: 'o', id: 'lantern-2', at: 1.8e12 + 20, k: 'garden-lantern', x: 10, z: 47, f: 0 },
  { who: 'A', sc: 'o', id: 'museum', at: 1.8e12 + 21, k: 'museum', x: 9, z: 18, f: 0 },
  { who: 'A', sc: 'o', id: 'shop', at: 1.8e12 + 22, k: 'shop', x: 6, z: 49, f: 0 }
];
/** The record's island, the museum and the shop where the user put them. */
const record = () => {
  const m = new Map<string, LayoutEntry>();
  for (const e of entries) if (e) mergeLayout(m, e);
  for (const e of PLACED) mergeLayout(m, e);
  return layoutOf(m);
};

describe("the record's layout", () => {
  test('every op is well-formed (the kind-less ones are removals) and the fold is what the editor made', () => {
    expect(entries.every(Boolean)).toBe(true);
    const ops = entries as LayoutEntry[];
    expect(ops.filter((e) => e.sc === 'o' && !('k' in e)).every((e) => 'rm' in e && e.rm)).toBe(true);
    const l = record();
    const count = (k: string) => [...l.objects.values()].filter((o) => o.k === k).length;
    expect(l.objects.size).toBe(112); // (the museum, the shop and K.K.'s stool among them, the ten pieces they cleared gone; the old stage spot dropped)
    expect([count('oak'), count('cedar'), count('bush'), count('hedge'), count('flower')]).toEqual([2, 8, 7, 0, 52]);
    expect(validate(l).filter((i) => i.level === 'error')).toEqual([]);
  });

  test('any order folds to the same island (the merge is commutative)', () => {
    const a = layoutOf(entries as LayoutEntry[]), ops = [...(entries as LayoutEntry[])].reverse();
    const b = layoutOf(ops);
    expect([...b.objects.values()].sort((x, y) => (x.id < y.id ? -1 : 1))).toEqual([...a.objects.values()].sort((x, y) => (x.id < y.id ? -1 : 1)));
    expect(b.codes).toEqual(a.codes);
  });

  test("every oak and bush is a model on the phones, in every season (the island's scenery looks passed in)", () => {
    const l = record();
    const oak = [...l.objects.values()].find((o) => o.k === 'oak')!.id;
    for (const day of phoneDays(l, 2026)) {
      const { insts, standins } = placeObjects(l, day);
      const drawn = new Map(insts.map((i) => [i.id, i.model]));
      for (const o of l.objects.values())
        if (['oak', 'cedar', 'palm', 'bamboo', 'bush', 'hedge', 'flower'].includes(o.k)) {
          expect(drawn.get(o.id), `${o.id} (${o.k}) in ${day.season}`).toBeTruthy();
          expect(modelBounds(drawn.get(o.id)!), `${o.id}'s model`).toBeTruthy();
        }
      // (the bulletin board's card is its own DOM node's model: board.ts)
      expect(standins.map((s) => s.id).filter((id) => id !== 'board')).toEqual([]);
      // an oak in winter is NH's snowy one, the season's otherwise
      expect(drawn.get(oak)).toBe({ spring: 'oak-spring', summer: 'oak-summer', autumn: 'oak-fall', winter: 'trees/oak-winter' }[day.season]);
      // and so are the goal trees (no swap of their own: they kept the summer oak in the snow till 12-11)
      for (const g of [...l.objects.values()].filter((o) => o.k === 'goal-tree'))
        expect(drawn.get(g.id), `${g.id} in ${day.season}`).toBe(day.season === 'winter' ? 'trees/oak-winter' : drawn.get(oak));
    }
  });

  test("the brick well and the tanuki are NH's models (no card to float over the campfire in front)", () => {
    const l = record(), { insts } = placeObjects(l, phoneDays(l, 2026)[2]);
    const well = [...l.objects.values()].find((o) => o.k === 'brick-well')!;
    expect(insts.find((i) => i.id === well.id)?.model).toBe('decor/brick-well');
    expect(insts.find((i) => i.id === 'm-dfix040')?.model).toBe('decor/tanuki');
  });

  test('the consistency check finds nothing undrawn on it, nor on the default', () => {
    expect(undrawn(record(), phoneDays(record(), 2026))).toEqual([]);
    expect(undrawn(defaultLayout(), phoneDays(defaultLayout(), 2026))).toEqual([]);
  });
});

describe('the consistency check (/editor/?check)', () => {
  test('names a kind it has no idea of, and a card', () => {
    const l = layoutOf([{ sc: 'o', id: 'ogazebo1', at: 1.8e12, k: 'gazebo', x: 8, z: 20, f: 0, who: 'A' }]);
    expect(undrawn(l, phoneDays(l, 2026))).toEqual([expect.objectContaining({ id: 'ogazebo1', why: 'unknown-kind', seasons: ['spring', 'summer', 'autumn', 'winter'] })]);
    // a swap to a look with no model falls back to the kind's own model, never to nothing
    const d = defaultLayout(), oak = [...d.objects.values()].find((o) => o.k === 'oak')!;
    const { insts } = placeObjects(d, { season: 'summer', foliage: 'summer', month: 7, swaps: { [oak.id]: { key: 'trees/no-such-tree', h: 90 } } });
    expect(insts.find((i) => i.id === oak.id)?.model).toBe('oak-summer');
  });
});

describe('the buildings in winter', () => {
  test("the museum and the shop wear NH's settled snow (their -winter models) in winter, their own the rest of the year", () => {
    const d = defaultLayout();
    const day = (season: 'winter' | 'summer' | 'autumn' | 'spring') => placeObjects(d, { season, foliage: season, month: season === 'winter' ? 1 : 7 }).insts;
    const of = (season: Parameters<typeof day>[0]) => ['museum', 'shop'].map((id) => day(season).find((i) => i.id === id)?.model);
    expect(of('winter')).toEqual(['museum-winter', 'shop-winter']);
    for (const s of ['spring', 'summer', 'autumn'] as const) expect(of(s)).toEqual(['museum', 'shop']);
    for (const m of ['museum-winter', 'shop-winter']) expect(modelBounds(m), m).toBeTruthy();
  });
});

describe("winter's flowers", () => {
  test('each wears a snow cap of its own in the world (proc/snow-cap on its top), none the rest of the year', () => {
    const d = defaultLayout(), flowers = [...d.objects.values()].filter((o) => o.k === 'flower');
    const day = (season: 'winter' | 'summer') => placeObjects(d, { season, foliage: season, month: season === 'winter' ? 1 : 7 }).insts;
    const caps = day('winter').filter((i) => i.model === 'proc/snow-cap');
    expect(flowers.length).toBeGreaterThan(0);
    expect(caps.map((c) => c.id).sort()).toEqual(flowers.map((f) => `${f.id}:snow-cap`).sort());
    expect(caps.every((c) => (c.lift ?? 0) > 5 && c.scale > 1 && !!modelBounds(c.model))).toBe(true);
    expect(day('summer').some((i) => i.model === 'proc/snow-cap')).toBe(false);
  });
});

test('the phones\' days are this year\'s in Tokyo (2027 from its New Year, not 2026 for good)', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.parse('2026-12-31T15:30:00Z')); // 2027-01-01 00:30 in Tokyo
    expect(phoneDays(record()).map((d) => d.date.slice(0, 4))).toEqual(['2027', '2027', '2027', '2027']);
  } finally {
    vi.useRealTimers();
  }
});
