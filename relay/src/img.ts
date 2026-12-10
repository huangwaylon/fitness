// A custom food's picture (マイ食品's 写真, docs/backend.md `food_custom` `img`): a 384×384 JPEG or WebP the phone made
// (app lib/food/photo.ts), kept in the record's `food_img` table and named by the first 128 bits of its SHA-256.
// - `POST /img?id=<id>` (imgRoute): a person's key or the guest's in `Authorization: Bearer`; CORS for our origins;
//   at most IMG_MAX bytes; JPEG or WebP by its magic; IMG_DAY_MAX uploads a role a UTC day (the log object's caps).
//   The record then checks the rest (imgCheck: exactly IMG_PX square, no Exif/XMP/IPTC; the id its bytes' hash; at
//   most IMG_LIVE_MAX a person). Idempotent: an id held is `{ok: true, dup: true}`.
// - `GET /img/<id>`: no key (the id is a capability: unguessable, only in the key-gated record; never logged), the
//   bytes with a year's private immutable cache.
// - The 03:00 backup drops the rows no live custom food names that are older than IMG_GC_MS (imgGc).
// トレイル's photos (docs/hiking.md "Photos", contract/hikePic.ts) are a second kind (HIKE): the same rules on their own
// table `hike_img` and routes `POST /himg?id=`, `GET /himg/<id>` (index.ts), but any shape up to HIMG_PX on the long
// edge (the full picture and its thumb), at most HIMG_MAX bytes, HIMG_LIVE_MAX rows a person, HIMG_DAY_MAX uploads a
// role a UTC day; the sweep keeps what a standing `hike_pic` names. Not in the nightly dump (hikeBak.ts backs them up).
// Free of the Workers runtime (test/img.test.ts, test/himg.test.ts).
import { corsOf, keyedRoute, type KeyedEnv } from './auth.ts';
import { readCapped } from './body.ts';
import { b64, digestHex, unb64 } from './bytes.ts';
import type { RelayEvent } from './log.ts';
import { isWho, type Who } from '../../app/src/lib/contract/api.ts';
import { CUSTOM_IMG, foodCustomOp } from '../../app/src/lib/contract/food.ts';
import { HPIC_FULL_PX, HPIC_MAX, hikePicImgs, HikePicBook, hikePicRowOf } from '../../app/src/lib/contract/hikePic.ts';
import type { RowRec, Sql } from './sql.ts';

export const IMG_MAX = 65_536;
const IMG_PX = 384;
/** A person's pictures kept at most (live or not yet swept), and uploads a role a UTC day (`IMG_DAY_MAX` overrides). */
export const IMG_LIVE_MAX = 100;
const IMG_DAY_MAX = 30;
/** An unnamed picture is swept only this old (one uploaded before its op synced is named a moment later). */
export const IMG_GC_MS = 3_600_000;

/** トレイル's photos: a picture's bytes at most (a 1600 px JPEG is ~300-600 kB; a Durable Object's row holds 2 MB), its
 *  long edge at most, its short edge at least; a person's rows (a photo is two: its full picture and its thumb) and a
 *  role's uploads a UTC day (`HIMG_DAY_MAX` overrides). */
export const HIMG_MAX = 1_048_576;
const HIMG_PX = HPIC_FULL_PX, HIMG_MIN_PX = 16;
export const HIMG_LIVE_MAX = 2 * HPIC_MAX;
// (300 on 2026-12-10, the limits audit: 80 was 40 photos a person a day, low for a long hike; a photo ~14 rows written)
const HIMG_DAY_MAX = 300;

export type ImgType = 'image/jpeg' | 'image/webp';
export type ImgErr = 'unauthorized' | 'bad_request' | 'too_large' | 'bad_type' | 'bad_dims' | 'exif' | 'bad_id' | 'cap' | 'unavailable';

/** The type its magic bytes say (JPEG `FF D8 FF`, WebP `RIFF….WEBP`), or null. */
function imgKind(b: Uint8Array): ImgType | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 16 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));
const u16be = (b: Uint8Array, i: number): number => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number): number => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number): number => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32le = (b: Uint8Array, i: number): number => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/** JPEG's start-of-frame markers (the frame's size): SOF0-3, 5-7, 9-11, 13-15. */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** A JPEG's size from its frame header, its segments read up to the scan; `exif` on any APP1 (Exif, XMP) or APP13 (IPTC). */
function jpegDims(b: Uint8Array): { w: number; h: number } | 'exif' | null {
  let i = 2, dims: { w: number; h: number } | null = null;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return dims;
    const len = u16be(b, i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    if (m === 0xe1 || m === 0xed) return 'exif';
    if (SOF.has(m) && len >= 7) dims = { h: u16be(b, i + 5), w: u16be(b, i + 7) };
    i += 2 + len;
  }
  return null;
}

/** A WebP's size (VP8X's canvas, else the bitstream's); `exif` on an EXIF or XMP chunk (or VP8X's flags for them);
 *  null for an animation or anything unreadable. */
function webpDims(b: Uint8Array): { w: number; h: number } | 'exif' | null {
  let i = 12, canvas: { w: number; h: number } | null = null, frame: { w: number; h: number } | null = null;
  while (i + 8 <= b.length) {
    const tag = ascii(b, i, 4), n = u32le(b, i + 4), d = i + 8;
    if (d + n > b.length) return null;
    if (tag === 'EXIF' || tag === 'XMP ') return 'exif';
    if (tag === 'ANIM' || tag === 'ANMF') return null;
    if (tag === 'VP8X' && n >= 10) {
      if (b[d] & 0x0c) return 'exif';
      if (b[d] & 0x02) return null;
      canvas = { w: u24le(b, d + 4) + 1, h: u24le(b, d + 7) + 1 };
    }
    if (tag === 'VP8 ' && n >= 10 && b[d + 3] === 0x9d && b[d + 4] === 0x01 && b[d + 5] === 0x2a) frame = { w: u16le(b, d + 6) & 0x3fff, h: u16le(b, d + 8) & 0x3fff };
    if (tag === 'VP8L' && n >= 5 && b[d] === 0x2f) {
      const bits = u32le(b, d + 1);
      frame = { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    i = d + n + (n & 1);
  }
  return frame && (canvas ?? frame);
}

/** A kind of picture: its name (the record's calls'), its routes' and counts' prefix (`/img`, the cap `img:<role>`, the
 *  sweep's `imgDel`), the Worker var that overrides its day's cap and that cap, its table, its bytes at most, its size's
 *  rule, a person's rows at most, the ids its ops name. */
export interface ImgKind {
  name: ImgKindName;
  pre: 'img' | 'himg';
  dayVar: 'IMG_DAY_MAX' | 'HIMG_DAY_MAX';
  dayMax: number;
  table: 'food_img' | 'hike_img';
  max: number;
  liveMax: number;
  dims(w: number, h: number): boolean;
  named(sql: Sql, rec: RowRec): Set<string>;
}

/** Whether the bytes are a picture the record keeps: its type, or why not. */
export function imgCheck(b: Uint8Array, k: ImgKind = FOOD): { type: ImgType } | { err: 'bad_type' | 'bad_dims' | 'exif' | 'too_large' } {
  if (b.length > k.max) return { err: 'too_large' };
  const type = imgKind(b);
  if (!type) return { err: 'bad_type' };
  const d = type === 'image/jpeg' ? jpegDims(b) : webpDims(b);
  if (d === 'exif') return { err: 'exif' };
  if (!d) return { err: 'bad_type' };
  return k.dims(d.w, d.h) ? { type } : { err: 'bad_dims' };
}

/** The picture's id: the first 128 bits of its SHA-256, as hex. */
export const imgId = (b: Uint8Array): Promise<string> => digestHex(b, 16);

const isImgId = (v: unknown): v is string => typeof v === 'string' && CUSTOM_IMG.test(v);

// ---------------------------------------------------------------- the record's table

type ImgRow = { id: string; who: string; at: string; type: string; bytes: ArrayBuffer | Uint8Array };

/** A kind's table (storeSchema.ts MIGRATIONS: food_img step 6, hike_img step 18). */
export const imgTable = (k: ImgKind): string => `CREATE TABLE IF NOT EXISTS ${k.table} (id TEXT NOT NULL PRIMARY KEY, who TEXT NOT NULL, at TEXT NOT NULL, type TEXT NOT NULL, bytes BLOB NOT NULL)`;

/** Each person's rows in each picture table, kept as the rows come and go (imgPut, imgLoad, imgGc; the sweep sets them
 *  from its own read too): the cap's check reads one row, not the person's every row (a count(*) over `who` read the whole
 *  table, up to 3 × HIMG_LIVE_MAX rows an upload). */
export const IMG_COUNT_TABLE = 'CREATE TABLE IF NOT EXISTS img_count (tbl TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (tbl, who)) WITHOUT ROWID';

/** `who`'s rows in `k`'s table (img_count). */
const liveOf = (sql: Sql, k: ImgKind, who: string): number => Number(sql.exec<{ n: number }>('SELECT n FROM img_count WHERE tbl = ? AND who = ?', k.table, who).toArray()[0]?.n ?? 0);
/** `who`'s count in `k`'s table moved by `d` (or set to `d`). */
const countSet = (sql: Sql, k: ImgKind, who: string, d: number, set = false): void =>
  void sql.exec(`INSERT INTO img_count (tbl, who, n) VALUES (?, ?, ?) ON CONFLICT (tbl, who) DO UPDATE SET n = ${set ? 'excluded.n' : 'n + excluded.n'}`, k.table, who, d);

/** The bytes as their own ArrayBuffer (what Durable Objects' SQLite binds as a BLOB). */
const blob = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

/** Keep `who`'s picture `id` (checked: its bytes, its hash, their cap): `dup` when held already. */
export async function imgPut(sql: Sql, who: Who, id: string, b: Uint8Array, at: string, k: ImgKind = FOOD): Promise<{ ok: true; dup?: true } | { ok: false; error: ImgErr }> {
  const c = imgCheck(b, k);
  if ('err' in c) return { ok: false, error: c.err };
  if (!isImgId(id) || (await imgId(b)) !== id) return { ok: false, error: 'bad_id' };
  if (sql.exec(`SELECT 1 AS x FROM ${k.table} WHERE id = ?`, id).toArray().length) return { ok: true, dup: true };
  if (liveOf(sql, k, who) >= k.liveMax) return { ok: false, error: 'cap' };
  sql.exec(`INSERT INTO ${k.table} (id, who, at, type, bytes) VALUES (?, ?, ?, ?, ?)`, id, who, at, c.type, blob(b));
  countSet(sql, k, who, 1);
  return { ok: true };
}

/** A picture's type and bytes, or null. */
export function imgGet(sql: Sql, id: string, k: ImgKind = FOOD): { type: string; bytes: Uint8Array } | null {
  const r = sql.exec<{ type: string; bytes: ArrayBuffer | Uint8Array }>(`SELECT type, bytes FROM ${k.table} WHERE id = ?`, id).toArray()[0];
  return r ? { type: r.type, bytes: new Uint8Array(r.bytes) } : null;
}

/** The pictures the live custom foods name (each one's latest op: its slot's row). */
function imgNamed(sql: Sql, rec: RowRec): Set<string> {
  const out = new Set<string>();
  for (const r of sql.exec<{ data: string }>("SELECT data FROM events WHERE type = 'food_custom'").toArray()) {
    const d = rec(r.data, 'food');
    const op = d && foodCustomOp(d);
    if (op && !op.rm && op.img) out.add(op.img);
  }
  return out;
}

/** Every trail photo the record holds: its `hike_pic` rows folded (contract/hikePic.ts HikePicBook; a removed one's
 *  row is its removal). The trails' photos' sweep, the count of each person's (storeBooks.ts hikePicLive) and a share's
 *  photos (share.ts) read it. */
export function hikePicBook(sql: Sql, rec: RowRec): HikePicBook {
  const b = new HikePicBook();
  for (const r of sql.exec<{ person: string; data: string }>("SELECT person, data FROM events WHERE type = 'hike_pic'").toArray()) {
    const d = rec(r.data, 'hike_pic');
    const row = d && isWho(r.person) ? hikePicRowOf('hike_pic', d, r.person) : null;
    if (row) b.merge(row);
  }
  return b;
}

/** The pictures the standing trail photos name (each one's full picture and thumb: contract/hikePic.ts). */
const hikeNamed = (sql: Sql, rec: RowRec): Set<string> => hikePicImgs(hikePicBook(sql, rec));

export type ImgKindName = 'food' | 'hike';
/** マイ食品's pictures: exactly IMG_PX square. */
const FOOD: ImgKind = { name: 'food', pre: 'img', dayVar: 'IMG_DAY_MAX', dayMax: IMG_DAY_MAX, table: 'food_img', max: IMG_MAX, liveMax: IMG_LIVE_MAX, dims: (w, h) => w === IMG_PX && h === IMG_PX, named: imgNamed };
/** トレイル's photos: any shape within HIMG_MIN_PX…HIMG_PX. */
export const HIKE: ImgKind = { name: 'hike', pre: 'himg', dayVar: 'HIMG_DAY_MAX', dayMax: HIMG_DAY_MAX, table: 'hike_img', max: HIMG_MAX, liveMax: HIMG_LIVE_MAX, dims: (w, h) => Math.max(w, h) <= HIMG_PX && Math.min(w, h) >= HIMG_MIN_PX, named: hikeNamed };
export const IMG_KINDS: Record<ImgKindName, ImgKind> = { food: FOOD, hike: HIKE };

/** The sweep: the rows nothing names that are older than IMG_GC_MS deleted; `dangling`: names with no row. Each person's
 *  img_count set from what is left (written only where it differs). */
export function imgGc(sql: Sql, now: number, k: ImgKind, rec: RowRec): { imgDel: number; imgLive: number; imgDangling: number } {
  const named = k.named(sql, rec), cut = new Date(now - IMG_GC_MS).toISOString();
  const rows = sql.exec<{ id: string; at: string; who: string }>(`SELECT id, at, who FROM ${k.table}`).toArray();
  const had = new Map(sql.exec<{ who: string; n: number }>('SELECT who, n FROM img_count WHERE tbl = ?', k.table).toArray().map((r) => [r.who, Number(r.n)]));
  const left = new Map([...had.keys()].map((w) => [w, 0]));
  let del = 0;
  for (const r of rows) {
    if (named.has(r.id) || r.at >= cut) {
      left.set(r.who, (left.get(r.who) ?? 0) + 1);
      continue;
    }
    sql.exec(`DELETE FROM ${k.table} WHERE id = ?`, r.id);
    del++;
  }
  for (const [who, n] of left) if (had.get(who) !== n) countSet(sql, k, who, n, true);
  const held = new Set(rows.map((r) => r.id));
  return { imgDel: del, imgLive: rows.length - del, imgDangling: [...named].filter((id) => !held.has(id)).length };
}

/** Where a backup of a table's pictures got to: the last row's `at` and id (rows in (at, id) order). */
export type ImgCursor = { at: string; id: string };

/** The rows after `cur` in (at, id) order as a dump carries them, as many as fit `maxBytes` (one at least, whatever its
 *  size), `limit` at most; `more`: rows are left after them. */
export function imgBatch(sql: Sql, cur: ImgCursor | null, maxBytes: number, limit: number, k: ImgKind): { rows: unknown[][]; last: ImgCursor | null; bytes: number; more: boolean } {
  const at = cur?.at ?? '', id = cur?.id ?? '';
  const heads = sql.exec<{ id: string; at: string; n: number }>(`SELECT id, at, length(bytes) AS n FROM ${k.table} WHERE at > ? OR (at = ? AND id > ?) ORDER BY at, id LIMIT ?`, at, at, id, limit + 1).toArray();
  const take: typeof heads = [];
  let bytes = 0;
  for (const h of heads.slice(0, limit)) {
    if (take.length && bytes + Number(h.n) > maxBytes) break;
    take.push(h);
    bytes += Number(h.n);
  }
  const rows = take.map((h) => sql.exec<ImgRow>(`SELECT id, who, at, type, bytes FROM ${k.table} WHERE id = ?`, h.id).toArray()[0]).filter(Boolean)
    .map((r) => [r.at, r.who, r.id, r.type, b64(new Uint8Array(r.bytes))]);
  const l = take[take.length - 1];
  return { rows, last: l ? { at: l.at, id: l.id } : null, bytes, more: heads.length > take.length };
}

/** マイ食品's rows as a dump carries them (`[at, who, id, type, base64]`), `limit` after `after` (by id). */
export function imgRows(sql: Sql, after = '', limit = 1e9): unknown[][] {
  return sql.exec<ImgRow>('SELECT id, who, at, type, bytes FROM food_img WHERE id > ? ORDER BY id LIMIT ?', after, limit).toArray()
    .map((r) => [r.at, r.who, r.id, r.type, b64(new Uint8Array(r.bytes))]);
}

/** A dump's row into the table (checked as an upload is, its owner's cap aside): `added`, `had` or `skipped`. */
export async function imgLoad(sql: Sql, r: unknown[], isWho: (v: unknown) => v is Who, k: ImgKind = FOOD): Promise<'added' | 'had' | 'skipped'> {
  const [at, who, id, , data] = r;
  if (typeof at !== 'string' || !isWho(who) || !isImgId(id) || typeof data !== 'string') return 'skipped';
  if (sql.exec(`SELECT 1 AS x FROM ${k.table} WHERE id = ?`, id).toArray().length) return 'had';
  let b: Uint8Array;
  try { b = unb64(data); } catch { return 'skipped'; }
  const c = imgCheck(b, k);
  if ('err' in c || (await imgId(b)) !== id) return 'skipped';
  sql.exec(`INSERT INTO ${k.table} (id, who, at, type, bytes) VALUES (?, ?, ?, ?, ?)`, id, who, at, c.type, blob(b));
  countSet(sql, k, who, 1);
  return 'added';
}

// ---------------------------------------------------------------- the Worker's routes

export interface ImgEnv extends KeyedEnv {
  /** One of the role's uploads today (index.ts capOf: log.ts spend), false when spent; never rejects. */
  spend(role: Who): Promise<boolean>;
  put(role: Who, id: string, b: Uint8Array): Promise<{ ok: true; dup?: true } | { ok: false; error: ImgErr }>;
  log(evs: RelayEvent[]): void;
  now(): number;
  /** The kind: its bytes' cap, and the log line's `k` (`hike`). */
  kind: ImgKind;
}

/** `POST /img?id=` (`/himg?id=`: HIKE): an upload (above). Logged: its size, time and outcome (never the id). */
export async function imgPostRoute(req: Request, env: ImgEnv): Promise<Response> {
  const key = keyedRoute(req, env);
  if (key instanceof Response) return key;
  const t0 = env.now();
  const { role, json } = key;
  const k = env.kind, hike = k === HIKE;
  const done = (status: number, inB: number, err?: ImgErr, dup?: boolean) => {
    env.log([{ e: 'img', l: err && err !== 'cap' ? 2 : 1, role, d: { ms: env.now() - t0, inB, ok: !err, ...(err ? { err } : {}), ...(dup ? { dup } : {}), ...(hike ? { k: 'hike' } : {}) } }]);
    return json(err ? { ok: false, error: err } : { ok: true, ...(dup ? { dup } : {}) }, status);
  };
  const id = new URL(req.url).searchParams.get('id');
  if (!isImgId(id)) return done(400, 0, 'bad_id');
  const ct = (req.headers.get('Content-Type') ?? '').split(';')[0].trim();
  if (ct !== 'image/jpeg' && ct !== 'image/webp') return done(415, 0, 'bad_type');
  const b = await readCapped(req, k.max);
  if (!b) return done(413, k.max + 1, 'too_large');
  if (imgKind(b) !== ct) return done(415, b.length, 'bad_type');
  if (!(await env.spend(role))) return done(429, b.length, 'cap');
  try {
    const r = await env.put(role, id, b);
    if (!r.ok) return done(r.error === 'cap' ? 429 : r.error === 'too_large' ? 413 : 400, b.length, r.error);
    return done(200, b.length, undefined, r.dup);
  } catch {
    return done(503, b.length, 'unavailable');
  }
}

/** A picture's bytes and type. */
export type Pic = { type: string; bytes: Uint8Array };
type Shut = 503 | 429 | null;

/** A keyless picture's GET or HEAD (`/img/<id>`, `/himg/<id>`, share.ts `/share/p/…`; unlogged): `cors` its CORS
 *  (nosniff added); 405 for any other method; 404 when `ask` is null (not a picture's path); busy (`shut`'s 503 or 429,
 *  `Retry-After`) before the record; then `get`'s answer: the bytes, cached as `cache`; null 404; 'busy' or a failure
 *  503. Every refusal `no-store`. */
export async function picRoute<A>(req: Request, cors: Record<string, string>, ask: A | null, o: { shut?: () => Shut | Promise<Shut>; get(a: A): Promise<Pic | null | 'busy'>; cache: string }): Promise<Response> {
  const base = { ...cors, Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: { ...base, Allow: 'GET' } });
  const notFound = () => new Response('not found', { status: 404, headers: { ...base, 'Cache-Control': 'no-store' } });
  const busy = (status: number) => new Response('busy', { status, headers: { ...base, 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  if (ask === null) return notFound();
  // (the account's day or this network past the gate's, gate.ts: before the record)
  const shut = await o.shut?.();
  if (shut) return busy(shut);
  const r = await o.get(ask).catch(() => 'busy' as const);
  if (r === 'busy') return busy(503);
  if (!r) return notFound();
  return new Response(req.method === 'HEAD' ? null : (r.bytes as Uint8Array<ArrayBuffer>), {
    headers: { ...base, 'Content-Type': r.type, 'Content-Length': String(r.bytes.length), 'Cache-Control': o.cache }
  });
}

/** `GET /img/<id>` (`/himg/<id>`): the bytes (no key), cached a year by the browser alone; 404 when gone. */
export function imgGetRoute(req: Request, id: string, env: { allowed: string; get(id: string): Promise<Pic | null>; gate?: (req: Request) => Shut | Promise<Shut> }): Promise<Response> {
  return picRoute(req, corsOf(req.headers.get('Origin'), env.allowed) ?? {}, isImgId(id) ? id : null, { shut: env.gate && (() => env.gate!(req)), get: env.get, cache: 'private, max-age=31536000, immutable' });
}
