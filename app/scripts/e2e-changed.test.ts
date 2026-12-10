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
