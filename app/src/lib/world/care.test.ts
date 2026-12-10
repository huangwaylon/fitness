import { describe, expect, it } from 'vitest';
import { hybridsOf, HYBRID_ODDS, MAX_WEEDS, hybridFor, rockTap, weedsAt } from './care.ts';
import { digSpots, layoutSpots, useSpots } from './beach.ts';
import { DIG_SPOTS, LAWN_SPOTS as LAWN } from './world.ts';
import { defaultLayout } from '#lib/layout/model.ts';
import { mulberry32 } from '#lib/random.ts';
import { WILD } from './scene.ts';
import { assetFor } from '../components/world3d/assets.ts';

const H = 3_600_000;

describe('weeds', () => {
  it('sprout every 30–60 minutes; the lawn holds the newest three, each on its own lawn spot', () => {
    expect(weedsAt('2026-11-04', 10 * 60_000)).toHaveLength(0); // just after midnight
    for (let d = 1; d <= 20; d++) {
      const w = weedsAt(`2026-06-${String(d).padStart(2, '0')}`, 14 * H);
      expect(w).toHaveLength(MAX_WEEDS);
      expect(new Set(w.map((x) => `${x.x},${x.y}`)).size).toBe(w.length);
      for (const x of w) expect(LAWN.some(([lx, ly]) => lx === x.x && ly === x.y)).toBe(true);
      const gaps = w.slice(1).map((x, i) => x.at - w[i].at);
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(30 * 60_000), expect(g).toBeLessThanOrEqual(60 * 60_000);
    }
    expect(weedsAt('2026-11-04', 14 * H)).toEqual(weedsAt('2026-11-04', 14 * H)); // both phones
  });
  it('never sprout on a dig spot that’s showing', () => {
    const taken = new Set(DIG_SPOTS.slice(0, 2).map(([x, y]) => `${x},${y}`));
    for (let h = 2; h < 24; h++) for (const w of weedsAt('2026-11-04', h * H, undefined, taken)) expect(taken.has(`${w.x},${w.y}`)).toBe(false);
  });
  it('on the layout, never a tile from a dig spot showing or another weed (its tap area took the taps: the prod sweep 2026-11-28)', () => {
    useSpots(layoutSpots(() => defaultLayout()));
    try {
      for (let d = 1; d <= 30; d++) {
        const date = `2026-11-${String(d).padStart(2, '0')}`, digs = digSpots(date, new Set()), taken = new Set(digs.map((s) => `${s.x},${s.y}`));
        for (let h = 2; h < 24; h += 3) {
          const w = weedsAt(date, h * H, undefined, taken), out = [...digs.map((s) => [s.x, s.y]), ...w.map((x) => [x.x, x.y])];
          out.forEach(([x, y], i) => {
            for (const [a, b] of out.slice(i + 1)) expect(Math.abs(a - x) < 45 && Math.abs(b - y) < 45, `${date} ${h}h ${x},${y} by ${a},${b}`).toBe(false);
          });
        }
      }
    } finally {
      useSpots(null);
    }
  });
});

describe('hybrids', () => {
  const kind = () => 'red-roses' as const;
  it('rarely (1 in 4) a watered flower shows a hybrid of its kind the next day; nothing without watering', () => {
    let n = 0;
    for (let d = 0; d < 400; d++) {
      const date = new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
      expect(hybridFor(date, [], kind)).toBeNull();
      const h = hybridFor(date, ['fl:130:344', 'fl:10:724'], kind);
      if (!h) continue;
      n++;
      expect(['fl:130:344', 'fl:10:724']).toContain(h.id);
      expect(hybridsOf('red-roses')).toContain(h.flower);
    }
    expect(n / 400).toBeGreaterThan(HYBRID_ODDS - 0.07);
    expect(n / 400).toBeLessThan(HYBRID_ODDS + 0.07);
  });
  it('a hybrid is a rarer colour of the same kind, never its own', () => {
    expect(hybridsOf('red-roses')).not.toContain('red-roses');
    for (const h of hybridsOf('white-cosmos')) expect(h.endsWith('-cosmos')).toBe(true);
  });
  it('every wild flower has hybrids, each with its own NH model (the 3D island draws it)', () => {
    for (const k of new Set(Object.values(WILD).flat())) {
      expect(hybridsOf(k).length, k).toBeGreaterThan(0);
      for (const f of hybridsOf(k)) expect(assetFor(`flowers/${f}`)?.m, f).toBe(`flowers/${f}`);
    }
  });
});

describe('the rock', () => {
  it('a clonk; 1 in 4 a sparkle; 1 in 8 a bug crawls out', () => {
    const r = mulberry32(3);
    const n = { clonk: 0, sparkle: 0, bug: 0 };
    for (let i = 0; i < 8000; i++) n[rockTap(r)]++;
    expect(n.sparkle / 8000).toBeCloseTo(0.25, 1);
    expect(n.bug / 8000).toBeCloseTo(0.125, 1);
    expect(n.clonk).toBeGreaterThan(n.sparkle);
  });
});
