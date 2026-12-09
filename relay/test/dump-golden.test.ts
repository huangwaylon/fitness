// Golden: the backup's bytes (docs/ops/runbook.md#6-backups). A record with a row in every table a dump carries
// (metrics, events, uploads, held values, a share and its visit, the places, the stored ledger and its log, the
// ledger-only mark, the money's log, the pictures) dumps exactly as fixtures/dump-golden.json says: the archive's text
// (dumpText), the admin's dump pages and `all`, the pictures' pages and the counts; and a load of that dump into an
// empty record dumps the same. Made from the dump code of 2026-12-09 before its tables were listed once (relay review
// M8); a change to the format is a change to this file, on purpose. `GOLDEN_WRITE=1` writes it anew.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { parseList } from '../src/places.ts';
import { memSql } from './sqlite.ts';
import { idOf, jpeg } from './imgfix.ts';

const KEY_A = 'a'.repeat(64), KEY_B = 'b'.repeat(64), KEY_C = 'c'.repeat(64);
const FILE = fileURLToPath(import.meta.resolve('./fixtures/dump-golden.json'));
const PLACES = readFileSync(fileURLToPath(import.meta.resolve('./fixtures/places-list.txt')), 'utf8');

type Golden = { text: string; pages: string[]; all: string; img: string[]; counts: Record<string, number> };

async function filled(): Promise<{ store: StoreCore; tick: (ms: number) => void }> {
  const db = memSql();
  let now = Date.parse('2026-11-01T00:00:00.000Z');
  const store = new StoreCore({ sql: db.sql, tx: db.tx, keys: { KEY_A, KEY_B, KEY_C }, now: () => now, notify: () => {} });
  const iso = (ms: number) => new Date(ms).toISOString();
  const metrics: unknown[][] = [], events: unknown[][] = [];
  for (let i = 0; i < 9; i++) {
    const at = iso(now + i * 60_000), date = `2026-10-${String(10 + i).padStart(2, '0')}`;
    metrics.push([at, i % 2 ? 'A' : 'B', date, 'steps', 1000 + i]);
    if (i % 3 === 0) events.push([at, 'A', `t${i}`, 'tally', JSON.stringify({ date, counts: { 'fish:koi': i + 1 } })]);
  }
  const uploads = [0, 1].map((i) => [iso(now + i * 60_000 + 1), 'A', 'ok', 100 + i, i ? 'note' : '']);
  const held = [[iso(now + 5), 'B', '2026-10-09', 'steps', 4321, iso(now + 6), 2, null]];
  const share = [['2'.repeat(16), 'b'.repeat(22), 'trails', 'all', '山', 'B', '2026-11-01T03:00:00.000Z', '2026-12-20T03:00:00.000Z', null, 3, 2, null, null]];
  const share_visit = [['2'.repeat(16), '2026-11-01T04:00:00.000Z', 'iphone', 'JP', 1]];
  expect(store.load({ rows: { metrics, events, uploads, held, share, share_visit } })).toMatchObject({ ok: true, skipped: 0 });
  const list = parseList(PLACES, 5000);
  if (!list.ok) throw new Error(list.why);
  store.places.apply(list.items.slice(0, 4), true);
  for (let i = 0; i < 3; i++) {
    const b = jpeg({ seed: i, pad: 10 });
    await store.imgPut('food', 'A', await idOf(b), b);
  }
  now += 3_600_000;
  // the stored ledger and its log (a day's catch sold), the money's log and its check (the dump's finHead)
  const send = (key: string, id: string, type: string, data: object) => store.handle({ key, action: 'event', id, type, data }, 0);
  send(KEY_A, 'l1', 'tally', { date: '2026-11-01', counts: { 'fish:koi': 2 } });
  send(KEY_A, 'l2', 'sell', { species: 'fish:koi', n: 1, v: 100 });
  send(KEY_A, 'f1', 'fin_e', { id: 'e1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '' });
  store.fin.check();
  expect(store.load({ rows: { ledger_only: [[iso(now)]] } })).toMatchObject({ ok: true });
  return { store, tick: (ms) => void (now += ms) };
}

/** Every output a backup or the admin's tools read, as text. */
function outputs(store: StoreCore): Golden {
  const pages: string[] = [];
  for (let after: string | undefined, i = 0; i < 20; i++) {
    const p = store.dumper.dumpPage({ limit: 4, ...(after ? { after } : {}) }) as { next?: string };
    pages.push(JSON.stringify(p));
    if (!p.next) break;
    after = p.next;
  }
  const img: string[] = [];
  for (let after = '', i = 0; i < 20; i++) {
    const p = store.imgDump({ after }) as { next?: string };
    img.push(JSON.stringify(p));
    if (!p.next) break;
    after = p.next;
  }
  return { text: [...store.dumper.dumpText(3)].join(''), pages, all: JSON.stringify(store.dumper.dumpPage({ all: true })), img, counts: store.dumper.counts() };
}

describe('the backup’s format (golden)', () => {
  it('a record with every table dumps as the golden file says, and its dump loads back to the same', async () => {
    const { store } = await filled();
    const got = outputs(store);
    expect(JSON.parse(got.text).rows).toMatchObject({ held: [expect.any(Array)], share: [expect.any(Array)], share_visit: [expect.any(Array)], ledger_only: [expect.any(Array)] });
    expect((JSON.parse(got.text).rows as Record<string, unknown[]>).fin_log.length).toBe(1);
    if (process.env.GOLDEN_WRITE === '1') writeFileSync(FILE, `${JSON.stringify(got, null, 1)}\n`);
    const want = JSON.parse(readFileSync(FILE, 'utf8')) as Golden;
    expect(got.counts).toEqual(want.counts);
    expect(got.pages).toEqual(want.pages);
    expect(got.all).toBe(want.all);
    expect(got.img).toEqual(want.img);
    expect(got.text).toBe(want.text);
    // a load of the text's rows (all but the pictures, which imgload brings) into an empty record: the same dump
    const db = memSql();
    const fresh = new StoreCore({ sql: db.sql, tx: db.tx, keys: { KEY_A, KEY_B, KEY_C }, now: () => Date.parse('2026-11-01T02:00:00.000Z'), notify: () => {} });
    const { img, ...rows } = JSON.parse(got.text).rows as Record<string, unknown[]>;
    expect(fresh.load({ rows })).toMatchObject({ ok: true, skipped: 0 });
    expect(await fresh.imgLoad('food', { img })).toMatchObject({ ok: true, added: 3 });
    fresh.fin.check();
    expect(JSON.parse(JSON.stringify(fresh.dumper.dumpPage({ all: true }))).rows).toEqual(JSON.parse(got.all).rows);
  });
});
