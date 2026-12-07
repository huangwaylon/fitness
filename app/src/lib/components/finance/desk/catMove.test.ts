import { describe, expect, it } from 'vitest';
import type { FinBank } from '#lib/contract/finBank.ts';
import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { BATCH_MAX } from '#lib/finance/ops.ts';
import { catsGone, countOf, moveCount, moveOps, movePlan, type MoveRows } from './catMove.ts';

const e = (id: string, cat: string, o: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-12-01', amt: 1000, payer: 'A', ps: 5000, desc: '', cat, ...o });
const t: FinTemplate = { id: 'gym', desc: 'Gym', cat: 'Food', payer: 'A', amt: 8000, ps: 5000, months: [], day: 1, from: '2026-01', to: null };
const b = (id: string, cat?: string, v: 'p' | 'n' = 'p'): FinBank => ({ id: `A:sony:2026-12-01:-${id}:0`, acct: 'sony', d: '2026-12-01', yen: -Number(id), bal: null, memo: 'SHOP', v, ...(cat ? { cat } : {}) });
const rows = (): MoveRows => ({
  entries: [e('1', 'Food'), e('2', 'Food', { del: 5 }), e('3', 'Rent'), e('4', 'Shopping')],
  templates: [t],
  bank: [b('10', 'Food'), b('11', 'Rent'), b('12', undefined, 'n')],
  rules: { id: 'A:rules', rules: [{ id: 'r1', match: ['MART'], set: { share: 8000 }, cat: 'Food' }, { id: 'r2', match: ['WEB'], set: { v: 'p' }, cat: 'Shopping' }] }
});
const cfg = (cats: string[]): FinConfig & { id: 'cfg' } => ({ id: 'cfg', cats, split: { A: 5000, B: 5000 }, notes: [] });

describe('Settings’ categories renamed or removed: their rows moved (catMove.ts)', () => {
  it('the categories dropped: a rename to its new name, a removal to none (to choose)', () => {
    expect(catsGone(['Food', 'Rent', 'Shopping'], ['Groceries', 'Rent'], new Map([['Food', 'Groceries']]))).toEqual([{ from: 'Food', to: 'Groceries' }, { from: 'Shopping', to: '' }]);
    expect(catsGone(['Food', 'Rent'], ['Food', 'Rent', 'Gym'], new Map())).toEqual([]);
  });

  it('counts a category’s rows of each kind (deleted entries too; personal lines only; this member’s rules)', () => {
    expect(moveCount('Food', rows())).toEqual({ e: 2, t: 1, b: 1, r: 1 });
    expect(countOf(moveCount('Shopping', rows()))).toBe(2);
    expect(countOf(moveCount('Gym', rows()))).toBe(0);
  });

  it('the plan: the config first, then each row moved (none drops the category), one group', () => {
    const plan = movePlan(cfg(['Food', 'Rent', 'Shopping']), cfg(['Groceries', 'Rent']), [{ from: 'Food', to: 'Groceries' }, { from: 'Shopping', to: '' }], rows(), () => 'dkc-1', 'Settings');
    expect(plan).toHaveLength(1);
    const [p] = plan;
    expect(p.ops.map((o) => [o.type, o.after.id, o.after.cat])).toEqual([
      ['fin_c', 'cfg', undefined], ['fin_e', '1', 'Groceries'], ['fin_e', '2', 'Groceries'], ['fin_e', '4', ''], ['fin_t', 'gym', 'Groceries'], ['fin_b', b('10').id, 'Groceries'], ['fin_r', 'A:rules', undefined]
    ]);
    expect(p.ops[2].after.del).toBe(5);
    expect(p.ops.at(-1)!.after.rules).toEqual([{ id: 'r1', match: ['MART'], set: { share: 8000 }, cat: 'Groceries' }, { id: 'r2', match: ['WEB'], set: { v: 'p' } }]);
    expect(p.ops[0].after.cats).toEqual(['Groceries', 'Rent']);
  });

  it('nothing to move: no op; more than a group holds: parts, the config in the first', () => {
    expect(moveOps([{ from: 'Gym', to: 'Rent' }, { from: 'Rent', to: 'Rent' }], rows())).toEqual([]);
    const many: MoveRows = { entries: Array.from({ length: BATCH_MAX + 10 }, (_, i) => e(`m${i}`, 'Food')), templates: [], bank: [], rules: null };
    const plan = movePlan(null, cfg(['Groceries']), [{ from: 'Food', to: 'Groceries' }], many, () => 'dkc-x', 'Settings');
    expect(plan.map((x) => [x.ops.length, x.label])).toEqual([[BATCH_MAX, 'Settings (part 1 of 2)'], [11, 'Settings (part 2 of 2)']]);
    expect(plan[0].ops[0].type).toBe('fin_c');
  });
});
