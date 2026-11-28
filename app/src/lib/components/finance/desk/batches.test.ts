import { describe, expect, it } from 'vitest';
import { finEntryOf, finNet, type FinEntry } from '#lib/contract/finance.ts';
import { BATCH_MAX, changed, editBatch, eventsOf, inverseOf, planBulk, same, withKind, wire, type Batch } from './batches.ts';

const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: 'x', cat: 'Dining', ...over });
type Data = Record<string, unknown>;

describe('changed', () => {
  it('sets a category, a payer, A’s share (by who paid), deletes and restores', () => {
    expect(changed(e('a'), { kind: 'cat', cat: 'Rent' }, 9)?.cat).toBe('Rent');
    expect(changed(e('a'), { kind: 'payer', payer: 'B' }, 9)?.payer).toBe('B');
    expect(changed(e('a'), { kind: 'share', aBp: 7000 }, 9)?.ps).toBe(7000);
    expect(changed(e('a', { payer: 'B' }), { kind: 'share', aBp: 7000 }, 9)?.ps).toBe(3000);
    expect(changed(e('a'), { kind: 'del' }, 9)?.del).toBe(9);
    expect(changed(e('a', { del: 5 }), { kind: 'restore' }, 9)).toEqual(e('a'));
  });
  it('is null for no change: already so, a settlement’s share, a delete of the deleted', () => {
    expect(changed(e('a'), { kind: 'cat', cat: 'Dining' }, 9)).toBeNull();
    expect(changed(e('s', { k: 's', ps: 0 }), { kind: 'share', aBp: 5000 }, 9)).toBeNull();
    expect(changed(e('a', { del: 5 }), { kind: 'del' }, 9)).toBeNull();
    expect(changed(e('a'), { kind: 'restore' }, 9)).toBeNull();
  });
  it('every change is an entry the record reads', () => {
    for (const c of [{ kind: 'cat', cat: '' }, { kind: 'payer', payer: 'B' }, { kind: 'share', aBp: 0 }, { kind: 'del' }] as const)
      expect(finEntryOf(changed(e('a'), c, 1_795_000_000_000) as unknown as Data)).not.toBeNull();
  });
});

describe('planBulk', () => {
  const all = [e('a'), e('b', { payer: 'B', amt: 3000 }), e('c', { del: 1 }), e('s', { k: 's', ps: 0, payer: 'B', amt: 500 })];
  it('previews the count and the balance before and after', () => {
    const p = planBulk([all[0], all[1]], all, { kind: 'payer', payer: 'A' }, 9, 'B1');
    expect(p.batch.ops.length).toBe(1);
    expect(p.unchanged).toBe(1);
    expect(p.netBefore).toBe(finNet(all));
    expect(p.netAfter).toBe(finNet([all[0], { ...all[1], payer: 'A' }, all[2], all[3]]));
    expect(p.netAfter - p.netBefore).toBe(3000);
    expect(p.destructive).toBe(false);
    expect(p.batch.label).toBe('支払った人の変更（1件）');
  });
  it('a delete is destructive and takes the rows out of the balance', () => {
    const p = planBulk(all, all, { kind: 'del' }, 9, 'B2');
    expect(p.destructive).toBe(true);
    expect(p.batch.ops.map((o) => o.after.id)).toEqual(['a', 'b', 's']);
    expect(p.netAfter).toBe(0);
  });
  it('refuses more than one group holds', () => {
    const many = Array.from({ length: BATCH_MAX + 1 }, (_, i) => e(`m${i}`));
    expect(planBulk(many, many, { kind: 'cat', cat: 'Rent' }, 9, 'B3').tooMany).toBe(true);
    expect(planBulk(many.slice(1), many, { kind: 'cat', cat: 'Rent' }, 9, 'B3').tooMany).toBe(false);
  });
});

describe('the events and the undo', () => {
  it('sends one group, ids the batch’s, never the import’s mark', () => {
    const b: Batch = { id: 'dkb1', label: 'x', ops: [{ type: 'fin_e', before: null, after: { ...e('a'), imp: 1 } }, { type: 'fin_e', before: null, after: e('b') as unknown as Data }] };
    const ev = eventsOf(b);
    expect(ev.map((x) => [x.id, x.group])).toEqual([['dkb1-0', 'dkb1'], ['dkb1-1', 'dkb1']]);
    expect('imp' in ev[0].data).toBe(false);
    expect(wire({ a: 1, imp: 1 })).toEqual({ a: 1 });
  });
  it('compares slot data whatever the key order, the import’s mark aside', () => {
    expect(same({ a: 1, b: [1] }, { b: [1], a: 1 })).toBe(true);
    expect(same({ a: 1, imp: 1 }, { a: 1 })).toBe(true);
    expect(same({ a: 1 }, { a: 2 })).toBe(false);
    expect(same(null, null)).toBe(true);
    expect(same(null, { a: 1 })).toBe(false);
  });
  it('inverts a bulk change over the record as it is: each row back, one edited since left alone', () => {
    const all = [e('a'), e('b'), e('c')];
    const p = planBulk(all, all, { kind: 'cat', cat: 'Rent' }, 9, 'B1');
    const now = new Map<string, Data>(p.batch.ops.map((o) => [String(o.after.id), o.after]));
    now.set('c', { ...now.get('c')!, desc: 'someone else' });
    const { batch, skipped } = inverseOf(p.batch, (_t, id) => now.get(id) ?? null, 10, 'U1');
    expect(skipped).toBe(1);
    expect(batch.ops.map((o) => o.after)).toEqual([e('a'), e('b')]);
    expect(batch.label).toBe('取り消し: カテゴリー変更（3件）');
    // and the undo of the undo is the change again
    const later = new Map<string, Data>(batch.ops.map((o) => [String(o.after.id), o.after]));
    expect(inverseOf(batch, (_t, id) => later.get(id) ?? null, 11, 'U2').batch.ops.map((o) => o.after.cat)).toEqual(['Rent', 'Rent']);
  });
  it('inverts a new entry by deleting it (never removing it) and a restore by deleting again', () => {
    const n = e('n');
    const add: Batch = { id: 'N', label: '追加', ops: [{ type: 'fin_e', before: null, after: n as unknown as Data }] };
    const inv = inverseOf(add, () => n as unknown as Data, 42, 'U').batch;
    expect(inv.ops[0].after).toEqual({ ...n, del: 42 });
    const r = planBulk([e('d', { del: 5 })], [], { kind: 'restore' }, 9, 'R');
    const back = inverseOf(r.batch, () => r.batch.ops[0].after, 50, 'U').batch;
    expect(back.ops[0].after.del).toBe(5);
  });
  it('an edit batch only when something changed; a kind switch fixes the share', () => {
    expect(editBatch(e('a'), e('a'), 'E', 'x')).toBeNull();
    expect(editBatch(e('a'), e('a', { amt: 2 }), 'E', 'x')?.ops.length).toBe(1);
    expect(withKind(e('a'), 's', { split: { A: 8000, B: 5000 } })).toMatchObject({ k: 's', ps: 0 });
    expect(withKind(e('a', { k: 's', ps: 0, payer: 'A' }), 'x', { split: { A: 8000, B: 5000 } })).toMatchObject({ k: 'x', ps: 8000 });
  });
});
