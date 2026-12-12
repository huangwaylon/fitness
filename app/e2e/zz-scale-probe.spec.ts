// On demand, never asserts (as the sync probe): a paired phone's launches on a production-shaped record at SCALE× the live
// one (scripts/scale-rows.ts into the e2e record's first full snapshot page), WebKit as an iPhone 15: the first launch
// (nothing cached), relaunches on a good network, flaky LTE and lie-fi; a JSON line each (the boot report, rAF gaps,
// storage, relay requests before `shown`). docs/ops/perf.md "Measuring" (its proxy is HTTP/1.1: LTE first launches read slow).
//   LAUNCH_SCALE=1 SCALE=3 ZZ_OUT=/tmp/x.jsonl npx playwright test zz-scale-probe --project webkit --workers 1
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type Page } from './fixtures.ts';
import { relayProxy, relayRoutes, shapedOrigin, type Profile, type Req } from './launch.ts';
import { scaleRows } from '../scripts/scale-rows.ts';
import { newRecord } from './record.ts';
import { routePlaces } from './places.ts';
import { RELAY_ORIGIN } from './relay.ts';

const S = process.env.SCALE ?? '3';
test.skip(!process.env.LAUNCH_SCALE, 'the launch-at-scale probe runs on demand (LAUNCH_SCALE=1)');
type W = Window & { __world3d?: { loaded(): boolean; boot?: () => Record<string, number | string | boolean> | null }; __gaps?: number[] };

test(`scale ${S}×`, async ({ playwright }, info) => {
  test.setTimeout(400_000);
  const extra = scaleRows(Number(S));
  let net: Profile = 'good';
  const reqs: Req[] = [];
  const origin = await shapedOrigin(String(info.project.use.baseURL).replace(/\/$/, ''), () => net);
  const rec = newRecord(), scripts: [unknown, unknown][] = [];
  const routes = relayRoutes(async (s, a) => void scripts.push([s, a]));
  const proxy = await relayProxy(RELAY_ORIGIN, routes.answer, () => net, reqs);
  await rec.pair(routes.context, 'A');
  await routePlaces(routes.context as unknown as Page);
  let fulls = 0;
  rec.tamper((body, reply) => {
    if (body.action !== 'snapshot' || body.since !== undefined || body.after !== undefined || body.kinds !== undefined) return reply;
    fulls++;
    const rows = reply.rows as { metrics: unknown[]; events: unknown[] } | undefined;
    return rows ? { ...reply, rows: { metrics: [...extra.metrics, ...rows.metrics], events: [...extra.events, ...rows.events] } } : reply;
  });
  const dir = mkdtempSync(join(tmpdir(), 'zz-scale-'));
  const use = info.project.use as Record<string, never>;
  const open = async () => {
    const c = await playwright.webkit.launchPersistentContext(dir, {
      userAgent: use.userAgent, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch, viewport: { width: 393, height: 852 },
      locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'allow', ignoreHTTPSErrors: true, proxy: { server: proxy.server, bypass: '127.0.0.1,localhost' }
    });
    await c.addInitScript(() => (localStorage.setItem('e2e', '1'), localStorage.setItem('e2e.ambient', 'off')));
    for (const [s, a] of scripts) await c.addInitScript(s as () => void, a);
    // the main thread's gaps (rAF intervals) over the first 10 s
    await c.addInitScript(() => {
      const w = window as W, g: number[] = (w.__gaps = []);
      let last = performance.now();
      const f = (t: number) => (g.push(t - last), (last = t), t < 10_000 && requestAnimationFrame(f));
      requestAnimationFrame(f);
    });
    return c;
  };
  const launch = async (label: string, how: Profile) => {
    net = how;
    const c = await open(), p = c.pages()[0] ?? (await c.newPage()), seen = reqs.length, t0 = Date.now();
    const errs: string[] = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); p.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text().slice(0, 200)));
    await p.goto(`${origin.origin}/`, { waitUntil: 'commit', timeout: 60_000 });
    const boot = await p.waitForFunction(() => (window as W).__world3d?.boot?.() ?? null, null, { timeout: 60_000, polling: 200 }).then((h) => h.jsonValue()).catch(() => null);
    await p.waitForTimeout(Math.max(0, 10_500 - (Date.now() - t0)));
    const page = await p.evaluate(async () => {
      const g = ((window as W).__gaps ?? []).slice(1);
      const est = await navigator.storage?.estimate?.();
      return { maxGap: Math.round(Math.max(0, ...g)), block: Math.round(g.reduce((a, x) => a + Math.max(0, x - 50), 0)), usageMB: est ? +(est.usage! / 1e6).toFixed(2) : null };
    });
    const probe = await p.evaluate(() => ({ w3: !!(window as W).__world3d, loaded: (window as W).__world3d?.loaded?.() ?? null, url: location.href.slice(0, 80), text: document.body.innerText.slice(0, 120) }));
    const relay = reqs.slice(seen).map((r) => ({ url: r.url, start: r.start - t0, end: r.end === undefined ? null : r.end - t0, how: r.how }));
    const row = { S, label, net: how, fulls, held: boot?.held, txFail: boot?.txFail, boot: boot && { mount: boot.mount, first: boot.first, loaded: boot.loaded, shown: boot.shown, data: boot.data, long: boot.long, fields: boot.fields, fieldsMs: boot.fieldsMs }, ...page,
      relayBeforeShown: boot ? relay.filter((r) => r.end !== null && r.end < Number(boot.shown)).map((r) => `${r.url}@${r.end}`) : null, relay: relay.length, probe, errs: errs.slice(0, 5) };
    console.log(JSON.stringify(row));
    if (process.env.ZZ_OUT) appendFileSync(process.env.ZZ_OUT, `${JSON.stringify(row)}\n`);
    await c.close();
  };
  try {
    await launch('first', (process.env.FIRST_NET ?? 'good') as Profile);
    for (let i = 0; i < Number(process.env.RUNS ?? 3); i++) {
      await launch('warm', 'good');
      await launch('warm', 'lte');
      await launch('warm', 'liefi');
    }
  } finally {
    await proxy.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
