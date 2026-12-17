import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { blobCache, configureFiles } from './blobCache.ts';
import { boundedCache } from './bounded.ts';

const U = 'https://x.example/fitness/room/world3d/palm.glb?v=1';

describe("the room's and the art's files in IndexedDB (blobCache.ts)", () => {
  beforeEach(() => configureFiles(new IDBFactory()));

  it('answers what was put, as a Cache would: its bytes, type and status; a miss undefined; deleted, gone', async () => {
    const room = blobCache('room');
    expect(await room.match(U)).toBeUndefined();
    await room.put(new Request(U), new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'model/gltf-binary' } }));
    const got = await room.match(new Request(U));
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect([got!.status, got!.headers.get('content-type')]).toEqual([200, 'model/gltf-binary']);
    expect((await room.keys()).map((k) => k.url)).toEqual([U]);
    // (the art's store is its own)
    expect(await blobCache('art').match(U)).toBeUndefined();
    expect(await room.delete(U)).toBe(true);
    expect(await room.match(U)).toBeUndefined();
  });

  it("V 4 drops a store no longer listed (the vendored places' `place`), the others' files kept", async () => {
    const idb = new IDBFactory();
    await new Promise<void>((ok, no) => {
      const r = idb.open('island-files', 3);
      r.onupgradeneeded = () => ['room', 'art', 'tiles', 'photos', 'foodImg', 'place', 'placePic'].forEach((s) => r.result.createObjectStore(s));
      r.onsuccess = () => {
        const t = r.result.transaction('room', 'readwrite');
        t.objectStore('room').put({ b: new Blob(['r']), t: '', s: 200 }, U);
        t.oncomplete = () => (r.result.close(), ok());
      };
      r.onerror = () => no(r.error);
    });
    configureFiles(idb);
    expect(await (await blobCache('room').match(U))!.text()).toBe('r');
    const names = await new Promise<string[]>((ok) => {
      const r = idb.open('island-files');
      r.onsuccess = () => (ok(Array.from(r.result.objectStoreNames)), r.result.close());
    });
    expect(names.sort()).toEqual(['art', 'foodImg', 'photos', 'placePic', 'room', 'tiles']);
  });

  it("keeps our own headers (a tile's stored-at stamp), never a host's", async () => {
    const tiles = blobCache('tiles');
    await tiles.put(U, new Response('t', { headers: { 'content-type': 'application/x-protobuf', 'x-island-stored': '123', etag: 'abc' } }));
    const got = (await tiles.match(U))!;
    expect([got.headers.get('content-type'), got.headers.get('x-island-stored'), got.headers.get('etag')]).toEqual(['application/x-protobuf', '123', null]);
  });

  it('reads asked together in one go, each answered (the same one twice too)', async () => {
    const room = blobCache('room');
    for (let i = 0; i < 5; i++) await room.put(`${U}${i}`, new Response(String(i)));
    const got = await Promise.all([0, 1, 2, 3, 4, 2, 9].map((i) => room.match(`${U}${i}`).then((r) => r?.text())));
    expect(got).toEqual(['0', '1', '2', '3', '4', '2', undefined]);
  });

  it('is a bounded store as a Cache was (its index among its files)', async () => {
    const room = blobCache('room');
    await room.put(U, new Response('abcd'));
    const used = boundedCache(async () => room, 'https://x.example/__idx', () => [], { tidyMs: 0 });
    await used(U, 4);
    await used.pending();
    expect(await (await room.match('https://x.example/__idx'))!.json()).toMatchObject({ [U]: [4, expect.any(Number)] });
  });

  it('with no IndexedDB: every match a miss, every put refused (its caller counts it, marks no bytes kept), nothing else thrown', async () => {
    configureFiles(null);
    const room = blobCache('room');
    await expect(room.put(U, new Response('x'))).rejects.toThrow('not kept');
    expect(await room.match(U)).toBeUndefined();
    expect(await room.keys()).toEqual([]);
  });

  it('an open that throws at once (a private window, a storage policy): a miss this time, the next ask opens it again', async () => {
    const idb = new IDBFactory();
    let throws = true;
    configureFiles({ open: (...a: Parameters<IDBFactory['open']>) => { if (throws) throw new DOMException('no', 'InvalidStateError'); return idb.open(...a); } } as IDBFactory);
    const room = blobCache('room');
    expect(await room.match(U)).toBeUndefined();
    throws = false;
    await room.put(U, new Response('x'));
    expect(await (await room.match(U))!.text()).toBe('x');
  });

  it('a put the store refuses (full: its transaction fails) rejects, so the caller counts it and marks no bytes kept', async () => {
    const idb = new IDBFactory();
    const refusing = { open: (...a: Parameters<IDBFactory['open']>) => {
      const r = idb.open(...a);
      r.addEventListener('success', () => {
        const db = r.result, real = db.transaction.bind(db);
        db.transaction = ((...x: Parameters<IDBDatabase['transaction']>) => {
          const t = real(...x);
          if (x[1] === 'readwrite') queueMicrotask(() => t.abort());
          return t;
        }) as IDBDatabase['transaction'];
      });
      return r;
    } } as unknown as IDBFactory;
    configureFiles(refusing);
    const room = blobCache('room');
    await expect(room.put(U, new Response('x'))).rejects.toThrow('not kept');
    expect(await room.match(U)).toBeUndefined();
  });
});
