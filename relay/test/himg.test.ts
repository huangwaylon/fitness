// トレイル's photos on the relay (src/img.ts HIKE, src/hikeBak.ts; docs/hiking.md "Photos"): the pictures' checks (any
// shape up to 1600 px, at most 1 MB, no Exif), `POST /himg` and `GET /himg/<id>` (their own table and day's count), the
// `hike_pic` ops (anyone's, the guest's too; removed by the sender alone; final; a person's cap), `hike_cover` (the
// latest wins), the sweep (what a standing photo names kept), the dump (the ops, never the pictures), and the nightly bundles
// (encrypted, once each, a cursor, a backlog over nights), loaded back by record/io.ts loadPhotosVia.
import { beforeEach, describe, expect, it } from 'vitest';
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { HIKE, HIMG_LIVE_MAX, HIMG_MAX, IMG_GC_MS, imgBatch, imgCheck, imgGetRoute, imgPostRoute, type ImgCursor, type ImgEnv } from '../src/img.ts';
import { hphRows, hphTag, runHikePhotos, HPH_BATCH_BYTES } from '../src/hikeBak.ts';
import { StoreCore } from '../src/store.ts';
import { keyOwner } from '../src/auth.ts';
import { LogCore, type RelayEvent } from '../src/log.ts';
import { HPIC_MAX } from '../../app/src/lib/contract/hikePic.ts';
import { loadPhotosVia } from '../scripts/record/io.ts';
import { memSql } from './sqlite.ts';
import { idOf, jpeg, webp } from './imgfix.ts';
import { fakeGitHub, TOKEN } from './github.ts';

const KEY_A = 'a'.repeat(64), KEY_B = 'b'.repeat(64), KEY_C = 'c'.repeat(64);
const keys = { KEY_A, KEY_B, KEY_C };
const keyOf = { A: KEY_A, B: KEY_B, G: KEY_C } as const;
const ORIGIN = 'https://island-fund.pages.dev';
const T0 = Date.parse('2026-12-08T03:00:00.000Z');

let now: number, db: ReturnType<typeof memSql>, store: StoreCore, n = 0;
beforeEach(() => {
  now = T0;
  db = memSql();
  store = new StoreCore({ sql: db.sql, tx: db.tx, keys, now: () => now, notify: () => {} });
});
const send = (who: 'A' | 'B' | 'G', type: string, data: object) => store.handle({ key: keyOf[who], action: 'event', id: `e${++n}`, type, data }, 100) as Record<string, unknown>;
const pic = async (who: 'A' | 'B' | 'G', id: string, o: { full?: Uint8Array; th?: Uint8Array; slug?: string } = {}) => {
  const full = o.full ?? jpeg({ w: 1600, h: 1200, seed: n + 1 }), th = o.th ?? jpeg({ w: 640, h: 480, seed: n + 2 });
  return { r: send(who, 'hike_pic', { id, at: (now += 1000), slug: o.slug ?? 'ono-yama', img: await idOf(full), th: await idOf(th), w: 1600, h: 1200 }), full, th };
};
/** Every picture held, as a bundle carries them. */
const held = (sql = db.sql) => imgBatch(sql, null, Infinity, 1e9, HIKE).rows;
const events = (type: string) => ((store.handle({ key: KEY_A, action: 'snapshot' }, 100) as unknown as { rows: { events: string[][] } }).rows.events).filter((r) => r[3] === type).map((r) => [r[1], JSON.parse(r[4])]);

describe('the pictures (imgCheck, HIKE)', () => {
  it('any shape from 16 to 1600 px a side, JPEG or WebP; never Exif, never past 1 MB', () => {
    for (const b of [jpeg({ w: 1600, h: 1200 }), jpeg({ w: 900, h: 1600 }), jpeg({ w: 640, h: 480 }), webp({ w: 1600, h: 1067 }), jpeg({ w: 16, h: 16 })]) expect(imgCheck(b, HIKE)).toMatchObject({ type: expect.any(String) });
    expect(imgCheck(jpeg({ w: 1601, h: 1200 }), HIKE)).toEqual({ err: 'bad_dims' });
    expect(imgCheck(jpeg({ w: 1600, h: 15 }), HIKE)).toEqual({ err: 'bad_dims' });
    expect(imgCheck(jpeg({ w: 1600, h: 1200, app1: true }), HIKE)).toEqual({ err: 'exif' });
    expect(imgCheck(webp({ w: 1600, h: 1200, chunk: 'EXIF' }), HIKE)).toEqual({ err: 'exif' });
    expect(imgCheck(jpeg({ w: 1600, h: 1200, pad: HIMG_MAX }), HIKE)).toEqual({ err: 'too_large' });
    expect(imgCheck(jpeg({ w: 1600, h: 1200, pad: 200_000 }), HIKE)).toMatchObject({ type: 'image/jpeg' });
  });
});

describe('POST /himg and GET /himg/<id>', () => {
  let logged: RelayEvent[], log: LogCore;
  beforeEach(() => {
    logged = [];
    const ldb = memSql();
    log = new LogCore({ sql: ldb.sql, tx: ldb.tx, keys, now: () => now });
  });
  const env = (o: Partial<ImgEnv> = {}): ImgEnv => ({
    allowed: ORIGIN, roleOf: (k) => keyOwner(k, keys), spend: async (r) => log.spend(`himg:${r}`, 3),
    put: (r, id, b) => store.imgPut('hike', r, id, b), log: (evs) => logged.push(...evs), now: () => now, kind: HIKE, ...o
  });
  const post = async (b: Uint8Array, key = KEY_A) => imgPostRoute(new Request(`https://relay/himg?id=${await idOf(b)}`, {
    method: 'POST', body: b as Uint8Array<ArrayBuffer>, headers: { Origin: ORIGIN, Authorization: `Bearer ${key}`, 'Content-Type': 'image/jpeg' }
  }), env());
  const get = (id: string) => imgGetRoute(new Request(`https://relay/himg/${id}`, { headers: { Origin: ORIGIN } }), id, { allowed: ORIGIN, get: async (i) => store.imgGet('hike', i) });

  it('an upload (the guest’s too) kept in its own table, read back with no key; a food picture’s route never sees it', async () => {
    const b = jpeg({ w: 1600, h: 1200, pad: 300_000 }), id = await idOf(b);
    expect((await post(b, KEY_C)).status).toBe(200);
    expect(await (await post(b)).json()).toEqual({ ok: true, dup: true });
    const r = await get(id);
    expect([r.status, r.headers.get('Cache-Control'), new Uint8Array(await r.arrayBuffer()).length]).toEqual([200, 'private, max-age=31536000, immutable', b.length]);
    expect(store.imgGet('food', id)).toBeNull();
    expect(logged[0]).toMatchObject({ e: 'img', role: 'G', d: { ok: true, k: 'hike', inB: b.length } });
    expect(JSON.stringify(logged)).not.toContain(id);
  });

  it('refuses past 1 MB, a wrong size, Exif, a role’s day past its count', async () => {
    // (too large: refused before the day's count; a wrong size and Exif spend one each, of the test's 3)
    expect((await post(jpeg({ w: 1600, h: 1200, pad: HIMG_MAX + 10 }))).status).toBe(413);
    expect((await post(jpeg({ w: 2000, h: 1200 }))).status).toBe(400);
    expect(await (await post(jpeg({ w: 1600, h: 1200, app1: true }))).json()).toEqual({ ok: false, error: 'exif' });
    expect((await post(jpeg({ w: 800, h: 600, seed: 50 }))).status).toBe(200);
    expect((await post(jpeg({ w: 800, h: 600, seed: 60 }))).status).toBe(429);
    expect((await post(jpeg({ w: 800, h: 600, seed: 61 }), KEY_B)).status).toBe(200);
  });

  it('no key or another’s: 401; an id that isn’t its bytes’ hash: bad_id, nothing kept', async () => {
    const b = jpeg({ w: 800, h: 600, seed: 70 });
    expect((await post(b, 'd'.repeat(64))).status).toBe(401);
    const r = await imgPostRoute(new Request(`https://relay/himg?id=${'0'.repeat(32)}`, {
      method: 'POST', body: b as Uint8Array<ArrayBuffer>, headers: { Origin: ORIGIN, Authorization: `Bearer ${KEY_A}`, 'Content-Type': 'image/jpeg' }
    }), env());
    expect([r.status, await r.json()]).toEqual([400, { ok: false, error: 'bad_id' }]);
    expect(held()).toEqual([]);
  });

  it('a person’s rows at most HIMG_LIVE_MAX', async () => {
    for (let i = 0; i < HIMG_LIVE_MAX; i++) {
      const b = jpeg({ w: 64, h: 64, seed: i, pad: 40 + (i % 200) * 3 + Math.floor(i / 200) });
      expect((await store.imgPut('hike', 'A', await idOf(b), b)).ok, String(i)).toBe(true);
    }
    const last = jpeg({ w: 64, h: 64, seed: 999, pad: 3001 });
    expect(await store.imgPut('hike', 'A', await idOf(last), last)).toEqual({ ok: false, error: 'cap' });
    expect(await store.imgPut('hike', 'B', await idOf(last), last)).toEqual({ ok: true });
  });
});

describe('hike_pic and hike_cover in the record', () => {
  it('anyone adds a photo (the guest too); only its sender removes it, for good; a set again is a retry', async () => {
    expect((await pic('G', 'p00000001')).r).toMatchObject({ ok: true });
    expect(send('A', 'hike_pic', { id: 'p00000001', at: (now += 1000), rm: true })).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await pic('G', 'p00000001')).r).toMatchObject({ ok: true, duplicate: true });
    expect(send('G', 'hike_pic', { id: 'p00000001', at: (now += 1000), rm: true })).toMatchObject({ ok: true });
    expect((await pic('G', 'p00000001')).r).toMatchObject({ ok: true, duplicate: true });
    expect(events('hike_pic')).toEqual([['G', { id: 'p00000001', at: expect.any(Number), rm: true }]]);
    expect(send('A', 'hike_pic', { id: 'p00000002', at: now, slug: 'ono-yama', img: 'x', th: 'y', w: 1, h: 1 })).toMatchObject({ ok: false, error: 'bad_request' });
  });

  it('a person’s HPIC_MAX standing photos; another’s count is their own', async () => {
    for (let i = 0; i < HPIC_MAX; i++) send('B', 'hike_pic', { id: `p${String(i).padStart(8, '0')}`, at: (now += 700), slug: 'ono-yama', img: i.toString(16).padStart(32, '0'), th: (i + 1000).toString(16).padStart(32, '0'), w: 10, h: 10 });
    expect((await pic('B', 'pzzzzzzzz')).r).toMatchObject({ ok: false, error: 'bad_request', detail: 'hike_pic full' });
    expect((await pic('A', 'pzzzzzzzz')).r).toMatchObject({ ok: true });
  });

  it('the card’s photo: one slot a slug, the latest wins, null back to the default', () => {
    expect(send('G', 'hike_cover', { slug: 'ono-yama', pic: 'p00000001' })).toMatchObject({ ok: true });
    expect(send('A', 'hike_cover', { slug: 'ono-yama', pic: null })).toMatchObject({ ok: true });
    expect(send('A', 'hike_cover', { slug: 'ono-yama', pic: 'nope' })).toMatchObject({ ok: false, error: 'bad_request' });
    expect(events('hike_cover')).toEqual([['A', { slug: 'ono-yama', pic: null }]]);
  });

  it('the sweep keeps what a standing photo names (its full picture and thumb), lets a removed one’s go', async () => {
    const a = await pic('A', 'p00000001'), b = await pic('B', 'p00000002');
    for (const x of [a, b]) for (const bytes of [x.full, x.th]) await store.imgPut('hike', 'A', await idOf(bytes), bytes);
    const loose = jpeg({ w: 100, h: 100, seed: 77 });
    await store.imgPut('hike', 'A', await idOf(loose), loose);
    send('B', 'hike_pic', { id: 'p00000002', at: (now += 1000), rm: true });
    now += IMG_GC_MS + 1;
    expect(store.imgGc('hike')).toEqual({ himgDel: 3, himgLive: 2, himgDangling: 0 });
    expect(store.imgGet('hike', await idOf(a.th))?.bytes).toEqual(a.th);
    expect(store.imgGet('hike', await idOf(b.full))).toBeNull();
    // (the food pictures' sweep never touches them)
    expect(store.imgGc('food')).toMatchObject({ imgDel: 0, imgLive: 0 });
  });

  it('the sweeps tell a stored row that isn’t JSON (rowRec), never skip it silently', () => {
    const told: string[] = [];
    store = new StoreCore({ sql: db.sql, tx: db.tx, keys, now: () => now, notify: () => {}, corrupt: (w) => void told.push(w) });
    db.sql.exec("INSERT INTO events (id, at, person, type, data, slot) VALUES ('x1', '2026-12-08T00:00:00.000Z', 'A', 'hike_pic', '{nope', 'hike_pic|p1'), ('x2', '2026-12-08T00:00:00.000Z', 'A', 'food_custom', 'nope', 'food_custom|c1')");
    store.imgGc('hike');
    store.imgGc('food');
    expect(told).toEqual(['hike_pic', 'food']);
  });

  it('a dump’s photo ops load by the book; the pictures stay out of the dump (himgload takes them back)', async () => {
    const a = await pic('G', 'p00000001');
    await store.imgPut('hike', 'G', await idOf(a.full), a.full);
    send('A', 'hike_cover', { slug: 'ono-yama', pic: 'p00000001' });
    const text = JSON.parse([...store.dumper.dumpText()].join('')) as { rows: { events: unknown[][]; img: unknown[][] } };
    expect(text.rows.img).toEqual([]);
    const img = held();
    expect(img.map((r) => r[2])).toEqual([await idOf(a.full)]);
    const db2 = memSql();
    const fresh = new StoreCore({ sql: db2.sql, tx: db2.tx, keys, now: () => now, notify: () => {} });
    expect(fresh.load({ rows: { events: text.rows.events } } as never)).toMatchObject({ ok: true });
    expect(await fresh.imgLoad('hike', { img: [...img, ['x']] })).toMatchObject({ ok: true, added: 1, skipped: 1 });
    expect(await fresh.imgLoad('hike', { img })).toMatchObject({ ok: true, added: 0, had: 1 });
    expect(held(db2.sql)).toEqual(img);
    const snap = (fresh.handle({ key: KEY_B, action: 'snapshot' }, 100) as unknown as { rows: { events: string[][] } }).rows.events.map((r) => r[3]).sort();
    expect(snap).toEqual(['hike_cover', 'hike_pic']);
  });
});

describe('the nightly bundles (hikeBak.ts)', () => {
  const ghOf = (f: ReturnType<typeof fakeGitHub>) => ({ fetch: f.fetch, token: TOKEN, repo: 'o/r', tag: 'dumps' });
  const open = async (b: Uint8Array, id: string) => {
    const d = new Decrypter();
    d.addIdentity(id);
    return hphRows(new TextDecoder().decode(await d.decrypt(b)))!;
  };

  it('the pictures added since the last run, once each, encrypted into the release <tag>-photos; loaded back alike', async () => {
    const id = await generateX25519Identity(), recipient = await identityToRecipient(id);
    const f = fakeGitHub({ release: false });
    let cur: ImgCursor | undefined;
    const io = { sql: store.sql, cursor: { get: async () => cur, put: async (c: ImgCursor) => void (cur = c) }, gh: ghOf(f), recipient, now: () => now };
    expect(await runHikePhotos(io)).toMatchObject({ hph: 'none' });
    const pics = [jpeg({ w: 1600, h: 1200, seed: 1, pad: 5000 }), webp({ w: 640, h: 480 })];
    for (const b of pics) (await store.imgPut('hike', 'A', await idOf(b), b), (now += 10));
    expect(await runHikePhotos(io)).toMatchObject({ hph: 'ok', hphN: 2 });
    expect(f.release()?.tag).toBe(hphTag('dumps'));
    expect(await runHikePhotos(io)).toMatchObject({ hph: 'none' });
    const third = jpeg({ w: 800, h: 800, seed: 3 });
    await store.imgPut('hike', 'B', await idOf(third), third);
    expect(await runHikePhotos(io)).toMatchObject({ hph: 'ok', hphN: 1 });
    expect(f.names()).toHaveLength(2);
    for (const n of f.names()) expect(n).toMatch(/^hike-photos-\d{8}T\d{9}Z-[0-9a-f]{8}-\d+\.json\.age$/);
    const files = [...f.assets.values()].map((a) => a.body!);
    expect(new TextDecoder().decode(files[0].slice(0, 21))).toBe('age-encryption.org/v1');
    const rows = [...(await open(files[0], id)), ...(await open(files[1], id))];
    expect(rows).toEqual(held());
    // a restore: the bundles into a fresh record through the admin's himgload
    const db2 = memSql();
    const fresh = new StoreCore({ sql: db2.sql, tx: db2.tx, keys, now: () => now, notify: () => {} });
    expect(await loadPhotosVia((b) => fresh.imgLoad('hike', b as never), rows)).toEqual({ added: 3, had: 0, skipped: 0 });
  });

  it('a backlog: HPH_BATCH_BYTES a bundle, three a night, the rest the next; no token: nothing sent, the cursor kept', async () => {
    // (bundles of 2 MB here: HPH_BATCH_BYTES is 8 MB, two pictures of ~1 MB a bundle)
    const batchBytes = HPH_BATCH_BYTES / 4;
    for (let i = 0; i < 8; i++) {
      const b = jpeg({ w: 1600, h: 1200, seed: i, pad: batchBytes / 2 - 1000 });
      await store.imgPut('hike', i % 2 ? 'A' : 'B', await idOf(b), b).then((r) => expect(r.ok).toBe(true));
      now += 10;
    }
    let cur: ImgCursor | undefined;
    const f = fakeGitHub({ release: false });
    const io = { sql: store.sql, cursor: { get: async () => cur, put: async (c: ImgCursor) => void (cur = c) }, gh: ghOf(f), recipient: await identityToRecipient(await generateX25519Identity()), now: () => now, batchBytes };
    expect(await runHikePhotos({ ...io, gh: { ...io.gh, token: undefined } })).toMatchObject({ hph: 'no_token' });
    expect(cur).toBeUndefined();
    const first = await runHikePhotos(io);
    expect(first).toMatchObject({ hph: 'ok', hphMore: 1 });
    expect(f.names()).toHaveLength(3);
    const second = await runHikePhotos(io);
    expect((first.hphN as number) + (second.hphN as number)).toBe(8);
    expect(second.hphMore).toBeUndefined();
    const broken = fakeGitHub({ fail: { method: 'POST', status: 500 } });
    const p = jpeg({ w: 100, h: 100, seed: 99 });
    await store.imgPut('hike', 'A', await idOf(p), p);
    const was = cur;
    expect(await runHikePhotos({ ...io, gh: ghOf(broken) })).toMatchObject({ hph: expect.stringMatching(/^github_(release|upload)_500$/) });
    expect(cur).toEqual(was);
  });
});

describe('the cap’s check reads one row (img_count)', () => {
  /** The rows a statement reads, as Durable Objects bill them: a whole table for each SCAN in its plan, else the rows it
   *  returns (one at least). (The test SQLite's `rowsRead` counts the rows returned alone.) */
  const readsOf = (q: string, b: unknown[]): number => {
    const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...(b as never[])) as { detail: string }[];
    const scans = plan.map((p) => /^SCAN (\w+)/.exec(p.detail)?.[1]).filter((t): t is string => !!t && t !== 'CONSTANT');
    if (scans.length) return scans.reduce((s, t) => s + Number((db.db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n), 0);
    return Math.max(1, db.db.prepare(q).all(...(b as never[])).length);
  };
  const counts = () => db.db.prepare('SELECT tbl, who, n FROM img_count ORDER BY tbl, who').all().map((r) => ({ ...r }));
  const truth = () => db.db.prepare("SELECT 'hike_img' AS tbl, who, count(*) AS n FROM hike_img GROUP BY who UNION ALL SELECT 'food_img', who, count(*) FROM food_img GROUP BY who ORDER BY tbl, who").all().map((r) => ({ ...r }));

  it('an upload at full caps reads a handful of rows, not the table (1,800 before); the migration seeds the counts', async () => {
    // every person at HIMG_LIVE_MAX, written as a record from before the count had them; then migration 20 seeds it
    const ins = db.db.prepare("INSERT INTO hike_img (id, who, at, type, bytes) VALUES (?, ?, '2026-12-01T00:00:00.000Z', 'image/jpeg', x'00')");
    for (const who of ['A', 'B', 'G']) for (let i = 0; i < HIMG_LIVE_MAX; i++) ins.run(`${who}${String(i).padStart(31, '0')}`, who);
    db.db.exec("DROP TABLE img_count; UPDATE meta SET v = '19' WHERE k = 'schema_v'");
    store = new StoreCore({ sql: db.sql, tx: db.tx, keys, now: () => now, notify: () => {} });
    expect(counts()).toEqual(truth());
    expect(counts()).toHaveLength(3);
    // before: the cap's count(*) over `who` scanned the whole table
    expect(readsOf('SELECT count(*) AS n FROM hike_img WHERE who = ?', ['B'])).toBe(3 * HIMG_LIVE_MAX);
    let read = 0;
    const inner = db.sql;
    const sql = { exec: (q: string, ...b: never[]) => (/^\s*SELECT/i.test(q) && (read += readsOf(q, b)), inner.exec(q, ...b)) } as typeof inner;
    store = new StoreCore({ sql, tx: db.tx, keys, now: () => now, notify: () => {} });
    read = 0;
    const b = jpeg({ w: 64, h: 64, seed: 5 });
    expect(await store.imgPut('hike', 'B', await idOf(b), b)).toEqual({ ok: false, error: 'cap' });
    expect(read).toBeLessThanOrEqual(2); // the id's lookup and B's count
    db.db.exec("DELETE FROM hike_img WHERE id = 'B0000000000000000000000000000000'");
    db.db.exec("UPDATE img_count SET n = n - 1 WHERE tbl = 'hike_img' AND who = 'B'");
    read = 0;
    expect(await store.imgPut('hike', 'B', await idOf(b), b)).toEqual({ ok: true });
    expect(read).toBeLessThanOrEqual(2);
  });

  const setOf = (i: number) => ({ id: `p${String(i).padStart(8, '0')}`, at: (now += 700), slug: 'ono-yama', img: i.toString(16).padStart(32, '0'), th: (i + 1000).toString(16).padStart(32, '0'), w: 10, h: 10 });
  const live = () => JSON.parse((db.db.prepare("SELECT v FROM meta WHERE k = 'hpic_live'").get() as { v: string } | undefined)?.v ?? 'null');

  it('a hike_pic op reads a handful of rows, not every photo’s (each op read them all before, removed ones too)', () => {
    for (let i = 0; i < HPIC_MAX; i++) send('B', 'hike_pic', setOf(i));
    for (let i = 0; i < 50; i++) send('B', 'hike_pic', { id: `p${String(i).padStart(8, '0')}`, at: (now += 700), rm: true });
    for (let i = 0; i < 10; i++) send('A', 'hike_pic', setOf(1000 + i));
    expect(readsOf("SELECT person, data FROM events WHERE type = 'hike_pic'", [])).toBe(HPIC_MAX + 10);
    let read = 0;
    const inner = db.sql;
    const sql = { exec: (q: string, ...b: never[]) => (/^\s*SELECT/i.test(q) && (read += readsOf(q, b)), inner.exec(q, ...b)) } as typeof inner;
    store = new StoreCore({ sql, tx: db.tx, keys, now: () => now, notify: () => {} });
    read = 0;
    expect(send('B', 'hike_pic', setOf(2000))).toMatchObject({ ok: true });
    expect(read).toBeLessThanOrEqual(12); // the whole op: its id, its slot, the count, the record's own bookkeeping
    read = 0;
    expect(send('B', 'hike_pic', { id: 'p00000060', at: (now += 700), rm: true })).toMatchObject({ ok: true });
    expect(read).toBeLessThanOrEqual(12);
    expect(live()).toEqual({ A: 10, B: HPIC_MAX - 50 });
  });

  it('the photo counts follow the ops, a load and the sweep: the cap holds at HPIC_MAX standing', async () => {
    for (let i = 0; i < HPIC_MAX; i++) send('B', 'hike_pic', setOf(i));
    expect(send('B', 'hike_pic', setOf(500))).toMatchObject({ ok: false, detail: 'hike_pic full' });
    expect(send('B', 'hike_pic', { id: 'p00000003', at: (now += 700), rm: true })).toMatchObject({ ok: true });
    expect(send('A', 'hike_pic', { id: 'p00000004', at: (now += 700), rm: true })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(live()).toEqual({ B: HPIC_MAX - 1 });
    expect(send('B', 'hike_pic', setOf(501))).toMatchObject({ ok: true });
    expect(send('B', 'hike_pic', setOf(502))).toMatchObject({ ok: false, detail: 'hike_pic full' });
    // a count gone wrong lasts until the sweep lets it go; the next op counts the rows again
    db.db.exec(`UPDATE meta SET v = '{"B":0}' WHERE k = 'hpic_live'`);
    store.imgGc('hike');
    expect(live()).toBeNull();
    expect(send('B', 'hike_pic', setOf(503))).toMatchObject({ ok: false, detail: 'hike_pic full' });
    expect(live()).toEqual({ B: HPIC_MAX });
    // a dump's load lets it go too (its rows never through hikePicNote)
    const dump = store.handle({ key: KEY_A, action: 'snapshot' }, 100) as unknown as { rows: { events: unknown[][] } };
    db.db.exec("DELETE FROM ids WHERE id IN (SELECT id FROM events WHERE slot = 'hike_pic|p00000010'); DELETE FROM events WHERE slot = 'hike_pic|p00000010'");
    expect(store.dumper.import({ events: dump.rows.events as unknown[][] })).toMatchObject({ events: 1 });
    expect(live()).toBeNull();
  });

  it('the counts follow every write: uploads, a dump’s load, the sweep (which also mends a count gone wrong)', async () => {
    const a = await pic('A', 'p00000001');
    for (const x of [a.full, a.th]) await store.imgPut('hike', 'A', await idOf(x), x);
    const loose = jpeg({ w: 100, h: 100, seed: 78 }), food = jpeg({ w: 384, h: 384, seed: 79 });
    await store.imgPut('hike', 'G', await idOf(loose), loose);
    await store.imgPut('food', 'B', await idOf(food), food);
    expect(counts()).toEqual([{ tbl: 'food_img', who: 'B', n: 1 }, { tbl: 'hike_img', who: 'A', n: 2 }, { tbl: 'hike_img', who: 'G', n: 1 }]);
    const dump = held();
    db.db.exec("DELETE FROM hike_img; DELETE FROM img_count WHERE tbl = 'hike_img'");
    expect(await store.imgLoad('hike', { img: dump })).toMatchObject({ added: 3 });
    expect(counts()).toEqual(truth());
    db.db.exec("UPDATE img_count SET n = 40 WHERE who = 'A'");
    now += IMG_GC_MS + 1;
    expect(store.imgGc('hike')).toMatchObject({ himgDel: 1, himgLive: 2 });
    expect(store.imgGc('food')).toMatchObject({ imgDel: 1, imgLive: 0 });
    expect(counts()).toEqual([{ tbl: 'food_img', who: 'B', n: 0 }, { tbl: 'hike_img', who: 'A', n: 2 }, { tbl: 'hike_img', who: 'G', n: 0 }]);
  });
});
