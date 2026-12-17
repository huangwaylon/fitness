// npm run push's refusal on a red main (scripts/push.ts redLines).
import { describe, expect, it } from 'vitest';
import { afterPush, redLines } from './push.ts';

describe('main red', () => {
  const run = (id: number, sha: string, conclusion: string, status = 'completed') => ({ databaseId: id, headSha: sha, status, conclusion });
  const jobs = () => ['e2e-gate (4)'];
  const log = (a: string, b: string) => `${b.slice(0, 3)} the red one\n${a.slice(0, 3)}x older`;
  it('the newest finished run failed: its jobs and the commits since the last green', () => {
    const l = redLines([run(5, 'eeeeeeeeee', '', 'in_progress'), run(4, 'dddddddddd', 'cancelled'), run(3, 'cccccccccc', 'failure'), run(2, 'bbbbbbbbbb', 'failure'), run(1, 'aaaaaaaaaa', 'success')], jobs, log)!;
    expect(l[0]).toBe('push: main is red: Deploy UI run 3 on ccccccccc failed (e2e-gate (4))');
    expect(l[1]).toContain('since the last green run (aaaaaaaaa)');
    expect(l.slice(2, 4)).toEqual(['    ccc the red one', '    aaax older']);
  });
  it("a dispatched run counts as a push's (Kalori's deploys, a redeploy); other events don't", () => {
    const ev = (r: ReturnType<typeof run>, event: string) => ({ ...r, event });
    expect(redLines([ev(run(3, 'cccccccccc', 'failure'), 'workflow_dispatch'), ev(run(2, 'bbbbbbbbbb', 'success'), 'push')], jobs, log)![0]).toBe('push: main is red: Deploy UI run 3 (dispatched) on ccccccccc failed (e2e-gate (4))');
    expect(redLines([ev(run(3, 'cccccccccc', 'failure'), 'pull_request'), ev(run(2, 'bbbbbbbbbb', 'success'), 'workflow_dispatch')], jobs, log)).toBeNull();
  });
  it('green, nothing finished, or none at all: null', () => {
    expect(redLines([run(2, 'b', 'success'), run(1, 'a', 'failure')], jobs, log)).toBeNull();
    expect(redLines([run(1, 'a', '', 'queued')], jobs, log)).toBeNull();
    expect(redLines([], jobs, log)).toBeNull();
  });
});

describe('a failed push', () => {
  it("git's own line for main says main moved: again; the hook refusing (a red check), whatever its output quotes: never again", () => {
    // (git 2.50's porcelain: "!<tab>local:remote<tab>[summary] (reason)", as this push got on 12-17)
    expect(afterPush('To github.com:waymu/fitness.git\n!\tHEAD:refs/heads/main\t[remote rejected] (cannot lock ref \'refs/heads/main\': is at 1532 but expected 55bc)\nDone\n')).toBe('again');
    expect(afterPush('!\tHEAD:refs/heads/main\t[rejected] (fetch first)\nDone\n')).toBe('again');
    expect(afterPush('!\trefs/heads/x:refs/heads/main\t[rejected] (non-fast-forward)\n')).toBe('again');
    // (a failed hook: its own output only, no ref line; 12-17's retry re-ran a red verify or e2e when main had moved meanwhile)
    expect(afterPush('pre-push: npm run verify -- --push in app/\nred   e2e        212.4s\npre-push: verify is red, nothing pushed\n')).toBe('refused');
    expect(afterPush('')).toBe('refused');
    // a red push.test or prePush.test in the hook: verify prints the step whole, vitest's frame quoting the words
    expect(afterPush("FAIL  scripts/push.test.ts\n     31|     expect(afterPush('!\\tHEAD:refs/heads/main\\t[rejected] (fetch first)\\n')).toBe('again');\n")).toBe('refused');
    expect(afterPush('    // a new branch, and onto main (the push itself then fails as non-fast-forward: npm run push rebases)\nerror: cannot lock ref in a fetch\n')).toBe('refused');
    // a refusal a rebase can't fix: a rule, a protected branch, another ref
    expect(afterPush('!\tHEAD:refs/heads/main\t[remote rejected] (push declined due to repository rule violations)\n')).toBe('refused');
    expect(afterPush('!\tHEAD:refs/heads/other\t[rejected] (fetch first)\n')).toBe('refused');
  });
});
