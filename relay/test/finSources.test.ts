// お金's sources tool (scripts/fin-sources.ts; its logic scripts/fin/): the old sheet read as the old app reads it and
// mapped to the record (oldSheet.ts), bank statements keyed (sources.ts), decisions.json made from a v2-shaped record
// (its UUID lines mapped to the readable keys), pairs checked (inputs.ts), and the plan (plan.ts): the target, its
// links in their order, the rest staged as the desk stages it (the owner's fin_r), the parity gate's blocks, the diff; then a wipe and the
// whole target sent as each row's person, a plan again empty, fincheck clean. MADE-UP rows only: no real entry, shop,
// statement or person.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { FIN_RESET_CONFIRM } from '../src/finance.ts';
import { memSql } from './sqlite.ts';
import { finNet } from '../../app/src/lib/contract/finance.ts';
import { getSheet, mapSheet, mintToken, readSheet, sheetFileOf, sheetMonthSpend, sheetNet, type SheetFile } from '../scripts/fin/oldSheet.ts';
import { legacyId, legacyN, oldSeedIds, readStatement, uuid5, type Statement } from '../scripts/fin/sources.ts';
import { dumpProblems, exportDecisions, readDecisions, readPairs, recRowOf, type Decisions, type RecRow } from '../scripts/fin/inputs.ts';
import { plan, runStamp, sendPlan, type Ev, type Plan, type PlanIn } from '../scripts/fin/plan.ts';

const KEYS = { KEY_A: 'a'.repeat(64), KEY_B: 'b'.repeat(64), KEY_C: 'c'.repeat(64) };
const T0 = Date.parse('2026-12-06T03:00:00.000Z');

// ---------------------------------------------------------------- a made-up statement (Sony's 普通預金 shape)
const HEAD = '"取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"';
const ROWS: [string, string, string, string, string][] = [
  ['2026年9月1日', '給与 カブシキガイシャ', '100000.0', '', '100000.0'],
  ['2026年9月2日', 'Visaデビット　12　111111　OK STORE', '', '1000.0', '99000.0'],
  ['2026年9月3日', 'スーパーミドリ', '', '2500.0', '96500.0'],
  ['2026年9月3日', 'カフェ', '', '700.0', '95800.0'],
  ['2026年9月5日', '家賃 フドウサン', '', '97161.0', '-1361.0'],
  ['2026年9月10日', 'Visaデビット　12　111111　OK STORE', '1000.0', '', '-361.0'],
  ['2026年9月12日', '振込 ヤマダ ハナコ', '5000.0', '', '4639.0'],
  ['2026年9月15日', '振込 ヤマダ ハナコ', '', '3000.0', '1639.0'],
  ['2026年9月20日', 'ATM', '', '500.0', '1139.0'],
  ['2026年9月25日', '本屋', '', '1000.0', '139.0'],
  ['2026年11月2日', 'コンビニ', '', '800.0', '-661.0'],
  ['2026年11月3日', 'コンビニ', '', '100.0', '-761.0']
];
const csvText = (rows = ROWS) => [HEAD, ...rows.map((r) => `"${r[0]}","${r[1]}","","JPY","${r[2]}","${r[3]}","${r[4]}"`)].join('\r\n') + '\r\n';
/** The same statement as the bank exports it: Shift_JIS (made with Python's shift_jis codec). */
const SJIS = 'Io7miPiT+iIsIpNFl3YiLCKOUY1sj+6V8SIsIpLKid0iLCKXYZP8inoiLCKI+I9vinoiLCKNt4j4jmONgiINCiIyMDI2lE45jI4xk/oiLCKLi5deIINKg3WDVoNMg0uDQ4NWg4MiLCIiLCJKUFkiLCIxMDAwMDAuMCIsIiIsIjEwMDAwMC4wIg0KIjIwMjaUTjmMjjKT+iIsIlZpc2GDZoNyg2KDZ4FAMTKBQDExMTExMYFAT0sgU1RPUkUiLCIiLCJKUFkiLCIiLCIxMDAwLjAiLCI5OTAwMC4wIg0KIjIwMjaUTjmMjjOT+iIsIoNYgVuDcIFbg36DaIOKIiwiIiwiSlBZIiwiIiwiMjUwMC4wIiwiOTY1MDAuMCINCiIyMDI2lE45jI4zk/oiLCKDSoN0g0YiLCIiLCJKUFkiLCIiLCI3MDAuMCIsIjk1ODAwLjAiDQoiMjAyNpROOYyONZP6IiwiicaSwCCDdINog0WDVIOTIiwiIiwiSlBZIiwiIiwiOTcxNjEuMCIsIi0xMzYxLjAiDQoiMjAyNpROOYyOMTCT+iIsIlZpc2GDZoNyg2KDZ4FAMTKBQDExMTExMYFAT0sgU1RPUkUiLCIiLCJKUFkiLCIxMDAwLjAiLCIiLCItMzYxLjAiDQoiMjAyNpROOYyOMTKT+iIsIpBVjZ4gg4SDfYNfIINug2mDUiIsIiIsIkpQWSIsIjUwMDAuMCIsIiIsIjQ2MzkuMCINCiIyMDI2lE45jI4xNZP6IiwikFWNniCDhIN9g18gg26DaYNSIiwiIiwiSlBZIiwiIiwiMzAwMC4wIiwiMTYzOS4wIg0KIjIwMjaUTjmMjjIwk/oiLCJBVE0iLCIiLCJKUFkiLCIiLCI1MDAuMCIsIjExMzkuMCINCiIyMDI2lE45jI4yNZP6IiwilnuJriIsIiIsIkpQWSIsIiIsIjEwMDAuMCIsIjEzOS4wIg0KIjIwMjaUTjExjI4yk/oiLCKDUoOTg3KDaiIsIiIsIkpQWSIsIiIsIjgwMC4wIiwiLTY2MS4wIg0KIjIwMjaUTjExjI4zk/oiLCKDUoOTg3KDaiIsIiIsIkpQWSIsIiIsIjEwMC4wIiwiLTc2MS4wIg0K';
const statement = (rows = ROWS): Statement => {
  const s = readStatement('sony', 'A', new TextEncoder().encode(csvText(rows)));
  if ('error' in s) throw new Error(s.error);
  return s;
};
const ST = statement();
const K = ST.lines.map((l) => l.key!);
/** The retired desk import's id for line 2 (the old seed): an entry of the sheet carries it. */
const SEED = oldSeedIds(ST.lines)[1];

// ---------------------------------------------------------------- a made-up sheet (the old app's five ranges)
const exp = (d: string, desc: string, amt: string, share: string, del: string, id: string) => [d, desc, amt, 'Food', share, del, id];
const P1 = [
  exp('2026-09-02', 'OK STORE', '1,000', '0.5', '', SEED),
  exp('2026-09-03', 'スーパー', '2500', '50%', '', 'e-super'),
  exp('2026-09-03', 'カフェ', '700', '', '2026-09-04T00:00:00.000Z', 'e-cafe'),
  exp('2026-09-04', '家賃', '97161', '0.5', '', 'rent#2026-09'),
  exp('2026-09-20', '現金', '300', '0.5', '', 'e-cash'),
  // (moved to p2: the old tab's row a tombstone)
  exp('2026-09-08', 'moved', '600', '0.5', '2026-09-09T00:00:00.000Z', 'e-moved'),
  exp('2026-11-02', 'コンビニ', '800', '0.5', '', 'e-conv')
];
const P2 = [exp('2026-09-08', 'moved', '600', '0.5', '', 'e-moved'), exp('2026-09-10', 'パン', '400', '0.6', '', 'e-pan')];
const SETTLE = [['2026-09-15', '精算', '3000', 'p1', '', 's-1'], ['2026-09-12', '精算', '5000', 'P2', '', 's-2']];
const RECUR = [['家賃', '97161', 'Rent', 'p1', '0.5', '', '4', '', '', 'rent']];
const CONFIG = [['categories', 'Food, Rent'], ['default_split_p1', '0.5'], ['default_split_p2', '60%'], ['note_presets', 'lunch']];
const sheetFile = (o: { p1?: unknown[][]; p2?: unknown[][]; s?: unknown[][]; r?: unknown[][]; c?: unknown[][] } = {}): SheetFile => ({
  valueRanges: [{ values: o.p1 ?? P1 }, { values: o.p2 ?? P2 }, { values: o.s ?? SETTLE }, { values: o.r ?? RECUR }, { values: o.c ?? CONFIG }], configMissing: false
});

/** The cutoff, and the other member's name as the statements print it (a transfer: the stage's step 2). */
const CUTOFF = '2026-10-31', NAMES = { A: 'ウェイ', B: 'ヤマダ' };
const PAIRS = { pairs: [{ d: '2026-09-05', yen: -97_161, entry: 'rent#2026-09' }], cash: ['e-cash'] };
const NO_DECISIONS: Decisions = { v: 1, at: '', lines: {}, entries: [] };

// ---------------------------------------------------------------- the record (StoreCore on node:sqlite)
let store: StoreCore, db: ReturnType<typeof memSql>, now: number;
const keyOf = (p: 'A' | 'B') => (p === 'A' ? KEYS.KEY_A : KEYS.KEY_B);
const api = (p: 'A' | 'B', action: string, extra: object = {}) => store.handle({ key: keyOf(p), action, ...extra }, 100) as Record<string, any>;
/** The record's money as the tool reads it (fin-sources.ts readRecord): the members' kinds as A, each member's lines. */
const readRecord = (): RecRow[] => [api('A', 'snapshot', { kinds: 'fin' }), api('A', 'snapshot', { kinds: 'bank' }), api('B', 'snapshot', { kinds: 'bank' })]
  .flatMap((r) => r.rows.events.map(recRowOf).filter(Boolean) as RecRow[]);
const send = async (who: 'A' | 'B', events: Ev[]) => api(who, 'events', { events });
let seq = 0;
/** A row as v2 left it in the record: written straight in (a UUID line the relay no longer takes, an imported row). */
const put = (type: string, data: Record<string, unknown>, person = 'A', id = `v2-${seq++}`) =>
  db.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', id, `2026-12-0${(seq % 5) + 1}T00:00:00.000Z`, person, type, JSON.stringify(data), `${type}|${String(data.id)}`);
const line = (i: number, o: object = {}) => {
  const l = ST.lines[i];
  return { id: legacyId('A', 'sony', l.d!, l.yen!, Number(l.key!.split(':').at(-1))), acct: 'sony', d: l.d, yen: l.yen, bal: l.bal, memo: l.memo, ...o };
};
/** v2's record: the sheet's rows (two marked imp), a desk entry, the config with its rules, UUID lines with decisions. */
function seedV2(): void {
  const m = mapSheet(readSheet(sheetFile()));
  for (const r of m.rows) put(r.type, r.type === 'fin_e' && (r.data.id === 'e-super' || r.data.id === 'e-pan') ? { ...r.data, imp: 1 } : r.type === 'fin_c' ? { ...r.data, rules: [{ p: 'x' }] } : r.data, r.type === 'fin_c' ? 'A' : String(r.data.payer));
  put('fin_e', { id: 'dk-new', k: 'x', d: '2026-09-25', amt: 1000, payer: 'A', ps: 5000, desc: '本', cat: 'Food' });
  put('fin_b', line(9, { x: 'dk-new' }));
  put('fin_b', line(3, { v: 'p', cat: 'Food', note: 'n1' }));
  put('fin_b', line(8, { v: 'n' }));
  put('fin_b', line(11));
}
const exported = (): Decisions => {
  const e = exportDecisions(readRecord(), readSheet(sheetFile()).ids, '2026-12-06T00:00:00.000Z');
  expect(e.problems).toEqual([]);
  return e.d;
};
let runs = 0;
const planOf = (o: Partial<PlanIn> & { file?: SheetFile } = {}): Plan => {
  const sheet = readSheet(o.file ?? sheetFile());
  return plan({ sheet, mapped: mapSheet(sheet), decisions: NO_DECISIONS, statements: [ST], cutoff: CUTOFF, names: NAMES, pairs: readPairs(PAIRS).p, record: readRecord(), wipe: false, stamp: `T_${++runs}`, ...o });
};
const kinds = (p: Plan) => [...new Set(p.blocks.map((b) => b.kind))];

beforeEach(() => {
  now = T0;
  db = memSql();
  store = new StoreCore({ sql: db.sql, tx: db.tx, keys: KEYS, now: () => now, notify: () => {} });
});

describe('the old sheet (oldSheet.ts: the old app\'s reading, line for line)', () => {
  it('reconciles a payer move and tombstones; amounts, shares, blank cells and the config as the old app reads them', () => {
    const r = readSheet(sheetFile({ p1: [...P1, exp('2026-09-09', 'x', '10', '0.5', '2026-09-10T00:00:00Z', 'e-dead'), exp('2026-09-09', 'x', '10', '0.5', '2026-09-11T00:00:00Z', 'e-dead'), ['', '', '', '', '', '', ''], ['2026-09-09', 'junk', 'abc', '', '', '', 'e-junk']] }));
    const by = new Map(r.entries.map((e) => [e.id, e]));
    expect([by.get('e-moved')!.payer, by.get('e-moved')!.deletedAt]).toEqual(['p2', null]);
    expect(by.get('e-dead')!.deletedAt).toBe('2026-09-11T00:00:00Z');
    expect([by.get(SEED)!.amountYen, by.get('e-super')!.payerShare, by.get('e-cafe')!.payerShare, by.get('s-2')!.payer]).toEqual([1000, 0.5, 0.5, 'p2']);
    expect(r.refs.map((x) => [x.tab, x.row, x.why])).toEqual([['expenses_p1', 12, 'undecodedRows'], ['expenses_p1', 7, 'superseded'], ['expenses_p1', 9, 'superseded']]);
    expect(r.templates[0]).toMatchObject({ id: 'rent', months: null, dayOfMonth: 4, activeFrom: null, payerShare: 0.5 });
    expect(r.config).toMatchObject({ categories: ['Food', 'Rent'], defaultSplitP1: 0.5, defaultSplitP2: 0.6, notePresets: ['lunch'] });
    expect([...r.ids.entries]).toContain('e-junk');
  });

  it('maps p1 → A, p2 → B, the sheet\'s ids kept; a settlement k s share 0; a tombstone del; never imp or rules', () => {
    const m = mapSheet(readSheet(sheetFile({ p1: [...P1, exp('2026-09-09', 'x', '10', '0.5', '', 'bad id')] })));
    const e = Object.fromEntries(m.rows.filter((r) => r.type === 'fin_e').map((r) => [r.data.id, r.data]));
    expect(e['e-super']).toEqual({ id: 'e-super', k: 'x', d: '2026-09-03', amt: 2500, payer: 'A', ps: 5000, desc: 'スーパー', cat: 'Food' });
    expect(e['e-pan']).toMatchObject({ payer: 'B', ps: 6000 });
    expect(e['s-1']).toMatchObject({ k: 's', ps: 0, payer: 'A' });
    expect(e['s-2']).toMatchObject({ k: 's', ps: 0, payer: 'B' });
    expect(e['e-cafe']).toMatchObject({ del: Date.parse('2026-09-04T00:00:00.000Z') });
    expect(m.rows.find((r) => r.type === 'fin_t')!.data).toEqual({ id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 97161, ps: 5000, months: [], day: 4, from: '2000-01', to: null });
    expect(m.rows.find((r) => r.type === 'fin_c')!.data).toEqual({ id: 'cfg', cats: ['Food', 'Rent'], split: { A: 5000, B: 6000 }, notes: ['lunch'] });
    expect(m.refused).toEqual([{ tab: 'expenses_p1', row: 9, id: 'bad id', why: 'id' }]);
    expect(JSON.stringify(m.rows)).not.toMatch(/"imp"|"rules"/);
  });

  it('the old app\'s sums: the balance from p1\'s side (split half-up), each month\'s spend per person', () => {
    const r = readSheet(sheetFile());
    expect(sheetNet(r.entries)).toBe(500 + 1250 + 48580 + 150 + 400 - 300 - 160 + 3000 - 5000);
    expect(sheetMonthSpend(r.entries).get('2026-09')).toEqual({ paid: { A: 1000 + 2500 + 97161 + 300, B: 1000 }, share: { A: 500 + 1250 + 48581 + 150 + 300 + 160, B: 500 + 1250 + 48580 + 150 + 300 + 240 } });
    expect(finNet(mapSheet(r).rows.filter((x) => x.type === 'fin_e').map((x) => x.data as never))).toBe(sheetNet(r.entries));
  });

  it('a saved sheet\'s shape; the reads never say the key, the token or the sheet id', async () => {
    expect(sheetFileOf({ valueRanges: [{}, {}, {}, {}] })).toEqual({ valueRanges: [{}, {}, {}, {}], configMissing: true });
    expect(sheetFileOf({ valueRanges: [{}] })).toBeNull();
    const calls: string[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url.includes('sheets.googleapis') ? 'sheets' : 'script'}`);
      if (url.includes('script')) return new Response(JSON.stringify({ token: 'TOK-secret', spreadsheetId: 'SHEET-secret' }));
      return url.includes('config') ? new Response('', { status: 400 }) : new Response(JSON.stringify({ valueRanges: [{ values: P1 }, {}, {}, {}] }));
    };
    const t = await mintToken(fetchFn, 'https://script.example/exec', 'KEY-secret');
    expect(await getSheet(fetchFn, t.token, t.sheetId)).toMatchObject({ configMissing: true });
    expect(calls).toEqual(['POST script', 'GET sheets', 'GET sheets']);
    const refused = await mintToken(async () => new Response('{"error":"unauthorized"}'), 'https://script.example/exec', 'KEY-secret').catch((e: Error) => e.message);
    expect(refused).toBe('the old sheet: the app key was refused');
  });
});

describe('statements (sources.ts)', () => {
  it('Shift_JIS as the bank exports it reads as UTF-8 does; each line keyed, n by date and yen', () => {
    const s = readStatement('sony', 'A', Uint8Array.from(Buffer.from(SJIS, 'base64')));
    expect('error' in s ? s.error : s.lines.map((l) => [l.key, l.memo, l.bal])).toEqual(ST.lines.map((l) => [l.key, l.memo, l.bal]));
    expect(K.slice(0, 4)).toEqual(['A:sony:2026-09-01:100000:0', 'A:sony:2026-09-02:-1000:0', 'A:sony:2026-09-03:-2500:0', 'A:sony:2026-09-03:-700:0']);
    expect(ST.lines[1].memo).toBe('Visaデビット 12 111111 OK STORE');
    const twice = statement([ROWS[0], ['2026年9月2日', 'A', '', '10.0', '99990.0'], ['2026年9月2日', 'B', '', '10.0', '99980.0']]);
    expect(twice.lines.map((l) => l.key!.split(':').at(-1))).toEqual(['0', '0', '1']);
    expect(readStatement('sony', 'A', new TextEncoder().encode('a,b\n1,2'))).toHaveProperty('error', expect.stringMatching(/^Can’t read this file/));
  });

  it('a v2 line id recomputes to its n; the old seed is the retired import\'s UUID v5', () => {
    expect(legacyN(legacyId('A', 'sony', '2026-09-03', -700, 3), 'sony', '2026-09-03', -700)).toBe(3);
    expect(legacyN(legacyId('A', 'sony', '2026-09-03', -700, 0), 'sony', '2026-09-03', -701)).toBeNull();
    expect(SEED).toBe(uuid5('2026-09-02|OK STORE|1000|99000|1', '6f9d1a2e-4b3c-5d6e-8f70-112233445566'));
  });
});

describe('the inputs (inputs.ts): anything missing, malformed or unknown is a problem', () => {
  it('decisions.json, pairs.json', () => {
    expect(readDecisions({ v: 1, at: 'x', lines: { [K[1]]: { x: 'e1', note: 'n' }, [K[2]]: { v: 'p', cat: 'Food' } }, entries: [{ type: 'fin_e', data: { id: 'e1', k: 'x', d: '2026-09-02', amt: 1, payer: 'A', ps: 0, desc: '', cat: '', imp: 1 } }] }))
      .toEqual({ d: { v: 1, at: 'x', lines: { [K[1]]: { x: 'e1', note: 'n' }, [K[2]]: { v: 'p', cat: 'Food' } }, entries: [{ type: 'fin_e', data: { id: 'e1', k: 'x', d: '2026-09-02', amt: 1, payer: 'A', ps: 0, desc: '', cat: '' } }] }, problems: [] });
    expect(readDecisions({ v: 2, lines: { 'A:uuid': {}, [K[1]]: { x: 'e1', v: 'p' }, [K[2]]: { v: 'n', cat: 'x' }, [K[3]]: { y: 1 } }, entries: [{ type: 'fin_b', data: {} }], extra: 1 }).problems).toHaveLength(8);
    expect(readPairs({}).problems).toEqual([]);
    expect(readPairs({ pairs: [{ d: '2026-09-05', yen: 0, entry: 'x' }], cash: [1] }).problems).toHaveLength(2);
  });

  it('export: each decision under its readable key (a v2 line\'s recomputed), the entries the sheet doesn\'t name, imp gone', () => {
    seedV2();
    const e = exportDecisions(readRecord(), readSheet(sheetFile()).ids, 'now');
    expect(e.problems).toEqual([]);
    expect(e.counts).toEqual({ lines: 3, legacy: 4, entries: 1, templates: 0 });
    expect(e.d.lines).toEqual({ [K[9]]: { x: 'dk-new' }, [K[3]]: { v: 'p', cat: 'Food', note: 'n1' }, [K[8]]: { v: 'n' } });
    expect(e.d.entries).toEqual([{ type: 'fin_e', data: { id: 'dk-new', k: 'x', d: '2026-09-25', amt: 1000, payer: 'A', ps: 5000, desc: '本', cat: 'Food' } }]);
    // a readable twin that agrees: one decision; one that doesn't, or a UUID that recomputes to nothing: problems
    const rows = readRecord();
    const twin = (o: object) => ({ type: 'fin_b', data: { ...line(8), id: K[8], ...o } });
    expect(exportDecisions([...rows, twin({ v: 'n' })], readSheet(sheetFile()).ids, 'now')).toMatchObject({ problems: [], counts: { lines: 3 } });
    expect(exportDecisions([...rows, twin({ v: 'p' })], readSheet(sheetFile()).ids, 'now').problems).toEqual([`two lines under ${K[8]} decide otherwise`]);
    expect(exportDecisions([...rows, { type: 'fin_b', data: { ...line(1), id: 'A:00000000-0000-5000-8000-000000000000', v: 'p' } }], readSheet(sheetFile()).ids, 'now').problems).toEqual(['a v2 line whose key doesn\'t recompute (A:00000000-0000-5000-8000-000000000000)']);
  });

  it('a dump of the record now: every money row there as it is, fin_log beside', () => {
    seedV2();
    const rec = readRecord();
    const events = rec.map((r) => ['2026-12-01T00:00:00.000Z', 'A', 'x', r.type, JSON.stringify(r.data)]);
    expect(dumpProblems({ rows: { events, fin_log: [[1]] } }, rec)).toEqual([]);
    expect(dumpProblems({ rows: { events: events.slice(1), fin_log: [[1]] } }, rec)).toEqual([`1 of the record's ${rec.length} money rows not in the dump as they are now: dump again`]);
    expect(dumpProblems({ rows: { events } }, rec)).toEqual(['the dump has no fin_log']);
    expect(dumpProblems([], rec)).toEqual(['the dump has no rows.events: not a record.ts dump']);
  });
});

describe('the plan (plan.ts) and apply', () => {
  it('v2\'s record: blocked without --wipe; with it the target links, classifies and holds parity; then reset, sent as each person, a plan again empty, fincheck clean', async () => {
    seedV2();
    const decisions = exported();
    expect(kinds(planOf({ decisions }))).toEqual(['v2 line (apply --wipe)']);
    const p = planOf({ decisions, wipe: true, stamp: 'T_1' });
    expect(p.blocks).toEqual([]);
    expect(p.parity.every((r) => r.ok)).toBe(true);
    const how = Object.fromEntries((p.details.lines as { key: string; how: string }[]).map((l) => [l.key, l.how]));
    expect(K.map((k) => how[k])).toEqual(['notSpending', 'seed', 'exact', 'decided', 'pair', 'refund', 'exact', 'exact', 'decided', 'decided', 'exact', 'after']);
    expect(p.counts).toMatchObject({ 'v2 entries': 1, 'record v2 lines': 4, 'ops fin_b new': 12, 'ops fin_e new': 11, 'ops fin_t new': 1, 'ops fin_c new': 1, ops: 25 });
    // (each group one person's: the config, cost and A's entries as A; B's entries as B; the lines as their owner)
    expect(p.groups.map((g) => [g.sender, g.events.length])).toEqual([['A', 10], ['B', 3], ['A', 12]]);
    expect(p.groups.every((g) => g.events.every((e, i) => e.id === `${g.id}-${i}` && e.group === g.id && g.id.startsWith('run-src-T_1-')))).toBe(true);
    expect(JSON.stringify(p.ops)).not.toMatch(/"imp"|"rules"/);

    expect(store.fin.reset({ confirm: FIN_RESET_CONFIRM })).toMatchObject({ ok: true });
    expect(readRecord()).toEqual([]);
    const todo = planOf({ decisions, record: [], stamp: 'T_1' });
    expect([todo.blocks, todo.ops.length]).toEqual([[], 25]);
    const r = await sendPlan(todo, send, async () => planOf({ decisions }));
    expect(r).toEqual({ ok: true, sent: 25, out: [...todo.groups.map((g) => `sent ${g.id} as ${g.sender}: ${g.events.length} ops`), 'done: a plan again is empty. Next: node scripts/record.ts fincheck'] });
    const sheet = readSheet(sheetFile());
    expect(store.fin.check()).toMatchObject({ drift: false, net: sheetNet(sheet.entries) + 500, links: { multi: 0, disagree: 0, amt: 0, legacy: 0 } });
    // each row's person: B's entries B's; A's lines A's alone (B reads none)
    const snap = api('A', 'snapshot', { kinds: 'fin' }).rows.events as string[][];
    expect(snap.filter((e) => e[3] === 'fin_e' && JSON.parse(e[4]).payer === 'B').every((e) => e[1] === 'B')).toBe(true);
    expect(api('B', 'snapshot', { kinds: 'bank' }).rows.events).toEqual([]);
    expect(api('A', 'snapshot', { kinds: 'bank' }).rows.events).toHaveLength(12);
    // the run reads back as one (finlog {run})
    expect(api('A', 'finlog', { run: 'run-src-T_1' }).rows).toHaveLength(25);
    // and a second export round-trips: the same decisions (now under the readable keys) and more of them
    const again = exported();
    expect(again.entries).toEqual(decisions.entries);
    expect(Object.keys(again.lines)).toHaveLength(10);
  });

  it('without --wipe: a sheet edit and a moved link are ordinary ops (the old link dropped first); unchanged slots send nothing', async () => {
    const replan = (d: Decisions, file = sheetFile()) => async () => planOf({ decisions: d, file });
    expect((await sendPlan(planOf(), send, replan(NO_DECISIONS))).ok).toBe(true);
    // the sheet changes e-super's amount (its line keeps its link: the desk's differs), the desk links line 10 to an
    // entry made in v2
    const entry = (id: string, o: object = {}) => ({ id, k: 'x', d: '2026-09-25', amt: 1000, payer: 'A', ps: 5000, desc: '本', cat: 'Food', ...o });
    api('A', 'event', { id: 'p1', type: 'fin_e', data: entry('dk-2') });
    const p1 = P1.map((row) => (row[6] === 'e-super' ? exp('2026-09-03', 'スーパー', '2600', '50%', '', 'e-super') : row));
    const ex2 = exported();
    const d2: Decisions = { ...ex2, lines: { ...ex2.lines, [K[9]]: { x: 'dk-2' } } };
    const p = planOf({ decisions: d2, file: sheetFile({ p1 }) });
    expect(p.blocks).toEqual([]);
    expect(p.ops.map((o) => [o.phase, o.type, o.data.id])).toEqual([[3, 'fin_e', 'e-super'], [4, 'fin_b', K[9]]]);
    expect(p.counts['links whose |yen| isn\'t the entry\'s (the desk\'s differs)']).toBe(1);
    expect((await sendPlan(p, send, replan(d2, sheetFile({ p1 })))).out.at(-1)).toMatch(/^done/);
    // the link moved to another v2 entry, the first deleted: the old link dropped first, then the entry, then the line
    api('A', 'event', { id: 'p2', type: 'fin_e', data: entry('dk-3') });
    const ex = exported();
    const d3: Decisions = { ...ex, lines: { ...ex.lines, [K[9]]: { x: 'dk-3' } }, entries: ex.entries.map((e) => (e.data.id === 'dk-2' ? { ...e, data: { ...e.data, del: T0 } } : e)) };
    const p3 = planOf({ decisions: d3, file: sheetFile({ p1 }) });
    expect(p3.ops.map((o) => [o.phase, o.type, o.data.id, o.data.x ?? null])).toEqual([[0, 'fin_b', K[9], null], [3, 'fin_e', 'dk-2', null], [4, 'fin_b', K[9], 'dk-3']]);
    expect((await sendPlan(p3, send, replan(d3, sheetFile({ p1 })))).ok).toBe(true);
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0, amt: 1 } });
  });

  it('the members\' import rules (the desk\'s, no source holds them): kept as they are, never blocked; through a --wipe, sent again as their owner (the old shape as this one)', async () => {
    expect((await sendPlan(planOf(), send, async () => planOf())).ok).toBe(true);
    const old = { id: 'A:rules', rules: [{ match: ['FRESHMART'], set: { share: 8000 } }], credit: 'p' };
    put('fin_r', old);
    const p = planOf();
    // (and read: its money-in default now decides the salary line, personal)
    expect([p.blocks, p.ops.map((o) => [o.type, o.data.id, o.data.v, o.data.r]), p.counts['record import rules kept']]).toEqual([[], [['fin_b', K[0], 'p', 'r2']], 1]);
    const w = planOf({ wipe: true });
    expect(w.ops.filter((o) => o.type === 'fin_r').map((o) => [o.sender, o.data])).toEqual([['A', { id: 'A:rules', rules: [{ id: 'r1', match: ['FRESHMART'], set: { share: 8000 } }, { id: 'r2', match: [], dir: 'in', set: { v: 'p' } }] }]]);
  });

  it('the undecided lines are staged with the owner\'s rules: a rule decides (its id kept as `r`), a share with no entry held for the desk', async () => {
    const rules = { id: 'A:rules', rules: [{ id: 'atm', match: ['ATM'], set: { v: 'n' } }, { id: 'book', match: ['本屋'], set: { share: 8000 } }, { id: 'in', match: [], dir: 'in', set: { v: 'p' } }] };
    expect(api('A', 'event', { id: 'r1', type: 'fin_r', data: rules })).toEqual({ ok: true });
    const p = planOf();
    const by = Object.fromEntries((p.details.lines as { key: string; how: string; rule: string | null; v?: string; hold: string | null }[]).map((l) => [l.key, l]));
    expect([by[K[8]].how, by[K[8]].rule, by[K[8]].v]).toEqual(['rule', 'atm', 'n']);
    expect([by[K[9]].how, by[K[9]].hold]).toEqual(['ruleShared', 'pending']);
    expect([by[K[0]].how, by[K[0]].v]).toEqual(['rule', 'p']);
    expect(p.ops.find((o) => o.type === 'fin_b' && o.data.id === K[8])?.data).toMatchObject({ v: 'n', r: 'atm' });
  });

  it('the gate: each lost or contradicting thing blocks, said by kind (details carry the ids)', () => {
    seedV2();
    const decisions = exported();
    const kindsOf = (o: Partial<PlanIn> & { file?: SheetFile }) => kinds(planOf({ decisions, wipe: true, ...o }));
    // a record entry neither the sheet nor decisions.json holds (an export from before it)
    expect(kindsOf({ decisions: { ...decisions, entries: [] } })).toEqual(['decision links no entry', 'record row the target lacks (export again?)']);
    // a decision linking an entry the sheet deleted since
    const dead = P1.map((row) => (row[6] === 'e-super' ? exp('2026-09-03', 'スーパー', '2500', '50%', '2026-12-01T00:00:00.000Z', 'e-super') : row));
    expect(kindsOf({ decisions: { ...decisions, lines: { ...decisions.lines, [K[2]]: { x: 'e-super' } } }, file: sheetFile({ p1: dead }) })).toEqual(['decision links a deleted entry']);
    // a decision no statement holds a line for (a statement short of the whole history)
    expect(kindsOf({ decisions: { ...decisions, lines: { ...decisions.lines, 'A:sony:2026-01-01:-5:0': { v: 'p' } } } })).toEqual(['decision without a line']);
    // a transfer to B with no settlement entry; an A-paid entry neither linked nor cash; a pair against a rule's link
    expect(kindsOf({ file: sheetFile({ s: [SETTLE[1]] }), pairs: { pairs: [...PAIRS.pairs, { d: '2026-09-03', yen: -2500, entry: SEED }], cash: [] } }))
      .toEqual(['pair', 'transfer to the other member', 'parity: none pending up to the cutoff (but those held for the desk)', 'parity: every live entry an owner paid up to the cutoff linked or cash', 'record row the target lacks (export again?)']);
    // a sheet row the contract refuses; two statements of one account; a broken balance chain
    expect(kindsOf({ file: sheetFile({ p2: [...P2, exp('2026-09-10', 'x', '1', '0.5', '', 'bad id')] }) })).toEqual(['sheet row refused', 'parity: month spend per person = the sheet\'s']);
    expect(kindsOf({ statements: [ST, ST] })).toEqual(['statement']);
    const broken = statement(ROWS.map((r, i) => (i === 4 ? [r[0], r[1], r[2], r[3], '-1000.0'] : r)));
    expect(kindsOf({ statements: [broken] })).toContain('balance chain');
  });

  it('sending stops at a refusal or a duplicate, and a plan again not empty fails', async () => {
    const decisions = { ...NO_DECISIONS };
    const p = planOf({ decisions });
    expect((await sendPlan(p, send, async () => planOf({ decisions }))).ok).toBe(true);
    const again = await sendPlan(p, send, async () => planOf({ decisions }));
    expect(again).toEqual({ ok: false, sent: 0, out: [`group ${p.groups[0].id} (A) refused (duplicate: its ids were sent before): stopped after 0 ops`] });
    const notEmpty = await sendPlan({ ...p, groups: [] }, send, async () => p);
    expect(notEmpty.out.at(-1)).toBe(`FAILED: a plan again isn't empty: ${p.ops.length} ops, 0 blocks`);
    expect(runStamp(new Date('2026-12-06T01:02:03.456Z'), 'a-b')).toBe('20261206010203_ab');
  });
});
