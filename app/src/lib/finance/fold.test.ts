// The money's state on a phone (lib/finance/fold.ts): the record's rows with this phone's events over them, the
// unsent entries, and the /money app's copy merged a row a slot.
import { describe, expect, it } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';
import { finFold, finRowsOf, mergeFinRows } from './fold.ts';

const ent = (id: string, o: Record<string, unknown> = {}) => ({ id, k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '食費', ...o });
const row = (at: string, type: string, data: unknown): EventRow => [at, 'A', `ev-${at}`, type as EventRow[3], typeof data === 'string' ? data : JSON.stringify(data)];

describe('finFold', () => {
  const rows = [row('2026-11-01T00:00:00.000Z', 'tally', { date: '2026-11-01' }), row('2026-11-02T00:00:00.000Z', 'fin_e', ent('a')), row('2026-11-02T00:00:01.000Z', 'fin_e', 'not json')];
  it('reads only the money’s rows (a row not JSON counted bad), then the events over them in order', () => {
    expect(finRowsOf(rows).map((r) => r.type)).toEqual(['fin_e', 'fin_e']);
    const { ledger, pending } = finFold(rows, [
      { id: 'q1', type: 'fin_e', data: ent('a', { amt: 2000 }), ackedAt: 5 },
      { id: 'q2', type: 'fin_e', data: ent('b') },
      { id: 'q3', type: 'tally', data: {} }
    ]);
    expect(ledger.all.get('a')?.amt).toBe(2000);
    expect([...ledger.all.keys()].sort()).toEqual(['a', 'b']);
    expect(ledger.bad).toBe(1);
    // the unacked entry is on its way; an acked one isn't
    expect([...pending]).toEqual(['b']);
  });
  it('the demo’s events are never "saving" (never sent)', () => {
    expect(finFold(rows, [{ id: 'q2', type: 'fin_e', data: ent('b') }], true).pending.size).toBe(0);
  });
  it('the same money rows and money events: the very same answer (an island change elsewhere checks nothing again)', () => {
    const q = { id: 'q2', type: 'fin_e', data: ent('b') };
    const a = finFold(rows, [q]);
    // another row elsewhere (a new array), another non-money event: the same objects back
    const b = finFold([...rows, row('2026-11-03T00:00:00.000Z', 'tally', { date: '2026-11-03' })], [q, { id: 'q9', type: 'tally', data: {} }]);
    expect(b).toBe(a);
    expect(b.ledger).toBe(a.ledger);
    // its ack, a new money row or op: a new answer, the queued op still over the record's
    const acked = finFold(rows, [{ ...q, ackedAt: 1 }]);
    expect(acked).not.toBe(a);
    expect(acked.pending.size).toBe(0);
    const more = finFold([...rows, row('2026-11-03T00:00:00.000Z', 'fin_e', ent('c'))], [q]);
    expect([...more.ledger.all.keys()].sort()).toEqual(['a', 'b', 'c']);
    // the record's own ledger isn't changed by the ops laid over it
    expect([...finFold(rows, []).ledger.all.keys()]).toEqual(['a']);
    expect(finFold(rows, []).ledger.all.get('a')?.amt).toBe(1000);
  });
});

describe('mergeFinRows', () => {
  it('a row a slot (type and data id), the newer kept; the others dropped', () => {
    const a1 = row('2026-11-01T00:00:00.000Z', 'fin_e', ent('a')), b = row('2026-11-01T00:00:01.000Z', 'fin_e', ent('b'));
    const a2 = row('2026-11-02T00:00:00.000Z', 'fin_e', ent('a', { del: 1 })), t = row('2026-11-02T00:00:01.000Z', 'fin_t', { id: 'a' });
    const merged = mergeFinRows([a1, b], [a2, t, row('2026-11-03T00:00:00.000Z', 'tally', {}), row('2026-11-03T00:00:00.000Z', 'fin_e', 'x')]);
    expect(merged).toEqual([b, a2, t]);
  });
});
