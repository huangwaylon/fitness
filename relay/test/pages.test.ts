// The record's paged snapshot and dump (rowsPage, docs/backend.md "Snapshot size"), over synthetic weeks of both phones'
// Shortcut runs and the meal log.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { SNAPSHOT_PAGE_MAX, type EventRow, type MetricRow } from '../../app/src/lib/contract/api.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_C, storeOf } from './fixtures.ts';

const DAY = 86_400_000;

let now: number;
let db: ReturnType<typeof memSql>;
let store: StoreCore;
const make = () => storeOf(db, () => now);
const call = (key: string, action: string, extra: object = {}) => store.handle({ key, action, ...extra }, 100) as Record<string, any>;
const a = (action: string, extra: object = {}) => call(KEY_A, action, extra);

const jst = (date: string, h: number, m: number) => Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * `days` of the record from `first`: both phones' Shortcut runs every waking hour (each changed value of today, and
 * now and then yesterday's late steps), A's weight each morning, and the meal log (3 people × ~10 entries a day, a
 * fifth edited once: the record keeps each entry's latest op) and a tally a person a day. In `at` order, as `load`
 * takes them.
 */
function year(first: string, days: number): { metrics: MetricRow[]; events: EventRow[] } {
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const metrics: MetricRow[] = [], events: EventRow[] = [];
  let ms = 0, n = 0;
  const at = (t: number) => new Date((ms = Math.max(t, ms + 1))).toISOString();
  const last: Record<string, number> = {};
  for (let d = 0; d < days; d++) {
    const date = addDays(first, d);
    const total = { A: 4000 + Math.floor(rand() * 9000), B: 3000 + Math.floor(rand() * 8000) };
    for (let h = 7; h <= 22; h++) {
      for (const p of ['A', 'B'] as const) {
        const t = at(jst(date, h, p === 'A' ? 5 : 35));
        if (h === 7 && last[p] && rand() < 0.7) metrics.push([t, p, addDays(date, -1), 'steps', last[p] + 50 + Math.floor(rand() * 400)]);
        if (h === 7 && p === 'A') metrics.push([t, p, date, 'weight', 70 + Math.round(rand() * 20) / 10]);
        const steps = Math.round((total[p] * (h - 6)) / 16);
        metrics.push([t, p, date, 'steps', steps], [t, p, date, 'move_kcal', Math.round(25 * (h - 6))], [t, p, date, 'stand_min', Math.round(9 * (h - 6))]);
        if (rand() < 0.3) metrics.push([t, p, date, 'exercise_min', 5 * (h - 6)]);
        if (h === 22) last[p] = steps;
      }
      for (const who of ['A', 'B', 'G'] as const) {
        if (h > 18 || rand() < 0.3) continue;
        const t = jst(date, h, 50);
        const op = { id: `f${(++n).toString(36).padStart(6, '0')}`, at: t, d: date, m: h < 10 ? 'b' : h < 14 ? 'l' : 'd', g: 150, f: { id: 'mext:01088', n: 'こめ　［水稲めし］　精白米　うるち米', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0, u: '1杯' } };
        events.push([at(t), who, `e${n}`, 'food', JSON.stringify(op)]);
        if (rand() < 0.2) events.push([at(t + 60_000), who, `e${n}x`, 'food', JSON.stringify({ ...op, at: t + 60_000, g: 220 })]);
      }
    }
    for (const who of ['A', 'B'] as const) events.push([at(jst(date, 23, 0)), who, `t${d}${who}`, 'tally', JSON.stringify({ date, counts: { 'fish:koi': 1 + d % 5, 'bug:ant': 2 } })]);
  }
  return { metrics, events };
}

/** Every page of a snapshot (`page` rows each), as the phone fetches them: the rows together and the pages. */
function fetchAll(key: string, page: number, since?: string): { metrics: unknown[][]; events: unknown[][]; pages: number } {
  const out = { metrics: [] as unknown[][], events: [] as unknown[][], pages: 0 };
  let after: string | undefined;
  do {
    now += 600; // (the rate limit: 120 a minute)
    const r = call(key, 'snapshot', { page, ...(since ? { since } : {}), ...(after ? { after } : {}) });
    expect(r.ok).toBe(true);
    out.metrics.push(...r.rows.metrics);
    out.events.push(...r.rows.events);
    out.pages++;
    after = r.next;
  } while (after);
  return out;
}

beforeEach(() => {
  now = Date.parse('2026-11-02T03:00:00.000Z');
  db = memSql();
  store = make();
});

describe('the paged snapshot', () => {
  const load = () => {
    const y = year('2026-08-01', 40);
    store.dumper.import(y);
    return y;
  };

  it('pages together are the whole snapshot, in order, each at most `page` rows; without `page`, a record under SNAPSHOT_PAGE_MAX is one reply', () => {
    load();
    const whole = a('snapshot');
    expect(whole.next).toBeUndefined();
    for (const page of [97, 500, 5000]) {
      const p = fetchAll(KEY_A, page);
      expect(p.metrics).toEqual(whole.rows.metrics);
      expect(p.events).toEqual(whole.rows.events);
      expect(p.pages).toBe(Math.ceil((whole.rows.metrics.length + whole.rows.events.length) / page) || 1);
    }
  });

  it('without `page`, never the whole record in one call (A-01): one page of SNAPSHOT_PAGE_MAX and its `next`', () => {
    const y = year('2026-04-01', 130);
    store.dumper.import(y);
    expect(y.metrics.length + y.events.length).toBeGreaterThan(SNAPSHOT_PAGE_MAX);
    const first = a('snapshot');
    expect(first.rows.metrics.length + first.rows.events.length).toBe(SNAPSHOT_PAGE_MAX);
    expect(typeof first.next).toBe('string');
    expect(first.ledgers).toBeUndefined(); // (the ledgers come with the last page)
    const p = fetchAll(KEY_A, SNAPSHOT_PAGE_MAX);
    expect(p.metrics.slice(0, first.rows.metrics.length)).toEqual(first.rows.metrics);
  });

  it('a whole fetch reads about the rows it sends (one merged read a page: R9c snapshot trim; two tables\' pages read twice that)', () => {
    load();
    const r0 = db.reads();
    const p = fetchAll(KEY_A, 1000);
    const sent = p.metrics.length + p.events.length, read = db.reads() - r0;
    // (each page's own reads besides its rows: the head, a row or two; the wallets' fold of the rows for a person not
    // seeded yet, ~80 a page, went 2026-12-11)
    expect(read).toBeLessThan(sent + p.pages * 5);
    // the guest's: its hidden rows read as it pages past them, never a page's worth more
    const g0 = db.reads(), g = fetchAll(KEY_C, 1000);
    expect(db.reads() - g0).toBeLessThan(sent + g.pages * 5);
  });

  it('a page cut inside one ingest (rows sharing an `at`) and between the tables loses and repeats nothing', () => {
    a('ingest', { dates: 'Oct 1, 2026\nOct 2, 2026\nOct 3, 2026', steps: '1\n2\n3', exercise_minutes: '4\n5\n6' });
    a('event', { id: 'e1', type: 'harvest', data: { week: '2026-10-26' } });
    now += 1;
    a('ingest', { dates: 'Oct 4, 2026', steps: '7' });
    const whole = a('snapshot').rows;
    for (let page = 1; page <= 9; page++) {
      const p = fetchAll(KEY_A, page);
      expect([p.metrics, p.events], String(page)).toEqual([whole.metrics, whole.events]);
    }
  });

  it('a row written between two pages comes in a later page; `since` pages the same way', () => {
    load();
    const first = a('snapshot', { page: 1000 });
    now += 60_000;
    a('event', { id: 'late1', type: 'harvest', data: { week: '2026-10-26' } });
    let after = first.next, got: unknown[][] = [];
    while (after) {
      const r = a('snapshot', { page: 1000, after });
      got = [...got, ...r.rows.events];
      after = r.next;
    }
    expect(got.at(-1)?.[2]).toBe('late1');
    const since = String(first.rows.events.at(-1)?.[0] ?? first.rows.metrics.at(-1)?.[0]);
    const p = fetchAll(KEY_A, 700, since);
    expect([p.metrics, p.events]).toEqual([a('snapshot', { since }).rows.metrics, a('snapshot', { since }).rows.events]);
  });

  it('a bad page size or cursor is bad_request; the guest’s pages leave out its rows as the whole one does', () => {
    load();
    for (const page of [0, -1, 1.5, 10_001, '10']) expect(a('snapshot', { page })).toEqual({ ok: false, error: 'bad_request' });
    for (const after of ['x', '2026-11-02T03:00:00.000Z|m', '2026-11-02T03:00:00.000Z|q|1', 5]) expect(a('snapshot', { page: 10, after })).toEqual({ ok: false, error: 'bad_request' });
    expect(a('snapshot', { after: '2026-11-02T03:00:00.000Z|m|1' })).toEqual({ ok: false, error: 'bad_request' });
    const g = fetchAll(KEY_C, 900);
    const whole = call(KEY_C, 'snapshot').rows;
    expect([g.metrics, g.events]).toEqual([whole.metrics, whole.events]);
    expect(whole.metrics.every((r: unknown[]) => r[3] !== 'weight')).toBe(true);
  });

  it('the paged dump is the dump, the audit on its first page', () => {
    load();
    a('ingest', { dates: 'Oct 1, 2026', steps: '5' });
    const whole = store.dumper.dump().rows;
    const rows = { metrics: [] as unknown[][], events: [] as unknown[][], uploads: [] as unknown[][], share: [] as unknown[][], share_visit: [] as unknown[][], places: [] as unknown[][], ledger: [] as unknown[][], ledger_log: [] as unknown[][], ledger_only: [] as unknown[][], fin_log: [] as unknown[][], cal: [] as unknown[][], cal_mark: [] as unknown[][] };
    let after: string | undefined, pages = 0;
    do {
      const r = store.dumper.dumpPage({ limit: 1500, ...(after ? { after } : {}) });
      if (!r.ok) throw new Error('refused');
      for (const k of ['metrics', 'events', 'uploads', 'share', 'share_visit', 'places', 'ledger', 'ledger_log', 'ledger_only', 'fin_log', 'cal', 'cal_mark'] as const) rows[k].push(...r.rows[k]);
      after = r.next;
      pages++;
    } while (after);
    expect(rows).toEqual(whole);
    expect(pages).toBeGreaterThan(2);
    expect(store.dumper.dumpPage({ limit: 0 })).toEqual({ ok: false, error: 'bad_request' });
    // paged by default (O7): at most SNAPSHOT_PAGE_MAX rows a reply, `all` the whole at once
    const first = store.dumper.dumpPage({}) as { rows: { metrics: unknown[]; events: unknown[] }; next?: string };
    expect(first.rows.metrics.length + first.rows.events.length).toBe(Math.min(SNAPSHOT_PAGE_MAX, store.dumper.counts().metrics + store.dumper.counts().events));
    expect(store.dumper.dumpPage({ all: true })).toEqual({ ok: true, ...store.dumper.dump() });
    expect(store.dumper.dumpPage({ after: 'x', limit: 5 })).toEqual({ ok: false, error: 'bad_request' });
  });
});
