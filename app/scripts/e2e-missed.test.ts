// What the gate missed (scripts/e2e-missed.ts).
import { describe, expect, it } from 'vitest';
import { failedSpecs, missed, rulesFor } from './e2e-missed.ts';

describe('what the gate missed', () => {
  const report = (tests: [string, string[]][]) => ({
    suites: [{ title: '', suites: tests.map(([file, results]) => ({ title: file, specs: [{ title: 't', file, line: 1, tests: [{ projectName: 'chromium', results: results.map((status) => ({ status })) }] }] })) }]
  });
  it('a spec with a test that never passed, not one passing on its retry, nor a skip', () => {
    const r = report([['a.spec.ts', ['failed', 'failed']], ['b.spec.ts', ['failed', 'passed']], ['c.spec.ts', ['skipped']], ['d.spec.ts', ['timedOut']]]);
    expect(failedSpecs([r])).toEqual(['a.spec.ts', 'd.spec.ts']);
  });

  it("the failed specs that weren't in the gate's plan", () => {
    expect(missed(['a.spec.ts', 'd.spec.ts'], ['e2e/a.spec.ts', 'e2e/boot.spec.ts'])).toEqual(['d.spec.ts']);
  });

  it("each changed source directory's impact.json rule to the missed specs", () => {
    expect(rulesFor(['decor.spec.ts', 'gym.spec.ts'], ['src/lib/components/layoutEdit/PlanStage.svelte', 'src/lib/components/layoutEdit/IslandEdit.svelte', 'src/lib/x.test.ts', 'static/a.webp'])).toEqual(['["src/lib/components/layoutEdit/**", ["decor","gym"]],']);
  });
});
