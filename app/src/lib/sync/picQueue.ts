// A picture made on this phone, kept till the relay has it (relay/src/img.ts: マイ食品's `/img`, トレイル's `/himg`):
// in a Cache API store of its own under its relay URL (`<route>/<id>`, offline too), then `POST <route>?id=<id>` one
// at a time (drain, one run at a time). Taken or held already: let go (`taken` first); refused for the picture itself
// (400: its size, Exif or id; 413; 415): let go, counted (`fail`); anything else (offline, 401, 429: the day's cap, the
// relay's trouble): kept for the next try.
import { relayUrl } from './transport.ts';
import { getKey } from './storage.ts';
import { count } from './log.ts';
import { keyed } from '../keyed.ts';

/** The statuses that say the picture itself is refused: never sent again. */
const REFUSED = new Set([400, 413, 415]);

export interface PicQueue {
  /** A picture's relay URL ('' in a build with no relay). */
  url(id: string): string;
  /** A picture kept till the relay has it: false when it couldn't be (no store, storage full or refused: counted), so
   *  the caller sends nothing that names it. */
  keep(id: string, b: Blob): Promise<boolean>;
  /** One let go before it went (its pair not kept: nothing will name it). */
  forget(id: string): Promise<void>;
  /** The pictures still waiting, by id. */
  waiting(): Promise<[string, Blob][]>;
  /** Each waiting picture sent (above). */
  drain(): Promise<void>;
}

export function picQueue(o: { cache: string; route: '/img' | '/himg'; fail: string; answerMs: number; taken?: (url: string, b: Blob) => Promise<void> }): PicQueue {
  const url = (id: string) => relayUrl(`${o.route}/${id}`);
  const at = new RegExp(`${o.route}/([0-9a-f]{32})$`), idOf = (u: string) => at.exec(u)?.[1] ?? null;
  const open = () => (typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(o.cache).catch(() => null));
  /** Each entry's id, request and bytes. */
  async function* entries(c: Cache): AsyncGenerator<[string, Request, Blob]> {
    for (const req of await c.keys()) {
      const id = idOf(req.url), res = id ? await c.match(req) : undefined;
      if (id && res) yield [id, req, await res.blob()];
    }
  }
  async function drain(): Promise<void> {
    const key = getKey(), c = key ? await open() : null;
    if (!c) return;
    for await (const [id, req, b] of entries(c)) {
      const r = await keyed(relayUrl(`${o.route}?id=${id}`), key, { method: 'POST', headers: { 'Content-Type': b.type }, body: await b.arrayBuffer() }, o.answerMs);
      if (r.ok) {
        await o.taken?.(req.url, b).catch(() => {});
        await c.delete(req);
      } else if (r.res && REFUSED.has(r.res.status)) {
        await c.delete(req);
        count(o.fail);
      } else return;
    }
  }
  let draining: Promise<void> | null = null;
  return {
    url,
    async keep(id, b) {
      const u = url(id);
      if (!u) return false;
      const c = await open();
      if (!c) return (count('swallow:pic.open'), false);
      const ok = await c.put(u, new Response(b, { headers: { 'content-type': b.type } })).then(() => true, () => false);
      if (!ok) count('swallow:pic.keep');
      return ok;
    },
    async forget(id) {
      const u = url(id), c = u ? await open() : null;
      await c?.delete(u).catch(() => false);
    },
    async waiting() {
      const c = await open(), out: [string, Blob][] = [];
      if (c) for await (const [id, , b] of entries(c)) out.push([id, b]);
      return out;
    },
    drain: () => (draining ??= drain().finally(() => (draining = null)))
  };
}
