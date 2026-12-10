// The ground's fields, bands and raster bytes as the worker made them (fieldsPrime.ts, fields.worker.ts), kept in IndexedDB for the
// next launch: a warm start reads them back (typed arrays: a structured clone, no work) instead
// of waiting for the worker (75-140 ms in the iOS Simulator, ~200 ms on a phone, before the island's first frame).
// One record, keyed by what the worker was given (the layout's tiles, pieces and homes) and the code that made them
// (fieldsPrime.ts FIELDS_CODE): a layout edit or a change to that code misses, and the next answer replaces it. Never needed: no IndexedDB, an error,
// anything odd read back, and the worker runs as before.
// Kept compacted, bit for bit (pack, unpack): a field of one value throughout as that value (the island's two unused
// channels, 1.5 MB), the bands' indices as 16 bits where they fit (all of them: 0.6 MB); 13.2 MB → 11.1 MB on the
// default island and the user's (perf review 12-07). Not quantised: height.ts reads the fields for the game's heights.
import type { Primed } from './fields.worker.ts';
import { CHUNKS_Z } from './grid.ts';
import type { Layout } from './model.ts';
import { quiet } from '#lib/quiet.ts';

const DB_NAME = 'island-fields', STORE = 'primed';
/** Bumped when what's stored changes shape (a change to the worker's code changes the key anyway). */
const FIELDS_V = 2;

let idb: IDBFactory | null = typeof indexedDB !== 'undefined' ? indexedDB : null;
let db: Promise<IDBDatabase | null> | null = null;

/** Tests: swap IndexedDB (`fake-indexeddb`). */
export function configureFieldsCache(o: { indexedDB: IDBFactory | null }): void {
  idb = o.indexedDB;
  db = null;
}

/** The key: an FNV-1a hash of the worker's input, its code and FIELDS_V. */
export function fieldsKey(l: Pick<Layout, 'codes' | 'objects' | 'homes'>, code: string): string {
  let h = 0x811c9dc5;
  const mix = (c: number) => void (h = Math.imul(h ^ c, 0x01000193));
  for (let i = 0; i < l.codes.length; i++) mix(l.codes[i]);
  const rest = JSON.stringify([[...l.objects], l.homes, code, FIELDS_V]);
  for (let i = 0; i < rest.length; i++) mix(rest.charCodeAt(i));
  return `${l.codes.length}:${(h >>> 0).toString(36)}`;
}

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise<IDBDatabase | null>((ok) => {
    if (!idb) return ok(null);
    try {
      const r = idb.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => (d.close(), (db = null));
        ok(d);
      };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch {
      ok(null);
    }
  });
  return db;
}

/** A typed array kept compacted: a Float32Array of one bit pattern throughout (`$f32`: its bits, `n` its length), a
 *  Uint32Array of values under 2^16 (`$u16`). */
type Packed = { $f32: number; n: number } | { $u16: Uint16Array };
/** `v` with its typed arrays compacted where that's lossless (a new object; `v`'s own arrays untouched). */
export function pack(v: unknown): unknown {
  if (v instanceof Float32Array) {
    if (v.length < 256) return v;
    const u = new Uint32Array(v.buffer, v.byteOffset, v.length), b = u[0];
    for (let i = 1; i < u.length; i++) if (u[i] !== b) return v;
    return { $f32: b, n: v.length } satisfies Packed;
  }
  if (v instanceof Uint32Array) {
    for (let i = 0; i < v.length; i++) if (v[i] > 0xffff) return v;
    return { $u16: Uint16Array.from(v) } satisfies Packed;
  }
  if (ArrayBuffer.isView(v) || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(pack);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]));
}
/** `pack`'s inverse: the arrays as they were, bit for bit (a record kept before packing reads back as it was). */
export function unpack(v: unknown): unknown {
  if (ArrayBuffer.isView(v) || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(unpack);
  const o = v as Record<string, unknown>;
  if (typeof o.$f32 === 'number' && typeof o.n === 'number') return new Float32Array(new Uint32Array(o.n).fill(o.$f32).buffer);
  if (o.$u16 instanceof Uint16Array) return Uint32Array.from(o.$u16);
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, unpack(x)]));
}

const whole = (p: unknown): p is Primed => {
  const x = p as Primed | null;
  return !!x && Array.isArray(x.raw?.ch) && x.raw.ch.every((a) => a instanceof Float32Array) && Array.isArray(x.bands) && x.bands.length === CHUNKS_Z &&
    x.bands.every((b) => b === null || (b?.top?.pos instanceof Float32Array && b.top.normal instanceof Float32Array && b.top.uv instanceof Float32Array && b.top.index instanceof Uint32Array && !!b.walls && !!b.falls && !!b.water)) &&
    x.sdf?.a instanceof Uint8Array && x.sdf.b instanceof Uint8Array;
};

/** The fields, bands and bytes kept for `key`, or null (none, another key's, an error). Never rejects. */
export async function readFields(key: string): Promise<Primed | null> {
  try {
    const d = await open();
    if (!d) return null;
    const rec = await new Promise<unknown>((ok) => {
      const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    });
    const { key: k, primed: kept } = (rec ?? {}) as { key?: string; primed?: unknown };
    const primed = k === key ? unpack(kept) : null;
    return whole(primed) ? primed : null;
  } catch {
    return null;
  }
}

/** A writer of the one record (the last layout's): the database opened, then each call writes `primed` (the worker's
 *  own copy: the answer's buffers are transferred) and resolves once it's written. Null: no IndexedDB. Never rejects. */
export async function fieldsWriter(): Promise<((key: string, primed: Primed) => Promise<void>) | null> {
  const d = await quiet(open(), 'fields.idb', null);
  if (!d) return null;
  return (key, primed) => new Promise<void>((ok) => {
    try {
      const t = d.transaction(STORE, 'readwrite');
      const s = t.objectStore(STORE);
      // (one record: the last layout's; keyed by its key, a miss reads nothing of another's ~10 MB)
      s.clear();
      s.put({ key, primed: pack(primed) }, key);
      t.oncomplete = t.onerror = t.onabort = () => ok();
    } catch {
      // (full, unavailable: the worker runs next time)
      ok();
    }
  });
}
