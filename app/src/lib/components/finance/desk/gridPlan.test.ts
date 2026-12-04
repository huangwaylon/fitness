import { describe, expect, it } from 'vitest';
import { finNet, type FinEntry } from '#lib/contract/finance.ts';
import { BATCH_MAX } from './batches.ts';
import { gridCols, parseBlock, rangeText, toBlock } from './grid.ts';
import { clearWrites, columnWrites, extendWrites, fillWrites, pasteWrites, planWrites, sendable } from './gridPlan.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const config = { split: { A: 5000, B: 5000 } };
const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: 'x', cat: 'Dining', ...over });
const rows = [e('a'), e('b', { payer: 'B' }), e('s', { k: 's', ps: 0, amt: 500 }), e('c', { desc: 'old' })];

describe('a paste', () => {
  it('a Sheets block at the cursor: each cell read like a typed one, one batch, the balance before → after', () => {
    const block = parseBlock('Rent\tうめ\t30%\t¥2,000\n\tウェイ\t70\t１５００\n');
    const { writes, beyond } = pasteWrites(block, { r: 0, c: 2 }, rows);
    expect(beyond).toEqual({ rows: 0, cols: 0 });
    const p = planWrites('paste', writes, rows, names, config, 'P1');
    expect(p.issues).toEqual([]);
    expect(sendable(p)).toBe(true);
    const [a, b] = p.batch.ops.map((o) => o.after);
    // the payer before the share: the share is the new payer's (B's 30 %)
    expect(a).toMatchObject({ id: 'a', cat: 'Rent', payer: 'B', ps: 3000, amt: 2000 });
    expect(b).toMatchObject({ id: 'b', cat: '', payer: 'A', ps: 7000, amt: 1500 });
    expect(p.netBefore).toBe(finNet(rows));
    expect(p.netAfter).toBe(finNet([a as unknown as FinEntry, b as unknown as FinEntry, rows[2], rows[3]]));
    expect(p.batch.label).toBe('Paste (2)');
  });
  it('a bad cell is an issue (where, what, why) and nothing is sendable; fixed, it is', () => {
    const { writes } = pasteWrites([['1200'], ['abc'], ['900']], { r: 0, c: 5 }, rows);
    const p = planWrites('paste', writes, rows, names, config, 'P2');
    expect(p.issues).toEqual([{ id: 'b', col: 'amt', text: 'abc', error: 'Amount: ¥1 to ¥100,000,000' }]);
    expect(sendable(p)).toBe(false);
    const fixed = planWrites('paste', writes.map((w) => (w.id === 'b' ? { ...w, text: '800' } : w)), rows, names, config, 'P2');
    expect(sendable(fixed)).toBe(true);
    // the settlement takes its amount; the same value counts as skipped
    expect(fixed.batch.ops.map((o) => [o.after.id, o.after.amt])).toEqual([['a', 1200], ['b', 800], ['s', 900]]);
  });
  it('read-only cells are skipped (状態, 残高, a settlement’s share); rows and columns past the end left out, never new rows', () => {
    const { writes, beyond } = pasteWrites([['50%', '500', '削除', '99', 'extra'], ['50%', '1', '', '', ''], ['1', '2', '3', '4', '5'], ['x']], { r: 2, c: 4 }, rows, gridCols(true));
    expect(beyond).toEqual({ rows: 2, cols: 1 });
    const p = planWrites('paste', writes, rows, names, config, 'P3');
    expect(p.issues).toEqual([]);
    expect(p.batch.ops.map((o) => o.after.id)).toEqual(['c']);
    expect(p.skipped).toBe(4 /* s: its share, amount the same, 状態, 残高 */ + 3 /* c: share the same, 状態, 残高 */);
  });
  it('a kind switched resets the share to the payer’s default before a pasted share', () => {
    const p = planWrites('paste', [{ id: 's', col: 'k', text: '支出' }], rows, names, { split: { A: 6000, B: 5000 } }, 'P4');
    expect(p.batch.ops[0].after).toMatchObject({ k: 'x', ps: 6000 });
  });
  it('texts cleaned as the record keeps them: the same once cleaned is no change', () => {
    const p = planWrites('paste', [{ id: 'c', col: 'desc', text: '  old ' }], rows, names, config, 'P5');
    expect(p.batch.ops).toEqual([]);
    expect(sendable(p)).toBe(false);
  });
  it('over BATCH_MAX rows: refused', () => {
    const many = Array.from({ length: BATCH_MAX + 1 }, (_, i) => e(`m${i}`));
    const { writes } = pasteWrites(many.map(() => ['Rent']), { r: 0, c: 2 }, many);
    expect(planWrites('paste', writes, many, names, config, 'P6').tooMany).toBe(true);
    expect(planWrites('paste', writes.slice(1), many, names, config, 'P6').tooMany).toBe(false);
  });
});

describe('fill down, a column at once, a range cleared', () => {
  it('⌘D copies the top row down the range’s fillable columns (never the amount)', () => {
    const w = fillWrites({ r0: 0, c0: 1, r1: 3, c1: 5 }, rows, names);
    expect(new Set(w.map((x) => x.col))).toEqual(new Set(['desc', 'cat', 'payer', 'ps']));
    expect(w.filter((x) => x.col === 'desc').map((x) => [x.id, x.text])).toEqual([['b', 'x'], ['s', 'x'], ['c', 'x']]);
    const p = planWrites('fill', w, rows, names, config, 'F1');
    expect(p.issues).toEqual([]);
    expect(p.batch.ops.map((o) => [o.after.id, o.after.payer, o.after.desc])).toEqual([['b', 'A', 'x'], ['c', 'A', 'x']]); // (the settlement's already so)
    // one row: the row above copied into it
    expect(fillWrites({ r0: 3, c0: 1, r1: 3, c1: 1 }, rows, names)).toEqual([{ id: 'c', col: 'desc', text: 'x' }]);
    expect(fillWrites({ r0: 0, c0: 1, r1: 0, c1: 1 }, rows, names)).toEqual([]);
  });
  it('a share copied exactly: a paste of the rows over themselves changes nothing, ⌘D carries 33.33 %, never 33 %', () => {
    const thirds = [e('t', { ps: 3333 }), e('u', { payer: 'B', ps: 6667 }), e('v', { ps: 5000 })];
    const block = parseBlock(toBlock(rangeText({ r0: 0, c0: 0, r1: 1, c1: 8 }, thirds, names, new Map())));
    const same = planWrites('paste', pasteWrites(block, { r: 0, c: 0 }, thirds).writes, thirds, names, config, 'X1');
    expect(same.issues).toEqual([]);
    expect(same.batch.ops).toEqual([]);
    const fill = planWrites('fill', fillWrites({ r0: 0, c0: 4, r1: 2, c1: 4 }, thirds, names), thirds, names, config, 'X2');
    expect(fill.batch.ops.map((o) => [o.after.id, o.after.ps])).toEqual([['u', 3333], ['v', 3333]]); // (the payer's share, whoever paid)
  });
  it('⌘D from a settlement leaves the targets’ shares (it has none), never a bad cell', () => {
    const w = fillWrites({ r0: 2, c0: 1, r1: 3, c1: 4 }, rows, names);
    expect(w.map((x) => x.col)).toEqual(['desc', 'cat', 'payer']);
    expect(planWrites('fill', w, rows, names, config, 'F2').issues).toEqual([]);
  });
  it('the fill handle repeats the block down the rows below it, the block itself never written', () => {
    const four = [e('p', { desc: 'one' }), e('q', { desc: 'two' }), e('r', { desc: 'old' }), e('s2', { desc: 'old' }), e('t2', { desc: 'old' })];
    const w = extendWrites({ r0: 0, c0: 1, r1: 1, c1: 1 }, 4, four, names);
    expect(w.map((x) => [x.id, x.text])).toEqual([['r', 'one'], ['s2', 'two'], ['t2', 'one']]);
    expect(extendWrites({ r0: 0, c0: 1, r1: 1, c1: 1 }, 1, four, names)).toEqual([]);
    expect(extendWrites({ r0: 0, c0: 5, r1: 0, c1: 5 }, 2, four, names)).toEqual([]); // (never an amount)
  });
  it('⌘Enter writes one value into every selected cell of the column', () => {
    const p = planWrites('multi', columnWrites({ r0: 0, c0: 0, r1: 3, c1: 2 }, 2, 'Travel', rows), rows, names, config, 'M1');
    expect(p.batch.ops.map((o) => o.after.cat)).toEqual(['Travel', 'Travel', 'Travel', 'Travel']);
    expect(p.netAfter).toBe(p.netBefore);
  });
  it('Delete empties memos and categories only, never a row', () => {
    const w = clearWrites({ r0: 0, c0: 0, r1: 1, c1: 8 }, rows);
    expect(w.map((x) => x.col)).toEqual(['desc', 'cat', 'desc', 'cat']);
    const p = planWrites('clear', w, rows, names, config, 'C1');
    expect(p.batch.ops.map((o) => [o.after.desc, o.after.cat, o.after.del])).toEqual([['', '', undefined], ['', '', undefined]]);
  });
});
