import { describe, expect, it } from 'vitest';
import { finEntryOf, finNet, type FinEntry, type FinLogRow } from '#lib/contract/finance.ts';
import { sameData } from '#lib/contract/sameData.ts';
import { finBankOf, pendingOf } from '#lib/contract/finBank.ts';
import { BATCH_MAX, changed, cleanBatch, eventsOf, gridBatch, inverseOf, inverseOps, logOps, opBatch, planBulk, stalePlan, undoRun, type Batch } from './batches.ts';

const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: 'x', cat: 'Dining', ...over });
type Data = Record<string, unknown>;

describe('changed', () => {
  it('sets a category, a payer, A’s share (by who paid), deletes and restores', () => {
    expect(changed(e('a'), { kind: 'cat', cat: 'Rent' }, 9)?.cat).toBe('Rent');
    expect(changed(e('a'), { kind: 'payer', payer: 'B' }, 9)?.payer).toBe('B');
    expect(changed(e('a'), { kind: 'share', bp: 7000 }, 9)?.ps).toBe(7000);
    expect(changed(e('a', { payer: 'B' }), { kind: 'share', bp: 3000 }, 9)?.ps).toBe(3000);
    expect(changed(e('a'), { kind: 'del' }, 9)?.del).toBe(9);
    expect(changed(e('a', { del: 5 }), { kind: 'restore' }, 9)).toEqual(e('a'));
  });
  it('is null for no change: already so, a settlement’s share, a delete of the deleted', () => {
    expect(changed(e('a'), { kind: 'cat', cat: 'Dining' }, 9)).toBeNull();
    expect(changed(e('s', { k: 's', ps: 0 }), { kind: 'share', bp: 5000 }, 9)).toBeNull();
    expect(changed(e('a', { del: 5 }), { kind: 'del' }, 9)).toBeNull();
    expect(changed(e('a'), { kind: 'restore' }, 9)).toBeNull();
  });
  it('every change is an entry the record reads', () => {
    for (const c of [{ kind: 'cat', cat: '' }, { kind: 'payer', payer: 'B' }, { kind: 'share', bp: 0 }, { kind: 'del' }] as const)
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
    expect(p.batch.label).toBe('Change who paid (1)');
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
  it('sends one group, ids the batch’s', () => {
    const b: Batch = { id: 'dkb1', label: 'x', ops: [{ type: 'fin_e', before: null, after: e('a') as unknown as Data }, { type: 'fin_e', before: null, after: e('b') as unknown as Data }] };
    const ev = eventsOf(b);
    expect(ev.map((x) => [x.id, x.group])).toEqual([['dkb1-0', 'dkb1'], ['dkb1-1', 'dkb1']]);
    expect(ev.every((x) => !('base' in x))).toBe(true);
  });
  it('an edit of an entry or a recurring cost carries the slot it was made over (`base`: the record refuses it stale when that moved, LM-04); a line or a new slot none', () => {
    const was = e('a') as unknown as Data, tpl = { id: 'trent', desc: 'rent', cat: 'Rent', payer: 'B', amt: 90000, ps: 5000, months: [], day: 27, from: '2026-01', to: null };
    const b: Batch = { id: 'dkb2', label: 'x', ops: [
      { type: 'fin_e', before: was, after: { ...was, desc: 'lunch!' } },
      { type: 'fin_t', before: tpl, after: { ...tpl, amt: 95000 } },
      { type: 'fin_e', before: null, after: e('c') as unknown as Data },
      { type: 'fin_b', before: { id: 'A:sony:2026-11-28:-1000:0' }, after: { id: 'A:sony:2026-11-28:-1000:0', v: 'p' } }
    ] };
    expect(eventsOf(b).map((x) => x.base ?? null)).toEqual([was, tpl, null, null]);
  });
  it('compares slot data whatever the key order', () => {
    expect(sameData({ a: 1, b: [1] }, { b: [1], a: 1 })).toBe(true);
    expect(sameData({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameData(null, null)).toBe(true);
    expect(sameData(null, { a: 1 })).toBe(false);
    // (as JSON keeps it: a key holding undefined is none; arrays in order)
    expect(sameData({ a: 1, gone: undefined }, { a: 1 })).toBe(true);
    expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameData({ a: { b: 1, c: 2 } }, { a: { c: 2, b: 1 } })).toBe(true);
    expect(sameData([], {})).toBe(false);
    expect(sameData(undefined, null)).toBe(false);
  });
  it('inverts a bulk change over the record as it is: each row back, one edited since left alone', () => {
    const all = [e('a'), e('b'), e('c')];
    const p = planBulk(all, all, { kind: 'cat', cat: 'Rent' }, 9, 'B1');
    const now = new Map<string, Data>(p.batch.ops.map((o) => [String(o.after.id), o.after]));
    now.set('c', { ...now.get('c')!, desc: 'someone else' });
    const { batch, skipped } = inverseOf(p.batch, (_t, id) => now.get(id) ?? null, 10, 'U1');
    expect(skipped).toBe(1);
    expect(batch.ops.map((o) => o.after)).toEqual([e('a'), e('b')]);
    expect(batch.label).toBe('Undo: Change category (3)');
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
  it('one inverse over ops: a slot changed twice put back as before the first, only while it holds what the last wrote', () => {
    const a1 = e('a', { cat: 'X' }), a2 = e('a', { cat: 'Y' });
    const ops: Batch['ops'] = [{ type: 'fin_e', before: e('a') as unknown as Data, after: a1 as unknown as Data }, { type: 'fin_e', before: a1 as unknown as Data, after: a2 as unknown as Data }];
    expect(inverseOps(ops, () => a2 as unknown as Data, 1)).toEqual({ ops: [{ type: 'fin_e', before: a2, after: e('a') }], skipped: 0 });
    expect(inverseOps(ops, () => a1 as unknown as Data, 1)).toEqual({ ops: [], skipped: 1 });
    // (a bank line it made: back to its facts, pending; never removed)
    const line = { id: 'A:sony:2026-11-03:-500:0', acct: 'sony', d: '2026-11-03', yen: -500, bal: 100, memo: 'M', x: 'e1' };
    expect(inverseOps([{ type: 'fin_b', before: null, after: line }], () => ({ ...line }), 1).ops[0].after).toEqual({ id: line.id, acct: 'sony', d: '2026-11-03', yen: -500, bal: 100, memo: 'M' });
  });
  it('a run’s fin_log rows as ops, oldest first (Undo import’s), a row not JSON or of no money type left out', () => {
    const J = (v: unknown) => JSON.stringify(v);
    const rows = [
      { type: 'fin_e', before: J(e('a')), after: J(e('a', { cat: 'Y' })), seq: 9 },
      { type: 'fin_e', before: null, after: J(e('a')), seq: 3 },
      { type: 'fin_e', before: null, after: '{', seq: 4 },
      { type: 'todo', before: null, after: J({ id: 'x' }), seq: 5 }
    ];
    const ops = logOps(rows);
    expect(ops.map((o) => [o.before?.cat ?? null, o.after.cat])).toEqual([[null, 'Dining'], ['Dining', 'Y']]);
    // (made, then edited, in one run: undone means deleted, as it is now)
    expect(inverseOps(ops, () => e('a', { cat: 'Y' }) as unknown as Data, 7).ops[0].after).toEqual({ ...e('a', { cat: 'Y' }), del: 7 });
  });
  it('Undo import: a run\'s rows put back in batches of at most BATCH_MAX, a slot changed since left as it is', () => {
    const J = (v: unknown) => JSON.stringify(v);
    const n = BATCH_MAX + 2;
    const rows = Array.from({ length: n }, (_, i): FinLogRow => [i + 1, '2026-11-03T01:00:00.000Z', 'A', 'fin_e', `r${i}`, null, J(e(`r${i}`)), 'run-x-0']);
    rows.push([n + 1, '2026-11-03T01:00:00.000Z', 'A', 'fin_t', 't', null, J({ id: 't' }), 'run-x-0']);
    let k = 0;
    const out = undoRun(rows, (t, id) => (t === 'fin_e' && id !== 'r0' ? (e(id) as unknown as Data) : null), 7, () => `dku${k++}`);
    expect([out.batches.map((b) => [b.id, b.label, b.ops.length]), out.skipped]).toEqual([[['dku0', 'Undo import', BATCH_MAX], ['dku1', 'Undo import', 1]], 2]);
    expect(out.batches[0].ops[0].after).toEqual({ ...e('r1'), del: 7 });
  });
  it('Undo import of lines a rule decided: each line back to pending, a line the record reads (no `r` without a decision)', () => {
    const J = (v: unknown) => JSON.stringify(v);
    const fact = (n: number) => ({ id: `A:sony:2026-11-0${n}:-500:0`, acct: 'sony', d: `2026-11-0${n}`, yen: -500, bal: 100, memo: 'OK STORE' });
    const after = [{ ...fact(1), v: 'p', cat: 'Dining', r: 'r1' }, { ...fact(2), v: 'n', r: 'out-atm' }, { ...fact(3), x: 'e3', r: 'r2' }];
    const rows: FinLogRow[] = [
      [1, '2026-11-03T01:00:00.000Z', 'A', 'fin_b', after[0].id, null, J(after[0]), 'run-x-0'],
      [2, '2026-11-03T01:00:00.000Z', 'A', 'fin_b', after[1].id, null, J(after[1]), 'run-x-0'],
      [3, '2026-11-03T01:00:00.000Z', 'A', 'fin_e', 'e3', null, J(e('e3', { amt: 500 })), 'run-x-0'],
      [4, '2026-11-03T01:00:00.000Z', 'A', 'fin_b', after[2].id, null, J(after[2]), 'run-x-0']
    ];
    const now = new Map<string, Data>([...after.map((b): [string, Data] => [b.id, b]), ['e3', e('e3', { amt: 500 }) as unknown as Data]]);
    const out = undoRun(rows, (_t, id) => now.get(id) ?? null, 7, () => 'dku0');
    const lines = out.batches.flatMap((b) => b.ops).filter((o) => o.type === 'fin_b');
    expect(lines.map((o) => o.after)).toEqual([fact(1), fact(2), fact(3)]);
    for (const o of lines) expect(finBankOf(o.after), String(o.after.id)).not.toBeNull();
    // (as the Bank tab's pending: the same one function)
    expect(pendingOf({ ...fact(1), v: 'p', cat: 'Dining', r: 'r1', note: 'ask' })).toEqual({ ...fact(1), note: 'ask' });
  });
  it('Undo import in batches: a line\'s unlink and its entry\'s delete always in one group, never past BATCH_MAX', () => {
    const J = (v: unknown) => JSON.stringify(v);
    const rows: FinLogRow[] = [], now = new Map<string, Data>();
    let seq = 0;
    const put = (type: 'fin_e' | 'fin_b', id: string, data: Data) => (rows.push([++seq, '2026-11-03T01:00:00.000Z', 'A', type, id, null, J(data), 'run-x-0']), now.set(id, data));
    // a lone entry first (no line names it), so slicing the ops by BATCH_MAX alone would cut a line from its entry
    put('fin_e', 'lone', e('lone') as unknown as Data);
    for (let i = 0; i < BATCH_MAX; i++) {
      const d = `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, n = Math.floor(i / 28), id = `A:sony:${d}:-500:${n}`;
      put('fin_e', `x${i}`, e(`x${i}`, { amt: 500 }) as unknown as Data);
      put('fin_b', id, { id, acct: 'sony', d, yen: -500, bal: 100, memo: 'M', x: `x${i}` });
    }
    let k = 0;
    const out = undoRun(rows, (_t, id) => now.get(id) ?? null, 7, () => `dku${k++}`);
    expect(out.batches.flatMap((b) => b.ops)).toHaveLength(1 + 2 * BATCH_MAX);
    expect(out.batches.length).toBeGreaterThan(2);
    for (const b of out.batches) {
      expect(b.ops.length).toBeLessThanOrEqual(BATCH_MAX);
      const entries = new Set(b.ops.filter((o) => o.type === 'fin_e').map((o) => String(o.after.id)));
      for (const o of b.ops.filter((x) => x.type === 'fin_b')) expect(entries.has(String(o.before!.x)), String(o.after.id)).toBe(true);
    }
  });
  it('a one-slot batch: its op the slot before (null: empty) and after', () => {
    expect(opBatch('E', '編集', 'fin_e', e('a'), e('a', { amt: 2 }))).toEqual({ id: 'E', label: '編集', ops: [{ type: 'fin_e', before: e('a'), after: e('a', { amt: 2 }) }] });
    expect(opBatch('N', '追加', 'fin_e', null, e('n')).ops[0].before).toBeNull();
  });
});

describe('bulk changes, more', () => {
  const all = [e('a'), e('b', { payer: 'B' }), e('s', { k: 's', ps: 0, amt: 700 }), e('d', { del: 4, amt: 2000 })];
  it('a split: the payer’s part whoever paid, settlements left as they are and counted', () => {
    const p = planBulk(all.slice(0, 3), all, { kind: 'share', bp: 10_000 }, 9, 'S');
    expect(p.batch.ops.map((o) => [o.after.id, o.after.ps])).toEqual([['a', 10_000], ['b', 10_000]]);
    expect(p.unchanged).toBe(1);
    // each payer takes the whole of theirs: B owed A 500 and A owed B 500, now neither
    expect(p.netAfter - p.netBefore).toBe(-500 + 500);
    expect(p.batch.label).toBe('Change split (2)');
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
  it('stale when a row was edited or deleted since (the record\'s rule: an emptied slot never); planned again over the record, the other device’s edit kept', () => {
    const p = planBulk([e('a'), e('b')], [e('a'), e('b')], { kind: 'cat', cat: 'Rent' }, 9, 'P');
    // (an empty slot: the record takes the edit, so the preview stands: contract/finance.ts finBaseStale)
    expect(stalePlan(p, (_t, id) => (id === 'a' ? null : (e(id) as unknown as Data)))).toBe(false);
    // (the row as the record keeps it, keys in another order: the same row)
    expect(stalePlan(p, (_t, id) => Object.fromEntries(Object.entries(e(id)).reverse()))).toBe(false);
    expect(stalePlan(p, (_t, id) => (id === 'a' ? (e('a', { del: 3 }) as unknown as Data) : (e(id) as unknown as Data)))).toBe(true);
    expect(stalePlan(p, (_t, id) => (id === 'b' ? (e('b', { amt: 4321 }) as unknown as Data) : (e(id) as unknown as Data)))).toBe(true);
    expect(stalePlan(p, (_t, id) => e(id) as unknown as Data)).toBe(false);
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
    const b = cleanBatch(opBatch('E', 'x', 'fin_e', e('a'), e('a', { desc: '夕飯  with\tうめ' })));
    expect(b.ops[0].after.desc).toBe('夕飯 with うめ');
    // the record holds the cleaned row: the undo applies, nothing skipped
    const { skipped, batch } = inverseOf(b, () => ({ ...b.ops[0].after }), 9, 'U');
    expect(skipped).toBe(0);
    expect(batch.ops[0].after).toEqual(e('a'));
  });
});

describe('gridBatch', () => {
  it('is a grid’s or a bulk change, never an import’s, a dialog’s, 定期’s or 設定’s', () => {
    for (const id of ['dke1', 'dkl1', 'dkg1', 'dkx1', 'dkb1']) expect(gridBatch({ id })).toBe(true);
    for (const id of ['dki1', 'dkn1', 'dkt1', 'dkr1', 'dkc1', 'dku1']) expect(gridBatch({ id })).toBe(false);
  });
});
