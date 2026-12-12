// The kept intents' overdue acks (liveOutbox.ts overdue): a probe when the socket said nothing since one went, else each
// again (a burst at most), each miss a try till it's given up; a `busy` one no try.
import { describe, expect, it } from 'vitest';
import { newOut, overdue, type Out } from './liveOutbox.ts';

const O = { ackMs: 5000, burst: 2, triesMax: 3 };
const sent = (at: number, due: number, extra: Partial<Out> = {}): Out => ({ ...newOut({ kind: 'walk', to: [1, 2], c: at } as never, 1), at, due, ...extra });

describe('overdue acks', () => {
  it('not due, or never on the wire: left alone', () => {
    const box = new Map([[1, sent(100, 9_000)], [2, sent(0, Infinity)]]);
    expect(overdue(box, 5_000, 4_000, O)).toEqual({ acts: [], ask: false, capped: false });
  });

  it('nothing heard since it went: the socket asked, the entry looked at again after the verdict', () => {
    const o = sent(1_000, 4_000);
    const r = overdue(new Map([[1, o]]), 6_000, 500, O);
    expect([r.ask, r.acts, o.due, o.tries]).toEqual([true, [], 6_000 + 5_000 + 100, 0]);
  });

  it('heard since: again, a try each; the last try given up; a busy one no try; past the burst, capped', () => {
    const a = sent(1_000, 2_000), b = sent(1_000, 2_000, { tries: 2 }), c = sent(1_000, 2_000, { busy: true }), d = sent(1_000, 2_000), e = sent(1_000, 2_000);
    const r = overdue(new Map([[1, a], [2, b], [3, c], [4, d], [5, e]]), 3_000, 2_500, O);
    // (in the outbox's order, the give-up among the resends where it stood: review X9-01)
    expect(r.acts).toEqual([{ again: a }, { gone: [2, b] }, { again: c }]);
    expect([a.tries, c.tries, c.busy, r.capped]).toEqual([1, 0, false, true]);
    expect(d.tries, 'past the burst: untouched').toBe(0);
  });
});
