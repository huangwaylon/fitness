// The relay's clock as the socket measures it (liveClock.ts): a welcome keeps the pings' measure while it fits the
// welcome's own bounds (a reconnect never moves a game's clock), else its guess; a pong's sample in, the best one wins.
import { describe, expect, it } from 'vitest';
import { atWelcome, withPong } from './liveClock.ts';

describe('the relay clock', () => {
  it("a welcome: no samples, its guess (t − heard); samples within its bounds (± 250 ms slack, up to the socket's age) kept", () => {
    expect(atWelcome([], 10_000, 4_000, 3_000)).toEqual({ offset: 6_000, samples: [] });
    const s = [{ rtt: 80, off: 6_400 }, { rtt: 40, off: 6_900 }];
    // bounds: 6,000 − 250 … 6,000 + 1,000 + 250: the best (rtt 40) at 6,900 holds
    expect(atWelcome(s, 10_000, 4_000, 3_000)).toEqual({ offset: 6_900, samples: s });
    // the device's clock moved: outside, the guess and no samples
    expect(atWelcome(s, 10_000, 4_000, 3_900)).toEqual({ offset: 6_000, samples: [] });
    expect(atWelcome([{ rtt: 10, off: 5_700 }], 10_000, 4_000, 3_000)).toEqual({ offset: 6_000, samples: [] });
  });

  it("a pong: its sample in, the last 8 kept, the shortest round trip's offset", () => {
    let c = { offset: 0, samples: [] as { rtt: number; off: number }[] };
    for (let i = 0; i < 10; i++) c = withPong(c.samples, 100 - i, 1_000 + i);
    expect(c.samples).toHaveLength(8);
    expect(c.offset).toBe(1_009);
    expect(withPong(c.samples, 500, 9_999).offset, 'a slow one never wins').toBe(1_009);
    expect(withPong([{ rtt: 90, off: 1 }, { rtt: 30, off: 2 }], 60, 3).offset).toBe(2);
  });
});
