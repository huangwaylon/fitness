// e2e-report.ts on Playwright JSON reports: a run stopped at its --global-timeout (the flake hunt's 110 min), as
// Playwright 1.66 writes one (the test cut off and the rest "skipped", the run's error "Timed out waiting …").
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'e2e-report.ts');
let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});
const result = (status: string, message?: string) => ({ status, ...(message ? { error: { message } } : {}) });
const spec = (title: string, line: number, results: object[], annotations: object[] = []) => ({ title, file: 'a.spec.ts', line, tests: [{ results, annotations }] });
/** a test skipped by its own condition (test.skip(…) at run time, or test.skip(…) static), as 1.66 writes it */
const SKIP = [{ type: 'skip', description: 'not on this engine' }];
/** a report of a.spec.ts's tests, the run's own errors */
function report(specs: object[], errors: string[] = []) {
  const d = mkdtempSync(join(tmpdir(), 'e2e-report-'));
  dirs.push(d);
  const f = join(d, 'r.json');
  writeFileSync(f, JSON.stringify({ suites: [{ title: 'a.spec.ts', file: 'a.spec.ts', specs }], errors: errors.map((message) => ({ message })) }));
  return f;
}
const run = (f: string, env: Record<string, string> = {}) => {
  const r = spawnSync('node', [SCRIPT, f, 'Flaky in shard 1 (×2)'], { encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout.trim() };
};
const STOP = ['\u001b[31mTimed out waiting 6600s for the test suite to run\u001b[39m', '\u001b[31mTimed out waiting 6600s for the teardown for test suite to run\u001b[39m'];

describe('e2e-report: a run stopped at its time limit', () => {
  it('stopped, nothing failed: said with the tests not run (never started, cut off, named; not a self-skipped one), VERDICT 0, STOPPED the count', () => {
    const f = report([spec('quick', 2, [result('passed')]), spec('cut off', 3, [result('skipped')]), spec('never', 4, []), spec('webkit only', 5, [{ status: 'skipped', annotations: SKIP }], SKIP), spec('skipped at load', 6, [], SKIP)], STOP);
    const out = run(f).out;
    expect(out).toContain("**Stopped at the run's time limit (--global-timeout): 2 tests not run** (1 never started, 1 cut off).");
    expect(out).toContain('- cut off at the stop: `e2e/a.spec.ts:3` cut off');
    // (neither self-skipped one counts: at run time, nor at load with no result, the stop never reaching it: I7-01)
    expect(out).not.toContain('webkit only');
    expect(out).not.toContain('skipped at load');
    expect(run(f, { VERDICT: '1' }).code).toBe(0);
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '2' });
  });

  it("no report (the shard's setup broke): STOPPED prints nothing, exit 0; the summary still says so", () => {
    const f = join(mkdtempSync(join(tmpdir(), 'e2e-report-')), 'none.json');
    dirs.push(join(f, '..'));
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '' });
    expect(run(f).out).toContain('No report');
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
  });

  it('stopped with a test failed: VERDICT 1 (red), the failure listed', () => {
    const f = report([spec('flaky', 2, [result('passed'), result('failed', 'Error: boom')]), spec('never', 4, [])], STOP);
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
    expect(run(f).out).toContain('`e2e/a.spec.ts:2` flaky: failed 1 of 2. Error: boom');
  });

  it('not stopped: STOPPED says nothing, and a failed run with no failed test is red as before', () => {
    const f = report([spec('quick', 2, [result('passed')])], ['Error: the web server exited early']);
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '' });
    expect(run(f, { VERDICT: '1' }).code).toBe(1);
    expect(run(f).out).not.toContain('Stopped');
  });
});
