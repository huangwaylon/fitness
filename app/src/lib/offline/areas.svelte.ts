// The map areas saved on this phone (offline phase B, docs/backend.md "Service worker" › Offline): their state for the
// save buttons (SaveButton.svelte: each area's save, and its 削除) and 旅行's 設定 list (OfflineMaps.svelte). The store
// (store.ts, IndexedDB) is the truth; a mirror in localStorage keeps each area's entry, so an area the browser evicted
// is still listed, as gone. Nothing is ever deleted because a list reads empty (R9c M16: an unreadable registry once
// meant every area's tiles deleted): only 削除 deletes, and an area in the store but not the mirror is listed again.
// An area saved before 12-10 (its own Cache API cache) is moved into the store once, in the background (save.ts
// moveOldArea; the worker answers from the old cache meanwhile). One save at a
// time; it goes on while the phone shows anything else in the app (the page's), and a reload resumes it on the next tap.
import type { L } from '#lib/contract/pack.ts';
import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
import { overCaps, TOTAL_CAP_BYTES, type Plan, type Source } from './plan.ts';
import { deleteArea, moveOldArea, oldAreaIds, readManifest, saveArea, type Manifest } from './save.ts';
import { allAreas } from './store.ts';
import { SAVED_PREFIX } from '../../service-worker/caches.ts';
import { quiet, swallowed } from '#lib/quiet.ts';
import { log } from '#lib/sync/log.ts';
import { staticUrl } from '#lib/staticUrl.ts';
import { heldFor, type HeldAct } from '#lib/held.ts';

interface Entry {
  name: L;
  source: Source;
  /** Bytes stored (the estimate until the first tile). */
  bytes: number;
  /** When saved, ms. */
  at: number;
  done: boolean;
  tileVersion: string | null;
}
type AreaState =
  | { k: 'none' }
  | { k: 'saving'; done: number; total: number; bytes: number }
  | { k: 'saved'; bytes: number; at: number; stale: boolean }
  | { k: 'partial'; bytes: number }
  | { k: 'gone' };
/** Why a save didn't start. */
export type Refusal = 'offline' | 'cap' | 'space' | 'limit' | 'busy';

type SaveWhy = 'abort' | 'tilejson' | 'quota' | 'net' | 'other';
/** Why a save threw (save.ts saveArea: the TileJSON not had, the signal, a cache write refused). */
export function saveWhy(e: unknown, aborted: boolean): SaveWhy {
  if (aborted) return 'abort';
  const name = e instanceof Error || e instanceof DOMException ? e.name : '', msg = e instanceof Error ? e.message : '';
  return name === 'QuotaExceededError' ? 'quota' : msg.startsWith('tilejson') ? 'tilejson' : name === 'TypeError' ? 'net' : 'other';
}
/** The log's offline.save (counts only: never the area, its id or a place). */
export function saveReport(plan: Pick<Plan, 'source' | 'tiles'>, m: Pick<Manifest, 'stored' | 'empty' | 'bytes' | 'done'> | null, why: SaveWhy | undefined, ms: number) {
  const stored = m?.stored ?? 0, empty = m?.empty?.length ?? 0;
  return {
    src: plan.source, ok: !!m?.done, tiles: plan.tiles.length, stored, empty, failed: Math.max(0, plan.tiles.length - stored - empty),
    kB: Math.round((m?.bytes ?? 0) / 1024), ms, ...(why ? { why } : {})
  };
}

/** An area's old cache (from before 12-10), if it has one, deleted. */
const dropOld = async (id: string): Promise<void> => {
  if (typeof caches !== 'undefined' && (await caches.has(`${SAVED_PREFIX}${id}`).catch(() => false))) await caches.delete(`${SAVED_PREFIX}${id}`).catch(() => false);
};

/** An area's entry from its record (its name the mirror's, else the record's, else its id). */
const entryOf = (r: Manifest, name?: L): Entry => ({ name: name ?? r.name ?? { ja: r.id, en: r.id }, source: r.source, bytes: r.bytes, at: r.at, done: r.done, tileVersion: r.tileVersion });

/** An OpenFreeMap area older than this offers 更新 (the week's builds move on; its tiles are kept as they were). */
const STALE_MS = 30 * 24 * 3600_000;

class Areas {
  /** id → the registry's entry. */
  list = $state<Record<string, Entry>>(readJson(localKV(), DEVICE.offlineAreas) ?? {});
  /** Areas whose cache is gone (checked by refresh()). */
  gone = $state<Record<string, true>>({});
  /** Areas deleted and held for their 取り消す (removeHeld): shown as gone, the tiles kept till the banner ends. */
  held = $state<Record<string, true>>({});
  /** The save running. */
  job = $state<{ id: string; done: number; total: number; bytes: number } | null>(null);
  private abort: AbortController | null = null;
  private checked = false;
  /** A save past its tap, still checking whether it may start. */
  private starting = false;
  /** The save running, settled once it has let go of its cache (削除 waits for it). */
  private running: Promise<void> = Promise.resolve();
  /** The area 削除 stopped mid-save: its save lists nothing more (remove() deletes it once the save has let go). */
  private removing: string | null = null;

  private keep(): void {
    writeJson(localKV(), DEVICE.offlineAreas, this.list);
  }

  state(id: string, now = Date.now()): AreaState {
    if (this.job?.id === id) return { k: 'saving', done: this.job.done, total: this.job.total, bytes: this.job.bytes };
    const e = this.list[id];
    if (!e || this.held[id]) return { k: 'none' };
    if (this.gone[id]) return { k: 'gone' };
    if (!e.done) return { k: 'partial', bytes: e.bytes };
    return { k: 'saved', bytes: e.bytes, at: e.at, stale: e.source === 'ofm' && now - e.at > STALE_MS };
  }

  /** Bytes of every area kept (a gone one counts nothing). */
  total(): number {
    let n = 0;
    for (const [id, e] of Object.entries(this.list)) if (!this.gone[id] && !this.held[id]) n += e.bytes;
    return n;
  }

  /** Each area as the store has it (its numbers; one the mirror lost listed again), a listed one the store hasn't
   *  marked gone, and the old caches moved over: once per page. */
  async refresh(): Promise<void> {
    if (this.checked) return;
    this.checked = true;
    const old = typeof caches === 'undefined' ? [] : await oldAreaIds(caches).catch(() => [] as string[]);
    // (a 削除 cut off as the page went: finished now, never listed again)
    const deleting = readJson<string[]>(localKV(), DEVICE.offlineDeleting) ?? [];
    for (const id of deleting) await deleteArea(id).catch(() => false);
    if (deleting.length) writeJson(localKV(), DEVICE.offlineDeleting, []);
    const recs = (await quiet(allAreas(), 'offline.manifest', [] as Manifest[])).filter((r) => !deleting.includes(r.id));
    for (const r of recs) if (this.job?.id !== r.id) this.list[r.id] = entryOf(r, this.list[r.id]?.name);
    const gone: Record<string, true> = {};
    for (const id of Object.keys(this.list)) if (this.job?.id !== id && !recs.some((r) => r.id === id) && !old.includes(id)) gone[id] = true;
    this.gone = gone;
    this.keep();
    if (old.length) void this.moveOld(old);
  }

  /** The old caches into the store, one after another (a move cut off is done again next time); an unlisted one with
   *  no manifest was a 削除 cut off as the page went: let go. */
  private async moveOld(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      if (this.job?.id === id) continue;
      try {
        if (await moveOldArea(caches, id, this.list[id]?.name ?? null)) {
          const r = await readManifest(id);
          if (r && this.job?.id !== id && !this.held[id]) this.list[id] = entryOf(r, this.list[id]?.name);
        } else if (!this.list[id]) await caches.delete(`${SAVED_PREFIX}${id}`);
      } catch {
        // (the store refusing, full: the old cache kept, still answered; asked again next page)
        swallowed('offline.move');
        return;
      }
    }
    this.keep();
  }

  /** Whether `plan` may start: online, within OpenFreeMap's asks, the 150 MB of all areas and the phone's free space. */
  async refusal(plan: Plan): Promise<Refusal | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    if (overCaps(plan)) return 'limit';
    const others = this.total() - (this.gone[plan.id] ? 0 : (this.list[plan.id]?.bytes ?? 0));
    if (others + plan.bytes > TOTAL_CAP_BYTES) return 'cap';
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    if (est?.quota && est.quota - (est.usage ?? 0) < plan.bytes * 1.2) return 'space';
    return null;
  }

  /** Save (or go on with, or update) an area; null once it ran (done or 一部のみ), else why it didn't start. */
  async save(plan: Plan, name: L): Promise<Refusal | null> {
    // (the slot taken before the first wait: a second tap meanwhile is busy, never a second save on the same abort)
    if (this.job || this.starting) return 'busy';
    this.starting = true;
    try {
      const why = await this.refusal(plan);
      if (why) return why;
      // the first save asks that the storage be kept (WebKit may evict an origin's caches after weeks unused)
      if (!Object.keys(this.list).length) await navigator.storage?.persist?.().catch(() => false);
    } finally {
      this.starting = false;
    }
    this.abort = new AbortController();
    let ended!: () => void;
    this.running = new Promise<void>((r) => (ended = r));
    this.job = { id: plan.id, done: 0, total: plan.tiles.length, bytes: 0 };
    const entry = (m: Pick<Manifest, 'bytes' | 'done' | 'at' | 'tileVersion'>): Entry => ({ name, source: plan.source, bytes: m.bytes, at: m.at, done: m.done, tileVersion: m.tileVersion });
    // (an old cache of this area not moved yet: gone, the save starts it again in the store)
    await dropOld(plan.id);
    this.list[plan.id] = entry({ bytes: this.list[plan.id]?.bytes ?? 0, done: false, at: Date.now(), tileVersion: this.list[plan.id]?.tileVersion ?? null });
    delete this.gone[plan.id];
    this.keep();
    const t0 = Date.now();
    let m: Manifest | null = null, why: SaveWhy | undefined;
    try {
      const fileUrl = (path: string) => new URL(staticUrl(path), location.href).href;
      m = await saveArea(plan, { fetch: (...a) => fetch(...a), controlled: !!navigator.serviceWorker?.controller, fileUrl, name }, (p) => {
        if (this.job?.id === plan.id) this.job = { id: plan.id, ...p };
      }, this.abort.signal);
      this.list[plan.id] = entry(m);
      if (!m.done) why = 'net';
    } catch (e) {
      // stopped or the TileJSON not had: what's stored stays, 一部のみ
      why = saveWhy(e, !!this.abort?.signal.aborted);
      m = this.removing === plan.id ? null : await quiet(readManifest(plan.id), 'offline.manifest', null);
      if (m) this.list[plan.id] = entry(m);
      else delete this.list[plan.id];
    } finally {
      // (削除 meanwhile: nothing listed, whatever the save wrote last is deleted by remove())
      if (this.removing === plan.id) delete this.list[plan.id];
      this.job = null;
      this.abort = null;
      this.keep();
      ended();
    }
    log('offline.save', saveReport(plan, m, why, Date.now() - t0), why && why !== 'abort' ? 2 : 1);
    return null;
  }

  stop(): void {
    this.abort?.abort();
  }

  /** An area deleted at once to the eye, its tiles kept for `ms` (the banner's 取り消す: held.ts heldFor,
   *  ui-state/toast.svelte.ts undoBanner; the page hiding deletes it then), then removed. A save running for it stops first. */
  removeHeld(id: string, ms: number): HeldAct {
    if (this.job?.id === id) this.stop();
    this.held = { ...this.held, [id]: true };
    const unhold = () => {
      const { [id]: _, ...rest } = this.held;
      this.held = rest;
    };
    const h = heldFor(ms, () => void this.remove(id).finally(unhold));
    return { ...h, undo: () => h.undo() && (unhold(), true) };
  }

  /** An area deleted; mid-save, the save stopped first and waited for (its last manifest write or read after the
   *  cache's deletion listed the area again, or left its cache). */
  async remove(id: string): Promise<void> {
    if (this.job?.id === id) {
      this.removing = id;
      this.stop();
      await this.running;
      this.removing = null;
    }
    // (unlisted and marked first: a delete cut off as the page goes is finished by the next refresh(); its files and
    // record go in one transaction, and an old cache of it with them)
    const marked = readJson<string[]>(localKV(), DEVICE.offlineDeleting) ?? [];
    writeJson(localKV(), DEVICE.offlineDeleting, [...new Set([...marked, id])]);
    delete this.list[id];
    delete this.gone[id];
    this.keep();
    await Promise.all([deleteArea(id).catch(() => false), dropOld(id)]);
    writeJson(localKV(), DEVICE.offlineDeleting, (readJson<string[]>(localKV(), DEVICE.offlineDeleting) ?? []).filter((x) => x !== id));
  }
}

export const areas = new Areas();
