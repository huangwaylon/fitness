// The お金 v2 rebuild's plan (scripts/finRebuild.ts) on a record of made-up money (StoreCore on node:sqlite): links in
// their order (old seed, exact date + yen, confirmed), decisions up to the cutoff, the parity gate's blocks, and the ops
// sent as A taking the record to v2 (entries without imp, the config without rules, a line each), then a plan again
// empty, fincheck clean, B and the guest seeing none of it. Nothing real: every line and entry is made up.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { memSql } from './sqlite.ts';
import { oldSeedIds, planRebuild, type Confirm } from '../scripts/finRebuild.ts';
import type { BankLine } from '../../app/src/lib/contract/bankKey.ts';
import { bankKey, uuid5 } from '../../app/src/lib/contract/bankKey.ts';
import { finNet } from '../../app/src/lib/contract/finance.ts';

const KEYS = { KEY_A: 'a'.repeat(64), KEY_B: 'b'.repeat(64), KEY_C: 'c'.repeat(64) };
const T0 = Date.parse('2026-12-06T03:00:00.000Z');
/** A statement line as contract/statement.ts reads one (its own tests read the bank's rows): money in or out, the
 *  balance after, the Visa prefix and approval number split off the memo. */
const row = (d: string, raw: string, inn: number | '', out: number | '', bal: number) => {
  const m = /^Visaデビット \d+ (\d+) (.*)$/.exec(raw);
  return { d, rawD: d, yen: inn === '' ? -(out as number) : inn, bal, memo: m ? m[2] : raw, apv: m ? m[1] : null, note: '', cur: 'JPY', bad: [] };
};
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
const numbered = (rows: ReturnType<typeof row>[]): BankLine[] => rows.map((r, i) => ({ ...r, n: i + 2 }));
const lines = numbered(TABLE);
const CONFIRM: Confirm = { cutoff: '2026-10-31', pairs: [{ d: '2026-09-05', yen: -97_161, entry: 'rent#2026-09' }], cash: ['c1'], fromB: ['振込 ヤマダ'] };
const e = (id: string, o: object = {}) => ({ id, k: 'x', d: '2026-09-03', amt: 2500, payer: 'A', ps: 5000, desc: 'shop', cat: 'Food', ...o });

let store: StoreCore, db: ReturnType<typeof memSql>, now: number;
const as = (key: string) => (action: string, extra: object = {}) => store.handle({ key, action, ...extra }, 100) as Record<string, any>;
const a = as(KEYS.KEY_A), b = as(KEYS.KEY_B), g = as(KEYS.KEY_C);
let seq = 0;
const ev = (type: string, data: object) => ({ id: `t${seq++}`, type, data });
/** The record's money as A reads it (the CLI's readKind). */
const read = () => [...a('snapshot', { kinds: 'fin' }).rows.events, ...a('snapshot', { kinds: 'bank' }).rows.events].map((r: string[]) => ({ type: r[3], d: JSON.parse(r[4]) }));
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
});

describe('the plan', () => {
  it('links in order (old seed, exact date + yen, confirmed; cash left), decides up to the cutoff, holds the Visa refund, leaves November pending', () => {
    expect(oldSeedIds(lines)[1]).toBe(SEED_L1);
    const p = planRebuild(lines, read(), CONFIRM, 'X');
    expect(p.blocks).toEqual([]);
    expect(p.counts).toMatchObject({ links: { seed: 1, exact: 3, confirm: 1, held: 0 }, decisions: { p: 1, n: 1, held: 1, pending: 1 }, rewrite: 2, config: true, unchanged: 0 });
    const by = (n: number) => p.lines.find((l) => lines[l.i].n === n + 1)!.data;
    expect([by(1).v, by(2).x, by(3).x, by(4).v, by(5).x, by(6).x, by(6).v, by(7).x, by(8).x, by(9).v]).toEqual(['n', SEED_L1, 'u1', 'p', 'rent#2026-09', undefined, undefined, 'sb', 'sa', undefined]);
    expect(by(2)).toEqual({ id: bankKey('A', 'sony', '2026-09-02', -1000, 0), acct: 'sony', d: '2026-09-02', yen: -1000, bal: 99_000, memo: 'OK STORE', x: SEED_L1 });
    expect(p.months.map((m) => [m.month, m.debits, m.linked, m.personal, m.credits, m.creditsHeld])).toEqual([['2026-09', [5, 104_361], [4, 103_661], [1, 700], [3, 106_000], [1, 1000]]]);
    expect(p.templates).toEqual([{ id: 'rent', instances: 1, linked: 1, cash: 0 }]);
    // one group (2 entries + the config + 9 lines), ids `run-rebuild-<stamp>-<i>`, each event `<group>-<j>`
    expect(p.groups.map((x) => [x.id, x.events.length, x.events[0].id])).toEqual([['run-rebuild-X-0', 12, 'run-rebuild-X-0-0']]);
  });

  it('blocks: a transfer from B with nothing to link, an A-paid entry neither linked nor cash, a chain break, a pair that finds no line', () => {
    expect(planRebuild(lines, read().filter((r) => r.d.id !== 'sb'), CONFIRM, 'X').blocks).toContain('statement row 8: a transfer from B with no settlement entry to link');
    expect(planRebuild(lines, read(), { ...CONFIRM, cash: [] }, 'X').blocks).toEqual(['entry c1 (2026-09-20): A paid, up to the cutoff, not linked and not cash']);
    const broken = numbered(TABLE.filter((_, i) => i !== 2));
    expect(planRebuild(broken, read(), CONFIRM, 'X').blocks).toContain('the balance chain breaks at statement row 4');
    expect(planRebuild(lines, read(), { ...CONFIRM, pairs: [{ d: '2026-09-06', yen: -97_161, entry: 'rent#2026-09' }] }, 'X').blocks[0]).toBe('confirm pair rent#2026-09: 0 statement lines of 2026-09-06 -97161');
    expect(planRebuild(lines, read(), { ...CONFIRM, net: 1 }, 'X').blocks).toContain(`the balance is ${finNet(read().filter((r) => r.type === 'fin_e').map((r) => r.d as never))}, not confirm.net 1`);
  });
});

describe('the run (as A, ordinary groups)', () => {
  it('takes the record to v2: entries without imp, the config without rules, a line each; a plan again empty; fincheck clean; the balance kept; B and the guest see none', () => {
    const netBefore = store.fin.check().net;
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
