import { describe, expect, it } from 'vitest';
import { awakeWhileTesting } from './e2e-awake.ts';

describe('the display kept awake for a local run (e2e-awake.ts)', () => {
  it('only on a Mac, never in CI nor from a worker', () => {
    expect(awakeWhileTesting({ CI: '1' }, 'darwin')).toBe(false);
    expect(awakeWhileTesting({ TEST_WORKER_INDEX: '0' }, 'darwin')).toBe(false);
    expect(awakeWhileTesting({}, 'linux')).toBe(false);
  });
});
