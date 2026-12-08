// The record tool's dump and load (scripts/record.ts `dump`, `load`, `verify-dump`; docs/ops/runbook.md §6), over a
// signed call it is handed (admin.ts signed; test/recordio.test.ts hands it a StoreCore's ops): what a dump is page by
// page, and how a load sends it back in chunks the object takes.

type Call = (body: object) => Promise<Record<string, unknown>>;
export type DumpRows = Record<string, unknown[][]>;

/** Rows a load request at most (the object's CPU per request stays small). */
const CHUNK = 400;
/** A load request's rows at most this many chars (the relay's ADMIN_MAX_CHARS is 4,000,000). */
const LOAD_CHARS = 2_000_000;
const IMG_CHUNK = 20;
/** Rows a dump page (the record's SNAPSHOT_PAGE_MAX at most). */
const DUMP_PAGE = 5000;
/** The tables of a dump's first page alone (its later pages send them empty). */
const FIRST_PAGE = ['ledger', 'ledger_log', 'ledger_only', 'fin_log'] as const;
const PAGED = ['metrics', 'events', 'uploads', 'held', 'share', 'share_visit', 'places'] as const;
/** The production record keeps the stored ledger alone (storeShop.ts ledger_only) since its ledger_retire of
 *  2026-11-27: a dump from before the mark was dumped (2026-12-07) with a ledger and events after it is such a record's. */
const LEDGER_ONLY_SINCE = '2026-11-27T00:00:00.000Z';

/** The dump, a page at a time, as one `{ok, rev, rows}` (what `load` takes); started again if the epoch changes under it. */
export async function dumpVia(call: Call, say: (s: string) => void = () => {}, page = DUMP_PAGE): Promise<Record<string, unknown>> {
  for (let tries = 0; tries < 3; tries++) {
    const rows: DumpRows = Object.fromEntries([...PAGED, ...FIRST_PAGE].map((k) => [k, []]));
    let after: unknown, rev: unknown = null, pages = 0, finHead: unknown = null;
    do {
      const r = (await call({ op: 'dump', limit: page, ...(after ? { after } : {}) })) as { ok: boolean; rev: string; next?: string; rows: DumpRows; finHead?: unknown };
      if (!r.ok) throw new Error(`dump: ${JSON.stringify(r)}`);
      if (rev !== null && r.rev !== rev) break;
      rev = r.rev;
      if (!after) finHead = r.finHead ?? null;
      for (const k of after ? PAGED : [...PAGED, ...FIRST_PAGE]) rows[k].push(...(r.rows[k] ?? []));
      after = r.next;
      pages++;
    } while (after);
    // the custom foods' pictures, a few a page (src/img.ts)
    const img: unknown[][] = [];
    let at: unknown;
    if (!after) {
      do {
        const r = (await call({ op: 'imgdump', ...(at ? { after: at } : {}) })) as { ok: boolean; rev: string; next?: string; img: unknown[][] };
        if (!r.ok) throw new Error(`imgdump: ${JSON.stringify(r)}`);
        if (r.rev !== rev) after = 'epoch';
        img.push(...r.img);
        at = r.next;
      } while (at && !after);
    }
    if (!after) {
      say(`dump: ${pages} pages, ${rows.metrics.length} metrics, ${rows.events.length} events, ${rows.uploads.length} uploads, ${rows.held.length} held, ${rows.share.length} links, ${rows.share_visit.length} visits, ${rows.places.length} places, ${img.length} pictures, ${rows.ledger.length} ledger rows, ${rows.ledger_log.length} ledger log, rev ${String(rev)}`);
      // (in the order the backup's dumpText writes them: a dump by hand is byte for byte the backup's)
      const { ledger, ledger_log, ledger_only, fin_log, ...paged } = rows;
      return { ok: true, rev, ...(finHead ? { finHead } : {}), rows: { ...paged, img, ledger, ledger_log, ledger_only, fin_log } };
    }
    say('dump: a new epoch under it, again');
  }
  throw new Error('dump: the epoch kept changing');
}

/** A dump's `ledger_only` mark: its own, or for a dump from before it was dumped, inferred (LEDGER_ONLY_SINCE). */
export function ledgerOnlyOf(rows: DumpRows): unknown[][] {
  if (rows.ledger_only) return rows.ledger_only;
  if (!rows.ledger?.length) return [];
  const newest = (rows.events ?? []).reduce((m, r) => (String(r[0]) > m ? String(r[0]) : m), '');
  return newest >= LEDGER_ONLY_SINCE ? [[LEDGER_ONLY_SINCE]] : [];
}

/** トレイル's photos' pictures (a backup bundle's rows: src/hikeBak.ts) into the record, a request at most HPH_LOAD_CHARS
 *  of base64 (one picture at least; ADMIN_MAX_CHARS is 4,000,000). Returns the totals. */
export async function loadPhotosVia(call: Call, img: unknown[][], say: (s: string) => void = () => {}): Promise<{ added: number; had: number; skipped: number }> {
  const sum = { added: 0, had: 0, skipped: 0 };
  for (let i = 0; i < img.length;) {
    const part: unknown[][] = [];
    for (let n = 0; i < img.length && (!part.length || n + String(img[i][4]).length <= HPH_LOAD_CHARS); i++) (part.push(img[i]), (n += String(img[i][4]).length));
    const r = (await call({ op: 'himgload', img: part })) as { ok: boolean; added: number; had: number; skipped: number };
    if (!r.ok) throw new Error(`himgload: ${JSON.stringify(r)}`);
    for (const k of ['added', 'had', 'skipped'] as const) sum[k] += r[k];
  }
  say(`photos ${JSON.stringify(sum)}`);
  return sum;
}
const HPH_LOAD_CHARS = 3_000_000;

/** Rows into the record in `at` order, CHUNK at a time. The stored ledger (its rows, log and mark) goes with the first
 *  chunk that carries an event (the record seeds an empty record's ledgers from its rows otherwise: 2026-12-07, a
 *  restore lost every かいがら), else with the last. Returns the record's counts after it. */
export async function loadVia(call: Call, rows: DumpRows, say: (s: string) => void = () => {}, chunk = CHUNK): Promise<unknown> {
  // the pictures first (an op naming one shows it at once), IMG_CHUNK a request (~87 kB each as base64)
  for (let i = 0; i < (rows.img ?? []).length; i += IMG_CHUNK) {
    const r = (await call({ op: 'imgload', img: rows.img.slice(i, i + IMG_CHUNK) })) as { ok: boolean; added: number; had: number; skipped: number };
    if (!r.ok) throw new Error(`imgload: ${JSON.stringify(r)}`);
    say(`pictures ${JSON.stringify({ added: r.added, had: r.had, skipped: r.skipped })}`);
  }
  const all = (['metrics', 'events', 'uploads', 'held'] as const).flatMap((tab) => (rows[tab] ?? []).map((r) => ({ tab, r })));
  all.sort((x, y) => String(x.r[0]).localeCompare(String(y.r[0])));
  const ledger = { ledger: rows.ledger ?? [], ledger_log: rows.ledger_log ?? [], ledger_only: ledgerOnlyOf(rows) };
  let ledgerSent = !ledger.ledger.length && !ledger.ledger_log.length && !ledger.ledger_only.length;
  let sum = { metrics: 0, events: 0, uploads: 0, skipped: 0 };
  let last: unknown = null;
  // CHUNK rows a request, fewer when they're big (a hike_trk row is up to 60 KB; the admin body's cap is 4 M chars)
  for (let i = 0; i < all.length || !ledgerSent;) {
    const part: DumpRows = { metrics: [], events: [], uploads: [], held: [] };
    let chars = 0;
    for (const start = i; i < all.length && i - start < chunk; i++) {
      const size = JSON.stringify(all[i].r).length;
      if (i > start && chars + size > LOAD_CHARS) break;
      chars += size;
      part[all[i].tab].push(all[i].r);
    }
    const withLedger = !ledgerSent && (part.events.length > 0 || i >= all.length);
    if (withLedger) ledgerSent = true;
    const r = (await call({ op: 'load', rows: { ...part, ...(withLedger ? ledger : {}) } })) as typeof sum & { counts: unknown; ok: boolean };
    if (!r.ok) throw new Error(`load: ${JSON.stringify(r)}`);
    sum = { metrics: sum.metrics + r.metrics, events: sum.events + r.events, uploads: sum.uploads + r.uploads, skipped: sum.skipped + r.skipped };
    last = r.counts;
  }
  // 共有リンク's links, then their visits (by id: idempotent; a restore to before a revocation revives it: runbook §6);
  // 行きたい場所's places (by id; the next tick syncs the list again); the shared money's log (by seq)
  for (const tab of ['share', 'share_visit', 'places', 'fin_log'] as const) {
    for (let i = 0; i < (rows[tab] ?? []).length; i += chunk) {
      const r = (await call({ op: 'load', rows: { [tab]: rows[tab].slice(i, i + chunk) } })) as { ok: boolean; skipped: number; fin_clash?: number; counts: unknown } & Record<string, unknown>;
      if (!r.ok) throw new Error(`load ${tab}: ${JSON.stringify(r)}`);
      // (a fin_log seq the record holds with other content: never written over, said here)
      say(`${tab} ${JSON.stringify({ added: r[tab] ?? 0, skipped: r.skipped, ...(r.fin_clash ? { clash: r.fin_clash } : {}) })}`);
      last = r.counts;
    }
  }
  say(`loaded ${JSON.stringify(sum)} record now ${JSON.stringify(last)}`);
  return last;
}

/** The tables whose rows are never deleted (Health's metrics: never pruned; fin_log: append-only, FIN_LOG_TOUCH), so a
 *  dump of them is never above the live record. Every other table loses rows after the 03:00 backup (the island's
 *  prune of events, the uploads' 30 days, ledger_log's days, the pictures' sweep): information only. (The money's slots
 *  are `events` rows, each with its fin_log rows: finDigest.ts finDumpCheck.) */
export const NEVER_DELETED = ['metrics', 'fin_log'] as const;

/** verify-dump's comparison: `over` the never-deleted tables a dump holds more of than the live record (or that are
 *  empty in it: metrics), `info` every other table's dump and live counts. */
export function dumpBeside(dump: Record<string, number>, live: Record<string, number>): { ok: boolean; over: string[]; info: Record<string, [number, number | null]> } {
  const over = NEVER_DELETED.filter((k) => (dump[k] ?? 0) > (live[k] ?? 0));
  if (!(dump.metrics > 0)) over.push('metrics');
  const info = Object.fromEntries(Object.keys(dump).filter((k) => !(NEVER_DELETED as readonly string[]).includes(k)).map((k) => [k, [dump[k], live[k] ?? null] as [number, number | null]]));
  return { ok: over.length === 0 && dump.events > 0, over, info };
}

/** A dump's rows per table (verify-dump's), the stored ledger's too. */
export function dumpCounts(rows: DumpRows): Record<string, number> {
  const n = (k: string) => rows[k]?.length ?? 0;
  return Object.fromEntries(['metrics', 'events', 'uploads', 'held', 'img', 'share', 'share_visit', 'places', 'ledger', 'ledger_log', 'fin_log'].map((k) => [k, n(k)]));
}
