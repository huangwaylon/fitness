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
const spec = (title: string, line: number, results: object[]) => ({ title, file: 'a.spec.ts', line, tests: [{ results }] });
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
  it('stopped, nothing failed: said with the tests not run, VERDICT 0 (what ran is clean), STOPPED the count', () => {
    const f = report([spec('quick', 2, [result('passed')]), spec('cut off', 3, [result('skipped')]), spec('never', 4, [])], STOP);
    expect(run(f).out).toContain("**Stopped at the run's time limit (--global-timeout): 2 tests not run or skipped.**");
    expect(run(f, { VERDICT: '1' }).code).toBe(0);
    expect(run(f, { STOPPED: '1' })).toEqual({ code: 0, out: '2' });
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
