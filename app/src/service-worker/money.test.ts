// お金's own app's worker (service-worker/money.ts): which worker a registration is, the build's list read safely, how
// each request is answered (only a same-origin GET of its own, never the relay), and activate's deletes (its own older
// caches only); the island's worker never deletes its cache (caches.ts staleCaches).
import { describe, expect, it } from 'vitest';
import { MONEY_PREFIX, SHELL, staleCaches } from './caches.ts';
import { isMoneyWorker, moneyCacheName, moneyFiles, moneyRoute, staleMoneyCaches } from './money.ts';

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

  it('activate deletes its own older caches only', () => {
    const cur = moneyCacheName('2026-11-28.bbb');
    const keys = [`${MONEY_PREFIX}2026-11-27.aaa`, cur, `${SHELL}2026-11-28.bbb`, 'island-fonts-v1', 'island-offline-x'];
    expect(staleMoneyCaches(keys, cur)).toEqual([`${MONEY_PREFIX}2026-11-27.aaa`]);
  });

  it("the island's worker never deletes お金's caches (one Safari origin holds both)", () => {
    const keys = [`${MONEY_PREFIX}2026-11-27.aaa`, `${SHELL}old`, `${SHELL}cur`, 'retired-v1'];
    expect(staleCaches(keys, `${SHELL}cur`, [])).toEqual(['retired-v1']);
  });
});
