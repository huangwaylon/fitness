// 保存した場所's list on this phone (docs/places.md "Data"): the copy (cache.ts) read first, then `GET /places` with the
// phone's key (`?since=` the copy's version: a delta merged by the contract's applyPlaces), the result kept again.
// Read by the map page and by the trail map's layer (each loads on view; refreshed at most once a minute, and on
// coming back online while one of them is open: hold()). No timer: nothing runs while neither is open. A delta that changes
// nothing keeps the rows (and so the index) as they were. Another person paired on this phone: their copy, read
// afresh. The outcome of the last fetch: ok, offline (unreached), refused
// (no key, not this key's) or failed; never a place's name or position in a log (keyed.ts logs the endpoint and the
// kind only). The search's facets and descriptions from the rows' details (facets.ts detTables); the kinds' table and
// the gazetteer fetched with the idle prefetch (prime: the index built ahead too) or the map page's opening (not the
// trail's layer), the index rebuilt when they land.
import { applyPlaces, placesPayloadOf, type Place } from '../contract/places.ts';
import { keyed } from '../keyed.ts';
import { swallowed } from '../quiet.ts';
import { getKey, getStoredMe } from '../sync/storage.ts';
import { relayUrl } from '../sync/transport.ts';
import { onReturn } from '../onReturn.ts';
import { readCache, writeCache } from './cache.ts';
import { detTables, loadLexicon, type DescTable, type FacetTable } from './facets.ts';
import { buildIndex, warmKeys, type Index } from './search.ts';

type Net = 'ok' | 'offline' | 'refused' | 'failed';
const AGAIN_MS = 60_000;
/** The whole fetch's deadline, its body included (keyed's 15 s is the headers'): the whole ~700 KB with the details, ~14 s at
 *  400 kbit/s. */
const BODY_MS = 45_000;
/** The rows keyed a slice at a time ahead of the first opening (prime): ~5 ms a slice on a phone. */
const WARM_N = 250;
/** A quiet moment: an idle callback, or (Safari has none) the next task. */
const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 1000 }) : setTimeout(f, 0));

class Places {
  /** The places, newest first (null: nothing read yet). */
  rows = $state.raw<Place[] | null>(null);
  /** The relay's last good fetch of the list (epoch ms). */
  syncedAt = $state<number | null>(null);
  /** The last fetch's outcome (null: none yet). */
  net = $state<Net | null>(null);
  busy = $state(false);
  /** The adders' names. */
  people = $state.raw<string[]>([]);
  /** Bumped when the kinds' table and the gazetteer are in (kinds.ts, romaji.ts: the index reads them). */
  lexicon = $state(0);
  private ver = 0;
  /** Whose rows these are (getStoredMe at the read; '' unpaired). */
  private who: string | null = null;
  private read: Promise<void> | null = null;
  private last = 0;
  private ix: { rows: Place[]; people: string[]; lex: number; ix: Index } | null = null;
  private tables: { rows: Place[]; t: { facets: FacetTable; descs: DescTable } } | null = null;
  private listening = false;
  /** The views open on the store (the map page, a map's layer): `online` refreshes only while one is. */
  private holders = 0;
  private lex: Promise<unknown> | null = null;

  /** The facets and descriptions of these rows (their details), built once a list. */
  private tablesOf(rows: Place[]): { facets: FacetTable; descs: DescTable } {
    if (this.tables?.rows !== rows) this.tables = { rows, t: detTables(Object.fromEntries(rows.flatMap((p) => (p.det ? [[p.id, p.det]] : [])))) };
    return this.tables.t;
  }

  /** The descriptions (the row's why-line reads them). */
  get descs(): DescTable | null {
    return this.rows ? this.tablesOf(this.rows).descs : null;
  }

  /** The search index, built once per list, lexicon and people. */
  get index(): Index | null {
    const r = this.rows, people = this.people, lex = this.lexicon;
    if (!r) return null;
    const x = this.ix;
    if (x?.rows !== r || x.people !== people || x.lex !== lex) {
      const t = this.tablesOf(r);
      this.ix = { rows: r, people, lex, ix: buildIndex(r, t.facets, t.descs, people) };
    }
    return this.ix!.ix;
  }

  /** The copy on this phone read into the store, no fetch of the list (L2's idle prefetch: the list in before the first
   *  open), and the first opening's work done ahead in quiet moments: the kinds' table and the gazetteer asked, the rows'
   *  own text keyed a slice at a time (search.ts warmKeys), then the index built (T1's phones: the opening's own work
   *  278 ms typical, 959 at worst, the index's build most of it, twice as the lexicon landed). */
  prime(): Promise<void> {
    this.samePerson();
    return (this.read ??= this.readCopy().then(() => this.ahead()));
  }

  private ahead(): void {
    const rows = this.rows;
    if (!rows || typeof window === 'undefined') return;
    const lex = this.askLexicon();
    let i = 0;
    const step = () => {
      if (this.rows !== rows) return;
      i = warmKeys(rows, this.tablesOf(rows).descs, i, WARM_N);
      if (i < rows.length) return void idle(step);
      void lex.then(() => idle(() => void (this.rows === rows && this.index)));
    };
    idle(step);
  }

  /** The kinds' table and the gazetteer, asked once (again after a failure): the index rebuilt as they land. */
  private askLexicon(): Promise<unknown> {
    return (this.lex ??= loadLexicon().then((ok) => void (ok ? this.lexicon++ : (this.lex = null))));
  }

  /** Read the copy (once a person), then fetch unless one did within the minute (`force`: もう一度). `sync`: the map
   *  page's opening (the kinds' table and the gazetteer too). The list itself is places-pull.yml's to refresh. */
  async load(force = false, sync = false): Promise<void> {
    if (!this.listening && typeof window !== 'undefined') {
      this.listening = true;
      // (back online, while a view is open and shown: at once after a failed fetch, else once a minute as any refresh.
      // Before, every `online` fetched, open or not: iOS fires offline/online pairs at each Wi-Fi ↔ LTE handoff)
      onReturn((why) => {
        if (why === 'online' && this.holders > 0 && (this.net !== 'ok' || Date.now() - this.last > AGAIN_MS)) void this.load(true);
      });
    }
    this.samePerson();
    if (sync) void this.askLexicon();
    await (this.read ??= this.readCopy());
    if (force || Date.now() - this.last > AGAIN_MS) await this.fetch();
  }

  /** A view open on the store, till the release it returns. */
  hold(): () => void {
    this.holders++;
    let held = true;
    return () => void (held && ((held = false), (this.holders = Math.max(0, this.holders - 1))));
  }

  /** Re-paired as someone else since the read: forget the rows (a fetch in flight for the other one is dropped). */
  private samePerson(): void {
    const me = getStoredMe() ?? '';
    if (this.who === null || me === this.who) return;
    ((this.rows = null), (this.syncedAt = null), (this.net = null), (this.ver = 0), (this.last = 0), (this.people = []));
    ((this.read = null), (this.ix = null), (this.busy = false));
  }

  private async readCopy(): Promise<void> {
    const who = (this.who = getStoredMe() ?? '');
    const c = await readCache(who);
    if (c && !this.rows && this.who === who) ((this.rows = c.rows), (this.ver = c.ver), (this.syncedAt = c.syncedAt), (this.people = c.people ?? []));
  }

  private async fetch(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.last = Date.now();
    const who = this.who ?? '';
    const mine = () => this.who === who;
    // (a deadline over the body too: on lie-fi the headers can come and the body never, the refresh held for good)
    const late = new AbortController(), timer = setTimeout(() => late.abort(), BODY_MS);
    try {
      const url = relayUrl('/places') + (this.ver && this.rows ? `?since=${this.ver}` : '');
      const r = await keyed(url, getKey(), { cache: 'no-store', signal: late.signal }, 15_000);
      if (!mine()) return;
      if (!r.ok) return void (this.net = late.signal.aborted || r.why === 'unreached' || r.why === 'timeout' ? 'offline' : r.why === 'refused' || r.why === 'unpaired' ? 'refused' : 'failed');
      const p = placesPayloadOf(await r.res.json().catch(() => null));
      if (!mine()) return;
      if (!p) return void (late.signal.aborted ? (this.net = 'offline') : (swallowed('places.payload'), (this.net = 'failed')));
      const same = !p.full && !p.n && !p.gone.length && this.rows;
      if (same && p.ver === this.ver && p.syncedAt === this.syncedAt) return void (this.net = 'ok');
      const rows = same ? this.rows! : applyPlaces(p.full ? [] : (this.rows ?? []), p);
      if (p.people && p.people.join() !== this.people.join()) this.people = p.people;
      ((this.rows = rows), (this.ver = p.ver), (this.syncedAt = p.syncedAt), (this.net = 'ok'));
      void writeCache({ who, ver: p.ver, syncedAt: p.syncedAt, rows, people: this.people });
    } finally {
      clearTimeout(timer);
      if (mine()) this.busy = false;
    }
  }
}

export const places = new Places();
