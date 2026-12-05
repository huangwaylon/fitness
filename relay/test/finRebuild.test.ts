// The お金 v2 rebuild's plan (scripts/finRebuild.ts) on a record of made-up money (StoreCore on node:sqlite): links in
// their order (old seed, exact date + yen, confirmed), decisions up to the cutoff, the parity gate's blocks, and the ops
// sent as A taking the record to v2 (entries without imp, the config without rules, a line each), then a plan again
// empty, fincheck clean, B and the guest seeing none of it; confirm.json's checks, its classification keys, refunds
// held by merchant, the record's lines outside the statement, and the sending (duplicate, a plan again not empty).
// Nothing real: every line and entry is made up.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { memSql } from './sqlite.ts';
import { oldSeedIds, planRebuild as plan0, readConfirm, runStamp, sendPlan, uuid5, type Confirm } from '../scripts/finRebuild.ts';
import type { SourceLine } from '../../app/src/lib/contract/sources/source.ts';
import { bankKey } from '../../app/src/lib/contract/bankKey.ts';
import { merchantKey } from '../../app/src/lib/contract/bankMemo.ts';
import { finNet } from '../../app/src/lib/contract/finance.ts';

const KEYS = { KEY_A: 'a'.repeat(64), KEY_B: 'b'.repeat(64), KEY_C: 'c'.repeat(64) };
const T0 = Date.parse('2026-12-06T03:00:00.000Z');
/** A statement line as contract/sources/ reads one (its own tests read the bank's rows): money in or out, the
 *  balance after, the memo as printed. */
const row = (d: string, memo: string, inn: number | '', out: number | '', bal: number) => ({ d, yen: inn === '' ? -(out as number) : inn, bal, memo, bad: [] as string[] });
/** The plan of A's `sony` statement. */
const planRebuild = (...a: Parameters<typeof plan0> extends [unknown, ...infer R] ? R : never) => plan0('sony', ...a);
const TABLE = [
  row('2026-09-01', '給与 カブシキガイシャ', 100_000, '', 100_000),
  row('2026-09-02', 'Visaデビット 12 111111 OK STORE', '', 1000, 99_000),
  row('2026-09-03', 'スーパーミドリ', '', 2500, 96_500),
  row('2026-09-03', 'カフェ', '', 700, 95_800),
  row('2026-09-05', '家賃 フドウサン', '', 97_161, -1_361),
  row('2026-09-10', 'Visaデビット 12 111111 OK STORE', 1000, '', -361),
  row('2026-09-12', '振込 ヤマダ ハナコ', 5000, '', 4639),
  row('2026-09-15', '振込 ヤマダ ハナコ', '', 3000, 1639),
  row('2026-11-02', 'コンビニ', '', 800, 839)
];
const numbered = (rows: ReturnType<typeof row>[]): SourceLine[] => rows.map((r, i) => ({ ...r, row: i + 2 }));
const lines = numbered(TABLE);
const BASE = { cutoff: '2026-10-31', pairs: [{ d: '2026-09-05', yen: -97_161, entry: 'rent#2026-09' }], cash: ['c1'], fromB: ['振込 ヤマダ'], toB: [] as string[] };
/** confirm.json (net: the record's balance, set once it's made). */
let CONFIRM: Confirm;
const e = (id: string, o: object = {}) => ({ id, k: 'x', d: '2026-09-03', amt: 2500, payer: 'A', ps: 5000, desc: 'shop', cat: 'Food', ...o });

let store: StoreCore, db: ReturnType<typeof memSql>, now: number;
const as = (key: string) => (action: string, extra: object = {}) => store.handle({ key, action, ...extra }, 100) as Record<string, any>;
const a = as(KEYS.KEY_A), b = as(KEYS.KEY_B), g = as(KEYS.KEY_C);
let seq = 0;
const ev = (type: string, data: object) => ({ id: `t${seq++}`, type, data });
/** The record's money as A reads it (the CLI's readKind). */
const read = () => [...a('snapshot', { kinds: 'fin' }).rows.events, ...a('snapshot', { kinds: 'bank' }).rows.events].map((r: string[]) => ({ type: r[3], d: JSON.parse(r[4]) }));
const netOf = (rows: { type: string; d: object }[]) => finNet(rows.filter((r) => r.type === 'fin_e').map((r) => r.d as never));
const SEED_L1 = uuid5('2026-09-02|OK STORE|1000|99000|1', '6f9d1a2e-4b3c-5d6e-8f70-112233445566');

beforeEach(() => {
  now = T0;
  db = memSql();
  store = new StoreCore({ sql: db.sql, tx: db.tx, keys: KEYS, now: () => now, notify: () => {} });
  // the older import's rows (marked imp: as the record holds the carried-over ones), the config with rules
  const put = (id: string, type: string, data: object, person = 'A') => db.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', `fin-imp-${type}|${id}`, `2026-11-0${(seq++ % 9) + 1}T00:00:00.000Z`, person, type, JSON.stringify(data), `${type}|${id}`);
  put(SEED_L1, 'fin_e', { ...e(SEED_L1, { d: '2026-09-02', amt: 1000 }), imp: 1 });
  put('old-b', 'fin_e', { ...e('old-b', { payer: 'B', amt: 4000 }), imp: 1 }, 'B');
  put('cfg', 'fin_c', { id: 'cfg', cats: ['Food'], split: { A: 5000, B: 5000 }, notes: [], rules: [{ p: 'スーパー', m: 'share' }] });
  for (const [type, data] of [
    ['fin_e', e('u1')],
    ['fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 97_161, ps: null, months: [], day: 3, from: '2026-09', to: null }],
    ['fin_e', e('rent#2026-09', { amt: 97_161, d: '2026-09-03' })],
    ['fin_e', e('sb', { k: 's', ps: 0, payer: 'B', amt: 5000, d: '2026-09-12', cat: '' })],
    ['fin_e', e('sa', { k: 's', ps: 0, payer: 'A', amt: 3000, d: '2026-09-15', cat: '' })],
    ['fin_e', e('c1', { amt: 400, d: '2026-09-20' })]
  ] as const) expect(a('event', ev(type, data)).ok, JSON.stringify(data)).toBe(true);
  CONFIRM = { ...BASE, net: netOf(read()) };
});

describe('the plan', () => {
  it('links in order (old seed, exact date + yen, confirmed; cash left), decides up to the cutoff, holds the Visa refund, leaves November pending', () => {
    expect(oldSeedIds(lines)[1]).toBe(SEED_L1);
    const p = planRebuild(lines, read(), CONFIRM, 'X');
    expect(p.blocks).toEqual([]);
    expect(p.counts).toMatchObject({ links: { seed: 1, exact: 3, confirm: 1, held: 0 }, decisions: { p: 1, n: 1, held: 1, pending: 1 }, rewrite: 2, config: true, unchanged: 0 });
    const by = (n: number) => p.lines.find((l) => lines[l.i].row === n + 1)!.data;
    expect([by(1).v, by(2).x, by(3).x, by(4).v, by(5).x, by(6).x, by(6).v, by(7).x, by(8).x, by(9).v]).toEqual(['n', SEED_L1, 'u1', 'p', 'rent#2026-09', undefined, undefined, 'sb', 'sa', undefined]);
    expect(by(2)).toEqual({ id: bankKey('A', 'sony', '2026-09-02', -1000, 0), acct: 'sony', d: '2026-09-02', yen: -1000, bal: 99_000, memo: 'Visaデビット 12 111111 OK STORE', x: SEED_L1 });
    expect(p.months.map((m) => [m.month, m.debits, m.linked, m.personal, m.credits, m.creditsHeld])).toEqual([['2026-09', [5, 104_361], [4, 103_661], [1, 700], [3, 106_000], [1, 1000]]]);
    expect(p.templates).toEqual([{ id: 'rent', instances: 1, linked: 1, cash: 0 }]);
    // one group (2 entries + the config + 9 lines), ids `run-rebuild-<stamp>-<i>`, each event `<group>-<j>`
    expect(p.groups.map((x) => [x.id, x.events.length, x.events[0].id])).toEqual([['run-rebuild-X-0', 12, 'run-rebuild-X-0-0']]);
  });

  it('blocks: a transfer from B with nothing to link, an A-paid entry neither linked nor cash, a chain break, a pair that finds no line', () => {
    expect(planRebuild(lines, read().filter((r) => r.d.id !== 'sb'), CONFIRM, 'X').blocks).toContain('statement row 8: a transfer from B (fromB "振込 ヤマダ") with no settlement entry to link');
    expect(planRebuild(lines, read(), { ...CONFIRM, cash: [] }, 'X').blocks).toEqual(['entry c1 (2026-09-20): A paid, up to the cutoff, not linked and not cash']);
    const broken = numbered(TABLE.filter((_, i) => i !== 2));
    expect(planRebuild(broken, read(), CONFIRM, 'X').blocks).toContain('the balance chain breaks at statement row 4');
    expect(planRebuild(lines, read(), { ...CONFIRM, pairs: [{ d: '2026-09-06', yen: -97_161, entry: 'rent#2026-09' }] }, 'X').blocks[0]).toBe('confirm pair rent#2026-09: 0 statement lines of 2026-09-06 -97161');
    expect(planRebuild(lines, read(), { ...CONFIRM, net: 1 }, 'X').blocks).toContain(`the balance is ${CONFIRM.net}, not confirm.net 1`);
  });
});

describe('confirm.json (readConfirm): anything missing, malformed or unknown blocks', () => {
  it('names each problem; the plan is nothing but its blocks', () => {
    expect(readConfirm({}).problems).toEqual([
      'confirm.json: cutoff missing or not a date (YYYY-MM-DD)',
      "confirm.json: net missing or not whole yen (the balance, A's side, the record holds now)",
      'confirm.json: toB missing (required: [] for none)',
      'confirm.json: fromB missing (required: [] for none)',
      'confirm.json: cash missing (required: [] for none)',
      'confirm.json: pairs missing (required: [] for none)'
    ]);
    const bad = (o: object) => readConfirm({ ...CONFIRM, ...o }).problems;
    expect(bad({})).toEqual([]);
    expect(bad({ fromB: [], toB: [], pairs: [], cash: [], pending: [], notSpending: [] })).toEqual([]);
    expect(bad({ cutoff: '2026-13-01' })).toEqual(['confirm.json: cutoff missing or not a date (YYYY-MM-DD)']);
    for (const net of ['-36584', 1.5, null]) expect(bad({ net })[0]).toMatch(/^confirm\.json: net missing/);
    expect(bad({ toB: undefined })).toEqual(['confirm.json: toB missing (required: [] for none)']);
    expect(bad({ fromB: '振込' })).toEqual(['confirm.json: fromB not a list of strings']);
    expect(bad({ pending: [1] })).toEqual(['confirm.json: pending not a list of strings']);
    expect(bad({ notSpending: [' ・'] })).toEqual(['confirm.json: notSpending has an empty pattern (it would match every line)']);
    expect(bad({ notspending: [] })).toEqual(['confirm.json: unknown key "notspending"']);
    expect(bad({ pairs: [{ d: '2026-09-05', yen: '97161', entry: 'r' }] })).toEqual(['confirm.json: pairs[0] is not {d: YYYY-MM-DD, yen: signed whole yen, entry: an id}']);
    expect(readConfirm([]).problems[0]).toBe('confirm.json: not an object');
    const p = planRebuild(lines, read(), { ...CONFIRM, net: undefined }, 'X');
    expect([p.blocks, p.groups, p.counts.ops]).toEqual([["confirm.json: net missing or not whole yen (the balance, A's side, the record holds now)"], [], 0]);
  });
});

describe('classification up to the cutoff: confirm.pending, notSpending, toB, fromB, then the rules', () => {
  const by = (p: ReturnType<typeof planRebuild>, n: number) => p.lines.find((l) => lines[l.i].row === n + 1)!;
  it('pending keeps a line undecided (held, not a block); notSpending makes it v n; the table counts rows and yen per rule and pattern', () => {
    const p = planRebuild(lines, read(), { ...CONFIRM, pending: ['かふぇ'] }, 'X');
    expect(p.blocks).toEqual([]);
    expect([by(p, 4).data.v, by(p, 4).hold, by(p, 4).rule, by(p, 4).pat]).toEqual([undefined, 'pending', 'pending', 'かふぇ']);
    expect(p.counts.decisions).toMatchObject({ p: 0, kept: 1, held: 1, pending: 1 });
    expect(p.months[0]).toMatchObject({ personal: [0, 0], held: [1, 700] });
    expect(p.classes).toContainEqual({ rule: 'pending', pat: 'かふぇ', n: 1, yen: 700 });
    expect(p.classes.map((c) => [c.rule, c.n]).sort()).toEqual([['after', 1], ['confirm', 1], ['credit', 1], ['exact', 3], ['pending', 1], ['refundApv', 1], ['seed', 1]]);
    const q = planRebuild(lines, read(), { ...CONFIRM, notSpending: ['カフェ'] }, 'X');
    expect([q.blocks, by(q, 4).data.v, by(q, 4).rule]).toEqual([[], 'n', 'notSpending']);
    expect(q.months[0]).toMatchObject({ notSpend: [1, 700] });
  });

  it('toB: an unlinked debit to B blocks, unless pending names it too; without toB it is personal', () => {
    const rows = read().filter((r) => r.d.id !== 'sa'), net = netOf(rows);
    const c = { ...CONFIRM, net, toB: ['振込 ヤマダ'] };
    expect(planRebuild(lines, rows, c, 'X').blocks).toContain('statement row 9: a transfer to B (toB "振込 ヤマダ") with no settlement entry to link');
    const kept = planRebuild(lines, rows, { ...c, pending: ['ヤマダ ハナコ'] }, 'X');
    expect([kept.blocks, by(kept, 8).hold]).toEqual([[], 'pending']);
    expect(by(planRebuild(lines, rows, { ...CONFIRM, net }, 'X'), 8).data.v).toBe('p');
  });

  it('refunds held: a credit of a linked shared debit\'s merchant within 60 days and ≤ its yen; others not spending, listed by merchant key', () => {
    const t2 = numbered([
      ...TABLE.slice(0, 8),
      row('2026-09-20', 'スーパーミドリ', 500, '', 2139),
      row('2026-09-25', 'スーパーミドリ', 3000, '', 5139),
      row('2026-09-26', 'カフェ', 100, '', 5239),
      row('2026-11-02', 'コンビニ', '', 800, 4439)
    ]);
    const p = planRebuild(t2, read(), CONFIRM, 'X');
    expect(p.blocks).toEqual([]);
    expect(p.lines.slice(8, 11).map((l) => [l.rule, l.hold, l.data.v])).toEqual([['refundMerchant', 'refund', undefined], ['credit', null, 'n'], ['credit', null, 'n']]);
    expect(p.counts.decisions.held).toBe(2);
    expect(p.months[0].creditsHeld).toEqual([2, 1500]);
    expect(p.notSpendingCredits).toEqual([merchantKey('カフェ'), merchantKey('スーパーミドリ'), merchantKey('給与 カブシキガイシャ')].map((key) => ({ key, n: 1, yen: key === merchantKey('カフェ') ? 100 : key === merchantKey('スーパーミドリ') ? 3000 : 100_000 })));
  });
});

describe('the record\'s lines outside this statement count in the links', () => {
  const outside = (x: string) => ({ id: bankKey('A', 'sony', '2026-08-31', -2500, 0), acct: 'sony', d: '2026-08-31', yen: -2500, bal: 0, memo: 'スーパーミドリ', x });
  it('an entry a stored line outside holds is never linked again; a pair naming it blocks; a held line in the file too blocks', () => {
    expect(a('event', ev('fin_b', outside('u1'))).ok).toBe(true);
    const p = planRebuild(lines, read(), CONFIRM, 'X');
    expect(p.blocks).toEqual([]);
    expect([p.counts.links.exact, p.lines[2].data.x, p.lines[2].data.v]).toEqual([2, undefined, 'p']);
    expect(planRebuild(lines, read(), { ...CONFIRM, pairs: [...CONFIRM.pairs, { d: '2026-09-03', yen: -2500, entry: 'u1' }] }, 'X').blocks).toEqual(['confirm pair u1: the line or the entry is linked already']);
    // (a second live link of u1: the relay refuses it now, entry linked; a record of before the rule may hold one)
    const second = { id: bankKey('A', 'sony', '2026-09-03', -2500, 0), acct: 'sony', d: '2026-09-03', yen: -2500, bal: 96_500, memo: 'スーパーミドリ', x: 'u1' };
    expect(a('event', ev('fin_b', second))).toMatchObject({ ok: false, detail: 'entry linked' });
    db.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', 'old-second', '2026-11-30T00:00:00.000Z', 'A', 'fin_b', JSON.stringify(second), `fin_b|${second.id}`);
    expect(planRebuild(lines, read(), CONFIRM, 'X').blocks).toEqual(['entry u1 linked by two held lines', 'entry u1 linked 2 times (lines outside this statement counted)']);
  });
});

describe('the run\'s sending (sendPlan)', () => {
  const send = (events: unknown[]) => Promise.resolve(a('events', { events }));
  it('sends each group, then a plan again must be empty; a second send of the same groups is `duplicate`: a failure, never sent', async () => {
    const stamp = runStamp(new Date('2026-12-05T10:11:12.345Z'), 'a1-b2');
    expect(stamp).toBe('20261205101112_a1b2');
    expect(runStamp(new Date('2026-12-05T10:11:12.345Z'), 'c3d4')).not.toBe(stamp);
    const p = planRebuild(lines, read(), CONFIRM, stamp);
    const ok = await sendPlan(p, send, async () => planRebuild(lines, read(), CONFIRM, stamp));
    expect(ok).toEqual({ ok: true, sent: 12, out: [`sent run-rebuild-${stamp}-0: 12 ops`, 'done: a plan again is empty. Next: node scripts/record.ts fincheck'] });
    // finlog {run} reads the rebuild's run
    expect(a('finlog', { run: `run-rebuild-${stamp}` }).rows).toHaveLength(12);
    const dup = await sendPlan(p, send, async () => planRebuild(lines, read(), CONFIRM, stamp));
    expect([dup.ok, dup.sent, dup.out[0]]).toEqual([false, 0, `group run-rebuild-${stamp}-0 refused (duplicate: its ids were sent before): stopped after 0 ops; run it again (what's in sends nothing)`]);
  });

  it('a plan again not empty fails with why; a group refused stops it', async () => {
    const p = planRebuild(lines, read(), CONFIRM, 'S');
    const refused = await sendPlan(p, async () => ({ ok: false, error: 'unauthorized' }), async () => p);
    expect([refused.ok, refused.sent, refused.out]).toEqual([false, 0, ["group run-rebuild-S-0 refused (unauthorized): stopped after 0 ops; run it again (what's in sends nothing)"]]);
    const r = await sendPlan(p, send, async () => p);
    expect([r.ok, r.sent, r.out.at(-1)]).toEqual([false, 12, "FAILED: a plan again isn't empty: 12 ops (fin_c 1, fin_e 2, fin_b 9), 0 blocks"]);
  });
});

describe('the run (as A, ordinary groups)', () => {
  it('takes the record to v2: entries without imp, the config without rules, a line each; a plan again empty; fincheck clean; the balance kept; B and the guest see none', () => {
    // (the balance of the entries as read, their older mark aside)
    const netBefore = finNet(read().filter((r) => r.type === 'fin_e').map((r) => ({ ...r.d, imp: undefined }) as never));
    const p = planRebuild(lines, read(), CONFIRM, '202612060300');
    for (const grp of p.groups) expect(a('events', { events: grp.events }).results.every((r: { ok: boolean }) => r.ok)).toBe(true);
    const again = planRebuild(lines, read(), CONFIRM, '202612060301');
    expect([again.counts.ops, again.blocks, again.counts.unchanged]).toEqual([0, [], 9]);
    expect(read().some((r) => r.d.imp !== undefined || r.d.rules !== undefined)).toBe(false);
    expect(store.fin.check()).toMatchObject({ drift: false, bad: 0, net: netBefore });
    expect(a('finlog', { g: 'run-rebuild-202612060300-0-0' }).rows).toHaveLength(12);
    expect(b('snapshot', { kinds: 'bank' }).rows.events).toEqual([]);
    expect(b('finlog', { type: 'fin_b' }).rows).toEqual([]);
    expect(g('snapshot').rows.events.some((r: string[]) => r[3].startsWith('fin_'))).toBe(false);
  });
});
