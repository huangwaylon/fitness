import { describe, expect, it } from 'vitest';
import { QUIET_MS, urgentIn, waitMs } from './deploy-quiet.ts';

describe('the deploy\'s quiet window (scripts/deploy-quiet.ts)', () => {
  const now = 10 * QUIET_MS;
  it('waits till QUIET_MS after the live deployment, never more, nothing past it', () => {
    expect(waitMs({ now, liveAt: now - 5 * 60_000, urgent: false })).toBe(QUIET_MS - 5 * 60_000);
    expect(waitMs({ now, liveAt: now - QUIET_MS, urgent: false })).toBe(0);
    expect(waitMs({ now, liveAt: now - 3 * QUIET_MS, urgent: false })).toBe(0);
    expect(waitMs({ now, liveAt: now + 60_000, urgent: false }), 'a clock ahead: QUIET_MS at most').toBe(QUIET_MS);
  });
  it('urgent, or the live deployment unknown: no wait', () => {
    expect(waitMs({ now, liveAt: now - 60_000, urgent: true })).toBe(0);
    expect(waitMs({ now, liveAt: null, urgent: false })).toBe(0);
    expect(waitMs({ now, liveAt: Number.NaN, urgent: false })).toBe(0);
  });
  it('an Urgent: trailer line in any commit since the live one', () => {
    expect(urgentIn('Fix the sync queue.\n\nUrgent: rows dropped on both phones\n\nnext commit')).toBe(true);
    expect(urgentIn('a\n\nurgent: yes')).toBe(true);
    expect(urgentIn('Not urgent: just docs')).toBe(false);
    expect(urgentIn('')).toBe(false);
  });
});
