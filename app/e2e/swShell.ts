// What a launch learnt of the deployed build (service-worker/launch.ts checkShell), for the specs of the worker's
// navigations (sw-update, sw-liefi).
import { expect, type Page } from './fixtures.ts';
import { CHECK_MS } from '../src/service-worker/launch.ts';

/** The worker's background check of this page's navigation, asked as the page's report asks it (service-worker/index.ts
 *  `net` with the Server-Timing `t0`; world3d/boot.ts swFetches): `new`, `same`, `skip` or `cache` (still on its way
 *  past 300 ms, or given up); the Server-Timing `shell` with no t0. */
export const shellOf = (page: Page) => page.evaluate(() => new Promise<string | null>((done) => {
  const st = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.serverTiming ?? [];
  const t0 = st.find((t) => t.name === 't0')?.duration, sw = navigator.serviceWorker.controller;
  if (!t0 || !sw) return done(st.find((t) => t.name === 'shell')?.description ?? null);
  const ch = new MessageChannel();
  ch.port1.onmessage = (e: MessageEvent) => done((e.data as { shell?: string } | null)?.shell ?? null);
  sw.postMessage({ k: 'net', since: 0, t0 }, [ch.port2]);
}));

/** Polls shellOf till it says `want`, as long as the worker's own check may take (CHECK_MS, then `cache`) and a
 *  margin: expect.poll's 10 s default is CHECK_MS itself, so a deploy's page that came at 9 s on a loaded runner was a
 *  timeout though the worker said `new` a moment later (full logic tier 46138427865, 46154463146). */
export const shellSettles = (page: Page, want: string | null) => expect.poll(() => shellOf(page), { timeout: CHECK_MS + 5_000 }).toBe(want);
