// お金's change history (docs/finance.md "API" and "The nightly check"): every write path leaves exactly one fin_log row
// (none for a no-op, a duplicate or a stale row), a batch's rows share one `g`; `finlog` pages it with no gap or
// repeat and its filters never scan the whole log; members only at both layers; its feed shed over the read budget and
// a key's requests capped; the nightly check catches a slot or a past log row changed behind the log's back; the load
// counts a seq clash. Synthetic data only.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore, type Sql } from '../src/store.ts';
import { apiRoute, type StoreRoom } from '../src/storeRoute.ts';
import { apiWithMeta, type ReqMeta } from '../src/reqMeta.ts';
import { roleOfKey } from '../src/auth.ts';
import { FINLOG_PER_MINUTE, FINLOG_SCAN_MAX } from '../src/finance.ts';
import { finDumpCheck, Sha256, sha256Hex } from '../src/finImport.ts';
import { FINLOG_PAGE_MAX } from '../../app/src/lib/contract/finance.ts';
import { memSql } from './sqlite.ts';

const KEY_A = 'a'.repeat(64), KEY_B = 'b'.repeat(64), KEY_C = 'c'.repeat(64);
const KEYS = { KEY_A, KEY_B, KEY_C };
const T0 = Date.parse('2026-11-29T03:00:00.000Z');

type Row = { seq: number; at: string; who: string; type: string; id: string; before: string | null; after: string; g: string | null };
const entry = (id: string, o: object = {}) => ({ id, k: 'x', d: '2026-11-28', amt: 1000, payer: 'A', ps: 5000, desc: 'lunch', cat: 'Dining', ...o });
const tpl = (o: object = {}) => ({ id: 'rent', desc: 'rent', cat: 'Rent', payer: 'B', amt: 90000, ps: 5000, months: [], day: 27, from: '2026-01', to: null, ...o });
const cfg = (o: object = {}) => ({ id: 'cfg', cats: ['Dining', 'Rent'], split: { A: 8000, B: 5000 }, notes: [], ...o });

let now: number;
let db: ReturnType<typeof memSql>;
let store: StoreCore;
let logged: [string, Record<string, unknown>][];
const make = (sql: Sql = db.sql) => new StoreCore({ sql, tx: db.tx, keys: KEYS, now: () => now, notify: () => {}, log: (e, d) => logged.push([e, d]) });
beforeEach(() => {
  now = T0;
  logged = [];
  db = memSql();
  store = make();
});
const call = (key: string, action: string, extra: object = {}) => store.handle({ key, action, ...extra }, 100) as Record<string, any>;
const a = (action: string, extra: object = {}) => call(KEY_A, action, extra);
const b = (action: string, extra: object = {}) => call(KEY_B, action, extra);
const ev = (id: string, type: string, data: object, group?: string) => ({ id, type, data, ...(group ? { group } : {}) });
const log = (): Row[] => db.db.prepare('SELECT seq, at, who, type, id, before, after, g FROM fin_log ORDER BY seq').all() as Row[];
const js = (t: string | null) => (t === null ? null : JSON.parse(t));
const imp = (rows: object[], o: object = {}) => store.fin.importRows({ rows, ...o }) as Record<string, any>;

describe('completeness: every write path, exactly one row (none for a no-op, a duplicate or a stale row)', () => {
  type Case = { name: string; setup?: () => void; act: () => void; rows: { who: string; type: string; id: string; before: object | null; after: object }[]; g?: string | null | 'shared' };
  const cases: Case[] = [
    { name: 'phone add', act: () => a('event', ev('p1', 'fin_e', entry('e1'))), rows: [{ who: 'A', type: 'fin_e', id: 'e1', before: null, after: entry('e1') }], g: null },
    { name: 'phone edit', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => b('event', ev('p2', 'fin_e', entry('e1', { amt: 1500, desc: 'dinner' }))), rows: [{ who: 'B', type: 'fin_e', id: 'e1', before: entry('e1'), after: entry('e1', { amt: 1500, desc: 'dinner' }) }], g: null },
    { name: 'phone delete', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => a('event', ev('p2', 'fin_e', entry('e1', { del: T0 }))), rows: [{ who: 'A', type: 'fin_e', id: 'e1', before: entry('e1'), after: entry('e1', { del: T0 }) }], g: null },
    { name: 'phone restore', setup: () => (a('event', ev('p1', 'fin_e', entry('e1'))), a('event', ev('p2', 'fin_e', entry('e1', { del: T0 })))), act: () => b('event', ev('p3', 'fin_e', entry('e1'))), rows: [{ who: 'B', type: 'fin_e', id: 'e1', before: entry('e1', { del: T0 }), after: entry('e1') }], g: null },
    { name: 'recurring record', setup: () => b('event', ev('t1', 'fin_t', tpl())), act: () => a('event', ev('r1', 'fin_e', entry('rent#2026-11', { amt: 90000, payer: 'B', cat: 'Rent' }))), rows: [{ who: 'A', type: 'fin_e', id: 'rent#2026-11', before: null, after: entry('rent#2026-11', { amt: 90000, payer: 'B', cat: 'Rent' }) }] },
    { name: 'template add', act: () => b('event', ev('t1', 'fin_t', tpl())), rows: [{ who: 'B', type: 'fin_t', id: 'rent', before: null, after: tpl() }] },
    { name: 'template edit', setup: () => b('event', ev('t1', 'fin_t', tpl())), act: () => a('event', ev('t2', 'fin_t', tpl({ amt: 95000 }))), rows: [{ who: 'A', type: 'fin_t', id: 'rent', before: tpl(), after: tpl({ amt: 95000 }) }] },
    { name: 'template retire', setup: () => b('event', ev('t1', 'fin_t', tpl())), act: () => b('event', ev('t2', 'fin_t', tpl({ to: '2026-11' }))), rows: [{ who: 'B', type: 'fin_t', id: 'rent', before: tpl(), after: tpl({ to: '2026-11' }) }] },
    { name: 'config', setup: () => a('event', ev('c1', 'fin_c', cfg())), act: () => b('event', ev('c2', 'fin_c', cfg({ split: { A: 5000, B: 5000 } }))), rows: [{ who: 'B', type: 'fin_c', id: 'cfg', before: cfg(), after: cfg({ split: { A: 5000, B: 5000 } }) }] },
    { name: 'desk cell (a group of one)', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => a('events', { events: [ev('dk1-0', 'fin_e', entry('e1', { cat: 'Rent' }), 'dk1')] }), rows: [{ who: 'A', type: 'fin_e', id: 'e1', before: entry('e1'), after: entry('e1', { cat: 'Rent' }) }], g: 'dk1-0' },
    {
      name: 'desk bulk group', setup: () => ['e1', 'e2', 'e3'].forEach((id, i) => a('event', ev(`p${i}`, 'fin_e', entry(id)))),
      act: () => b('events', { events: ['e1', 'e2', 'e3'].map((id, i) => ev(`dk2-${i}`, 'fin_e', entry(id, { payer: 'B' }), 'dk2')) }),
      rows: ['e1', 'e2', 'e3'].map((id) => ({ who: 'B', type: 'fin_e', id, before: entry(id), after: entry(id, { payer: 'B' }) })), g: 'dk2-0'
    },
    {
      name: '⌘Z group (the inverse batch)', setup: () => (['e1', 'e2'].forEach((id, i) => a('event', ev(`p${i}`, 'fin_e', entry(id)))), a('events', { events: ['e1', 'e2'].map((id, i) => ev(`dk3-${i}`, 'fin_e', entry(id, { del: T0 }), 'dk3')) })),
      act: () => a('events', { events: ['e1', 'e2'].map((id, i) => ev(`dk4-${i}`, 'fin_e', entry(id), 'dk4')) }),
      rows: ['e1', 'e2'].map((id) => ({ who: 'A', type: 'fin_e', id, before: entry(id, { del: T0 }), after: entry(id) })), g: 'dk4-0'
    },
    { name: 'import', act: () => imp([{ type: 'fin_e', data: entry('i1') }, { type: 'fin_t', data: tpl() }], { run: 'imp-20261129' }), rows: [{ who: 'imp', type: 'fin_e', id: 'i1', before: null, after: entry('i1') }, { who: 'imp', type: 'fin_t', id: 'rent', before: null, after: tpl() }], g: 'imp-20261129' },
    // the 11-28 carry-over's shape (the retired sync's run, the live record's fin_log holds it): a plain import's rows
    { name: 'import under a sync- run', act: () => imp([{ type: 'fin_e', data: entry('s1') }], { run: 'sync-20261128' }), rows: [{ who: 'imp', type: 'fin_e', id: 's1', before: null, after: entry('s1') }], g: 'sync-20261128' },
    // none: the same data again (a new id; its keys in another order too), a retry, an import's duplicate, a refusal,
    // a retired sync, the guest
    { name: 'no-op', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => b('event', ev('p2', 'fin_e', entry('e1'))), rows: [] },
    { name: 'no-op, keys reordered', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => b('event', ev('p2', 'fin_e', Object.fromEntries(Object.entries(entry('e1')).reverse()))), rows: [] },
    { name: 'no-op in a group', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => a('events', { events: [ev('dk5-0', 'fin_e', entry('e1'), 'dk5'), ev('dk5-1', 'fin_e', entry('e2'), 'dk5')] }), rows: [{ who: 'A', type: 'fin_e', id: 'e2', before: null, after: entry('e2') }], g: 'dk5-0' },
    { name: 'duplicate (a retry)', setup: () => a('event', ev('p1', 'fin_e', entry('e1'))), act: () => a('event', ev('p1', 'fin_e', entry('e1', { amt: 9 }))), rows: [] },
    { name: 'import duplicate', setup: () => imp([{ type: 'fin_e', data: entry('i1') }]), act: () => imp([{ type: 'fin_e', data: entry('i1', { amt: 7 }) }]), rows: [] },
    { name: 'a sync (retired)', setup: () => imp([{ type: 'fin_e', data: entry('s1') }]), act: () => imp([{ type: 'fin_e', data: entry('s1', { amt: 2000 }), base: 'fin-imp-fin_e|s1' }], { sync: true }), rows: [] },
    { name: 'refused (bad amount)', act: () => a('event', ev('p1', 'fin_e', entry('e1', { amt: 0 }))), rows: [] },
    { name: 'the guest', act: () => call(KEY_C, 'event', ev('g1', 'fin_e', entry('e1'))), rows: [] }
  ];

  it.each(cases)('$name', (c) => {
    c.setup?.();
    const seq0 = log().at(-1)?.seq ?? 0;
    now += 60_000;
    c.act();
    const got = log().filter((r) => r.seq > seq0);
    expect(got.map((r) => ({ who: r.who, type: r.type, id: r.id, before: js(r.before), after: js(r.after) }))).toEqual(c.rows);
    for (const r of got) {
      // the server's clock, never the sender's (the record's `at`, ≥ now)
      expect(Date.parse(r.at)).toBeGreaterThanOrEqual(now);
      expect(r.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
    // a batch: contiguous seqs, one shared g
    expect(got.map((r) => r.seq)).toEqual(got.map((_, i) => seq0 + 1 + i));
    if (c.g !== undefined) for (const r of got) expect(r.g).toBe(c.g);
    expect(new Set(got.map((r) => r.g)).size).toBeLessThanOrEqual(1);
    // and the check agrees with the slots
    expect(store.fin.check()).toMatchObject({ drift: false, slots: 0 });
  });

  it('an import without a run id: its rows share one of its own (`imp-<at>`); a bad run id refused', () => {
    imp([{ type: 'fin_e', data: entry('i1') }, { type: 'fin_e', data: entry('i2') }]);
    const [r1, r2] = log();
    expect(r1.g).toBe(`imp-${r1.at}`);
    expect(r2.g).toBe(r1.g);
    for (const run of ['', 'x'.repeat(65), 'a b', 7]) expect(imp([], { run })).toEqual({ ok: false, error: 'bad_request' });
  });

  it('a whole import of 300 rows over two chunks under one run: one g, each chunk contiguous', () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ type: 'fin_e', data: entry(`i${i}`) }));
    imp(rows.slice(0, 200), { run: 'imp-run' });
    a('event', ev('p1', 'fin_e', entry('between')));
    imp(rows.slice(200), { run: 'imp-run' });
    const l = log();
    expect(l.filter((r) => r.g === 'imp-run')).toHaveLength(300);
    expect(a('finlog', { g: 'imp-run', limit: 100 }).rows).toHaveLength(100);
  });
});

describe('paging over 1,001 rows: no gap, no repeat; each filter', () => {
  const walk = (q: object) => {
    const seen: number[] = [];
    let next: number | undefined, pages = 0;
    do {
      now += 2_100; // (the per-key limit: under FINLOG_PER_MINUTE a minute)
      const r = a('finlog', { ...q, ...(next !== undefined ? { after: next } : {}) });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      for (const row of r.rows) expect(row).toHaveLength(8);
      seen.push(...r.rows.map((x: unknown[]) => x[0] as number));
      next = r.next;
      pages++;
    } while (next !== undefined && pages < 200);
    return seen;
  };
  beforeEach(() => {
    for (let i = 0; i < 1001; i++) {
      now += 1_000; // (the per-key request limit)
      const who = i % 3 === 0 ? b : a;
      if (i % 50 === 7) who('events', { events: [ev(`dk${i}-0`, 'fin_e', entry(`g${i}a`), `dk${i}`), ev(`dk${i}-1`, 'fin_e', entry(`g${i}b`), `dk${i}`)] });
      else if (i % 10 === 5) who('event', ev(`t${i}`, 'fin_t', tpl({ id: `tp${i % 7}`, amt: 1000 + i })));
      else who('event', ev(`p${i}`, 'fin_e', entry(`e${i % 97}`, { amt: 1000 + i })));
    }
  });

  it('asc and desc, every page size', () => {
    const all = log().map((r) => r.seq);
    expect(all.length).toBeGreaterThan(1001);
    for (const limit of [7, 100]) {
      expect(walk({ limit })).toEqual(all);
      expect(walk({ limit, desc: true })).toEqual([...all].reverse());
    }
    expect(walk({})).toEqual(all);
  });

  it('each filter (and two together) is exactly the matching rows, both ways', () => {
    const l = log();
    const want = (f: (r: Row) => boolean) => l.filter(f).map((r) => r.seq);
    const gid = l.find((r) => r.g)!.g!;
    for (const [q, f] of [
      [{ who: 'B' }, (r: Row) => r.who === 'B'],
      [{ who: 'imp' }, (r: Row) => r.who === 'imp'],
      [{ type: 'fin_t' }, (r: Row) => r.type === 'fin_t'],
      [{ type: 'fin_e', who: 'A' }, (r: Row) => r.type === 'fin_e' && r.who === 'A'],
      [{ id: 'e5' }, (r: Row) => r.id === 'e5'],
      [{ id: 'tp3', type: 'fin_t' }, (r: Row) => r.id === 'tp3' && r.type === 'fin_t'],
      [{ g: gid }, (r: Row) => r.g === gid],
      [{ g: gid, who: 'A' }, (r: Row) => r.g === gid && r.who === 'A']
    ] as const) {
      expect(walk({ ...q, limit: 50 }), JSON.stringify(q)).toEqual(want(f));
      expect(walk({ ...q, limit: 50, desc: true }), JSON.stringify(q)).toEqual(want(f).reverse());
    }
    // a group's two rows, next to each other
    const gr = want((r) => r.g === gid);
    expect(gr).toHaveLength(2);
    expect(gr[1] - gr[0]).toBe(1);
  });
});

describe('members only: the guest refused every new param, at the Worker and in the record', () => {
  const bodies = [{}, { id: 'e1' }, { type: 'fin_e' }, { who: 'A' }, { who: 'imp' }, { g: 'dk1-0' }, { after: 3 }, { desc: true }, { limit: 5 }, { id: 'e1', who: 'B', g: 'x', type: 'fin_t', after: 1, desc: false, limit: 100 }];
  it('the record', () => {
    for (const q of bodies) expect(call(KEY_C, 'finlog', q), JSON.stringify(q)).toEqual({ ok: false, error: 'forbidden' });
  });
  it('the Worker, before the record parses a byte (JSON escapes too)', async () => {
    const reached: string[] = [], metas: ReqMeta[] = [];
    const room: StoreRoom = { apiMeta: (text) => (reached.push(text), apiWithMeta(store, text, (k) => roleOfKey(k, KEYS))), adminSigned: () => ({ status: 404, body: '' }) };
    const send = async (body: string) => (await apiRoute(new Request('https://relay.example/api', { method: 'POST', body }), '', () => room, (m) => metas.push(m), KEYS)).json();
    for (const q of bodies) expect(await send(JSON.stringify({ key: KEY_C, action: 'finlog', ...q })), JSON.stringify(q)).toEqual({ ok: false, error: 'forbidden', detail: 'members only' });
    expect(await send(`{"key":"${KEY_C}","action":"fin\\u006cog","g":"x"}`)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(reached).toEqual([]);
    expect(metas.every((m) => m.role === 'G' && m.st === 'forbidden')).toBe(true);
    // a member's goes through
    expect(await send(JSON.stringify({ key: KEY_A, action: 'finlog', who: 'imp' }))).toEqual({ ok: true, rows: [] });
  });
});

describe('the read guards', () => {
  it('over the read budget the feed (no id) is `budget`, any filter; one row\'s history still served; the log\'s req says it', () => {
    a('event', ev('p1', 'fin_e', entry('e1')));
    store.fin.readsShed = true;
    for (const q of [{}, { desc: true }, { type: 'fin_e' }, { who: 'A' }, { g: 'x' }, { after: 0, limit: 1 }]) expect(a('finlog', q), JSON.stringify(q)).toEqual({ ok: false, error: 'budget' });
    expect(a('finlog', { id: 'e1' })).toMatchObject({ ok: true, rows: [[1, expect.any(String), 'A', 'fin_e', 'e1', null, expect.any(String), null]] });
    expect(apiWithMeta(store, JSON.stringify({ key: KEY_A, action: 'finlog' }), (k) => roleOfKey(k, KEYS)).meta).toMatchObject({ action: 'finlog', st: 'budget' });
    store.fin.readsShed = false;
    expect(a('finlog')).toMatchObject({ ok: true });
  });

  it('a key\'s requests capped a minute (each key its own); malformed ones refused first, uncounted', () => {
    for (let i = 0; i < FINLOG_PER_MINUTE; i++) expect(a('finlog', { id: 'e1' }).ok).toBe(true);
    expect(a('finlog', { id: 'e1' })).toEqual({ ok: false, error: 'busy' });
    expect(a('finlog', { limit: 101 })).toEqual({ ok: false, error: 'bad_request' });
    expect(b('finlog').ok).toBe(true);
    now += 60_000;
    expect(a('finlog').ok).toBe(true);
  });

  it('a page at most FINLOG_PAGE_MAX (the default), more refused', () => {
    expect(FINLOG_PAGE_MAX).toBe(100);
    expect(a('finlog', { limit: 100 }).ok).toBe(true);
    expect(a('finlog', { limit: 101 })).toEqual({ ok: false, error: 'bad_request' });
    for (const q of [{ who: 'G' }, { who: 'a' }, { g: '' }, { g: 'x'.repeat(129) }, { g: 5 }]) expect(a('finlog', q), JSON.stringify(q)).toEqual({ ok: false, error: 'bad_request' });
  });

  it('a filtered look reads FINLOG_SCAN_MAX rows at most: short pages with `next`, all found walking on', () => {
    // 5,000 rows, a fin_t every 1,500th
    const ins = db.db.prepare('INSERT INTO fin_log (at, who, type, id, before, after, g) VALUES (?, ?, ?, ?, NULL, ?, NULL)');
    db.tx(() => {
      for (let i = 1; i <= 5000; i++) ins.run(new Date(T0 + i).toISOString(), 'A', i % 1500 === 0 ? 'fin_t' : 'fin_e', `e${i}`, '{}');
    });
    const p1 = a('finlog', { type: 'fin_t' });
    expect([p1.rows.map((r: unknown[]) => r[0]), p1.next]).toEqual([[1500], FINLOG_SCAN_MAX]);
    const p2 = a('finlog', { type: 'fin_t', after: p1.next });
    expect([p2.rows.map((r: unknown[]) => r[0]), p2.next]).toEqual([[3000], 2 * FINLOG_SCAN_MAX]);
    const p3 = a('finlog', { type: 'fin_t', after: p2.next });
    expect([p3.rows.map((r: unknown[]) => r[0]), p3.next]).toEqual([[4500], undefined]);
    // newest first likewise
    const d1 = a('finlog', { type: 'fin_t', desc: true });
    expect([d1.rows.map((r: unknown[]) => r[0]), d1.next]).toEqual([[4500], 5001 - FINLOG_SCAN_MAX]);
    const d2 = a('finlog', { type: 'fin_t', desc: true, after: d1.next });
    expect([d2.rows.map((r: unknown[]) => r[0]), d2.next]).toEqual([[3000, 1500], 5001 - 2 * FINLOG_SCAN_MAX]);
    expect(a('finlog', { type: 'fin_t', desc: true, after: d2.next })).toEqual({ ok: true, rows: [] });
  });

  it('a 50k-row log: a page reads ≤ limit + 1 rows (a filtered look its window and page), never a full scan; the check reads the 55k rows at most twice, in time', () => {
    // the store's SQL counted and its statements kept (the record's wrapper, test/sqlite.ts reads)
    const seen: { q: string; b: unknown[] }[] = [];
    const spy: Sql = { exec: (q, ...bs) => (seen.push({ q, b: bs }), db.sql.exec(q, ...bs)) } as Sql;
    store = make(spy);
    // 5,000 entries, 10 rows each (the slot the last), every 10th row of a desk batch
    const insLog = db.db.prepare('INSERT INTO fin_log (at, who, type, id, before, after, g) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const insEv = db.db.prepare("INSERT INTO events (id, at, person, type, data, slot, late) VALUES (?, ?, 'A', 'fin_e', ?, ?, NULL)");
    db.tx(() => {
      let prev = new Map<string, string>();
      for (let i = 0; i < 50_000; i++) {
        const id = `e${i % 5000}`, after = JSON.stringify(entry(id, { amt: 1 + i }));
        insLog.run(new Date(T0 + i).toISOString(), i % 2 ? 'A' : 'B', 'fin_e', id, prev.get(id) ?? null, after, i % 10 === 0 ? `dk${Math.floor(i / 100)}-0` : null);
        prev.set(id, after);
      }
      for (const [id, data] of prev) insEv.run(`ev-${id}`, new Date(T0 + 60_000).toISOString(), data, `fin_e|${id}`);
    });
    const measure = (q: object) => {
      const r0 = db.reads();
      seen.length = 0;
      const r = a('finlog', q);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      // never a full scan of fin_log: each statement's plan searches an index or the key's range
      for (const s of seen) {
        const plan = (db.db.prepare(`EXPLAIN QUERY PLAN ${s.q}`).all(...(s.b as never[])) as { detail: string }[]).map((p) => p.detail);
        expect(plan.some((d) => /^SCAN fin_log\b/.test(d) && !/USING (COVERING )?INDEX/.test(d)), `${s.q}: ${plan.join('; ')}`).toBe(false);
      }
      return { reads: db.reads() - r0, rows: r.rows.length };
    };
    for (const q of [{}, { desc: true }, { after: 25_000 }, { desc: true, after: 25_000 }, { id: 'e7' }, { id: 'e7', desc: true }, { g: 'dk42-0' }, { limit: 30 }]) {
      const lim = (q as { limit?: number }).limit ?? FINLOG_PAGE_MAX;
      expect(measure(q).reads, JSON.stringify(q)).toBeLessThanOrEqual(lim + 1);
    }
    for (const q of [{ who: 'A' }, { type: 'fin_t' }, { who: 'B', desc: true }]) expect(measure(q).reads, JSON.stringify(q)).toBeLessThanOrEqual(FINLOG_SCAN_MAX + FINLOG_PAGE_MAX + 1);
    // the nightly check over it all: the log and the events read at most twice (~110k), no drift; then again (the digest
    // compared). The rows read, not the clock, is the bound: alone ~0.2 s, but a busy full run took 1.1 s once (a red
    // `< 1 s`, review 11-29); 5 s still fails a check that re-reads the log per entry (quadratic: minutes)
    const r0 = db.reads(), t0 = performance.now();
    expect(store.fin.check()).toMatchObject({ drift: false, slots: 0, digest: true, n: 5000 });
    const r1 = db.reads(), t1 = performance.now();
    expect(store.fin.check()).toMatchObject({ drift: false, digest: true });
    const r2 = db.reads(), t2 = performance.now();
    expect(r1 - r0).toBeLessThanOrEqual(2 * 55_000 + 10);
    expect(r2 - r1).toBeLessThanOrEqual(2 * 55_000 + 10);
    expect(t1 - t0).toBeLessThan(5000);
    expect(t2 - t1).toBeLessThan(5000);
  });
});

describe('integrity: the nightly check', () => {
  beforeEach(() => {
    a('event', ev('p1', 'fin_e', entry('e1', { amt: 1000 })));
    a('event', ev('p2', 'fin_e', entry('e2', { amt: 3000 })));
    b('event', ev('p3', 'fin_e', entry('e1', { amt: 1200 })));
    a('event', ev('c1', 'fin_c', cfg()));
    b('event', ev('t1', 'fin_t', tpl()));
    expect(store.fin.check()).toMatchObject({ drift: false, slots: 0, digest: true });
    logged = [];
  });
  const setSlot = (slot: string, data: object) => db.db.prepare('UPDATE events SET data = ? WHERE slot = ?').run(JSON.stringify(data), slot);

  it('a description-only change in a slot: drift, that slot named (to the admin only)', () => {
    setSlot('fin_e|e1', entry('e1', { amt: 1200, desc: 'changed' }));
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 1, ids: ['fin_e|e1'], n: 2, logN: 2, digest: true });
    expect(store.nightlyStatus().finDrift).toBe(1);
  });

  it('two entries\' amounts swapped (count and balance unchanged): drift, both named', () => {
    setSlot('fin_e|e1', entry('e1', { amt: 3000 }));
    setSlot('fin_e|e2', entry('e2', { amt: 1200 }));
    const r = store.fin.check();
    expect(r).toMatchObject({ drift: true, slots: 2, net: r.logNet, n: r.logN });
    expect([...r.ids].sort()).toEqual(['fin_e|e1', 'fin_e|e2']);
    expect(store.nightlyStatus().finDrift).toBe(2);
  });

  it('the config or a template changed behind the log: drift', () => {
    setSlot('fin_c|cfg', cfg({ cats: ['Dining'] }));
    expect(store.fin.check()).toMatchObject({ drift: true, ids: ['fin_c|cfg'] });
    setSlot('fin_c|cfg', cfg());
    setSlot('fin_t|rent', tpl({ amt: 1 }));
    expect(store.fin.check()).toMatchObject({ drift: true, ids: ['fin_t|rent'] });
  });

  it('a past fin_log row tampered with, deleted, or the latest rolled back (its slot too): the digest drifts', () => {
    db.db.prepare('UPDATE fin_log SET after = ? WHERE seq = 1').run(JSON.stringify(entry('e1', { amt: 1 })));
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 0, digest: false });
    // (the head kept: every night drifts, an op appended or not, so the alert stays open; the nightly job's n is 1)
    a('event', ev('p9', 'fin_e', entry('e3')));
    expect(store.fin.check()).toMatchObject({ drift: true, digest: false });
    store.nightly(false, true, { fail: () => {}, done: () => {} });
    expect(store.fin.check()).toMatchObject({ drift: true, digest: false });
    expect(store.nightlyStatus().finDrift).toBe(1);
    // the admin's ack takes the log as it is: no drift raised, the new head stored, the next night green
    expect(store.fin.check(true)).toMatchObject({ drift: false, digest: false });
    expect(store.nightlyStatus().finDrift).toBe(0);
    expect(store.fin.check()).toMatchObject({ drift: false, digest: true });
    db.db.prepare("UPDATE fin_log SET at = '2026-01-01T00:00:00.000Z' WHERE seq = 2").run();
    expect(store.fin.check()).toMatchObject({ drift: true, digest: false });
    store.fin.check(true);
    db.db.prepare('DELETE FROM fin_log WHERE seq = 2').run();
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 1, ids: ['fin_e|e2'], digest: false });
    // an ack never hides a slot's drift
    expect(store.fin.check(true)).toMatchObject({ drift: true, slots: 1, digest: false });
  });

  it('a digest drift undone (the row put back as it was): the next check holds again, the head moves on', () => {
    const was = log()[0].after;
    db.db.prepare('UPDATE fin_log SET after = ? WHERE seq = 1').run(JSON.stringify(entry('e1', { amt: 1 })));
    expect(store.fin.check()).toMatchObject({ drift: true, digest: false });
    db.db.prepare('UPDATE fin_log SET after = ? WHERE seq = 1').run(was);
    expect(store.fin.check()).toMatchObject({ drift: false, digest: true });
  });

  it('the nightly job counts the drifted slots (cron.nightly `fin`)', () => {
    setSlot('fin_e|e1', entry('e1', { amt: 5 }));
    setSlot('fin_e|e2', entry('e2', { amt: 5 }));
    let fin: unknown;
    store.nightly(false, true, { fail: () => {}, done: (d) => (fin = (d as { fin?: unknown }).fin) });
    expect(fin).toBe(2);
  });

  it('the latest op rolled back in both places (its slot gone with its log row): the digest drifts, the slots agree', () => {
    const lastRow = log().at(-1)!;
    expect(lastRow).toMatchObject({ type: 'fin_t', id: 'rent' });
    db.db.prepare('DELETE FROM fin_log WHERE seq = ?').run(lastRow.seq);
    db.db.prepare('DELETE FROM events WHERE slot = ?').run('fin_t|rent');
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 0, digest: false });
  });

  it('an append is no drift; the log line has counts and the head\'s 8 hex, never an id or an amount', () => {
    a('event', ev('p9', 'fin_e', entry('e3', { amt: 777 })));
    const r = store.fin.check();
    expect(r).toMatchObject({ drift: false, digest: true, slots: 0, ids: [] });
    const line = logged.filter(([e]) => e === 'fin.check').at(-1)![1];
    expect(line).toEqual({ n: 3, drift: false, logN: 3, slots: 0, digest: true, multi: 0, disagree: 0, amt: 0, legacy: 0, head: r.head.h, ms: expect.any(Number) });
    expect(r.head.h).toMatch(/^[0-9a-f]{8}$/);
    // drifted: still no id or amount in the log
    setSlot('fin_e|e3', entry('e3', { amt: 778 }));
    store.fin.check();
    expect(JSON.stringify(logged)).not.toMatch(/e3|777|778|lunch|Dining/);
    // the head: the dump's metadata
    expect(store.dumpPage({ limit: 10 })).toMatchObject({ finHead: { seq: log().at(-1)!.seq, h: expect.stringMatching(/^[0-9a-f]{8}$/) } });
  });

  it('the digest is SHA-256 over the rows in seq order (an outside copy can recompute it)', () => {
    const want = createHash('sha256').update(log().map((r) => `${JSON.stringify([r.seq, r.at, r.who, r.type, r.id, r.before, r.after, r.g])}\n`).join('')).digest('hex');
    expect(store.fin.check().head.h).toBe(want.slice(0, 8));
  });
});

describe('verify-dump: a dump\'s money checked offline (finDumpCheck)', () => {
  type Dump = { finHead?: { seq: number; h: string }; rows: Record<string, unknown[][]> };
  const dumped = (): Dump => JSON.parse(JSON.stringify(store.dumpPage({ all: true })));
  beforeEach(() => {
    a('events', { events: [ev('dk1-0', 'fin_e', entry('e1'), 'dk1'), ev('dk1-1', 'fin_e', entry('e2'), 'dk1')] });
    b('event', ev('p3', 'fin_e', entry('e1', { amt: 1200 })));
    store.fin.check();
    // (rows after the head: the digest reads up to finHead.seq only)
    a('event', ev('p4', 'fin_c', cfg()));
  });

  it('a sound dump: no reason, its counts', () => {
    const d = dumped();
    expect(d.finHead?.seq).toBe(3);
    expect(finDumpCheck(d, log().length)).toEqual({ log: 4, money: 3, why: [] });
    // no live count known: that check skipped
    expect(finDumpCheck(d, undefined).why).toEqual([]);
  });

  it('a past row changed, one gone, the head absent or another\'s, money rows beside no log, a log above the live one: each named', () => {
    const d = dumped(), why = (x: Dump, live = 99) => finDumpCheck(x, live).why;
    const rows = (f: (l: unknown[][]) => unknown[][]): Dump => ({ ...d, rows: { ...d.rows, fin_log: f(d.rows.fin_log) } });
    expect(why(rows((l) => l.map((r, i) => (i === 1 ? [...r.slice(0, 6), JSON.stringify(entry('e2', { amt: 1 })), r[7]] : r))))).toEqual(["fin_log's digest up to seq 3 is not finHead's"]);
    expect(why(rows((l) => l.filter((_, i) => i !== 0)))).toEqual(["fin_log's digest up to seq 3 is not finHead's"]);
    expect(why(rows((l) => l.slice(0, 2)))).toEqual(["fin_log's digest up to seq 3 is not finHead's"]);
    expect(why({ ...d, finHead: undefined })).toEqual(['no finHead']);
    expect(why({ ...d, finHead: { seq: 3, h: 'deadbeef' } })).toEqual(["fin_log's digest up to seq 3 is not finHead's"]);
    expect(why(rows(() => []))).toEqual(['fin_log empty beside 3 money rows']);
    expect(why(d, 3)).toEqual(["fin_log 4 above the live record's 3"]);
    // no money at all: nothing to check
    expect(finDumpCheck({ rows: { events: [], fin_log: [] } }, 0)).toEqual({ log: 0, money: 0, why: [] });
  });
});

describe('SHA-256 fed in pieces', () => {
  it('equals node:crypto for any split, across block edges and multi-byte text', () => {
    const s = 'あいう'.repeat(40) + 'x'.repeat(200) + '🙂';
    for (const cut of [0, 1, 55, 56, 63, 64, 65, 119, 120, 200]) {
      const h = new Sha256().update(s.slice(0, cut));
      const mid = h.hex();
      expect(mid).toBe(createHash('sha256').update(s.slice(0, cut)).digest('hex'));
      expect(h.update(s.slice(cut)).hex()).toBe(createHash('sha256').update(s).digest('hex'));
    }
    expect(sha256Hex('')).toBe(createHash('sha256').update('').digest('hex'));
  });
});

describe('load: a seq clash is skipped and counted', () => {
  it('the same rows again: nothing, no clash; a seq held with other content: a clash, never written over; a dump from before g', () => {
    a('events', { events: [ev('dk1-0', 'fin_e', entry('e1'), 'dk1'), ev('dk1-1', 'fin_e', entry('e2'), 'dk1')] });
    const rows = store.dump().rows.fin_log!;
    expect(rows[0]).toEqual([1, expect.any(String), 'A', 'fin_e', 'e1', null, JSON.stringify(entry('e1')), 'dk1-0']);
    expect(store.load({ rows: { fin_log: rows } })).toMatchObject({ ok: true, fin_log: 0, skipped: 0, fin_clash: 0 });
    const changed = [1, rows[0][1], 'A', 'fin_e', 'e1', null, JSON.stringify(entry('e1', { amt: 9 })), 'dk1-0'];
    expect(store.load({ rows: { fin_log: [changed, rows[1]] } })).toMatchObject({ ok: true, fin_log: 0, skipped: 1, fin_clash: 1 });
    expect(js(log()[0].after)).toEqual(entry('e1'));
    // a 7-element row (a dump before g) equal but for g: no clash; into an empty record its g null
    expect(store.load({ rows: { fin_log: rows.map((r) => r.slice(0, 7)) } })).toMatchObject({ fin_log: 0, fin_clash: 0 });
    const db2 = memSql();
    const s2 = new StoreCore({ sql: db2.sql, tx: db2.tx, keys: KEYS, now: () => now, notify: () => {} });
    expect(s2.load({ rows: { fin_log: [...rows.map((r) => r.slice(0, 7)), [3, rows[0][1], 'B', 'fin_e', 'e3', null, '{}', 7]] } })).toMatchObject({ fin_log: 2, skipped: 1, fin_clash: 0 });
    expect(s2.dump().rows.fin_log!.map((r) => r[7])).toEqual([null, null]);
  });
});

describe('a record already at schema 15 from the reverted per-device keys (its fin_log without g)', () => {
  it('migration 16 adds g and its index, and money writes work again', () => {
    // (as the test copy and production were: schema_v 15, fin_log with no g, the partial index absent)
    db.db.exec('DROP INDEX IF EXISTS fin_log_g');
    db.db.exec('ALTER TABLE fin_log DROP COLUMN g');
    db.db.prepare("UPDATE meta SET v = '15' WHERE k = 'schema_v'").run();
    const cols = () => (db.db.prepare('PRAGMA table_info(fin_log)').all() as { name: string }[]).map((c) => c.name);
    expect(cols()).not.toContain('g');
    store = make();
    expect(cols()).toContain('g');
    expect(db.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'fin_log_g'").get()).toBeTruthy();
    expect(a('event', ev('p1', 'fin_e', entry('e1'))).ok).toBe(true);
    expect(log().at(-1)).toMatchObject({ who: 'A', id: 'e1', g: null });
  });
});
