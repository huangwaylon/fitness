// The flaky ledger's tally (scripts/e2e-flakes.ts).
import { describe, expect, it } from 'vitest';
import { runnerTrouble, tally } from './e2e-flakes.ts';

describe('the flaky ledger', () => {
  const entry = (key: string) => ({ key, project: 'chromium', file: `e2e/${key.split(' › ')[0]}`, line: 1, error: 'boom' });
  const run = (n: number, sha: string, keys: string[]) => ({ run: String(n), sha, workflow: 'Deploy UI', at: `2026-11-08T0${n}:00:00Z`, flaky: keys.map(entry) });
  it('quarantines a test flaky in runs of 2 commits, not 2 runs of one, nor twice in a run', () => {
    const { all, quarantined } = tally([run(1, 'a', ['a.spec.ts › x', 'a.spec.ts › y', 'a.spec.ts › y', 'a.spec.ts › z']), run(2, 'b', ['a.spec.ts › x']), run(3, 'a', ['a.spec.ts › z'])]);
    expect(all.map((t) => [t.key, t.runs.size, t.shas.size])).toEqual([['a.spec.ts › x', 2, 2], ['a.spec.ts › z', 2, 1], ['a.spec.ts › y', 1, 1]]);
    expect(quarantined.map((t) => t.key)).toEqual(['a.spec.ts › x']);
  });

  it("never a gate set spec's test: held, for a warning", () => {
    const { quarantined, held } = tally([run(1, 'a', ['boot.spec.ts › x', 'a.spec.ts › x']), run(2, 'b', ['boot.spec.ts › x', 'a.spec.ts › x'])], ['boot.spec.ts']);
    expect(quarantined.map((t) => t.key)).toEqual(['a.spec.ts › x']);
    expect(held.map((t) => t.key)).toEqual(['boot.spec.ts › x']);
  });

  it('more than 5 qualifying: the worst 5 quarantined (commits, then runs, then the latest), the rest over the cap', () => {
    const keys = Array.from({ length: 7 }, (_, i) => `a.spec.ts › t${i}`);
    const t = tally([run(1, 'a', keys), run(2, 'b', keys.slice(1)), run(3, 'c', ['a.spec.ts › t6']), run(4, 'c', ['a.spec.ts › t5'])]);
    expect(t.quarantined.map((q) => q.key)).toEqual(['a.spec.ts › t5', 'a.spec.ts › t6', 'a.spec.ts › t1', 'a.spec.ts › t2', 'a.spec.ts › t3']);
    expect(t.over.map((q) => q.key)).toEqual(['a.spec.ts › t4']);
    expect(t.all.at(-1)!.key).toBe('a.spec.ts › t0');
  });

  it("counts a flake only on a commit with its spec's last change: a fix lifts it, a flake after it says so", () => {
    const flakes = [run(1, 'a', ['a.spec.ts › x', 'b.spec.ts › y']), run(2, 'b', ['a.spec.ts › x', 'b.spec.ts › y']), run(3, 'c', ['a.spec.ts › x']), run(4, 'd', ['a.spec.ts › x'])];
    // a.spec.ts changed in c: a and b came before it; b.spec.ts never changed in the window
    const current = (file: string, sha: string) => file !== 'e2e/a.spec.ts' || sha >= 'c';
    const t = tally(flakes, [], { current });
    expect(t.all.map((q) => [q.key, q.shas.size, q.fixed])).toEqual([['a.spec.ts › x', 2, 2], ['b.spec.ts › y', 2, 0]]);
    // fixed in d instead: one flake since, not quarantined
    const later = tally(flakes, [], { current: (file, sha) => file !== 'e2e/a.spec.ts' || sha >= 'd' });
    expect(later.quarantined.map((q) => q.key)).toEqual(['b.spec.ts › y']);
    expect(later.all.find((q) => q.key === 'a.spec.ts › x')).toMatchObject({ fixed: 3 });
  });

  it("a shard that mostly broke, or 10 flaky at once, is the runner's: left out of the tally", () => {
    const many = Array.from({ length: 10 }, (_, i) => `a.spec.ts › m${i}`);
    const sick = { ...run(2, 'b', ['a.spec.ts › x']), total: 6, failed: 3 };
    const t = tally([run(1, 'a', ['a.spec.ts › x']), sick, run(3, 'c', many), run(4, 'd', many.slice(0, 9))]);
    expect(t.runner.map((l) => l.run)).toEqual(['2', '3']);
    expect(t.quarantined).toEqual([]);
    expect(t.all.find((q) => q.key === 'a.spec.ts › x')!.shas.size).toBe(1);
    expect(runnerTrouble({ ...run(5, 'e', ['a.spec.ts › x']), total: 100, failed: 2 })).toBe(false);
  });
});
