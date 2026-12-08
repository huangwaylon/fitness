// トレイル's photos' backup (docs/ops/runbook.md#6-backups, docs/hiking.md "Photos"): their pictures (the record's
// `hike_img` table, img.ts HIKE) are not in the nightly dump: up to ~1 MB each, a few hundred of them would take the dump
// past the object's 128 MB as it is gzipped and encrypted in memory, and the release keeps 90 dumps. A picture never
// changes (its id is its bytes' hash), so they are backed up once: after the record's dump and the bots' (archive.ts),
// the rows added since the last run (in (at, id) order from a cursor in the object's storage) go up in bundles of at most
// HPH_BATCH_BYTES, at most HPH_BATCHES a night (a backlog the next night), each `{v: 1, img: [[at, who, id, type,
// base64]…]}` (img.ts imgBatch's rows, so `himgload` takes them) encrypted with age to the same recipient, as
// `hike-photos-<at>-<id8>-<n>.json.age` in the release `<tag>-photos` (its own: never counted against the dumps' 90, never
// deleted). A row the sweep took before it was backed up was named by no photo. Restore: `record.ts photos-load
// <file>…` after the dump's load. Never logged: a picture, its id, the token (counts and a status only).
import { ArchiveError, encrypt, putOnce, type GitHub } from './archive.ts';
import { HIKE, imgBatch, type ImgCursor } from './img.ts';
import type { Sql } from './store.ts';

/** A bundle's pictures' bytes at most (one picture alone may pass it: a bundle has one at least), and a night's bundles. */
export const HPH_BATCH_BYTES = 8 * 1024 * 1024;
const HPH_BATCHES = 3;
/** A bundle's rows at most. */
const HPH_ROWS = 200;
/** The object's storage key of the cursor. */
export const HPH_CURSOR = 'hph_bak';

/** A bundle's file name: its first row's time and id's head (a capability's first 8 hex: not enough to fetch it), and
 *  its rows' count (a bundle again after a lost cursor, longer: a name of its own; a load takes rows twice alike). */
const hphAsset = (c: ImgCursor, n: number): string => `hike-photos-${c.at.replace(/[-:.]/g, '')}-${c.id.slice(0, 8)}-${n}.json.age`;
/** The release the bundles go to. */
export const hphTag = (tag: string): string => `${tag}-photos`;

export interface HphIO {
  sql: Sql;
  cursor: { get(): Promise<ImgCursor | undefined>; put(c: ImgCursor): Promise<void> };
  gh: Omit<GitHub, 'token'> & { token?: string };
  recipient?: string;
  now(): number;
  /** A bundle's bytes (HPH_BATCH_BYTES; the tests' smaller). */
  batchBytes?: number;
}

/** The night's bundles (above): the `cron.backup` line's fields `hph` (`ok`, `none`: nothing new, `no_token`, `github_<step>_<status>`
 *  or an error's class), `hphN` (pictures up), `hphKB`, `hphMore` (a backlog left), `hphMs`. Never throws. */
export async function runHikePhotos(io: HphIO): Promise<Record<string, string | number>> {
  const t0 = io.now();
  const out: Record<string, string | number> = {};
  let n = 0, kB = 0;
  try {
    let cur = (await io.cursor.get()) ?? null;
    for (let i = 0; i < HPH_BATCHES; i++) {
      const b = imgBatch(io.sql, cur, io.batchBytes ?? HPH_BATCH_BYTES, HPH_ROWS, HIKE);
      if (!b.rows.length || !b.last) break;
      if (!io.gh.token || !io.recipient?.startsWith('age1') || !io.gh.repo || !io.gh.tag) {
        out.hph = 'no_token';
        break;
      }
      const first = { at: String(b.rows[0][0]), id: String(b.rows[0][2]) };
      const bytes = await encrypt(new TextEncoder().encode(JSON.stringify({ v: 1, img: b.rows })), io.recipient);
      await putOnce({ ...io.gh, token: io.gh.token, tag: hphTag(io.gh.tag) }, hphAsset(first, b.rows.length), bytes, 'トレイル photos (age-encrypted bundles), from the relay: each picture once, kept for good.');
      await io.cursor.put(b.last);
      cur = b.last;
      n += b.rows.length;
      kB += Math.round(bytes.length / 1024);
      out.hph = 'ok';
      if (!b.more) break;
      if (i === HPH_BATCHES - 1) out.hphMore = 1;
    }
    out.hph ??= 'none';
  } catch (e) {
    out.hph = e instanceof ArchiveError ? `github_${e.step}_${e.http}` : e instanceof Error && /^\w{1,40}$/.test(e.name) ? e.name : 'Error';
  }
  return { ...out, ...(n ? { hphN: n, hphKB: kB } : {}), hphMs: io.now() - t0 };
}

/** A bundle's rows (its text decrypted: archive.ts openDump), or null when it isn't one. */
export function hphRows(text: string): unknown[][] | null {
  try {
    const x = JSON.parse(text) as { v?: unknown; img?: unknown };
    return x.v === 1 && Array.isArray(x.img) && x.img.every(Array.isArray) ? (x.img as unknown[][]) : null;
  } catch {
    return null;
  }
}
