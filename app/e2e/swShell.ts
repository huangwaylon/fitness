// What a launch learnt of the deployed build (service-worker/launch.ts checkShell), for the specs of the worker's
// navigations (sw-update, sw-liefi).
import { expect, type Page } from './fixtures.ts';
import { CHECK_MS } from '../src/service-worker/launch.ts';

/** The worker's background check of this page's navigation, asked as the page's report asks it (service-worker/index.ts
 *  `net` with the Server-Timing `t0`; world3d/boot.ts swFetches): `new`, `same`, `skip` or `cache` (still on its way
 *  past 300 ms, or given up); the Server-Timing `shell` with no t0. Asked of the worker in control; one a deploy's
 *  worker replaced meanwhile (skipWaiting, claim) never answers, the page's `controller` still it till controllerchange
 *  comes: then its successor is asked, which answers from the check the old one kept (index.ts keptCheck). (Asked of the
 *  replaced one alone, the poll's ask never came back: gate 12-16, "waiting on the predicate".) */
export const shellOf = (page: Page) => page.evaluate(() => new Promise<string | null>((done) => {
  const st = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.serverTiming ?? [];
  const t0 = st.find((t) => t.name === 't0')?.duration, c = navigator.serviceWorker;
  if (!t0 || !c.controller) return done(st.find((t) => t.name === 'shell')?.description ?? null);
  let over = false;
  const ask = () => {
    const sw = c.controller;
    if (over || !sw) return;
    if (sw.state === 'redundant') return void c.addEventListener('controllerchange', ask, { once: true });
    const ch = new MessageChannel();
    const gone = () => sw.state === 'redundant' && (sw.removeEventListener('statechange', gone), ch.port1.close(), ask());
    ch.port1.onmessage = (e: MessageEvent) => ((over = true), sw.removeEventListener('statechange', gone), done((e.data as { shell?: string } | null)?.shell ?? null));
    sw.addEventListener('statechange', gone);
    sw.postMessage({ k: 'net', since: 0, t0 }, [ch.port2]);
  };
  ask();
}));

/** Polls shellOf till it says `want`, as long as the worker's own check may take (CHECK_MS, then `cache`) and a
 *  margin: expect.poll's 10 s default is CHECK_MS itself, so a deploy's page that came at 9 s on a loaded runner was a
 *  timeout though the worker said `new` a moment later (full logic tier 46138427865, 46154463146). */
export const shellSettles = (page: Page, want: string | null) => expect.poll(() => shellOf(page), { timeout: CHECK_MS + 5_000 }).toBe(want);
