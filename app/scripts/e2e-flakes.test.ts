// The flaky ledger's tally (scripts/e2e-flakes.ts).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lastChange, runnerTrouble, tally, offHistoryCounts, ownerOf } from './e2e-flakes.ts';

describe('the flaky ledger', () => {
  const entry = (key: string) => ({ key, project: 'chromium', file: `e2e/${key.split(' › ')[0]}`, line: 1, error: 'boom' });
  const run = (n: number, sha: string, keys: string[]) => ({ run: String(n), sha, workflow: 'Deploy UI', at: `2026-11-08T0${n}:00:00Z`, flaky: keys.map(entry) });
  it('quarantines a test flaky in runs of 2 commits, not 2 runs of one, nor twice in a run', () => {
    const { all, quarantined } = tally([run(1, 'a', ['a.spec.ts › x', 'a.spec.ts › y', 'a.spec.ts › y', 'a.spec.ts › z']), run(2, 'b', ['a.spec.ts › x']), run(3, 'a', ['a.spec.ts › z'])]);
    expect(all.map((t) => [t.key, t.runs.size, t.shas.size])).toEqual([['a.spec.ts › x', 2, 2], ['a.spec.ts › z', 2, 1], ['a.spec.ts › y', 1, 1]]);
    expect(quarantined.map((t) => t.key)).toEqual(['a.spec.ts › x']);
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
    const t = tally(flakes, { current });
    expect(t.all.map((q) => [q.key, q.shas.size, q.fixed])).toEqual([['a.spec.ts › x', 2, 2], ['b.spec.ts › y', 2, 0]]);
    // fixed in d instead: one flake since, not quarantined
    const later = tally(flakes, { current: (file, sha) => file !== 'e2e/a.spec.ts' || sha >= 'd' });
    expect(later.quarantined.map((q) => q.key)).toEqual(['b.spec.ts › y']);
    expect(later.all.find((q) => q.key === 'a.spec.ts › x')).toMatchObject({ fixed: 3 });
  });

  it("lastChange on a real history: a flake counts on a commit holding its spec's last change; off the history, only while that change is a snapshot", () => {
    const dir = mkdtempSync(join(tmpdir(), 'flakes-'));
    try {
      const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@users.noreply.github.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@users.noreply.github.com' };
      const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, env, encoding: 'utf8' }).trim();
      const commit = (file: string, subject: string) => {
        writeFileSync(join(dir, file), subject);
        git('add', file);
        git('commit', '-q', '-m', subject);
        return git('rev-parse', 'HEAD');
      };
      git('init', '-q', '-b', 'main');
      mkdirSync(join(dir, 'e2e'));
      const snap = commit('e2e/a.spec.ts', 'Island Fund, December 2026 to date (snapshot)');
      commit('e2e/b.spec.ts', 'e2e b: a later spec of its own');
      // (a commit rewritten away by the squash: not on this history, its objects never here)
      const gone = 'f'.repeat(40);
      const before = lastChange(dir);
      expect([before('e2e/a.spec.ts', snap), before('e2e/a.spec.ts', gone)]).toEqual([true, true]);
      // a spec never committed: counted, on the history or off it
      expect([before('e2e/none.spec.ts', snap), before('e2e/none.spec.ts', gone)]).toEqual([true, true]);
      const fix = commit('e2e/a.spec.ts', 'e2e a: the fix');
      const after = lastChange(dir);
      // the fix: a flake from before it (the snapshot's, or the old history's) no longer counts; one on it does
      expect([after('e2e/a.spec.ts', snap), after('e2e/a.spec.ts', gone), after('e2e/a.spec.ts', fix)]).toEqual([false, false, true]);
      // b's last change isn't a snapshot: off the history its flake doesn't count
      expect(after('e2e/b.spec.ts', gone)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a quarantined test's owner: its spec's last commit, never a snapshot of main's squash", () => {
    expect(ownerOf('a1b2c3d4e 2026-12-17: e2e movement: the outing may stop behind a goal tree')).toBe('a1b2c3d4e 2026-12-17: e2e movement: the outing may stop behind a goal tree');
    expect(ownerOf('fedfecc1f 2026-12-17: Island Fund, December 2026 to date (snapshot)')).toMatch(/^none after the squash/);
    expect(ownerOf('')).toBe('');
  });

  it("a flake on a commit from before main's squash counts only while its spec is unchanged since (its last change a snapshot)", () => {
    expect(offHistoryCounts('Island Fund, December 2026 to date (snapshot)')).toBe(true);
    expect(offHistoryCounts('Island Fund, November 2026 (snapshot)')).toBe(true);
    // the spec changed after the squash (a fix): the old commit predates it, its flake no longer counted
    expect(offHistoryCounts('e2e movement: the outing may stop behind a goal tree')).toBe(false);
    // no history for the file at all: as before, counted
    expect(offHistoryCounts(null)).toBe(true);
    // in the tally: a.spec's two flakes on rewritten-away commits, then the spec fixed after the squash
    const flakes = [run(1, 'old1', ['a.spec.ts › x']), run(2, 'old2', ['a.spec.ts › x'])];
    const offHistory = (subject: string) => (_file: string, _sha: string) => offHistoryCounts(subject);
    expect(tally(flakes, { current: offHistory('Island Fund, December 2026 to date (snapshot)') }).quarantined.map((q) => q.key)).toEqual(['a.spec.ts › x']);
    expect(tally(flakes, { current: offHistory('e2e a.spec: the fix') })).toMatchObject({ quarantined: [] });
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
