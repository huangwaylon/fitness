// npm run push's refusal on a red main (scripts/push.ts redLines).
import { describe, expect, it } from 'vitest';
import { redLines } from './push.ts';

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
  it('green, nothing finished, or none at all: null', () => {
    expect(redLines([run(2, 'b', 'success'), run(1, 'a', 'failure')], jobs, log)).toBeNull();
    expect(redLines([run(1, 'a', '', 'queued')], jobs, log)).toBeNull();
    expect(redLines([], jobs, log)).toBeNull();
  });
});
