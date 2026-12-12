// The worker's fetch strategies: stale-while-revalidate, the saved tiles', the photos', a miss kept in the background;
// a background write that fails counted, never costing the answer.
/** A background cache write that failed (storage full, a store refused): counted (index.ts: `swallow:sw.put`), never
 *  costing the answer. A phone at quota otherwise fetched its food data, banks and art again at every use, unseen. */
let putFail = (): void => {};
export const onPutFail = (f: () => void): void => void (putFail = f);
export const putFailed = (): void => putFail();

/** An image no copy of and no network for: a quiet 504, not the network's error (a rejected respondWith is a console
 *  error in WebKit for every picture); the <img> fires its onerror all the same (the placeholder), a fetch() of it
 *  sees !ok (food/cells.ts). */
export const offlineMiss = (): Response => new Response(null, { status: 504, statusText: 'Gateway Timeout' });

/** A picture's answer, cache first: the kept one (its use marked), else the network's, kept when ok (its size marked),
 *  never an opaque one (its size unknowable, padded by the browser). A refusal (a place link Google retired) passes
 *  through: the card's placeholder; offline with none kept, a quiet 504 (offlineMiss). 保存した場所's photos. */
export async function placePicFetch(req: Request, cache: Pick<Cache, 'match' | 'put'>, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, used?: (url: string, bytes?: number) => void): Promise<Response> {
  const hit = await cache.match(req.url).catch(() => undefined);
  if (hit) return used?.(req.url), hit;
  const res = await net(req).catch(offlineMiss);
  if (res.ok && res.type !== 'opaque') {
    const copy = res.clone();
    after((async () => {
      const b = await copy.blob();
      await cache.put(req.url, new Response(b, { headers: { 'content-type': copy.headers.get('content-type') ?? 'image/jpeg' } }));
      used?.(req.url, b.size);
    })().catch(putFailed));
  }
  return res;
}
/** An own picture (マイ食品's): the one waiting to upload, else as placePicFetch. */
export async function ownPhotoFetch(req: Request, pending: Pick<Cache, 'match'>, cache: Pick<Cache, 'match' | 'put'>, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, used?: (url: string, bytes?: number) => void): Promise<Response> {
  return (await pending.match(req.url).catch(() => undefined)) ?? placePicFetch(req, cache, net, after, used);
}
