// お金's own app's worker (service-worker/money.ts): which worker a registration is, the build's list read safely, how
// each request is answered (only a same-origin GET of its own, never the relay), and activate's deletes (its own older
// caches only); the island's worker never deletes its cache (caches.ts staleCaches).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MONEY_DESK, MONEY_PREFIX, SHELL } from './paths.ts';
import { staleCaches } from './caches.ts';
import { heldDone, installMoney, isMoneyWorker, moneyCacheName, moneyFiles, moneyNav, moneyRoute, moneyShell, staleMoneyCaches } from './money.ts';

const ROOT = 'https://island.example/';
const SCOPE = `${ROOT}money/`;
const FILES = new Set([`${ROOT}money/`, `${ROOT}_app/immutable/entry/start.abc.js`, `${ROOT}money/icon-180.png`]);

describe('money worker', () => {
  it("is the registration's ?entry=money only", () => {
    expect(isMoneyWorker(`${ROOT}service-worker.js?entry=money`)).toBe(true);
    expect(isMoneyWorker(`${ROOT}service-worker.js`)).toBe(false);
    expect(isMoneyWorker(`${ROOT}service-worker.js?entry=island`)).toBe(false);
  });

  it("reads the build's list as our own files under the root, refusing anything else whole", () => {
    expect(moneyFiles(['money/', '_app/immutable/entry/start.abc.js'], ROOT)).toEqual([`${ROOT}money/`, `${ROOT}_app/immutable/entry/start.abc.js`]);
    for (const bad of [null, {}, [], ['https://evil.example/x.js'], ['/abs.js'], ['../up.js'], ['a/../../b.js'], ['x.js?q=1'], [3]]) expect(moneyFiles(bad, ROOT), JSON.stringify(bad)).toBeNull();
  });

  it('answers navigations in its scope and its listed files; passes everything else, the relay above all', () => {
    const r = (url: string, method = 'GET', mode = 'no-cors') => moneyRoute({ url, method, mode }, SCOPE, FILES);
    expect(r(`${ROOT}money/`, 'GET', 'navigate')).toBe('nav');
    expect(r(`${ROOT}money/?x=1`, 'GET', 'navigate')).toBe('nav');
    expect(r(`${ROOT}money`, 'GET', 'navigate')).toBe('nav');
    expect(r(`${ROOT}`, 'GET', 'navigate')).toBe('pass');
    expect(r(`${ROOT}_app/immutable/entry/start.abc.js`)).toBe('file');
    expect(r(`${ROOT}money/icon-180.png?v=2`)).toBe('file');
    expect(r(`${ROOT}_app/immutable/chunks/three.module.x.js`)).toBe('pass');
    // the relay's record: another origin, a POST; never a cached answer, never stored
    expect(r('https://island-fund-relay.example/api', 'POST', 'cors')).toBe('pass');
    expect(r('https://island-fund-relay.example/api', 'GET', 'cors')).toBe('pass');
    expect(r(`${ROOT}money/`, 'POST', 'navigate')).toBe('pass');
  });

  it("the desk's mark is the one routes/money writes (its name written out there)", () => {
    expect(readFileSync(new URL('../routes/money/+page.svelte', import.meta.url), 'utf8')).toContain(`const MONEY_DESK = '${MONEY_DESK}';`);
  });

  it('activate deletes its own older caches only', () => {
    const cur = moneyCacheName('2026-11-28.bbb');
    const keys = [`${MONEY_PREFIX}2026-11-27.aaa`, MONEY_DESK, cur, `${SHELL}2026-11-28.bbb`, 'island-fonts-v1', 'island-offline-x'];
    expect(staleMoneyCaches(keys, cur)).toEqual([`${MONEY_PREFIX}2026-11-27.aaa`]);
  });

  it("the island's worker never deletes お金's caches (one Safari origin holds both)", () => {
    const keys = [`${MONEY_PREFIX}2026-11-27.aaa`, `${SHELL}old`, `${SHELL}cur`, 'retired-v1'];
    expect(staleCaches(keys, `${SHELL}cur`, [])).toEqual(['retired-v1']);
  });
});

/** An in-memory Cache: the calls an install and a navigation make (`addAll` "fetches" `net:<url>`). */
function memCache(files: Record<string, string> = {}) {
  const m = new Map<string, Response>(Object.entries(files).map(([k, v]) => [k, new Response(v)]));
  const key = (r: RequestInfo | URL) => (typeof r === 'string' ? r : r instanceof URL ? r.href : r.url);
  const cache = {
    match: async (r: RequestInfo | URL) => m.get(key(r))?.clone(),
    keys: async () => [...m.keys()].map((u) => new Request(u)),
    put: async (r: RequestInfo | URL, res: Response) => void m.set(key(r), res),
    addAll: async (rs: Request[]) => {
      for (const r of rs) m.set(r.url, new Response(`net:${r.url}`));
    }
  };
  return { m, cache };
}
const text = async (m: Map<string, Response>, u: string) => m.get(u)?.clone().text();

describe('money worker: a deploy', () => {
  const list = [`${ROOT}money/`, `${ROOT}_app/immutable/entry/start.SAME.js`, `${ROOT}_app/immutable/chunks/fin.NEW.js`, `${ROOT}_app/immutable/assets/fredoka.SAME.woff2`, `${ROOT}money/manifest.webmanifest`];
  it('copies the unchanged hashed files from the older cache; fetches the shell, the manifest and what changed', async () => {
    const old = memCache({ [`${ROOT}money/`]: 'old shell', [`${ROOT}_app/immutable/entry/start.SAME.js`]: 'start', [`${ROOT}_app/immutable/chunks/fin.OLD.js`]: 'fin old', [`${ROOT}_app/immutable/assets/fredoka.SAME.woff2`]: 'font' });
    const cur = memCache();
    const fetched = await installMoney(list, cur.cache, [old.cache], ROOT);
    expect(fetched).toEqual([`${ROOT}money/`, `${ROOT}_app/immutable/chunks/fin.NEW.js`, `${ROOT}money/manifest.webmanifest`]);
    expect(await text(cur.m, `${ROOT}_app/immutable/entry/start.SAME.js`)).toBe('start');
    expect(await text(cur.m, `${ROOT}money/`)).toBe(`net:${ROOT}money/`);
    // a first install (no older cache) fetches all of them
    expect(await installMoney(list, memCache().cache, [], ROOT)).toEqual(list);
  });

  it("fails when the shell it fetched is another build's (a deploy between the worker's fetch and these): asked again, never kept for the build", async () => {
    const shell = `${ROOT}money/`;
    const as = (v: string) => {
      const c = memCache();
      c.cache.addAll = async (rs: Request[]) => { for (const r of rs) c.m.set(r.url, new Response(r.url === shell ? `<script>version: "${v}"</script>` : 'x')); };
      return c;
    };
    await expect(installMoney(list, as('v2').cache, [], ROOT, { shell, version: 'v1' })).rejects.toThrow('another build');
    expect(await installMoney(list, as('v1').cache, [], ROOT, { shell, version: 'v1' })).toEqual(list);
  });

  it('keeps the newest older cache while a page open at activate is; the older ones go', () => {
    const keys = [`${MONEY_PREFIX}v1`, `${MONEY_PREFIX}v2`, `${MONEY_PREFIX}v3`];
    expect(staleMoneyCaches(keys, `${MONEY_PREFIX}v3`)).toEqual([`${MONEY_PREFIX}v2`, `${MONEY_PREFIX}v1`]);
    expect(staleMoneyCaches(keys, `${MONEY_PREFIX}v2`), 'v3 is the next deploy\'s, installing: never older').toEqual([`${MONEY_PREFIX}v1`]);
    const held = { cache: `${MONEY_PREFIX}v2`, clients: ['page-1'] };
    expect(heldDone(held, ['page-1', 'page-2'])).toBe(false);
    expect(heldDone(held, ['page-2'])).toBe(true);
    expect(heldDone(held, [])).toBe(true);
  });
});

describe('money worker: a launch', () => {
  const html = (v: string) => `<html><script>__sveltekit_x = {\n base: "",\n version: "${v}"\n };</script></html>`;
  it("answers with this version's cached shell at once, never another build's", async () => {
    const c = memCache({ [`${ROOT}money/`]: html('2026-11-29.aaa') });
    expect(await (await moneyShell(c.cache, `${ROOT}money/`, '2026-11-29.aaa'))?.text()).toBe(html('2026-11-29.aaa'));
    expect(await moneyShell(c.cache, `${ROOT}money/`, '2026-11-29.bbb')).toBeUndefined();
    expect(await moneyShell(memCache().cache, `${ROOT}money/`, '2026-11-29.aaa')).toBeUndefined();
  });

  it("is the cached shell on the phone, online or not; the network on the desk online (its reload the deployed build)", () => {
    expect(moneyNav({ own: true, desk: false, online: true })).toBe('shell');
    expect(moneyNav({ own: true, desk: false, online: false })).toBe('shell');
    expect(moneyNav({ own: true, desk: true, online: true })).toBe('net');
    expect(moneyNav({ own: true, desk: true, online: false })).toBe('shell');
    expect(moneyNav({ own: false, desk: false, online: true })).toBe('net');
  });
});
