// The gate's changed specs (scripts/e2e-changed.ts).
import { describe, expect, it } from 'vitest';
import { changedSpecs } from './e2e-changed.ts';

describe('the changed specs', () => {
  it('spec files only, under app/e2e/, as e2e/… paths, once each, sorted', () => {
    expect(changedSpecs(['app/e2e/b.spec.ts', 'app/e2e/island.ts', 'app/src/x.ts', 'app/e2e/a.spec.ts', 'app/e2e/b.spec.ts', 'app/e2e/sub/c.spec.ts'])).toEqual(['e2e/a.spec.ts', 'e2e/b.spec.ts']);
  });
  it('a sweep over the cap: none', () => {
    const files = Array.from({ length: 9 }, (_, i) => `app/e2e/s${i}.spec.ts`);
    expect(changedSpecs(files)).toEqual([]);
    expect(changedSpecs(files.slice(0, 8))).toHaveLength(8);
  });
});

describe('the WebKit lane budget', () => {
  it('cheapest first while the sum fits; a dear one skipped, cheaper after it still taken', async () => {
    const { withinBudget } = await import('./e2e-changed.ts');
    const cost = (s: string) => ({ a: 50, b: 200, c: 90, d: 10 })[s] ?? 0;
    expect(withinBudget(['a', 'b', 'c', 'd'], cost, 150)).toEqual(['d', 'a', 'c']);
    expect(withinBudget(['b'], cost, 150)).toEqual([]);
  });
});
