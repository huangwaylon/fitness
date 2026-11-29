// The one-way sync from the old app's Sheet (scripts/finSheet.ts, scripts/finPlan.ts; docs/finance.md "Sync from the
// Sheet"): the old app's reading ported case for case (its money, schema, sheets and recurring tests, on SYNTHETIC rows
// only: no real data), the mapping to contract payloads, the plan (add, change, delete, conflicts) and the parity, the
// mint and the batchGet against mocks, and a sync end to end through the record's fin_import.
import { spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it } from 'vitest';
import { getSheet, mintToken, parseAmountToYen, parseShare, readSheet, rowToTemplate, SHEET_RANGES, sheetMonthSpend, sheetNet, splitYen, type SheetRead } from '../scripts/finSheet.ts';
import { FROM_BLANK, heldOf, mapSheet, parity, plan, type Held } from '../scripts/finPlan.ts';
import { finSplit } from '../../app/src/lib/contract/finance.ts';
import { StoreCore } from '../src/store.ts';
import { memSql } from './sqlite.ts';

// ---------------------------------------------------------------- synthetic rows, in the old app's layouts

const EXP = ['date', 'description', 'amount', 'category', 'payer_share', 'deleted_at', 'id'];
const SET = ['date', 'description', 'amount', 'payer', 'deleted_at', 'id'];
const REC = ['description', 'amount', 'category', 'payer', 'payer_share', 'months', 'day_of_month', 'active_from', 'active_to', 'id'];
const rowOf = (cols: string[]) => (f: Record<string, unknown>) => cols.map((c) => f[c] ?? '');
const row = rowOf(EXP), settlementRow = rowOf(SET), recurringRow = rowOf(REC);
const DELETED_AT = '2026-08-06T00:00:00.000Z';
/** A batchGet reply's ranges, in loadAll's order. */
const sheet = (t: { p1?: unknown[][]; p2?: unknown[][]; settlements?: unknown[][]; recurring?: unknown[][]; config?: unknown[][] } = {}) =>
  [t.p1, t.p2, t.settlements, t.recurring, t.config].map((values) => (values ? { values } : {}));
const read = (t: Parameters<typeof sheet>[0] = {}, missing = false) => readSheet(missing ? sheet(t).slice(0, 4) : sheet(t), missing);
const one = (r: unknown[], tab: 'p1' | 'p2' | 'settlements' = 'p1') => read({ [tab]: [r] }).entries[0];

describe('the old app’s money (money.js)', () => {
  it('parses amounts as a phone types them, half-up on the first decimal digit', () => {
    const cases: [unknown, number | null][] = [
      ['1250', 1250], ['0', 0], ['1250.4', 1250], ['1250.5', 1251], ['1250.49', 1250], ['0.49', 0], ['0.5', 1], ['1400.000000', 1400],
      ['.5', 1], ['1250.', 1250], [' ¥1250 ', 1250], ['￥1250', 1250], ['$1250', 1250], ['42,10', 42], ['42,50', 43], ['1,234', 1234],
      ['1,234,567', 1234567], ['1,234.56', 1235], ['1.234,56', 1235], ['12,34,567', null], [',,5', null], ['', null], ['abc', null],
      ['.', null], [null, null], ['-1250', null], ['−1250', null], [-1250, null], [1250.5, 1251], [1e21, null], [NaN, null],
      ['9999999999999', 9999999999999], ['99999999999999', null], ['0000000000000001', 1]
    ];
    for (const [v, want] of cases) expect(parseAmountToYen(v), String(v)).toBe(want);
  });

  it('reads a share: above 1 or a % is a percentage, clamped; refuses what it can’t read whole', () => {
    expect([parseShare('0.5'), parseShare(0.8), parseShare('80'), parseShare('1'), parseShare('0'), parseShare('80%')]).toEqual([0.5, 0.8, 0.8, 1, 0, 0.8]);
    expect([parseShare('150'), parseShare(2), parseShare('1%'), parseShare('0.5%'), parseShare(' 80 ')]).toEqual([1, 0.02, 0.01, 0.005, 0.8]);
    for (const bad of ['0,5', '0.5x', '0b1', '1e3', 'half', '', ' ', '-0.5', null, undefined, {}, NaN, -1]) expect(parseShare(bad)).toBeNull();
  });

  it('splits so the payer’s part rounds half-up and the two add back up', () => {
    expect([splitYen(3, 0.5), splitYen(99, 0.5), splitYen(101, 1), splitYen(100, 1.5), splitYen(100, -2)]).toEqual([
      { payerYen: 2, otherYen: 1 }, { payerYen: 50, otherYen: 49 }, { payerYen: 101, otherYen: 0 }, { payerYen: 100, otherYen: 0 }, { payerYen: 0, otherYen: 100 }
    ]);
    // the contract's finSplit agrees on every whole-bp share (the ¥45 × 0.7 case that exact maths got wrong)
    for (const amt of [1, 3, 45, 99, 101, 4210, 99999999]) for (const bp of [0, 3333, 5000, 7000, 8000, 10000]) expect(finSplit(amt, bp)).toEqual(splitYen(amt, bp / 10000));
    // and on random ones: an imported row keeps its yen to the one
    let x = 4210;
    const r = () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 2 ** 32; // (seeded: relay/ imports nothing of the app but contract/)
    for (let i = 0; i < 50000; i++) {
      const amt = 1 + Math.floor(r() * (i % 2 ? 100_000_000 : 50_000)), bp = Math.floor(r() * 10_001);
      if (finSplit(amt, bp).payerYen !== splitYen(amt, bp / 10000).payerYen) throw new Error(`${amt} ${bp}`);
    }
  });
});

describe('rows as entries (schema.js rowToEntry, via loadAll)', () => {
  it('skips blank rows and rows with no id; refuses an unreadable amount', () => {
    expect(read({ p1: [[], ['', '', '', '', '', '', ''], ['   ']] }).entries).toEqual([]);
    expect(read({ p1: [row({ date: '2026-03-09', amount: '42.10' })] }).entries).toEqual([]);
    for (const amount of ['', 'abc', '4-2', '$', '1e3', '-42.10', '12,34.5']) expect(one(row({ id: 'x', date: '2026-03-09', amount }))).toBeUndefined();
  });

  it('takes a zero amount, a number cell, a short row; the payer and type from the tab', () => {
    expect(one(row({ id: 'x', amount: '0', date: '2026-03-09' })).amountYen).toBe(0);
    expect(one(row({ id: 'x', amount: 4210, date: '2026-03-09' })).amountYen).toBe(4210);
    expect(one(['2026-03-09', '', '4210', '', '', '', 'id-1'], 'p2')).toMatchObject({ id: 'id-1', type: 'expense', payer: 'p2', amountYen: 4210, category: '', description: '', payerShare: 0.5, deletedAt: null, tab: 'expenses_p2', row: 2 });
    expect(one(row({ id: 'x', amount: '100' }), 'p1').payer).toBe('p1');
  });

  it('reads a settlement’s payer from its cell, any case; its share 0; no category', () => {
    for (const payer of ['p2', 'P2', ' p2 ']) expect(one(settlementRow({ id: 's1', amount: '100', payer }), 'settlements')).toMatchObject({ payer: 'p2', type: 'settlement', payerShare: 0, category: '' });
    for (const payer of ['', 'p3', 'Waylon', 'both']) expect(one(settlementRow({ id: 's1', amount: '100', payer }), 'settlements')).toBeUndefined();
  });

  it('drops a non-ISO date, reads shares as the config does, defaults to even, keeps deleted_at', () => {
    for (const date of ['03/09/2026', '2026-3-9', 'yesterday', '', '2026-02-31']) expect(one(row({ id: 'x', amount: '100', date })).date).toBe('');
    const share = (payer_share: string) => one(row({ id: 'x', amount: '100', payer_share })).payerShare;
    expect([share('80'), share('0.8'), share('100'), share('0'), share('-3'), share(''), share('huh')]).toEqual([0.8, 0.8, 1, 0, 0.5, 0.5, 0.5]);
    expect(one(row({ id: 'y', amount: '100', deleted_at: DELETED_AT })).deletedAt).toBe(DELETED_AT);
  });
});

describe('the whole read (sheets.js loadAll)', () => {
  it('counts unattributed settlements apart from undecoded ones; tombstones say nothing', () => {
    const r = read({ settlements: [
      settlementRow({ id: 'ok', date: '2026-08-06', amount: '400', payer: 'p1' }),
      settlementRow({ id: 'who', date: '2026-08-06', amount: '900', payer: 'Someone' }),
      settlementRow({ id: 'blank', date: '2026-08-06', amount: '900', payer: '' }),
      settlementRow({ id: 'dead', amount: '900', payer: 'nope', deleted_at: 'x' }),
      settlementRow({ id: 'bad', date: '2026-08-06', amount: 'about ten', payer: 'p1' })
    ] });
    expect(r.entries.map((e) => e.id)).toEqual(['ok']);
    expect(r.counts).toMatchObject({ unattributedRows: 2, undecodedRows: 1 });
    expect(r.refs).toEqual([{ tab: 'settlements', row: 3, why: 'unattributedRows' }, { tab: 'settlements', row: 4, why: 'unattributedRows' }, { tab: 'settlements', row: 6, why: 'undecodedRows' }]);
  });

  it('counts every row it can’t read, a row with no id even with deleted_at; blank rows nothing', () => {
    const r = read({ p1: [
      row({ id: 'ok', date: '2026-08-05', amount: '1000' }), row({ id: 'bad', date: '2026-08-05', amount: '12,34.5' }),
      row({ id: 'also-bad', date: '2026-08-05', amount: 'about ten' }), row({ amount: '999' }), [],
      ['', '2026-08-05', 'Coffee', '480', 'Dining', '0.5', ''], row({ id: 'gone', date: '2026-08-05', amount: 'nonsense', deleted_at: '2026-08-06' })
    ] });
    expect(r.entries.map((e) => e.id)).toEqual(['ok']);
    expect(r.counts.undecodedRows).toBe(4);
    // every id cell, decoded or not (never read as gone from the Sheet)
    expect([...r.ids.entries]).toEqual(['ok', 'bad', 'also-bad', 'gone']);
  });

  it('reconciles a repeated id: live over dead, the FIRST live, the latest tombstone; counts each kind', () => {
    const moved = read({ p1: [row({ id: 'm', date: '2026-08-05', amount: '1000', deleted_at: DELETED_AT })], p2: [row({ id: 'm', date: '2026-08-05', amount: '1000' })] });
    expect(moved.entries).toHaveLength(1);
    expect(moved.entries[0]).toMatchObject({ payer: 'p2', deletedAt: null });
    expect(moved.counts).toMatchObject({ supersededRows: 1, duplicateRows: 0 });
    const both = read({ p1: [row({ id: 'd', date: '2026-08-05', amount: '1000', deleted_at: DELETED_AT }), row({ id: 'd', date: '2026-08-05', amount: '1000' })], p2: [row({ id: 'd', date: '2026-08-05', amount: '2000' })] });
    expect(both.entries.map((e) => [e.payer, e.amountYen])).toEqual([['p1', 1000]]);
    expect(both.counts).toMatchObject({ supersededRows: 1, duplicateRows: 1 });
    expect(both.refs).toEqual([{ tab: 'expenses_p1', row: 2, why: 'superseded' }, { tab: 'expenses_p2', row: 2, why: 'duplicate' }]);
    const dead = read({ p1: [row({ id: 't', amount: '5', deleted_at: '2026-08-07' })], p2: [row({ id: 't', amount: '5', deleted_at: '2026-08-09' })] });
    expect(dead.entries[0].payer).toBe('p2');
  });

  it('counts undated live rows (not blank ones); the config’s FIRST usable value; a missing config tab', () => {
    expect(read({ p1: [row({ id: 'a', date: '8/5/2026', amount: '100' }), row({ id: 'b', date: '2026-02-31', amount: '100' }), row({ id: 'c', amount: '100' })] }).counts.undatedRows).toBe(2);
    const c = read({ config: [['default_split_p1', '80'], ['default_split_p1', '50'], ['categories', 'Food, , Rent'], ['note_presets', '']] });
    expect(c.config).toMatchObject({ defaultSplitP1: 0.8, defaultSplitP2: 0.5, categories: ['Food', 'Rent'], notePresets: [] });
    expect(read({}, true)).toMatchObject({ configMissing: true, config: { defaultSplitP1: 0.5, categories: ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Gym', 'Wedding', 'Other'] } });
  });

  it('reads the recurring tab from its own range: the FIRST per id, a filled cell it can’t read counted', () => {
    const r = read({ recurring: [
      recurringRow({ id: 'rent', description: 'Rent', amount: '220000', category: 'Rent', payer: 'p1', payer_share: '80', day_of_month: '27' }),
      recurringRow({ id: 'rent', description: 'Parking', amount: '30000', payer: 'p2' }),
      recurringRow({ id: 'no-payer', amount: '8000' }), recurringRow({ description: 'Gym', amount: '8000', payer: 'p1' }),
      recurringRow({ id: 'bad-day', payer: 'p1', day_of_month: 'last' }), recurringRow({}), []
    ] });
    expect(r.templates).toEqual([{ id: 'rent', description: 'Rent', amountYen: 220000, category: 'Rent', payer: 'p1', payerShare: 0.8, months: null, dayOfMonth: 27, activeFrom: null, activeTo: null, row: 2 }]);
    expect(r.counts.undecodedTemplates).toBe(4);
  });
});

describe('a recurring row (schema.js rowToTemplate)', () => {
  const rent = (o: Record<string, unknown>) => recurringRow({ id: 'rent', description: 'Rent', amount: '220000', category: 'Rent', payer: 'p1', ...o });
  it('reads a full row; blanks take their defaults (variable amount, the payer’s share, every month, the 1st)', () => {
    expect(rowToTemplate(rent({ payer_share: '80', months: '1, 7', day_of_month: '27', active_from: '2026-04' }))).toMatchObject({ payerShare: 0.8, months: [1, 7], dayOfMonth: 27, activeFrom: '2026-04', activeTo: null });
    expect(rowToTemplate(rent({ amount: '' }))).toMatchObject({ amountYen: null, payerShare: null, months: null, dayOfMonth: 1 });
    expect(rowToTemplate(rent({ amount: 220000, day_of_month: 27, payer_share: 80 }))).toMatchObject({ amountYen: 220000, dayOfMonth: 27, payerShare: 0.8 });
    expect(rowToTemplate(rent({ payer: ' P2 ' }))!.payer).toBe('p2');
  });
  it('refuses the row for a filled cell it can’t read', () => {
    const bad: [string, string][] = [['amount', 'about ten'], ['amount', '0'], ['amount', '-5'], ['payer_share', 'half'], ['payer_share', '-3'], ['months', '13'], ['months', 'January'], ['months', '1,0'],
      ['day_of_month', '0'], ['day_of_month', '32'], ['day_of_month', '27.5'], ['day_of_month', 'last'], ['active_from', '2026-04-01'], ['active_to', 'next year'], ['active_to', '2026-13'], ['payer', 'both'], ['id', '']];
    for (const [f, v] of bad) expect(rowToTemplate(rent({ [f]: v })), `${f}=${v}`).toBeNull();
  });
});

// ---------------------------------------------------------------- the sync's own half

const SAMPLE = () => read({
  p1: [
    row({ id: 'e1', date: '2026-08-05', description: 'Shop', amount: '4210', category: 'Groceries', payer_share: '0.8' }),
    row({ id: 'e2', date: '2026-08-20', amount: '45', category: 'Dining', payer_share: '70' }),
    row({ id: 'gone', date: '2026-07-01', amount: '999', category: 'Other', deleted_at: DELETED_AT }),
    row({ id: 'rent#2026-08', date: '2026-08-27', description: 'Rent', amount: '220000', category: 'Rent', payer_share: '0.8' })
  ],
  p2: [row({ id: 'e3', date: '2026-07-15', amount: '1001', category: 'Dining' }), row({ id: 'odd', date: '2026-07-16', amount: '100', category: 'Dining', payer_share: '33.333' })],
  settlements: [settlementRow({ id: 's1', date: '2026-08-31', description: 'Transfer', amount: '30000', payer: 'P2' })],
  recurring: [recurringRow({ id: 'rent', description: 'Rent', amount: '220000', category: 'Rent', payer: 'p1', payer_share: '80', months: '7, 1, 7', day_of_month: '27' })],
  config: [['categories', 'Groceries, Dining, Rent, Other'], ['default_split_p1', '80'], ['default_split_p2', '0.5'], ['note_presets', 'Lunch']]
});

describe('the mapping (finPlan.ts mapSheet)', () => {
  it('maps entries, settlements, instances, tombstones, the template and the config to contract payloads', () => {
    const m = mapSheet(SAMPLE(), 'A');
    const e = (id: string) => m.rows.find((r) => r.data.id === id)!.data;
    expect(e('e1')).toEqual({ id: 'e1', k: 'x', d: '2026-08-05', amt: 4210, payer: 'A', ps: 8000, desc: 'Shop', cat: 'Groceries' });
    expect(e('s1')).toMatchObject({ k: 's', ps: 0, payer: 'B', cat: '' });
    expect(e('rent#2026-08')).toMatchObject({ payer: 'A', ps: 8000 });
    expect(e('gone')).toMatchObject({ del: Date.parse(DELETED_AT), ps: 5000 });
    expect(e('e3')).toMatchObject({ payer: 'B', ps: 5000 });
    expect(m.rows.find((r) => r.type === 'fin_t')!.data).toEqual({ id: 'rent', desc: 'Rent', cat: 'Rent', payer: 'A', amt: 220000, ps: 8000, months: [1, 7], day: 27, from: FROM_BLANK, to: null });
    expect(m.rows.find((r) => r.type === 'fin_c')!.data).toEqual({ id: 'cfg', cats: ['Groceries', 'Dining', 'Rent', 'Other'], split: { A: 8000, B: 5000 }, notes: ['Lunch'] });
    // 33.333 % is no whole basis point: rounded, listed by place
    expect(m.inexact).toEqual([{ tab: 'expenses_p2', row: 3, id: 'odd' }]);
    expect(e('odd').ps).toBe(3333);
    expect(m.refused).toEqual([]);
  });

  it('swaps the people with p1 B; refuses an undated, a zero, a bad id, a nameless template, by place', () => {
    expect(mapSheet(SAMPLE(), 'B').rows.find((r) => r.data.id === 'e1')!.data.payer).toBe('B');
    expect(mapSheet(SAMPLE(), 'B').rows.find((r) => r.type === 'fin_c')!.data.split).toEqual({ A: 5000, B: 8000 });
    const m = mapSheet(read({
      p1: [row({ id: 'u', date: '8/5/2026', amount: '100' }), row({ id: 'z', date: '2026-08-05', amount: '0' }), row({ id: 'bad id!', date: '2026-08-05', amount: '5' }), row({ id: 'x', date: '2026-08-05', amount: '5', deleted_at: 'yes' })],
      recurring: [recurringRow({ id: 'r', payer: 'p2' })]
    }, true), 'A');
    expect(m.refused.map((r) => [r.tab, r.row, r.why])).toEqual([['expenses_p1', 2, 'date'], ['expenses_p1', 3, 'amount'], ['expenses_p1', 4, 'id'], ['recurring', 2, 'description']]);
    expect(m.stamps).toEqual([{ tab: 'expenses_p1', row: 5, id: 'x' }]);
    expect(m.rows[0].data.del).toBe(Date.parse('2026-08-05T00:00:00+09:00'));
    expect(m.config).toEqual(['the config tab is missing: the config is not synced']);
  });
});

/** Record rows as a snapshot carries them. */
const held = (rows: [string, string, object][]): Map<string, Held> => heldOf(rows.map(([eventId, type, data]) => ['2026-11-28T00:00:00.000Z', 'A', eventId, type, JSON.stringify(data)]));
const NOW = Date.parse('2026-11-28T05:00:00.000Z');

describe('the plan (finPlan.ts plan)', () => {
  it('adds what the record lacks, changes what the import wrote, leaves what’s equal, deletes what left the Sheet', () => {
    const r = SAMPLE(), m = mapSheet(r, 'A');
    const e1 = m.rows.find((x) => x.data.id === 'e1')!.data;
    const h = held([
      ['fin-imp-fin_e|e1', 'fin_e', { ...e1, imp: 1 }],
      ['fin-imp-fin_e|e2', 'fin_e', { id: 'e2', k: 'x', d: '2026-08-20', amt: 40, payer: 'A', ps: 7000, desc: '', cat: 'Dining', imp: 1 }],
      ['fin-imp-fin_e|old', 'fin_e', { id: 'old', k: 'x', d: '2026-01-01', amt: 5, payer: 'A', ps: 5000, desc: '', cat: '', imp: 1 }],
      ['fin-imp-fin_e|olddead', 'fin_e', { id: 'olddead', k: 'x', d: '2026-01-01', amt: 5, payer: 'A', ps: 5000, desc: '', cat: '', del: NOW - 1, imp: 1 }]
    ]);
    const p = plan(m, h, r, { now: NOW });
    const kinds = Object.fromEntries(p.actions.map((a) => [a.slot, a.kind]));
    expect(kinds).toMatchObject({ 'fin_e|e2': 'change', 'fin_e|old': 'delete', 'fin_e|s1': 'add', 'fin_t|rent': 'add', 'fin_c|cfg': 'add' });
    expect(kinds['fin_e|e1']).toBeUndefined();
    expect(kinds['fin_e|olddead']).toBeUndefined();
    expect(p.same).toBe(1);
    expect(p.actions.find((a) => a.slot === 'fin_e|e2')!.send).toMatchObject({ base: 'fin-imp-fin_e|e2', data: { amt: 45 } });
    expect(p.actions.find((a) => a.slot === 'fin_e|old')!.send).toEqual({ type: 'fin_e', base: 'fin-imp-fin_e|old', data: { id: 'old', k: 'x', d: '2026-01-01', amt: 5, payer: 'A', ps: 5000, desc: '', cat: '', del: NOW } });
    expect(p.actions.find((a) => a.slot === 'fin_e|s1')!.send!.base).toBeNull();
    expect(parity(r, p.after, 'A').ok).toBe(true);
  });

  it('reports a phone’s edit and a phone’s own row as conflicts, written only with --force; an unmappable row is left alone', () => {
    const r = read({ p1: [row({ id: 'e1', date: '2026-08-05', amount: '1000', category: 'Dining' }), row({ id: 'u', date: 'soon', amount: '100' })] }, true), m = mapSheet(r, 'A');
    const h = held([
      ['phone-1', 'fin_e', { id: 'e1', k: 'x', d: '2026-08-05', amt: 1200, payer: 'A', ps: 5000, desc: '', cat: 'Dining', imp: 1 }],
      ['phone-2', 'fin_e', { id: 'mine', k: 'x', d: '2026-11-01', amt: 300, payer: 'B', ps: 5000, desc: '', cat: '' }],
      ['fin-imp-fin_e|u', 'fin_e', { id: 'u', k: 'x', d: '2026-08-01', amt: 100, payer: 'A', ps: 5000, desc: '', cat: '', imp: 1 }]
    ]);
    const p = plan(m, h, r, { now: NOW });
    expect(p.actions.map((a) => [a.slot, a.kind, a.why, a.send])).toEqual([['fin_e|e1', 'conflict', 'edited', null], ['fin_e|mine', 'conflict', 'fitness-only', null]]);
    expect(p.held).toEqual(['fin_e|u']);
    const par = parity(r, p.after, 'A');
    expect(par.ok).toBe(false);
    expect(par.rows.sort()).toEqual(['e1', 'mine', 'u']);
    const f = plan(m, h, r, { now: NOW, force: true });
    expect(f.actions.map((a) => a.send?.base)).toEqual(['phone-1', 'phone-2']);
    expect(f.actions[1].send!.data).toMatchObject({ id: 'mine', del: NOW });
    // a phone's row equal to the Sheet's but for the mark: nothing to do, no conflict
    expect(plan(m, held([['phone-3', 'fin_e', { id: 'e1', k: 'x', d: '2026-08-05', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: 'Dining' }]]), r, { now: NOW }).actions).toEqual([]);
  });
});

describe('the parity (finPlan.ts parity)', () => {
  it('the old app’s balance and month spend against the record’s, to the yen; tab counts; differing ids', () => {
    const r: SheetRead = SAMPLE();
    // by hand: e1 4210×0.8 → B owes 842; e2 45×0.7 is 31.4999… as a double → 31, B owes 14; rent 220000×0.8 → B owes 44000;
    // e3 B paid 1001 even → A owes 500; odd B paid 100 × 0.33333 → A owes 67; s1 B paid 30000 → A owes 30000
    expect(sheetNet(r.entries)).toBe(842 + 14 + 44000 - 500 - 67 - 30000);
    expect([...sheetMonthSpend(r.entries)]).toEqual([['2026-08', 4210 + 45 + 220000], ['2026-07', 1001 + 100]]);
    const p = plan(mapSheet(r, 'A'), new Map(), r, { now: NOW });
    const par = parity(r, p.after, 'A');
    expect(par).toMatchObject({ ok: true, net: { sheet: 14289, record: 14289 }, rows: [] });
    expect(par.months).toEqual([{ month: '2026-07', sheet: 1101, record: 1101 }, { month: '2026-08', sheet: 224255, record: 224255 }]);
    expect(par.tabs.map((t) => [t.tab, t.sheet.live, t.sheet.all, t.record.live])).toEqual([['expenses_p1', 3, 4, 3], ['expenses_p2', 2, 2, 2], ['settlements', 1, 1, 1], ['recurring', 1, 1, 1], ['config', 1, 1, 1]]);
    // seen from B's side when the Sheet's p1 is B
    expect(parity(r, plan(mapSheet(r, 'B'), new Map(), r, { now: NOW }).after, 'B')).toMatchObject({ ok: true, net: { sheet: -14289, record: -14289 } });
    // a record row off by a yen is named, by id
    const off = new Map(p.after);
    const e2 = off.get('fin_e|e2')!;
    off.set('fin_e|e2', { ...e2, data: { ...e2.data, amt: 46 } });
    expect(parity(r, off, 'A')).toMatchObject({ ok: false, rows: ['e2'] });
  });
});

describe('the parity and the plan: the edges', () => {
  it('a row moved between tabs counts once; deleted on both sides, or on one and absent from the other, is no difference', () => {
    const r = read({
      p1: [row({ id: 'mv', date: '2026-08-05', amount: '1000', deleted_at: DELETED_AT }), row({ id: 'dd', date: '2026-08-06', amount: '10', deleted_at: DELETED_AT }), row({ id: 'sd', date: '2026-08-07', amount: '20', deleted_at: DELETED_AT })],
      p2: [row({ id: 'mv', date: '2026-08-05', amount: '1000' })]
    }, true);
    expect(r.counts.supersededRows).toBe(1);
    const p = plan(mapSheet(r, 'A'), held([
      ['fin-imp-fin_e|dd', 'fin_e', { id: 'dd', k: 'x', d: '2026-08-06', amt: 99, payer: 'A', ps: 5000, desc: '', cat: '', del: NOW, imp: 1 }],
      ['phone-1', 'fin_e', { id: 'rd', k: 'x', d: '2026-08-08', amt: 30, payer: 'B', ps: 5000, desc: '', cat: '', del: NOW }]
    ]), r, { now: NOW });
    // (dd: deleted both sides, its amount the Sheet's again (the import wrote it last); sd: deleted, not in the record yet:
    // added deleted; rd: the record's alone and deleted already: left be)
    expect(p.actions.map((x) => [x.slot, x.kind])).toEqual([['fin_e|mv', 'add'], ['fin_e|dd', 'change'], ['fin_e|sd', 'add']]);
    const par = parity(r, p.after, 'A');
    expect(par).toMatchObject({ ok: true, rows: [], net: { sheet: -500, record: -500 } });
    expect(par.tabs.find((t) => t.tab === 'expenses_p2')).toMatchObject({ sheet: { live: 1, all: 1 }, record: { live: 1, all: 2 } });
    // a missing config tab never fails the parity; the record's money read without the Sheet: every row named
    expect(par.tabs.find((t) => t.tab === 'config')).toMatchObject({ sheet: { all: 0 }, record: { all: 0 } });
    expect(parity(read({}, true), p.after, 'A')).toMatchObject({ ok: false, rows: ['mv'] });
  });

  it('the config: lists past 50 cut and said; one the contract can’t take, not synced; the record’s config never deleted', () => {
    const many = Array.from({ length: 60 }, (_, i) => `c${i}`).join(', ');
    const m = mapSheet(read({ config: [['categories', many], ['note_presets', many]] }), 'A');
    expect(m.config).toEqual(['cats cut to 50 of 60', 'notes cut to 50 of 60']);
    expect((m.rows.find((x) => x.type === 'fin_c')!.data.cats as string[]).length).toBe(50);
    const blank = mapSheet(read({ config: [['categories', '\u200b']] }), 'A');
    expect([blank.rows.some((x) => x.type === 'fin_c'), blank.config]).toEqual([false, ['the config is not one the contract takes: not synced']]);
    const r = read({}, true);
    expect(plan(mapSheet(r, 'A'), held([['phone-c', 'fin_c', { id: 'cfg', cats: ['x'], split: { A: 5000, B: 5000 }, notes: [] }]]), r, { now: NOW }).actions).toEqual([]);
  });

  it('the config’s import rules (the desk’s) are kept: the Sheet’s config equal but for them is the same, a change carries them', () => {
    const r = SAMPLE(), m = mapSheet(r, 'A');
    const c = m.rows.find((x) => x.type === 'fin_c')!.data;
    const rules = [{ p: 'マーケット', m: 'share' }];
    expect(plan(m, held([['fin-imp-fin_c|cfg', 'fin_c', { ...c, rules }]]), r, { now: NOW }).actions.filter((a) => a.slot === 'fin_c|cfg')).toEqual([]);
    const changed = plan(m, held([['fin-imp-fin_c|cfg', 'fin_c', { ...c, notes: [], rules }]]), r, { now: NOW }).actions.find((a) => a.slot === 'fin_c|cfg')!;
    expect(changed.send!.data).toEqual({ ...c, rules });
  });

  it('a snapshot row it can’t read, or not the money’s, is no slot', () => {
    const rows = [['t', 'A', 'e1', 'fin_e', '{oops'], ['t', 'A', 'e2', 'find', '{"id":"x"}'], ['t', 'A', 'e3', 'fin_e', '[1]'], ['t', 'A', 'e4', 'fin_t', '{"id":"rent"}']];
    expect([...heldOf(rows).keys()]).toEqual(['fin_t|rent']);
  });
});

describe('the two reads, against mocks (finSheet.ts mintToken, getSheet)', () => {
  const URL_ = 'https://script.example/macros/s/SECRET-DEPLOYMENT/exec', KEY = 'k'.repeat(64);
  const reply = (body: string, status = 200) => Promise.resolve(new Response(body, { status }));
  it('POSTs {key} as text/plain and takes {token, spreadsheetId}; a refusal or junk never echoes a secret', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const ok = await mintToken((u, i) => (calls.push([u, i]), reply(JSON.stringify({ token: 'ya29.TOKEN', spreadsheetId: 'SHEET-ID' }))), URL_, KEY);
    expect(ok).toEqual({ token: 'ya29.TOKEN', sheetId: 'SHEET-ID' });
    expect(calls[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: KEY }), redirect: 'follow' });
    for (const [body, msg] of [[JSON.stringify({ error: 'unauthorized' }), /app key was refused/], [JSON.stringify({ error: 'unavailable' }), /authorization lapsed/], ['<html>quota</html>', /did not answer JSON/], [JSON.stringify({ token: 'ya29.TOKEN' }), /no sheet id/], ['null', /no token/]] as const) {
      const err = await mintToken(() => reply(body), URL_, KEY).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(msg);
      expect((err as Error).message).not.toMatch(/SECRET|kkkk|TOKEN|SHEET-ID/);
    }
    expect(((await mintToken(() => Promise.reject(new Error(`connect ${URL_}`)), URL_, KEY).catch((e: Error) => e)) as Error).message).not.toMatch(/SECRET/);
  });

  it('GETs the five ranges in one batchGet with the token; a missing config tab asked again without it', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const got = await getSheet((u, i) => (calls.push([u, i]), reply(JSON.stringify({ valueRanges: sheet({ p1: [row({ id: 'a', amount: '1' })] }) }))), 'ya29.TOKEN', 'SHEET-ID');
    const u = new URL(calls[0][0]);
    expect(u.pathname).toBe('/v4/spreadsheets/SHEET-ID/values:batchGet');
    expect(u.searchParams.getAll('ranges')).toEqual(SHEET_RANGES);
    expect(SHEET_RANGES).toEqual(['expenses_p1!A2:G', 'expenses_p2!A2:G', 'settlements!A2:F', 'recurring!A2:J', 'config!A:B']);
    expect(u.searchParams.get('majorDimension')).toBe('ROWS');
    expect(calls[0][1]).toMatchObject({ headers: { Authorization: 'Bearer ya29.TOKEN' } });
    expect(calls[0][1]?.method).toBeUndefined();
    expect(got.configMissing).toBe(false);
    let n = 0;
    const retry = await getSheet((url) => (n++ === 0 ? reply('{}', 400) : (expect(new URL(url).searchParams.getAll('ranges')).toEqual(SHEET_RANGES.slice(0, 4)), reply(JSON.stringify({ valueRanges: [{}, {}, {}, {}] })))), 't', 's');
    expect(retry.configMissing).toBe(true);
    expect(((await getSheet(() => reply('{}', 403), 'ya29.TOKEN', 'SHEET-ID').catch((e: Error) => e)) as Error).message).toBe('fin-sync: Google Sheets answered HTTP 403');
  });
});

describe('a sync end to end through the record (fin_import sync)', () => {
  let store: StoreCore;
  let now: number;
  beforeEach(() => {
    now = NOW;
    const db = memSql();
    store = new StoreCore({ sql: db.sql, tx: db.tx, keys: { KEY_A: 'a'.repeat(64), KEY_B: 'b'.repeat(64), KEY_C: 'c'.repeat(64) }, now: () => now, notify: () => {} });
  });
  const snapshot = () => heldOf((store.handle({ key: 'a'.repeat(64), action: 'snapshot', kinds: 'fin' }, 100) as unknown as { rows: { events: unknown[][] } }).rows.events);
  const apply = (p: ReturnType<typeof plan>) => store.fin.importRows({ sync: true, rows: p.actions.flatMap((a) => (a.send ? [a.send] : [])) });

  it('writes the plan, reaches parity, then plans nothing; a later Sheet edit and delete follow; a phone’s edit is a conflict', () => {
    let r = SAMPLE();
    const p = plan(mapSheet(r, 'A'), snapshot(), r, { now });
    expect(apply(p)).toMatchObject({ ok: true, added: 9, changed: 0, stale: 0, bad: 0 });
    expect(parity(r, snapshot(), 'A').ok).toBe(true);
    expect(plan(mapSheet(r, 'A'), snapshot(), r, { now }).actions).toEqual([]);
    // the Sheet: e2's amount changed, e3 deleted, `odd` compacted away
    now += 60_000;
    r = read({ ...{ p1: [row({ id: 'e1', date: '2026-08-05', description: 'Shop', amount: '4210', category: 'Groceries', payer_share: '0.8' }), row({ id: 'e2', date: '2026-08-20', amount: '50', category: 'Dining', payer_share: '70' })] },
      p2: [row({ id: 'e3', date: '2026-07-15', amount: '1001', category: 'Dining', deleted_at: '2026-11-28T05:01:00.000Z' })] }, true);
    const p2 = plan(mapSheet(r, 'A'), snapshot(), r, { now });
    expect(p2.actions.filter((a) => a.slot.startsWith('fin_e|')).map((a) => [a.slot, a.kind]).sort()).toEqual([['fin_e|e2', 'change'], ['fin_e|e3', 'change'], ['fin_e|odd', 'delete'], ['fin_e|rent#2026-08', 'delete'], ['fin_e|s1', 'delete']]);
    // (the recurring tab empty now: the template deleted too; the config tab missing: the config left alone)
    expect(p2.actions.filter((a) => !a.slot.startsWith('fin_e|')).map((a) => [a.slot, a.kind])).toEqual([['fin_t|rent', 'delete']]);
    apply(p2);
    expect(parity(r, snapshot(), 'A')).toMatchObject({ ok: true, rows: [] });
    // gone is deleted already: nothing more to do for it
    expect(plan(mapSheet(r, 'A'), snapshot(), r, { now }).actions.filter((a) => a.slot.startsWith('fin_e|'))).toEqual([]);
    // a phone edits e1 (the relay keeps the import's mark): the next plan calls it a conflict
    store.handle({ key: 'b'.repeat(64), action: 'event', id: 'phone-e1', type: 'fin_e', data: { id: 'e1', k: 'x', d: '2026-08-05', amt: 4300, payer: 'A', ps: 8000, desc: 'Shop', cat: 'Groceries' } }, 100);
    const p3 = plan(mapSheet(r, 'A'), snapshot(), r, { now });
    expect(p3.actions.filter((a) => a.slot.startsWith('fin_e|')).map((a) => [a.slot, a.kind, a.why])).toEqual([['fin_e|e1', 'conflict', 'edited']]);
    // planned before the phone's next edit, sent after it: stale, never written over
    const forced = plan(mapSheet(r, 'A'), snapshot(), r, { now, force: true });
    store.handle({ key: 'b'.repeat(64), action: 'event', id: 'phone-e1b', type: 'fin_e', data: { id: 'e1', k: 'x', d: '2026-08-05', amt: 4400, payer: 'A', ps: 8000, desc: 'Shop', cat: 'Groceries' } }, 100);
    expect(apply(forced)).toMatchObject({ changed: 0, stale: 1 });
    expect(apply(plan(mapSheet(r, 'A'), snapshot(), r, { now, force: true }))).toMatchObject({ changed: 1, stale: 0 });
    expect(parity(r, snapshot(), 'A').ok).toBe(true);
    expect(store.fin.check()).toMatchObject({ drift: false });
  });
});

describe('the tools run under Node’s type stripping (no parameter property on their import chains)', () => {
  it('fin-sync.ts and record.ts load and print their usage', () => {
    const run = (f: string, ...a: string[]) => spawnSync(process.execPath, [f, ...a], { cwd: `${import.meta.dirname}/..`, encoding: 'utf8', env: { PATH: process.env.PATH } });
    expect(run('scripts/fin-sync.ts', '--p1', 'C').stderr).toMatch(/^usage: node scripts\/fin-sync\.ts/);
    expect(run('scripts/record.ts').stderr).toMatch(/^commands: /);
  });
});
