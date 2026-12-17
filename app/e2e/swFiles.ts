// The worker's file stores (service-worker/blobCache.ts: IndexedDB `island-files`, a store a kind, rows by URL): the
// tiles, the photos, ごはん's pictures, 保存した場所's photos, the room's and the art's, for the offline specs.
import type { Page } from './fixtures.ts';

export type FileStoreName = 'room' | 'art' | 'tiles' | 'photos' | 'foodImg' | 'placePic';

/** A store's URLs (`clear`: emptied first, as a phone that never kept them), [] with no database yet. Never on WebKit:
 *  its Playwright contexts are ephemeral, where IndexedDB refuses a Blob, so blobCache.ts keeps nothing there (a put
 *  dropped quietly) and a spec reading it would test nothing: tag it @chromium (docs/ops/testing.md). */
export const storeKeys = async (page: Page, store: FileStoreName, clear = false) => {
  if (page.context().browser()?.browserType().name() === 'webkit') throw new Error('blobCache keeps nothing in WebKit\'s ephemeral contexts (IndexedDB refuses a Blob): tag this spec @chromium');
  return keysOf(page, store, clear);
};
const keysOf = (page: Page, store: FileStoreName, clear: boolean) => page.evaluate(async ([s, c]) => {
  if (!(await indexedDB.databases()).some((d) => d.name === 'island-files')) return [] as string[];
  const d = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('island-files');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    if (!d.objectStoreNames.contains(s as string)) return [] as string[];
    const t = d.transaction(s as string, c ? 'readwrite' : 'readonly'), os = t.objectStore(s as string);
    if (c) os.clear();
    const q = os.getAllKeys();
    return await new Promise<string[]>((ok, no) => ((q.onsuccess = () => ok(q.result as string[])), (q.onerror = () => no(q.error))));
  } finally {
    d.close();
  }
}, [store, clear] as const);

/** A saved map area in lib/offline/store.ts's IndexedDB (`island-offline`): its record and its files' keys (a tile's
 *  key, a file's URL); null and [] with none. */
export const savedArea = (page: Page, id: string) => page.evaluate(async (a) => {
  if (!(await indexedDB.databases()).some((d) => d.name === 'island-offline')) return { rec: null, keys: [] as string[] };
  const d = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('island-offline');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    const t = d.transaction(['areas', 'files'], 'readonly');
    const ask = <T>(q: IDBRequest<T>) => new Promise<T>((ok, no) => ((q.onsuccess = () => ok(q.result)), (q.onerror = () => no(q.error))));
    const rec = ((await ask(t.objectStore('areas').get(a))) ?? null) as Record<string, unknown> | null;
    const keys = (await ask(t.objectStore('files').getAllKeys(IDBKeyRange.bound([a, ''], [a, []])))) as [string, string][];
    return { rec, keys: keys.map((k) => k[1]) };
  } finally {
    d.close();
  }
}, id);
