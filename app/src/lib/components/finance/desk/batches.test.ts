import { describe, expect, it } from 'vitest';
import { finEntryOf, finNet, type FinEntry } from '#lib/contract/finance.ts';
import { BATCH_MAX, cellEdit, changed, cleanBatch, editBatch, eventsOf, inverseOf, planBulk, same, stalePlan, withKind, type Batch } from './batches.ts';
import { wire } from '../finWire.ts';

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

describe('a cell typed into', () => {
  const cfg = { split: { A: 8000, B: 5000 } };
  it('refuses what the record would: a date off the calendar, an amount outside 1…1億 yen, a share outside 0–100', () => {
    expect(cellEdit(e('a'), 'd', '2026-02-30', cfg)).toHaveProperty('error');
    expect(cellEdit(e('a'), 'd', '2028-02-29', cfg)).toMatchObject({ d: '2028-02-29' });
    expect(cellEdit(e('a'), 'amt', '100,000,001', cfg)).toHaveProperty('error');
    expect(cellEdit(e('a'), 'amt', '0', cfg)).toHaveProperty('error');
    expect(cellEdit(e('a'), 'amt', '¥100,000,000', cfg)).toMatchObject({ amt: 100_000_000 });
    expect(cellEdit(e('a'), 'ps', '101', cfg)).toHaveProperty('error');
    expect(cellEdit(e('a', { payer: 'B' }), 'ps', '0', cfg)).toMatchObject({ ps: 10_000 });
    expect(cellEdit(e('a'), 'ps', '100', cfg)).toMatchObject({ ps: 10_000 });
    expect(cellEdit(e('a', { payer: 'B' }), 'ps', '33.33', cfg)).toMatchObject({ ps: 6667 });
  });
  it('every accepted edit is an entry the record reads', () => {
    for (const [col, v] of [['d', '2026-12-31'], ['desc', ' 夕飯 '], ['cat', 'Rent'], ['payer', 'B'], ['amt', '1.234,5'], ['ps', '33'], ['k', 's']] as const) {
      const out = cellEdit(e('a'), col, v, cfg);
      expect(finEntryOf(out as unknown as Data), `${col} ${v}`).not.toBeNull();
    }
  });
  it('what a Japanese keyboard types: full-width digits, a full-width yen sign and comma', () => {
    expect(cellEdit(e('a'), 'amt', '１２００', cfg)).toMatchObject({ amt: 1200 });
    expect(cellEdit(e('a'), 'amt', '￥１，２００', cfg)).toMatchObject({ amt: 1200 });
    expect(cellEdit(e('a'), 'ps', '３０', cfg)).toMatchObject({ ps: 3000 });
  });
  it('refuses the rest: a short or impossible date, a sign or a share past two decimals or 100, nothing at all', () => {
    for (const [col, v] of [['d', '2026-1-05'], ['d', '2026-13-01'], ['d', ''], ['amt', ''], ['amt', '-500'], ['amt', '1e3'], ['ps', '-1'], ['ps', '50.555'], ['ps', ''], ['ps', '100.5']] as const)
      expect(cellEdit(e('a'), col, v, cfg), `${col} ${v}`).toHaveProperty('error');
  });
  it('a share typed into a settlement changes nothing; a payer switched keeps the payer’s share; a kind switched back takes the payer’s default', () => {
    const s = e('s', { k: 's', ps: 0 });
    expect(cellEdit(s, 'ps', '40', cfg)).toBe(s);
    expect(editBatch(s, cellEdit(s, 'ps', '40', cfg) as FinEntry, 'E', 'x')).toBeNull();
    expect(cellEdit(e('a', { ps: 7000 }), 'payer', 'B', cfg)).toMatchObject({ payer: 'B', ps: 7000 });
    expect(cellEdit(e('a', { payer: 'B', k: 's', ps: 0 }), 'k', 'x', cfg)).toMatchObject({ k: 'x', ps: 5000 });
    expect(cellEdit(e('a'), 'desc', '  夕飯  ', cfg)).toMatchObject({ desc: '夕飯' });
    expect(cellEdit(e('a'), 'cat', '', cfg)).toMatchObject({ cat: '' });
  });
});

describe('bulk changes, more', () => {
  const all = [e('a'), e('b', { payer: 'B' }), e('s', { k: 's', ps: 0, amt: 700 }), e('d', { del: 4, amt: 2000 })];
  it('a share: A’s part whoever paid, settlements left as they are and counted', () => {
    const p = planBulk(all.slice(0, 3), all, { kind: 'share', aBp: 10_000 }, 9, 'S');
    expect(p.batch.ops.map((o) => [o.after.id, o.after.ps])).toEqual([['a', 10_000], ['b', 0]]);
    expect(p.unchanged).toBe(1);
    // A takes the whole of both: B owed 500 and was owed 500, now owes nothing and is owed 1000
    expect(p.netAfter - p.netBefore).toBe(-500 - 500);
    expect(p.batch.label).toBe('分担の変更（2件）');
  });
  it('a category to 未分類 moves no balance; a restore brings the row back into it', () => {
    const c = planBulk(all, all, { kind: 'cat', cat: '' }, 9, 'C');
    expect([c.batch.ops.length, c.netAfter - c.netBefore]).toEqual([4, 0]); // (the deleted row selected too)
    const r = planBulk(all, all, { kind: 'restore' }, 9, 'R');
    expect(r.batch.ops.map((o) => o.after)).toEqual([e('d', { amt: 2000 })]);
    expect(r.unchanged).toBe(3);
    expect(r.netAfter - r.netBefore).toBe(1000);
    expect(r.destructive).toBe(false);
  });
  it('the cap counts the rows changed, not the rows selected: 257 selected with one already so is 256, one group', () => {
    const many = Array.from({ length: BATCH_MAX + 1 }, (_, i) => e(`m${i}`, i ? {} : { cat: 'Rent' }));
    const p = planBulk(many, many, { kind: 'cat', cat: 'Rent' }, 9, 'G');
    expect([p.batch.ops.length, p.tooMany]).toEqual([BATCH_MAX, false]);
    const ev = eventsOf(p.batch);
    expect(new Set(ev.map((x) => x.id)).size).toBe(BATCH_MAX);
    expect(new Set(ev.map((x) => x.group))).toEqual(new Set(['G']));
  });
  it('stale when a row was deleted or emptied since; planned again over the record, the other device’s edit kept', () => {
    const p = planBulk([e('a'), e('b')], [e('a'), e('b')], { kind: 'cat', cat: 'Rent' }, 9, 'P');
    expect(stalePlan(p, (_t, id) => (id === 'a' ? null : (e(id) as unknown as Data)))).toBe(true);
    expect(stalePlan(p, (_t, id) => (id === 'a' ? (e('a', { del: 3 }) as unknown as Data) : (e(id) as unknown as Data)))).toBe(true);
    const now = [e('a', { amt: 4321 }), e('b')];
    const again = planBulk(now, now, p.change, 10, 'P2');
    expect(again.batch.ops.map((o) => [o.after.cat, o.after.amt])).toEqual([['Rent', 4321], ['Rent', 1000]]);
    expect(stalePlan(again, (_t, id) => (now.find((x) => x.id === id) ?? null) as unknown as Data)).toBe(false);
  });
  it('⌘Z of a delete restores; of a row since removed or emptied, nothing; of a new template or the config, its own inverse', () => {
    const d = planBulk([e('a')], [e('a')], { kind: 'del' }, 9, 'D');
    expect(inverseOf(d.batch, () => d.batch.ops[0].after, 10, 'U').batch.ops[0].after).toEqual(e('a'));
    expect(inverseOf(d.batch, () => null, 10, 'U')).toMatchObject({ skipped: 1, batch: { ops: [] } });
    const t = { id: 't1', desc: '家賃', cat: 'Rent', payer: 'A', amt: 9, ps: null, months: [], day: 1, from: '2026-01', to: null };
    const add: Batch = { id: 'T', label: '定期', ops: [{ type: 'fin_t', before: null, after: t }] };
    expect(inverseOf(add, () => t, 77, 'U').batch.ops[0]).toEqual({ type: 'fin_t', before: t, after: { ...t, del: 77 } });
    const cfgOp: Batch = { id: 'C', label: '設定', ops: [{ type: 'fin_c', before: { id: 'cfg', cats: ['A'] }, after: { id: 'cfg', cats: ['A', 'B'] } }] };
    expect(inverseOf(cfgOp, () => ({ id: 'cfg', cats: ['A', 'B'] }), 1, 'U').batch.ops[0].after).toEqual({ id: 'cfg', cats: ['A'] });
  });
});

describe('what the desk sends', () => {
  it('is cleaned as the record keeps it, so its ⌘Z still finds its own row (never “changed by someone else”)', () => {
    const b = cleanBatch(editBatch(e('a'), e('a', { desc: '夕飯  with\tうめ' }), 'E', 'x')!);
    expect(b.ops[0].after.desc).toBe('夕飯 with うめ');
    // the record holds the cleaned row: the undo applies, nothing skipped
    const { skipped, batch } = inverseOf(b, () => ({ ...b.ops[0].after }), 9, 'U');
    expect(skipped).toBe(0);
    expect(batch.ops[0].after).toEqual(e('a'));
  });
  it('a bulk preview made before another device’s edit is stale (planned again, never written over it)', () => {
    const all = [e('a'), e('b')];
    const p = planBulk(all, all, { kind: 'cat', cat: 'Rent' }, 9, 'B1');
    const held = new Map<string, Data>(all.map((x) => [x.id, x as unknown as Data]));
    expect(stalePlan(p, (_t, id) => held.get(id) ?? null)).toBe(false);
    held.set('b', { ...held.get('b')!, amt: 4321 });
    expect(stalePlan(p, (_t, id) => held.get(id) ?? null)).toBe(true);
    expect(p.change).toEqual({ kind: 'cat', cat: 'Rent' });
  });
});
