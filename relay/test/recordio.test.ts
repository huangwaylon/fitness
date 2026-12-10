// A restore by the record tool (scripts/record/io.ts: the CLI's `dump` then `load` into a fresh record; runbook §6)
// brings the stored ledger back as it was: the かいがら, pockets, pieces and the field, and the `ledger_only` mark of a
// record that no longer keeps the shop's rows. Until 2026-12-07 `load` never sent the ledger: a fresh record then
// cleared it (storeDump.ts import), and every かいがら since the 11-27 retirement was gone.
import { describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { sellPrice } from '../../app/src/lib/contract/shop.ts';
import { FARM } from '../../app/src/lib/contract/farm.ts';
import { dumpBeside, dumpCounts, dumpVia, ledgerOnlyOf, loadVia, type DumpRows } from '../scripts/record/io.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, keyOf, storeOf } from './fixtures.ts';

type W = 'A' | 'B' | 'G';
const T0 = Date.parse('2026-12-01T03:00:00.000Z');
const D = '2026-12-01';
const K = sellPrice('bug:common-butterfly')!;

function record() {
  const box = { now: T0 };
  const db = memSql();
  const store = storeOf(db, () => (box.now += 10));
  let n = 0;
  const send = (who: W, type: string, data: object) => store.handle({ key: keyOf[who], action: 'event', id: `r${++n}`, type, data }, 100) as Record<string, any>;
  // the admin ops the tool calls, as storeObject.ts dispatches them; the reply through JSON (as over the wire)
  const call = async (body: object): Promise<Record<string, unknown>> => {
    const o = body as Record<string, unknown>;
    const r = o.op === 'dump' ? { rev: store.rev(), ...store.dumper.dumpPage(o) } : o.op === 'imgdump' ? store.imgDump(o) : o.op === 'load' ? store.load(o) : o.op === 'imgload' ? await store.imgLoad('food', o) : o.op === 'counts' ? { ok: true, counts: store.dumper.counts() } : { ok: false };
    return JSON.parse(JSON.stringify(r)) as Record<string, unknown>;
  };
  return { box, db, store, send, call };
}

/** The ledger as everyone reads it: the wallets, each part, the field, the check. */
const state = (s: StoreCore) => ({ wallets: s.shop.wallets(), ledger: s.shop.ledgerRead(), check: s.shop.ledgerCheck().drift, field: (s.handle({ key: KEY_A, action: 'snapshot' }, 10) as Record<string, any>).field?.v });

describe('a dump by the record tool loads back with its stored ledger', () => {
  const live = () => {
    const t = record();
    // (a Health row first: the load's first chunks carry no event)
    expect(t.store.handle({ key: KEY_A, action: 'ingest', dates: 'Nov 30, 2026 at 7:11 AM', steps: '855' }, 100)).toMatchObject({ ok: true });
    for (const who of ['A', 'B'] as const) {
      t.send(who, 'tally', { date: D, counts: { 'bug:common-butterfly': 10 } });
      expect(t.send(who, 'sell', { species: 'bug:common-butterfly', n: 10, v: 10 * K }).ok).toBe(true);
    }
    expect(t.send('A', 'buy_starts', { crop: 'tomato', n: 2, v: 2 * FARM.startBuy }).ok).toBe(true);
    expect(t.send('A', 'farm', { ops: [{ o: 'plant', p: 'fd:f.0.0', c: 'tomato', src: 'start' }] }).ok).toBe(true);
    // the record keeps the stored ledger alone from here (prod since 2026-11-27): the shop's and farm rows gone
    expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' })).toMatchObject({ ok: true });
    t.box.now += 3 * 86_400_000;
    t.send('B', 'tally', { date: '2026-12-04', counts: { 'bug:common-butterfly': 2 } });
    expect(t.send('B', 'sell', { species: 'bug:common-butterfly', n: 1, v: K }).ok).toBe(true);
    return t;
  };

  it('dumped page by page, loaded a row a chunk: the wallets, every part, the field and the check as the live record’s', async () => {
    const t = live();
    const want = state(t.store);
    expect(want.check).toEqual([]);
    expect(Object.keys(want.wallets)).toEqual(expect.arrayContaining(['A', 'B']));
    const dump = JSON.parse(JSON.stringify(await dumpVia(t.call, () => {}, 2))) as { rows: DumpRows };
    expect(dumpCounts(dump.rows)).toMatchObject({ ledger: t.store.dumper.counts().ledger, ledger_log: t.store.dumper.counts().ledger_log });
    expect(dump.rows.ledger_only).toHaveLength(1);
    const u = record();
    // (the record counted once, at the end: never on each chunk, whose count(*)s read the record over again)
    const ops: string[] = [];
    const back = await loadVia((b) => (ops.push(String((b as { op: string }).op)), u.call(b)), dump.rows, () => {}, 1);
    expect(ops.filter((o) => o === 'counts')).toHaveLength(1);
    expect(ops.at(-1)).toBe('counts');
    expect(back).toEqual(u.store.dumper.counts());
    expect(state(u.store)).toEqual(want);
    expect(u.store.dumper.counts()).toMatchObject({ ledger: t.store.dumper.counts().ledger, ledger_log: t.store.dumper.counts().ledger_log, events: t.store.dumper.counts().events });
    // and the restored record goes on as the live one would
    expect(u.send('B', 'sell', { species: 'bug:common-butterfly', n: 1, v: K }).ok).toBe(true);
    expect(u.store.shop.ledgerCheck().drift).toEqual([]);
  });

  it('a dump from before the mark (no ledger_only): inferred from its newest row, the ledger kept as it was', async () => {
    const t = live();
    const want = state(t.store);
    const { ledger_only: _lo, ...rows } = ((await dumpVia(t.call)) as { rows: DumpRows }).rows;
    expect(ledgerOnlyOf(rows)).toEqual([['2026-11-27T00:00:00.000Z']]);
    const u = record();
    await loadVia(u.call, rows, () => {}, 3);
    expect(state(u.store)).toEqual(want);
    // (an older record's dump, its newest row before the retirement: no mark)
    expect(ledgerOnlyOf({ ledger: [['A']], events: [['2026-11-20T00:00:00.000Z']] })).toEqual([]);
  });

  it('the dump the backup writes (dumpText) loads back the same', async () => {
    const t = live();
    const want = state(t.store);
    const d = JSON.parse([...t.store.dumper.dumpText(2)].join('')) as { rows: DumpRows };
    const u = record();
    await loadVia(u.call, d.rows, () => {}, 2);
    expect(state(u.store)).toEqual(want);
  });

  it('a calendar, its marks and its link: dumped by the tool (said in its summary) and loaded back, the calendar before its marks', async () => {
    const t = live();
    const c = t.store.handle({ key: KEY_A, action: 'cal_save', title: '旅行', months: ['2026-12'], members: [{ name: 'さくら' }, { name: 'Ken' }] }, 100) as Record<string, any>;
    for (const m of c.cal.members) t.store.handle({ key: KEY_A, action: 'cal_mark', id: c.cal.id, m: m.id, c: [['2026-12-24', 'o']] }, 100);
    const said: string[] = [];
    const dump = JSON.parse(JSON.stringify(await dumpVia(t.call, (s) => said.push(s), 3))) as { rows: DumpRows };
    expect(said[0]).toContain('1 calendars, 2 calendar marks');
    expect(dumpCounts(dump.rows)).toMatchObject({ cal: 1, cal_mark: 2, share: 1 });
    const u = record();
    const loaded: string[] = [];
    await loadVia(u.call, dump.rows, (s) => loaded.push(s), 1);
    expect(loaded.filter((s) => /^cal/.test(s))).toEqual(['cal {"added":1,"skipped":0}', 'cal_mark {"added":1,"skipped":0}', 'cal_mark {"added":1,"skipped":0}']);
    expect(u.store.cal.dumpRows()).toEqual(t.store.cal.dumpRows());
    expect(u.store.cal.data(c.cal.id)).toEqual(t.store.cal.data(c.cal.id));
  });
});

describe('verify-dump: the dump beside the live record', () => {
  const dump = { metrics: 900, events: 5000, uploads: 40, img: 12, ledger_log: 300, fin_log: 2306 };
  it('events, uploads, pictures and ledger_log fewer now (pruned after the 03:00 backup): information, never a CHECK', () => {
    const r = dumpBeside(dump, { metrics: 905, events: 4200, uploads: 10, img: 9, ledger_log: 250, fin_log: 2310 });
    expect(r).toEqual({ ok: true, over: [], info: { events: [5000, 4200], uploads: [40, 10], img: [12, 9], ledger_log: [300, 250] } });
  });
  it('a never-deleted table above the live record, or metrics empty, is', () => {
    expect(dumpBeside(dump, { metrics: 899, events: 5000, fin_log: 2306 })).toMatchObject({ ok: false, over: ['metrics'] });
    expect(dumpBeside(dump, { metrics: 900, events: 5000, fin_log: 2305 })).toMatchObject({ ok: false, over: ['fin_log'] });
    expect(dumpBeside({ ...dump, metrics: 0 }, { metrics: 0, fin_log: 2306 })).toMatchObject({ ok: false, over: ['metrics'] });
    expect(dumpBeside({ ...dump, events: 0 }, { metrics: 900, fin_log: 2306 }).ok).toBe(false);
  });
});
