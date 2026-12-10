// The pre-push e2e's specs (scripts/verifyE2e.ts): the push's changed specs, then the ones named after its files,
// cheapest first within ~3 minutes.
import { describe, expect, it } from 'vitest';
import { changedSpecs, namedSpecs, pickSpecs, specCost } from './verifyE2e.ts';

const specs = ['e2e/fishing3d.spec.ts', 'e2e/fishing3d-catch.spec.ts', 'e2e/fish.spec.ts', 'e2e/hud-menu.spec.ts', 'e2e/money-app.spec.ts', 'e2e/money.spec.ts', 'e2e/island.spec.ts'];
const cost = (ms: Record<string, number>) => (s: string) => ms[s] ?? 30_000;

describe('changedSpecs', () => {
  it('the spec files the push changed or added that exist at its commit, app-relative', () => {
    expect(changedSpecs(['app/e2e/money.spec.ts', 'app/e2e/gone.spec.ts', 'app/e2e/island.ts', 'app/src/a.ts', 'docs/x.spec.ts'], specs)).toEqual(['e2e/money.spec.ts']);
  });
});

describe('namedSpecs', () => {
  it('a src or e2e helper file → the specs its kebab-cased stem begins', () => {
    expect(namedSpecs(['app/src/lib/fish/fishing3d.ts'], specs).sort()).toEqual(['e2e/fishing3d-catch.spec.ts', 'e2e/fishing3d.spec.ts']);
    expect(namedSpecs(['app/src/lib/components/HudMenu.svelte'], specs)).toEqual(['e2e/hud-menu.spec.ts']);
    expect(namedSpecs(['app/src/lib/money/moneyApp.svelte.ts'], specs)).toEqual(['e2e/money-app.spec.ts']);
    expect(namedSpecs(['app/e2e/island.ts'], specs)).toEqual(['e2e/island.spec.ts']);
  });

  it('not for stems under 4 characters, tests, specs, or files outside src/ and e2e/', () => {
    expect(namedSpecs(['app/src/lib/hud.ts', 'app/src/lib/fishing3d.test.ts', 'app/e2e/money.spec.ts', 'app/scripts/island.ts', 'app/static/money.json'], specs)).toEqual([]);
  });
});

describe('specCost', () => {
  it('a spec’s tests summed; a spec with none, a guess', () => {
    const c = specCost({ 'fish.spec.ts › a': 1000, 'fish.spec.ts › b': 2500, 'money.spec.ts › c': 4000 });
    expect(c('e2e/fish.spec.ts')).toBe(3500);
    expect(c('e2e/new.spec.ts')).toBe(30_000);
  });
});

describe('pickSpecs', () => {
  it('nothing for a push outside app/src and app/e2e', () => {
    expect(pickSpecs(['app/scripts/verify.ts', 'docs/ops/testing.md', 'app/static/island.json'], specs, cost({}))).toEqual({ specs: [], ms: 0, left: [] });
  });

  it('the changed specs first, then the named ones, each cheapest first', () => {
    const c = cost({ 'e2e/money.spec.ts': 50_000, 'e2e/island.spec.ts': 10_000, 'e2e/fishing3d.spec.ts': 5_000, 'e2e/fishing3d-catch.spec.ts': 2_000 });
    expect(pickSpecs(['app/e2e/money.spec.ts', 'app/e2e/island.spec.ts', 'app/src/lib/fishing3d.ts'], specs, c)).toEqual({
      specs: ['e2e/island.spec.ts', 'e2e/money.spec.ts', 'e2e/fishing3d-catch.spec.ts', 'e2e/fishing3d.spec.ts'], ms: 67_000, left: []
    });
  });

  it('within the budget, the first always taken; a named spec also changed runs once, as changed', () => {
    const c = cost({ 'e2e/money.spec.ts': 200_000, 'e2e/money-app.spec.ts': 1_000 });
    expect(pickSpecs(['app/e2e/money.spec.ts', 'app/src/money.ts'], specs, c)).toEqual({ specs: ['e2e/money.spec.ts'], ms: 200_000, left: ['e2e/money-app.spec.ts'] });
    const d = cost({ 'e2e/fishing3d.spec.ts': 100_000, 'e2e/fishing3d-catch.spec.ts': 90_000, 'e2e/hud-menu.spec.ts': 70_000 });
    expect(pickSpecs(['app/src/fishing3d.ts', 'app/src/hudMenu.ts'], specs, d)).toEqual({ specs: ['e2e/hud-menu.spec.ts', 'e2e/fishing3d-catch.spec.ts'], ms: 160_000, left: ['e2e/fishing3d.spec.ts'] });
  });
});
