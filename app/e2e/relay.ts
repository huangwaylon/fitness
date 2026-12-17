// The relay as the e2e's own islands stand it up (record.ts, liveRoom.ts; tests only): the production relay's address
// the app's CSP lets in (RELAY_ORIGIN: each context routes it to the relay's real code in the test's process), the
// members' and the guest's keys the record knows them by, and a JSON answer as a Worker gives one.
import type { Page, Request, Route } from './fixtures.ts';
import { RELAY_ORIGIN } from '../src/lib/config/origins.ts';

export { RELAY_ORIGIN };
export const KEYS = { KEY_A: 'a1'.repeat(32), KEY_B: 'b2'.repeat(32), KEY_C: 'c3'.repeat(32) };
export const KEY_OF = { A: KEYS.KEY_A, B: KEYS.KEY_B, G: KEYS.KEY_C } as const;
export type Who = keyof typeof KEY_OF;

/** A Worker's JSON answer to a routed request (any origin may read it): `body` an object, or its text as is. */
export const fulfillJson = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

/** The relay's GET /jobs (ボット's ジョブ) on this page, its CORS as the Worker's (the preflight answered): each read
 *  `read(req)`'s reply (status 200 unless it says); while `offline()`, the network gone. */
export const routeJobs = (page: Page, read: (req: Request) => { status?: number; body: unknown }, offline: () => boolean = () => false) =>
  page.route(`${RELAY_ORIGIN}/jobs`, (route) => {
    const req = route.request();
    if (offline()) return route.abort('internetdisconnected');
    const headers = { 'Access-Control-Allow-Origin': req.headers().origin ?? '*', 'Access-Control-Allow-Headers': 'Authorization, X-Request-Id' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const r = read(req);
    return route.fulfill({ status: r.status ?? 200, contentType: 'application/json', headers, body: JSON.stringify(r.body) });
  });

/** /jobs with one healthy job (`tick`, run ok 3 min ago) at `now`. */
export const oneJob = (now: number) => ({ ok: true, v: 1, now, ext: { at: now, by: 'app', err: null }, jobs: [{ id: 'tick', runs: [{ t: now - 180_000, st: 'ok' }], days: [] }], alerts: [] });
