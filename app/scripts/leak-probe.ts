// The memory-leak probe (docs/ops/testing.md "Memory"): N cycles of a flow in Chromium as an iPhone 13 (or WebKit as
// an iPhone 15: --webkit, no CDP: no GC, no heap, but the WebContent and GPU processes' footprints, webMB/gpuMB, the least
// of three; WebKit's collector runs when it will, so judge the cycles after the first few), after each a forced GC and
// the JS heap, the ArrayBuffers' and Blink's bytes (Runtime.getHeapUsage: outside the JS heap), DOM nodes, JS listeners, the
// WebGL contexts still alive (WeakRefs), intervals, document.fonts' faces, rAF callbacks a second, the window's/document's listeners and the
// island's renderer.info.
//   npm run leak -- <flow> [cycles] [--snap] [--path=<name>]     (the build served at E2E_PORT, default 4693)
// flows: shop tent home museum fpv (the museum in first person) editor (the island ⇄ there), all (the four rooms), abort
// (the island's mount left 30-250 ms in, for the shop), food
// health zukan settings bells money todo places shares sheets (open, close), moneyapp (/money/: the add form,
// 設定 → 履歴, scrolled, hidden), lesson (English Study's day's clip over a stood-in embed, e2e/youtube.ts), session (a
// long session: SESSION_IDLE ms untouched, default 4.5 min, then a sheet in turn; each cycle's wake-ups a second), trips okinawa wedding trails info (the info sheets, their maps drawn on
// fixture tiles: NZ's pages, Okinawa's 地図, a task and メモ, three trails; info: all four), look (すがた: a villager's look, then いつもの), clothes (すがた: four
// tops and their colours worn, then いつもの; the island's and the room's textures must not grow), pickers (すがた: 髪's and 顔's pictures drawn, a hair colour: drawn again; their blob URLs let go of), picker (いえを かえる, as うめ), vis (hidden ⇄ visible), sim (the
// page's clock 10 sim minutes a cycle from SIM_AT, default 23:00: the island's day running and rolling over; LOGIC=1:
// not drawn), days (DAY_H sim hours a cycle, fast-forwarded: the visitors coming and going), idle (IDLE_MS of real
// time; DWELL: ms in a room, default 1500), english (English Study's tabs, closed, hidden), sugoroku (a new game
// at /sugoroku from its tab: a roll, a みんなで！ played out; ‹ back to the island, closed, hidden), dressrace (すがた closed while a top it was tapped for still loads), stereo (the tent's jukebox list scrolled, closed: blob URLs), lookidle (すがた open at rest: its rAFs), fish (10 casts and reels; Q='&critter=fish'), sell (the shop's うる, 5 sells), buy (the shop's stock scrolled, closed), farm (a seeded field's plots tapped: water, a 3 × 3 planted, ほる), walls (もようがえ's
// catalogue tried in the room; TABS='[["wall",8],["floor",8],["rugs",4]]'), foodkeep (ごはん searched, closed: base, searched, closed, past FOOD_KEEP_MS, hidden). Inside the museum: eye (the eye
// button on, off), bench (sit on a bench, a tap on the floor), curator (IDLE_MS there), hours (the aquarium's hour on x3), rebuild (a find kept off
// and let back x2: the aquarium rebuilt as a new find rebuilds it).
// FILL=1 (a room flow): the room furnished with the starter set first. --snap: heap snapshots at cycle SNAP_AT (default 3; 0: none, the end's whole heap) and the end, diffed by constructor, and the detached DOM nodes counted; --path=<name>: the retainer
// paths of the first PATHS nodes so named (=<name>: exactly) new since the first snapshot. Read handles: the probe never keeps one (a JSHandle holds what it points at).
// DESKTOP=1: a desktop's window (the /editor's other layout). TAP=1: press() taps with touch at the element's centre.
// FPCATS=1 (--webkit): the WebContent footprint's categories at the end, not only their change.
// Taps in a flow by press() (the page's own click, or TAP's touch), never a locator's action on what the flow leaves: in
// WebKit too that kept the element (look's すがた page, its WebGL context: +2 a cycle that weren't the app's, 12-10).
import { chromium, webkit, devices, type CDPSession } from '@playwright/test';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { BUG_IDS, FISH_IDS } from '../src/lib/components/museum/species.ts';
import { serveMapTiles } from '../e2e/mapTiles.ts';
import { collect, watch } from '../e2e/memory.ts';
import { fakeYoutube } from '../e2e/youtube.ts';

const PORT = Number(process.env.E2E_PORT ?? 4693);
// the build's base path (BASE_PATH, as serve-build.ts: '' at the root, the default)
const PATH = process.env.BASE_PATH ?? '';
const BASE = `http://127.0.0.1:${PORT}${PATH}/`;
const flow = process.argv[2] ?? 'shop';
const N = Number(process.argv[3] ?? 6);
const SNAP = process.argv.includes('--snap');
const WK = process.argv.includes('--webkit');
const Q = `?demo&date=2026-11-04T12:00${flow === 'fpv' ? '&fpv=1' : ''}${flow === 'sugoroku' ? '&sgMini=together' : ''}${process.env.Q ?? ''}`;

// (WebKit: its WebContent and GPU processes, the ones new since the launch: their footprints, what iOS's jetsam counts)
const wkPids = (): Map<string, string> => new Map(execSync(`pgrep -lf 'WebKit\\.(WebContent|GPU)' || true`).toString().split('\n').filter(Boolean)
  .map((l) => [l.split(' ')[0], l.includes('GPU') ? 'gpu' : 'web']));
const pids0 = WK ? wkPids() : null;
const browser = WK ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--js-flags=--expose-gc'] });
// (DESKTOP=1: a desktop's window, the /editor's other layout)
const ctx = await browser.newContext({ ...(process.env.DESKTOP ? devices[WK ? 'Desktop Safari' : 'Desktop Chrome'] : WK ? devices['iPhone 15'] : devices['iPhone 13']), locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
await ctx.addInitScript(() => localStorage.setItem('e2e.testMode', '1')); // ?demo's test mode (ui-state/testMode.ts)
if (process.env.LOGIC) await ctx.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
// (the WebGL contexts alive and the fonts: e2e/memory.ts's watch, as the memory specs count them)
await watch(ctx);
await ctx.addInitScript(() => {
  const W = window as unknown as Record<string, unknown> & { __mem(): { gl: number; fonts: number }; __gls(): object[] };
  // listeners on window/document/visualViewport/matchMedia, net
  const net = new Map<string, number>();
  const key = (t: EventTarget, type: string) => `${t === window ? 'window' : t === document ? 'document' : t === window.visualViewport ? 'vv' : t.constructor.name}:${type}`;
  const add0 = EventTarget.prototype.addEventListener, rem0 = EventTarget.prototype.removeEventListener;
  const seen = new WeakMap<object, Set<string>>();
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, f: unknown, o?: unknown) {
    if (f && (this === window || this === document || this === window.visualViewport || this instanceof MediaQueryList || this instanceof BroadcastChannel || this instanceof WebSocket)) {
      const cap = typeof o === 'boolean' ? o : !!(o as { capture?: boolean })?.capture;
      const s = seen.get(f as object) ?? new Set();
      const k = key(this, type) + (cap ? '!' : '');
      if (!s.has(k)) { s.add(k); seen.set(f as object, s); net.set(k, (net.get(k) ?? 0) + 1); }
    }
    return add0.call(this, type, f as EventListener, o as AddEventListenerOptions);
  };
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, f: unknown, o?: unknown) {
    const cap = typeof o === 'boolean' ? o : !!(o as { capture?: boolean })?.capture;
    const k = key(this, type) + (cap ? '!' : '');
    const s = f ? seen.get(f as object) : null;
    if (s?.has(k)) { s.delete(k); net.set(k, (net.get(k) ?? 0) - 1); }
    return rem0.call(this, type, f as EventListener, o as EventListenerOptions);
  };
  const ivs = new Set<number>();
  const si = setInterval, ci = clearInterval, st = setTimeout;
  // (the wake-ups: timeouts and interval callbacks run, rAF callbacks below)
  let tos = 0, ivRuns = 0;
  W.setTimeout = ((f: TimerHandler, ...a: unknown[]) => st(typeof f === 'function' ? (...x: unknown[]) => (tos++, (f as (...y: unknown[]) => void)(...x)) : f, ...(a as [number])) as unknown as number) as unknown as typeof setTimeout;
  W.__wakes = () => ({ tos, ivRuns, rafs });
  W.setInterval = ((f: TimerHandler, ...a: unknown[]) => { const id = si(typeof f === 'function' ? (...x: unknown[]) => (ivRuns++, (f as (...y: unknown[]) => void)(...x)) : f, ...(a as [number])) as unknown as number; ivs.add(id); return id; }) as unknown as typeof setInterval;
  W.clearInterval = (id: number) => { ivs.delete(id); ci(id); };
  // rAF callbacks asked for (a loop left running: more a second, cycle after cycle)
  let rafs = 0;
  const raf0 = requestAnimationFrame;
  W.requestAnimationFrame = (f: FrameRequestCallback) => (rafs++, raf0(f));
  W.__rafs = () => rafs;
  // each context's live textures (the clothes flow: the すがた stage's, the newest)
  const texN = new WeakMap<object, number>();
  for (const P of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as unknown as Record<string, (...a: unknown[]) => unknown>[]) {
    const c0 = P.createTexture, d0 = P.deleteTexture;
    P.createTexture = function (this: object, ...a: unknown[]) { texN.set(this, (texN.get(this) ?? 0) + 1); return c0.apply(this, a); };
    P.deleteTexture = function (this: object, ...a: unknown[]) { if (a[0]) texN.set(this, (texN.get(this) ?? 0) - 1); return d0.apply(this, a); };
  }
  W.__newestTex = () => { const c = W.__gls().at(-1); return c ? texN.get(c) ?? 0 : 0; };
  // blob URLs alive (the music's files: sound/engine.ts #blobs)
  const blobs = new Set<string>(), cu0 = URL.createObjectURL, ru0 = URL.revokeObjectURL;
  URL.createObjectURL = (o: Blob | MediaSource) => { const u = cu0(o); blobs.add(u); return u; };
  URL.revokeObjectURL = (u: string) => { blobs.delete(u); ru0(u); };
  W.__blobs = () => blobs.size;
  W.__probe = () => ({ gl: W.__mem().gl, ivs: ivs.size, fonts: W.__mem().fonts, ls: Object.fromEntries([...net].filter(([, n]) => n > 0)) });
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
const cdp: CDPSession | null = WK ? null : await ctx.newCDPSession(page);
if (cdp) await cdp.send('Performance.enable');
let mine: [string, string][] = [];
const fpCats: Record<string, number>[] = [];
/** WebKit: the page's WebContent and GPU processes' footprints, MB (0 under Chromium). */
const footprints = () => {
  if (!pids0) return { webMB: 0, gpuMB: 0 };
  const alive = wkPids();
  // (the processes new at the first measure: a process swapped since, the new one)
  if (!mine.length || mine.some(([pid]) => !alive.has(pid))) mine = [...alive].filter(([pid]) => !pids0.has(pid));
  const of = (k: string) => mine.filter(([, kind]) => kind === k).reduce((a, [pid]) => {
    const out = execSync(`footprint -f bytes ${pid}`).toString();
    // (the WebContent's categories, dirty bytes: the first and the last measure's, diffed at the end)
    if (k === 'web') fpCats.push(Object.fromEntries([...out.matchAll(/^\s*(\d+) B\s+\d+ B\s+\d+ B\s+\d+\s+(.+)$/gm)].map((m) => [m[2].trim(), Number(m[1])])));
    return a + Number(/Footprint: (\d+) B/.exec(out)?.[1] ?? 0);
  }, 0);
  return { webMB: +(of('web') / 1e6).toFixed(1), gpuMB: +(of('gpu') / 1e6).toFixed(1) };
};

const gc = async () => {
  if (cdp) await collect(cdp);
  // (WebKit: no GC to call; garbage made until JSC runs a full collection: ~1.5 GB churned, in pieces)
  else for (let i = 0; i < 6; i++) await page.evaluate(() => { let keep: unknown[] = []; for (let k = 0; k < 60; k++) { keep.push(new Array(1 << 20).fill(k)); if (keep.length > 8) keep = []; } });
  await page.waitForTimeout(300);
};
async function measure(label: string) {
  await gc();
  const p = await page.evaluate(() => (window as unknown as { __probe(): { gl: number; ivs: number; fonts: number; ls: Record<string, number> } }).__probe());
  let m: Record<string, number> = {};
  if (cdp) m = Object.fromEntries(((await cdp.send('Performance.getMetrics')).metrics as { name: string; value: number }[]).map((x) => [x.name, x.value]));
  const r3 = await page.evaluate(() => {
    const W = window as unknown as Record<string, { stats?(): Record<string, number> } | undefined>;
    const st = W.__world3d?.stats?.();
    // (a room's renderer.info: geometries/textures/programs)
    const room = (W.__museum ?? W.__tent) as { stats?(): { mem?: number[] } } | undefined;
    const ms = (room?.stats?.() as { models?: Record<string, number> } | undefined)?.models;
    return [st?.textures, st?.geometries, st?.fx, document.querySelectorAll('*').length].join('/') + (room?.stats?.()?.mem ? ` room ${room.stats().mem!.join('/')}` : '') + (ms ? ` models ${ms.loaded}/${ms.used}/${ms.idle}` : '');
  }).catch(() => null);
  // (rAF a second, over a real second: none under the sim's clock)
  const rafs = SIM ? 0 : await page.evaluate(() => new Promise<number>((ok) => { const W = window as unknown as { __rafs(): number }, r0 = W.__rafs(); setTimeout(() => ok(W.__rafs() - r0), 1000); }));
  // (the ArrayBuffers' bytes, abMB: JSHeapUsedSize leaves them out, and on the island they're most of the page's memory;
  // embMB: Blink's own, its decoded images)
  const hu = cdp ? ((await cdp.send('Runtime.getHeapUsage')) as { backingStorageSize?: number; embedderHeapUsedSize?: number }) : {};
  const mb = (n = 0) => +(n / 1e6).toFixed(2);
  // (WebKit: the least of three footprints, a collection before each: its collector runs when it will)
  let fp = footprints();
  for (let k = 1; WK && k < 3; k++) { await gc(); const f = footprints(); if (f.webMB < fp.webMB) fp = f; }
  const row = { label, rafs, ...fp, heapMB: mb(m.JSHeapUsedSize), abMB: mb(hu.backingStorageSize), embMB: mb(hu.embedderHeapUsedSize), nodes: m.Nodes, listeners: m.JSEventListeners, docs: m.Documents, gl: p.gl, ivs: p.ivs, fonts: p.fonts, ls: Object.values(p.ls).reduce((a, b) => a + b, 0), r3 };
  console.log(JSON.stringify(row));
  return { row, ls: p.ls };
}
let seenIds: Set<number> | null = null;
async function snapshot(): Promise<Map<string, [number, number]>> {
  if (!cdp) return new Map();
  await gc();
  const chunks: string[] = [];
  const on = (e: { chunk: string }) => chunks.push(e.chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  cdp.off('HeapProfiler.addHeapSnapshotChunk', on);
  const s = JSON.parse(chunks.join(''));
  const f = s.snapshot.meta.node_fields as string[], nf = f.length;
  const ti = f.indexOf('type'), ni = f.indexOf('name'), si = f.indexOf('self_size');
  const types = s.snapshot.meta.node_types[0] as string[];
  const PATH = process.argv.find((a) => a.startsWith('--path='))?.slice(7);
  if (PATH) retainers(s, PATH);
  // (each node's id, stable across a session's snapshots: --path's nodes only those new since the first)
  const idi = f.indexOf('id');
  if (!seenIds) { seenIds = new Set(); for (let i = 0; i < s.nodes.length; i += nf) seenIds.add(s.nodes[i + idi]); }
  const out = new Map<string, [number, number]>();
  const di = f.indexOf('detachedness');
  if (di >= 0) { let dn = 0; for (let i = 0; i < s.nodes.length; i += nf) if (s.nodes[i + di] === 2) dn++; console.log('detached nodes', dn); }
  for (let i = 0; i < s.nodes.length; i += nf) {
    const t = types[s.nodes[i + ti]];
    const tn = `[${t}]`, to = out.get(tn) ?? [0, 0];
    to[0]++; to[1] += s.nodes[i + si]; out.set(tn, to);
    if (t !== 'object' && t !== 'closure' && t !== 'native') continue;
    const name = (t === 'closure' ? 'ƒ ' : '') + s.strings[s.nodes[i + ni]];
    const o = out.get(name) ?? [0, 0];
    o[0]++; o[1] += s.nodes[i + si];
    out.set(name, o);
  }
  return out;
}
function retainers(s: any, needle: string) {
  const f = s.snapshot.meta.node_fields as string[], nf = f.length, ef = s.snapshot.meta.edge_fields as string[], enf = ef.length;
  const ni = f.indexOf('name'), ti = f.indexOf('type'), eci = f.indexOf('edge_count');
  const etypes = s.snapshot.meta.edge_types[0] as string[], ntypes = s.snapshot.meta.node_types[0] as string[];
  const eti = ef.indexOf('type'), eni = ef.indexOf('name_or_index'), eto = ef.indexOf('to_node');
  const N = s.nodes.length / nf;
  const first = new Uint32Array(N + 1);
  for (let i = 0, e = 0; i < N; i++) { first[i] = e; e += s.nodes[i * nf + eci] * enf; first[N] = e; }
  const par = new Int32Array(N).fill(-1), pe = new Int32Array(N).fill(-1);
  par[0] = 0; const q = [0];
  for (let h = 0; h < q.length; h++) {
    const n = q[h];
    for (let e = first[n]; e < first[n + 1]; e += enf) {
      const et = etypes[s.edges[e + eti]];
      if (et === 'weak' || et === 'shortcut') continue;
      const to = s.edges[e + eto] / nf;
      if (par[to] !== -1) continue;
      par[to] = n; pe[to] = e; q.push(to);
    }
  }
  const nm = (n: number) => `${ntypes[s.nodes[n * nf + ti]]}:${String(s.strings[s.nodes[n * nf + ni]]).slice(0, 90)}`;
  let shown = 0;
  for (let n = 0; n < N && shown < Number(process.env.PATHS ?? 3); n++) {
    // (=name: that name exactly; a code or a string never)
    const t = ntypes[s.nodes[n * nf + ti]], name = String(s.strings[s.nodes[n * nf + ni]]);
    if (seenIds?.has(s.nodes[n * nf + f.indexOf('id')])) continue;
    if (t === 'string' || t === 'code' || !(needle.startsWith('=') ? name === needle.slice(1) : name.includes(needle))) continue;
    shown++;
    console.log('--- retainer path of', nm(n), par[n] === -1 ? '(unreachable)' : '');
    const chain: string[] = [];
    for (let c = n, k = 0; c !== 0 && par[c] !== -1 && k < 40; c = par[c], k++) {
      const e = pe[c], et = etypes[s.edges[e + eti]], en = et === 'element' || et === 'hidden' ? s.edges[e + eni] : s.strings[s.edges[e + eni]];
      chain.push(`  ${nm(par[c])} --[${et} ${String(en).slice(0, 40)}]-->`);
    }
    console.log(chain.reverse().join('\n'));
  }
}
const diff = (a: Map<string, [number, number]>, b: Map<string, [number, number]>) =>
  [...b].map(([k, [n, sz]]) => [k, n - (a.get(k)?.[0] ?? 0), sz - (a.get(k)?.[1] ?? 0)] as const).filter((x) => x[1] > 0).sort((x, y) => y[2] - x[2]).slice(0, 40);

const nav = (path: string) => page.evaluate((h) => { const a = document.createElement('a'); a.href = h; document.body.append(a); a.click(); a.remove(); }, path);
const islandUp = () => page.waitForFunction(() => (window as unknown as { __world3d?: { loaded(): boolean } }).__world3d?.loaded(), null, { timeout: 30_000 });
const tentUp = () => page.waitForFunction(() => ((window as unknown as { __tent?: { stats(): { frames: number } } }).__tent?.stats()?.frames ?? 0) > 2, null, { timeout: 30_000 });
const museumUp = () => page.waitForFunction(() => ((window as unknown as { __museum?: { stats(): { frames: number } } }).__museum?.stats()?.frames ?? 0) > 2, null, { timeout: 30_000 });
/** The museum's e2e hooks (MuseumRoom.svelte hooks()): a call's value, never a handle. */
const mu = <T>(js: string) => page.evaluate(`window.__museum?.${js}`) as Promise<T>;
const until = async (js: string, ms = 20_000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await page.waitForTimeout(100)) if (await page.evaluate(js)) return; throw new Error(`timed out: ${js}`); };
async function inMuseum() {
  if (await page.evaluate(() => location.pathname.includes('museum'))) return;
  await nav(`${PATH}/museum${Q}`); await museumUp(); await page.waitForTimeout(1500);
}
const sel = (s: string) => page.waitForFunction((q) => !!document.querySelector(q), s, { timeout: 30_000 });

const ROOMS: Record<string, [string, () => Promise<unknown>]> = {
  shop: [`${PATH}/shop${Q}`, () => sel('[data-shop]')],
  tent: [`${PATH}/tent${Q}`, tentUp],
  home: [`${PATH}/tent${Q}&home=B`, tentUp],
  museum: [`${PATH}/museum${Q}`, () => museumUp()],
  fpv: [`${PATH}/museum${Q}`, async () => { await museumUp(); await until('(f => f && f.inside && !f.busy)(window.__museum.fpv())'); }],
  editor: [`${PATH}/editor/${Q}`, () => page.waitForFunction(() => !!(window as unknown as { __editor?: unknown }).__editor, null, { timeout: 30_000 })]
};
const SHEETS: Record<string, () => Promise<void>> = {
  // (健康 and ごはん: one sheet from the dumbbell, a tab each; e2e/hud.ts openKenkou)
  food: async () => { await kenkou('food'); },
  health: async () => { await kenkou('health'); },
  // (ずかん: 設定's last row; e2e/hud.ts fromMenu)
  zukan: async () => { await menu(); await page.locator('[data-hud-settings]').click(); await sel('dialog[open] [data-settings-zukan]'); await page.locator('dialog[open] [data-settings-zukan]').click(); await sel('dialog[open] [data-zukan-sheet]'); },
  settings: async () => { await menu(); await page.locator('[data-hud-settings]').click(); },
  bells: async () => { await menu(); await page.locator('[data-hud-bells]').click(); },
  money: () => pill('money'), todo: () => pill('todo'), places: () => pill('places'), shares: () => pill('shares')
};
async function kenkou(tab: 'health' | 'food') {
  await page.getByRole('button', { name: 'けんこう', exact: true }).click();
  await page.locator(`dialog[open] [data-kenkou-tab=${tab}]`).click();
}
async function menu() {
  const m = page.locator('[data-hud-menu]');
  if ((await m.getAttribute('aria-expanded')) !== 'true') await m.click();
  await page.waitForTimeout(300);
}
async function vis(state: 'hidden' | 'visible') {
  await page.evaluate((st) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => st });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => st === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent(st === 'hidden' ? 'pagehide' : 'pageshow', { persisted: true }));
  }, state);
}

// the info sheets (りょこう, けっこんしき, トレイル: docs/design.md "Unified kit"), drawn: the maps on OpenFreeMap's fixture
// tiles (e2e/fixtures/travel) and a blank topo tile, never the network
const pill = async (k: string) => { await menu(); await page.locator(`[data-hud-${k}]`).click(); await sel(`dialog[open] [data-${k}]`); await page.waitForTimeout(600); };
const closeAll = async () => {
  for (let k = 0; k < 4 && (await page.locator('dialog[open]').count()); k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 }); await page.waitForTimeout(600);
};
const tapIn = async (q: string) => { await sel(q); await page.locator(q).first().click(); await page.waitForTimeout(500); };
/** tapIn by the page's own click(): a locator's click leaves a console handle on the element in Chromium, which held
 *  the detached island page (its GL context and all) across a route change (review 11-18). */
/** A real tap at `q`'s centre (TAP=1: the touch events a finger makes, the coordinates read by the page: no handle). */
const tapAt = async (q: string) => {
  await sel(q);
  const [x, y] = await page.evaluate((q) => { const e = [...document.querySelectorAll(q)].find((e) => (e as HTMLElement).offsetParent) ?? document.querySelector(q)!; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, q);
  await page.touchscreen.tap(x, y); await page.waitForTimeout(500);
};
const press = async (q: string) => {
  if (process.env.TAP) return tapAt(q);
  await sel(q); await page.evaluate((q) => (([...document.querySelectorAll(q)].find((e) => (e as HTMLElement).offsetParent) ?? document.querySelector(q)) as HTMLElement).click(), q); await page.waitForTimeout(500);
};
/** English Study's sheet on `tab`, every tap by press. */
const english = async (tab: string) => {
  if ((await page.evaluate(() => document.querySelector('[data-hud-menu]')?.getAttribute('aria-expanded'))) !== 'true') await press('[data-hud-menu]');
  await press('[data-hud-english]'); await press(`dialog[open] [data-en-tab="${tab}"]`);
};
const mapUp = (h: '__travelMap' | '__trailMap') => until(`(window.${h}?.state().mode ?? '') === 'ready'`, 30_000).catch(() => console.log(`${h} not ready`));
const INFO: Record<string, () => Promise<void>> = {
  // りょこう: the list, NZ, each tab (the map drawn), back, ✕
  trips: async () => {
    await pill('travel'); await tapIn('dialog[open] [data-trip="nz"]');
    for (const t of ['days', 'map', 'pack', 'days']) { await tapIn(`dialog[open] [data-trip-tab="${t}"]`); if (t === 'map') await mapUp('__travelMap'); }
    await tapIn('dialog[open] .navbar .back'); await closeAll();
  },
  // Okinawa: 地図 (the map drawn, its campsites on), a camp's card from 準備, 日程, back, ✕
  okinawa: async () => {
    await pill('travel'); await tapIn('dialog[open] [data-trip="okinawa"]');
    await tapIn('dialog[open] [data-trip-tab="map"]'); await mapUp('__travelMap');
    await tapIn('dialog[open] [data-map-layers]'); await tapIn('dialog[open] [data-map-layer="camp"]');
    await tapIn('dialog[open] [data-trip-tab="prep"]'); await tapIn('dialog[open] [data-camp]'); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await tapIn('dialog[open] [data-trip-tab="days"]'); await tapIn('dialog[open] .navbar .back'); await closeAll();
  },
  // けっこんしき: a task opened, メモ, ✕
  wedding: async () => {
    await pill('wedding'); await tapIn('dialog[open] [data-wed-task] .head');
    await tapIn('dialog[open] [data-wed-tab="notes"]'); await page.waitForTimeout(500);
    await tapIn('dialog[open] [data-wed-tab="plan"]'); await tapIn('dialog[open] [data-wed-task] .head'); await closeAll();
  },
  // トレイル: three trails (each its map drawn), back between, ✕
  trails: async () => {
    await pill('hiking');
    for (const k of [0, 1, 2]) {
      await sel('dialog[open] [data-trail-list]'); await page.locator('dialog[open] [data-trail]').nth(k).click();
      await sel('dialog[open] [data-trail-view]'); await mapUp('__trailMap'); await page.waitForTimeout(500);
      await page.locator('dialog[open] [data-trail-view] .nav.back').click(); await page.waitForTimeout(500);
    }
    await closeAll();
  }
};
// (the maps' tiles from e2e/fixtures/travel, as every e2e context's)
if (flow in INFO || flow === 'info') await serveMapTiles(ctx);
const SIM = flow === 'sim' || flow === 'days';
if (SIM) await page.clock.install({ time: Date.now() });
// the demo's events (as a catch writes them): sell's pocket; hours' and curator's museum full (every fish and bug found)
const FIELD: [string, object] = ['decor', { sc: 'o', id: 'field-1', at: 1.79e12, k: 'field', x: 10, z: 17, f: 0, s: 'f-10x4' }];
const seeds: [string, object][] = flow === 'farm' ? [FIELD, ['tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } }], ['sell', { species: 'fish:koi', n: 3, v: 600 }], ['buy_starts', { crop: 'tomato', n: 20, v: 280 }], ['farm', { ops: Array.from({ length: 20 }, (_, k) => ({ o: 'plant', p: `fd:field-1.${k % 10}.${Math.floor(k / 10)}`, c: 'tomato', src: 'start' })) }]]
  : flow === 'sell' ? [['tally', { date: '2026-11-04', counts: { 'fish:sea-bass': 999 } }]]
  : flow === 'hours' || flow === 'curator' || flow === 'rebuild' ? [...FISH_IDS.map((id) => ['find', { kind: 'fish', id }] as [string, object]), ...BUG_IDS.map((id) => ['find', { kind: 'bug', id }] as [string, object])] : [];
if (seeds.length) await page.addInitScript((list) => {
  if (localStorage.getItem('island-demo.events')) return;
  const at = Date.parse('2026-11-04T09:00:00+09:00');
  const events = list.map(([type, data], i) => ({ id: `seed-${i}`, type, data, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i, person: 'A' }));
  localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-11-04', events }));
}, seeds);
// (the lesson flow: YouTube's embed stood in for, e2e/youtube.ts)
if (flow === 'lesson') await fakeYoutube(page);
const MONEY = flow === 'moneyapp';
await page.goto(MONEY ? `${BASE}money/?demo&date=2026-11-20T12:00` : `${BASE}${SIM ? `?demo&date=${process.env.SIM_AT ?? '2026-11-04T23:00'}${process.env.Q ?? ''}` : Q}`);
if (MONEY) { await sel('[data-money-app="ready"] [data-money]'); await page.waitForTimeout(2000); }
else if (SIM) { for (let k = 0; k < 60; k++) { await page.clock.runFor(500); if (await page.evaluate(() => (window as any).__world3d?.loaded())) break; } }
else { await islandUp(); await page.waitForTimeout(3000); }
const rows = [];
/** The fish flow's taps, by what each did (__fish.why()). */
const fished: Record<string, number> = {};
let fishAt: [number, number] | null = null;
/** The clothes flow's stage textures, a cycle's after each top. */
const stageTex: number[][] = [];
/** The look flow's turn (its villager by turns). */
let looks = 0;
/** The dressrace flow's turn (its top), and the players' texture holds after each (player3d.ts texStats refs). */
let races = 0;
const playerRefs: number[] = [];
/** The stereo flow's blob URLs alive after each cycle. */
const blobsBy: number[] = [];
let stereoTurn = 0;
/** The lookidle flow's rAF callbacks over 3 s at rest in すがた. */
const idleRafs: number[] = [];
if (flow === 'dressrace') await page.route(/\/room\/player\/(mesh|tex)\//, async (r) => { await new Promise((ok) => setTimeout(ok, 600)); await r.continue(); });
let snap0: Map<string, [number, number]> | null = SNAP && process.env.SNAP_AT === '0' ? new Map() : null;
let aborts = 0;
let sessionTurn = 0;
let wallTurn = 0;
const cycle = async () => {
  if (flow === 'abort') {
    // the island's mount cut short: to the shop, back to the island and away again 30-250 ms into its mount, then back
    // for good (the cycle's measure is the island whole, as the shop flow's)
    const shop = ROOMS.shop;
    await nav(shop[0]); await shop[1]();
    await nav(`${PATH}/${Q}`); await page.waitForTimeout([30, 80, 150, 250][aborts++ % 4]);
    await nav(shop[0]); await shop[1](); await page.waitForTimeout(800);
    await nav(`${PATH}/${Q}`); await islandUp(); await page.waitForTimeout(1500);
  } else if (flow in ROOMS) {
    const [p, up] = ROOMS[flow];
    await nav(p); await up();
    // (FILL=1: the room furnished with the starter set first, kept: its models come back from the page-wide cache)
    if (process.env.FILL) await page.evaluate(() => { const t = (window as any).__tent; if (t && t.pieces().length < 10) t.fill(t.starter()); });
    await page.waitForTimeout(Number(process.env.DWELL ?? 1500));
    await nav(`${PATH}/${Q}`); await islandUp(); await page.waitForTimeout(1500);
  } else if (flow in SHEETS) {
    // (closeAll: ずかん is 設定's level, its Esc back to 設定 first)
    await SHEETS[flow](); await sel('dialog[open]'); await page.waitForTimeout(1200); await closeAll();
  } else if (flow === 'sheets') {
    for (const f of Object.values(SHEETS)) {
      // (closeAll: ずかん is 設定's level, its Esc back to 設定 first)
      await f(); await sel('dialog[open]'); await page.waitForTimeout(800); await closeAll();
    }
  } else if (flow === 'vis') {
    await vis('hidden'); await page.waitForTimeout(500); await vis('visible'); await page.waitForTimeout(1500);
  } else if (flow === 'picker') {
    // (as うめ, her house: `as` is read at the page's load, so a load of its own)
    if (!(await page.evaluate(() => location.pathname.includes('tent')))) { await page.goto(`${BASE}tent${Q}&as=B&home=B`); await tentUp(); await page.waitForTimeout(1500); }
    await page.locator('[data-home-look]').click(); await sel('[data-home-picker]'); await page.waitForTimeout(800);
    const ms = await page.locator('[data-home-picker] [data-model]').count();
    for (let k = 0; k < Math.min(ms, 4); k++) { await page.locator('[data-home-picker] [data-model]').nth(k).click(); await page.waitForTimeout(700); }
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[data-home-picker]'), null, { timeout: 10_000 }); await page.waitForTimeout(500);
  } else if (flow === 'look') {
    // せってい → すがた: a villager's look (two, by turns), then いつもの (the human player): each a model swapped on the
    // island where it stands (person3d), the old one let go of
    const name = ++looks % 2 ? 'ジョッキー' : 'ニコバン';
    const visit = async (wear: () => Promise<void>) => {
      await SHEETS.settings(); await press('dialog[open] [data-push=look]'); await sel('[data-look-page]');
      if (!process.env.LOOK_NOOP) await wear();
      await press('dialog[open] [data-nav-back]'); await page.waitForTimeout(300);
      await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 }); await page.waitForTimeout(2000);
    };
    await visit(async () => {
      await press('dialog[open] [data-look-tab=villager]');
      if (process.env.TAP) (await tapAt('dialog[open] input[type=search]'), await page.keyboard.insertText(name));
      else await page.evaluate((n) => { const q = document.querySelector('dialog[open] input[type=search]') as HTMLInputElement; q.value = n; q.dispatchEvent(new Event('input', { bubbles: true })); }, name);
      await page.waitForTimeout(300);
      await page.evaluate((n) => [...document.querySelectorAll('dialog[open] [role=radio]')].find((e) => e.getAttribute('aria-label')?.includes(n) || e.textContent?.includes(n))?.setAttribute('data-probe-pick', ''), name);
      await press('[data-probe-pick]');
      await page.waitForTimeout(300);
    });
    await visit(async () => { await press('dialog[open] [data-look-tab=coord]'); await press('dialog[open] [data-look-chip="usual"]'); });
  } else if (flow === 'clothes') {
    // せってい → すがた: four tops, each in two of its colours, on the stage (its renderer's textures and the island's
    // player's), then いつもの; out, the island's player dressed back in its own
    const sheet = page.locator('dialog[open]').first();
    await SHEETS.settings(); await sel('[data-push=look]'); await sheet.locator('[data-push=look]').click(); await sel('[data-look-page]');
    await sheet.locator('[data-look-tab=wear]').click();
    const tiles = sheet.locator('[data-closet=top] [data-item]:not([data-item=none])');
    const stage: number[] = [];
    for (let k = 1; k <= 4; k++) {
      await tiles.nth(k).click(); await page.waitForTimeout(500);
      const cs = sheet.locator('[data-colours] [data-part]');
      await cs.nth(Math.min(1, (await cs.count()) - 1)).click(); await page.waitForTimeout(500);
      stage.push(await page.evaluate(() => (window as unknown as { __newestTex(): number }).__newestTex()));
    }
    // (the stage's live textures: each top's let go of as the next goes on)
    stageTex.push(stage);
    await sheet.locator('[data-look-tab=coord]').click();
    await sheet.locator('[data-look-chip="usual"]').click(); await page.waitForTimeout(500);
    await sheet.locator('[data-nav-back]:visible').first().click(); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 }); await page.waitForTimeout(2000);
  } else if (flow === 'pickers') {
    // せってい → すがた: 髪's pictures drawn, another hair colour (drawn again), 顔's め and はな; closed: the pictures'
    // blob URLs let go of with the stage (look/shots.svelte.ts), its context and the pictures' player. Taps by press.
    const drawn = (k: string, n: number) => page.waitForFunction(([q, m]) => document.querySelectorAll(q).length >= m, [`dialog[open] ${k} [data-shot=on]`, n] as const, { timeout: 30_000 });
    await SHEETS.settings(); await press('dialog[open] [data-push=look]'); await sel('[data-look-preview][data-look-3d=on]');
    await press('dialog[open] [data-look-tab=hair]'); await drawn('[data-closet=hair]', 10);
    await press(`dialog[open] [data-colour=hairColor] [data-hex]:nth-child(${2 + (looks++ % 6)})`); await page.waitForTimeout(1500);
    await press('dialog[open] [data-look-tab=face]'); await drawn('[data-closet=eye]', 10);
    await press('dialog[open] [data-look-sub=nose]'); await drawn('[data-shape=nose]', 3);
    await press('dialog[open] [data-nav-back]'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 }); await page.waitForTimeout(1500);
    blobsBy.push(await page.evaluate(() => (window as unknown as { __blobs(): number }).__blobs()));
  } else if (flow === 'dressrace') {
    // せってい → すがた: a top not worn yet tapped and the page closed at once, while its mesh and texture still load
    // (held back 600 ms): the preview's queued dress must keep nothing once it lands (player3d.ts gone)
    const sheet = page.locator('dialog[open]').first();
    await SHEETS.settings(); await sel('[data-push=look]'); await sheet.locator('[data-push=look]').click(); await sel('[data-look-page]');
    await sheet.locator('[data-look-tab=wear]').click();
    await sel('[data-look-preview][data-look-3d=on]');
    await sheet.locator('[data-closet=top] [data-item]:not([data-item=none])').nth(1 + (races++ % 6)).click();
    await sheet.locator('[data-nav-back]:visible').first().click(); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 });
    await page.waitForTimeout(Number(process.env.RACE_WAIT ?? 2500));
    const st = await page.evaluate(() => (window as unknown as { __player3d: { texs(): { refs: number } } }).__player3d.texs());
    console.log('player3d', JSON.stringify(st));
    playerRefs.push(st.refs);
  } else if (flow === 'lookidle') {
    // すがた open and left alone: the rAF callbacks asked for over 3 s at rest (the island's own, under the sheet, too)
    const sheet = page.locator('dialog[open]').first();
    await SHEETS.settings(); await sel('[data-push=look]'); await sheet.locator('[data-push=look]').click();
    await sel('[data-look-preview][data-look-3d=on]'); await page.waitForTimeout(2000);
    idleRafs.push(await page.evaluate(() => new Promise<number>((ok) => { const W = window as unknown as { __rafs(): number }, r0 = W.__rafs(); setTimeout(() => ok(W.__rafs() - r0), 3000); })));
    await sheet.locator('[data-nav-back]:visible').first().click(); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 10_000 }); await page.waitForTimeout(1000);
  } else if (flow === 'stereo') {
    // the tent's jukebox: its song list opened, scrolled (10 songs pressed by the finger a scroll starts on, as iOS
    // gives it: a pointerdown, its pointercancel as the list scrolls), closed with ✕; the blob URLs alive after each
    // (the music's files: a press had fetched its song)
    if (!(await page.evaluate(() => location.pathname.includes('tent')))) {
      // (ミュージック on, the tent loaded afresh with it)
      await page.evaluate(() => localStorage.setItem('island.sound', JSON.stringify({ music: true, sfx: true, volume: 0.8 })));
      await page.goto(`${BASE}tent${Q}`); await tentUp();
      await page.evaluate(() => (window as any).__tent.fill(['f791']));
      await page.waitForFunction(() => (window as any).__tent.loading() === 0, null, { timeout: 30_000 });
    }
    const p = (await page.evaluate(() => (window as any).__tent.pieces()))[0] as { x: number; z: number };
    const [x, y] = (await page.evaluate(([x, z]) => (window as any).__tent.tile(x, z), [p.x, p.z])) as [number, number];
    await page.mouse.click(x, y); await sel('[data-stereo-picker] [data-song]:not([data-song=any])');
    await page.evaluate((from) => {
      const songs = [...document.querySelectorAll('[data-stereo-picker] [data-song]:not([data-song=any])')].slice(from, from + 10);
      for (const b of songs) {
        const o = { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: 100, clientY: 300 };
        b.dispatchEvent(new PointerEvent('pointerdown', o));
        b.dispatchEvent(new PointerEvent('pointermove', { ...o, clientY: 260 }));
        b.dispatchEvent(new PointerEvent('pointercancel', o));
      }
    }, (stereoTurn++ * 10) % 60);
    await page.waitForTimeout(2500);
    await page.locator('[data-stereo-picker] .close').click(); await page.waitForTimeout(1500);
    blobsBy.push(await page.evaluate(() => (window as unknown as { __blobs(): number }).__blobs()));
  } else if (flow === 'eye') {
    // the eye button inside: first person on (at the eyes) and off (the room's camera)
    await inMuseum();
    for (const on of [true, false]) {
      await page.locator('[data-fpv]').click();
      await until(`(f => f && f.on === ${on} && f.inside === ${on} && !f.busy)(window.__museum.fpv())`);
    }
    await page.waitForTimeout(500);
  } else if (flow === 'bench') {
    // a tap on the aquarium's bench sits my villager; a tap on the floor gets it up
    await inMuseum();
    await mu('put(150, 10)');
    await until('window.__museum.still()');
    const [bx, by] = await mu<[number, number]>('benchPx("dmbench1", 0)');
    await page.mouse.click(bx, by);
    await until('!!window.__museum.seat() && window.__museum.still()');
    const [fx, fy] = await mu<[number, number]>('px(150, 15)');
    await page.mouse.click(fx, fy);
    await until('!window.__museum.seat() && window.__museum.still()');
  } else if (flow === 'curator') {
    // the museum left running (the curator's moods, the fish, the bugs): IDLE_MS of real time a cycle
    await inMuseum();
    await page.waitForTimeout(Number(process.env.IDLE_MS ?? 20_000));
  } else if (flow === 'hours') {
    // the aquarium's hour on, three times a cycle: its pick fading out and in (aquarium.ts pick)
    await inMuseum();
    // (in front of the river tank: its fish fade)
    await mu('put(160, 80)');
    for (let k = 0; k < 3; k++) { await mu('nextHour()'); await page.waitForTimeout(2500); await until('!window.__museum.stats().loading'); }
  } else if (flow === 'rebuild') {
    // a find kept off show and let back, twice a cycle: the aquarium rebuilt each time (the old wing kept till the new
    // one's programs are compiled, then disposed)
    await inMuseum();
    await mu('put(160, 80)');
    for (const id of ['koi', null, 'carp', null]) {
      await mu(`withhold(${JSON.stringify(id)})`);
      await page.waitForTimeout(800);
      await until('((s) => !s.warming && !s.loading)(window.__museum.stats())');
    }
  } else if (flow === 'fish') {
    // ten casts and reels by the sea's shadow (Q='&critter=fish'): my villager put on the bank within a cast of it, the
    // camera on it (e2e/island.ts toTheWater), once; a tap on the water by the shadow (else by my villager) casts, a
    // tap reels in (a bite or not)
    if (!fishAt) fishAt = await page.evaluate(() => {
      type H = { __fish: { fish(): { water: string; x: number; z: number }[] }; __world3d: { go(z: number, k?: number, x?: number): void; client(x: number, z: number): [number, number]; view(): { camZ: number } }; __world: { free(x: number, z: number, away?: number): boolean; put(x: number, z: number): void } };
      const h = window as unknown as H, f = h.__fish.fish().find((f) => f.water === 'sea');
      if (!f) return null;
      let best: [number, number] | null = null;
      for (let z = f.z - 700; z <= f.z + 100; z += 25) {
        h.__world3d.go(z, 1, f.x);
        const d = Math.abs(h.__world3d.client(f.x, f.z)[1] - innerHeight * 0.58);
        if (!best || d < best[1]) best = [h.__world3d.view().camZ, d];
      }
      h.__world3d.go(best![0], 1, f.x);
      for (const behind of [true, false]) for (let r = 40; r <= 160; r += 8) for (let a = 0; a < 24; a++) {
        const x = Math.round(f.x + Math.cos((a / 24) * Math.PI * 2) * r), z = Math.round(f.z + Math.sin((a / 24) * Math.PI * 2) * r);
        if (behind && z < f.z + 20) continue;
        if (h.__world.free(x, z, 0)) return (h.__world.put(x, z), [x, z]);
      }
      return null;
    });
    if (!fishAt) throw new Error('no shadow in the sea, or no bank by it');
    await page.waitForTimeout(1500);
    for (let k = 0; k < 10; k++) {
      const pt = await page.evaluate(() => {
        type H = { __fish: { fish(): { water: string; x: number; z: number }[] }; __world3d: { ground(x: number, y: number): { x: number; z: number } | null; pick(x: number, y: number): object | null }; __world: { ground(x: number, z: number): { surface: string }; at(x: number, z: number): [number, number]; mine(): [number, number] } };
        const h = window as unknown as H, f = h.__fish.fish().find((f) => f.water === 'sea');
        const [cx, cy] = f ? h.__world.at(f.x, f.z) : h.__world.at(...h.__world.mine());
        // (by my villager: off its own tap area)
        for (let r = f ? 0 : 70; r <= 200; r += 6) for (let a = 0, n = r ? 16 : 1; a < n; a++) {
          const x = cx + Math.cos((a / n) * Math.PI * 2) * r, y = cy + Math.sin((a / n) * Math.PI * 2) * r;
          const g = h.__world3d.ground(x, y), s = g && h.__world.ground(g.x, g.z).surface;
          if ((s === 'water' || s === 'sea') && !h.__world3d.pick(x, y)) return [x, y];
        }
        return null;
      });
      if (!pt) throw new Error('no water to tap');
      const tally = async () => { const w = String(await page.evaluate('window.__fish.why()')); fished[w] = (fished[w] ?? 0) + 1; };
      await page.touchscreen.tap(pt[0], pt[1]);
      await until('(l => !l || l.landed)(window.__fish.line())', 8000).catch(() => {});
      await page.waitForTimeout(300);
      await tally();
      // (a while out: the shadow may come and nibble)
      await page.waitForTimeout(1500);
      if (await page.evaluate('!!window.__fish.line()')) {
        await page.touchscreen.tap(pt[0], pt[1]);
        await until('!window.__fish.line()', 8000).catch(() => {});
        await tally();
      }
      await page.waitForTimeout(800);
    }
  } else if (flow === 'sell') {
    // the shop's うる: one catch picked and sold, five times a cycle (the demo's pocket seeded with 999 sea bass)
    // (うる: the twins' choice box, then its list: e2e/shop.spec.ts openList)
    if (!(await page.evaluate(() => location.pathname.includes('shop')))) {
      await nav(`${PATH}/shop${Q}`); await sel('[data-shop]'); await until('!!window.__shop');
      await page.evaluate('window.__shop.talk()'); await page.locator('[data-shop-tab="sell"]').click();
      await sel('[data-shop-pocket] [data-shop-catch]'); await page.waitForTimeout(1500);
    }
    for (let k = 0; k < 5; k++) {
      const n0 = await page.locator('[data-shop]').getAttribute('data-shells');
      await page.locator('[data-shop-more]').first().click();
      await page.locator('[data-shop-sell]').click();
      await until(`document.querySelector('[data-shop]').dataset.shells !== ${JSON.stringify(n0)}`);
      await page.waitForTimeout(400);
    }
  } else if (flow === 'days') {
    // the island's clock DAY_H hours on a cycle (fast-forwarded: each timer once), then 5 s of it run (the visitors')
    await page.clock.fastForward(Number(process.env.DAY_H ?? 4) * 3_600_000);
    for (let k = 0; k < 10; k++) await page.clock.runFor(500);
  } else if (SIM) {
    for (let k = 0; k < 10; k++) await page.clock.runFor(60_000);
  } else if (flow === 'idle') {
    await page.waitForTimeout(Number(process.env.IDLE_MS ?? 20_000));
  } else if (flow in INFO) {
    await INFO[flow]();
  } else if (flow === 'info') {
    for (const f of Object.values(INFO)) await f();
  } else if (flow === 'buy') {
    if (!(await page.evaluate(() => location.pathname.includes('shop')))) { await nav(`${PATH}/shop${Q}`); await sel('[data-shop]'); await until('!!window.__shop'); await page.waitForTimeout(1500); }
    await page.evaluate('window.__shop.talk()'); await page.locator('[data-shop-tab="buy"]').click(); await sel('[data-shop-panel="buy"]'); await page.waitForTimeout(600);
    for (let k = 0; k < 12; k++) { await page.evaluate(() => document.querySelectorAll('[data-shop-panel] *').forEach((e) => { if (e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop += 600; })); await page.waitForTimeout(250); }
    console.log('imgs', await page.evaluate(() => document.querySelectorAll('[data-shop-panel] img').length));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400); if (await page.locator('[data-shop-panel]').count()) await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
  } else if (flow === 'foodkeep') {
    // (each search timed from the tab's tap to the first result, at CPU=n× slowdown, default 4: a mid phone's guess)
    const search = async (label: string) => {
      await cdp?.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU ?? 4) });
      const t0 = Date.now();
      await kenkou('food'); await page.locator('dialog[open] [data-add=s]').click(); await page.locator('dialog[open] [data-food-q]').fill('サラダチキン');
      await page.waitForFunction(() => document.querySelectorAll('dialog[open] [data-food-results] [data-brand]').length > 0, null, { timeout: 20_000, polling: 16 });
      console.log(`${label}: tap → results ${Date.now() - t0} ms`);
      await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    };
    await measure('base');
    await search('first'); await measure('searched'); await closeAll(); await page.waitForTimeout(3000); await measure('closed (visible)');
    await search('reopened at +3 s'); await closeAll();
    // (components/food/dbHold.svelte.ts FOOD_KEEP_MS, 5 min, and a little)
    await page.waitForTimeout(305_000); await measure('closed past FOOD_KEEP_MS');
    await search('reopened after the release'); await closeAll();
    await vis('hidden'); await page.waitForTimeout(500); await vis('visible'); await page.waitForTimeout(1500);
  } else if (flow === 'farm') {
    // a plot's taps (the front two rows planted, the back two empty): the can, a 3 × 3 planted, a word and its ほる
    const at = (i: number, j: number) => [-90 + (10 + i) * 30 + 15, -90 + (17 + j) * 30 + 15];
    await page.evaluate(([x, z]) => (window as any).__world3d.go(z, 1, x), at(5, 2)); await page.waitForTimeout(600);
    for (const [i, j] of [[2, 0], [2, 3], [7, 3], [2, 0]]) {
      const [cx, cy] = await page.evaluate(([x, z]) => (window as any).__world3d.client(x, z, 0) as [number, number], at(i, j));
      await page.mouse.click(cx, cy); await page.waitForTimeout(600);
    }
    if (await page.locator('[data-farm-dig]').isVisible().catch(() => false)) await page.locator('[data-farm-dig]').click();
    await page.waitForTimeout(1200);
  } else if (flow === 'walls') {
    // the catalogue: 8 wallpapers, 8 floors, 4 rugs tried a cycle (new ones each cycle), measured in the room
    if (!(await page.evaluate(() => location.pathname.includes('tent')))) {
      await page.addInitScript(() => localStorage.removeItem('island-demo.tent'));
      await nav(`${PATH}/tent${Q}`); await tentUp(); await page.locator('[data-tent-edit-open]').click(); await page.waitForTimeout(800);
    }
    for (const [tab, n] of (process.env.TABS ? JSON.parse(process.env.TABS) : [['wall', 8], ['floor', 8], ['rugs', 4]]) as [string, number][]) {
      await page.locator(`[data-tab="${tab}"]`).click(); await page.waitForTimeout(300);
      const items = page.locator('[data-tent-items] [data-tent-item]');
      const tot = await items.count();
      for (let k = 0; k < n; k++) {
        const it = items.nth((wallTurn * n + k) % tot); await it.scrollIntoViewIfNeeded(); await it.click();
        await until('window.__tent.loading() === 0', 20_000).catch(() => {});
      }
      if (await page.locator('[data-act="cancel"]').count()) await page.locator('[data-act="cancel"]').click();
    }
    wallTurn++;
    await page.waitForTimeout(800);
    console.log('blob URLs', await page.evaluate('__blobs()'));
  } else if (flow === 'english') {
    await english('phrases');
    for (const t of ['game', 'home']) { await press(`dialog[open] [data-en-tab="${t}"]`); await page.waitForTimeout(700); }
    await closeAll(); await vis('hidden'); await page.waitForTimeout(300); await vis('visible'); await page.waitForTimeout(800);
  } else if (flow === 'lesson') {
    // the day's clip: its lesson over the (stood-in) embed, 4 s played, ‹, closed, hidden
    await english('home'); await press('dialog[open] [data-en-start]');
    await until(`document.querySelector('dialog[open] [data-en-lesson] [data-yt-state]')?.getAttribute('data-yt-state') === 'ready'`, 20_000);
    await page.waitForTimeout(4000);
    await press('dialog[open] .navbar .back'); await closeAll(); await vis('hidden'); await page.waitForTimeout(300); await vis('visible'); await page.waitForTimeout(800);
  } else if (flow === 'sugoroku') {
    await english('game');
    // a new game each cycle: a roll (the die, the hops), its first landing a みんなで！ (Q's &sgMini) picked, its clock
    // run out step by step (the e2e's __sgMini.end(), each seat's cover looked under), the results' 次へ
    await press('[data-sugoroku] [data-sg-new]'); await press('[data-sugoroku] [data-sg-start]');
    await until(`location.pathname.endsWith('/sugoroku') && (window.__sugoroku3d?.frames?.() ?? 0) >= 1`, 30_000);
    await press('[data-sugoroku] [data-sg-spin]');
    await until(`document.querySelector('[data-sugoroku] [data-sg-phase]')?.getAttribute('data-sg-phase') === 'mini'`, 15_000);
    await press('[data-sugoroku] [data-sg-mini-opt]');
    // (end() once a step: each call moves the close on)
    const stage = `document.querySelector('[data-sugoroku] [data-sg-mini-stage]')?.getAttribute('data-sg-mini-stage')`;
    for (const t0 = Date.now(); !(await page.evaluate(`!!document.querySelector('[data-sugoroku] [data-sg-mini-next]')`)); await page.waitForTimeout(200)) {
      if (Date.now() - t0 > 30_000) throw new Error('the みんなで！ never closed');
      if (await page.evaluate(`${stage} === 'cover'`)) await press('[data-sugoroku] [data-sg-mini-look]');
      else if (await page.evaluate(`${stage} === 'play'`)) (await page.evaluate('window.__sgMini?.end()'), await page.waitForTimeout(2000));
    }
    await page.waitForTimeout(1000);
    await press('[data-sugoroku] [data-sg-mini-next]');
    await page.waitForTimeout(1500);
    await press('[data-sugoroku] .navbar button');
    await islandUp(); await page.waitForTimeout(800);
    await closeAll(); await vis('hidden'); await page.waitForTimeout(300); await vis('visible'); await page.waitForTimeout(1200);
  } else if (MONEY) {
    // /money/ (the bare app): the add form opened and shut, 設定 → 履歴 and back, shut, the page scrolled
    await press('[data-fin-add]'); await sel('dialog[open]'); await page.waitForTimeout(600); await closeAll();
    await press('[data-fin-settings]'); await press('dialog[open] [data-fin-open-history]'); await page.waitForTimeout(800); await closeAll();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400); await page.evaluate(() => scrollTo(0, 0));
    await vis('hidden'); await page.waitForTimeout(300); await vis('visible'); await page.waitForTimeout(800);
  } else if (flow === 'session') {
    // a long session: SESSION_IDLE ms untouched on the island (default 4.5 min), then one sheet in turn opened and shut
    // (N cycles: 6 ≈ 30 min); each cycle's wake-ups over 10 s untouched printed before the sheet
    await page.waitForTimeout(Number(process.env.SESSION_IDLE ?? 270_000) - 10_000);
    const w0 = await page.evaluate('__wakes()') as { tos: number; ivRuns: number; rafs: number };
    await page.waitForTimeout(10_000);
    const w1 = await page.evaluate('__wakes()') as { tos: number; ivRuns: number; rafs: number };
    console.log('wakes/s', JSON.stringify({ tos: (w1.tos - w0.tos) / 10, iv: (w1.ivRuns - w0.ivRuns) / 10, rafs: (w1.rafs - w0.rafs) / 10 }));
    const order = ['food', 'health', 'bells', 'settings', 'money', 'todo', 'zukan', 'places'];
    await SHEETS[order[sessionTurn++ % order.length]](); await sel('dialog[open]'); await page.waitForTimeout(1500); await closeAll();
  } else if (flow === 'all') {
    for (const k of ['shop', 'tent', 'home', 'museum']) {
      const [p, up] = ROOMS[k];
      await nav(p); await up(); await page.waitForTimeout(1200);
      await nav(`${PATH}/${Q}`); await islandUp(); await page.waitForTimeout(1200);
    }
  }
};
await cycle();
const w0 = await measure('warm');
rows.push(w0.row);
let lastLs: Record<string, number> = {};
for (let i = 1; i <= N; i++) {
  await cycle();
  const { row, ls } = await measure(`#${i}`);
  rows.push(row);
  lastLs = ls;
  if (SNAP && i === Number(process.env.SNAP_AT ?? 3)) snap0 = await snapshot();
}
if (flow === 'fish') console.log('taps', JSON.stringify(fished));
console.log('listeners grown', JSON.stringify(Object.fromEntries(Object.entries(lastLs).filter(([k, n]) => n !== (w0.ls[k] ?? 0)).map(([k, n]) => [k, n - (w0.ls[k] ?? 0)]))));
if (SNAP && snap0) {
  const d = diff(snap0, await snapshot());
  console.log('heap diff (count, bytes) warm → end');
  for (const [k, n, sz] of d) console.log(`${String(n).padStart(7)} ${String(sz).padStart(10)}  ${k.slice(0, 120)}`);
}
writeFileSync(`/tmp/leak-${flow}${WK ? '-wk' : ''}.json`, JSON.stringify(rows));
if (fpCats.length > 1) {
  const [a, b] = [fpCats[0], fpCats[fpCats.length - 1]];
  const grown = Object.keys({ ...a, ...b }).map((k) => [k, ((b[k] ?? 0) - (a[k] ?? 0)) / 1e6] as const).filter(([, d]) => Math.abs(d) >= 1).sort((x, y) => y[1] - x[1]);
  console.log('WebContent footprint by category, warm → end (MB):', grown.map(([k, d]) => `${k} ${d > 0 ? '+' : ''}${d.toFixed(1)}`).join(', '));
  // (FPCATS=1: the end's own categories, the largest first: what the footprint is, not only how it moved)
  if (process.env.FPCATS) console.log('WebContent footprint by category at the end (MB):', Object.entries(b).filter(([, v]) => v >= 5e6).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${(v / 1e6).toFixed(1)}`).join(', '));
}
// a look swapped (look, clothes): no WebGL context left (the すがた page's renderer let go of: a texture still holding it
// held the whole page); clothes: the stage's textures no more after the fourth top than after the first (each top's
// let go of; the island's own drift a texture a cycle or so, idle too: not counted)
if (flow === 'look' || flow === 'clothes' || flow === 'pickers') {
  const [first, last] = [rows[0], rows[rows.length - 1]];
  const grown = stageTex.slice(1).map((s) => s[s.length - 1] - s[0]); // (the warm cycle's first portraits and the shots' own player made)
  console.log(`WebGL contexts ${first.gl} → ${last.gl}; stage textures by top, each cycle ${JSON.stringify(stageTex)}`);
  if (last.gl > first.gl || grown.some((g) => g > 0)) {
    console.log('LEAK');
    process.exitCode = 1;
  }
}
if (flow === 'lookidle') console.log(`rAF callbacks in 3 s, すがた at rest ${JSON.stringify(idleRafs)}`);
// pickers: none of the pictures' blob URLs alive once the level's closed
if (flow === 'pickers') {
  console.log(`blob URLs alive by cycle ${JSON.stringify(blobsBy)}`);
  if (blobsBy.some((n) => n > blobsBy[0])) {
    console.log('LEAK');
    process.exitCode = 1;
  }
}
// stereo: the blob URLs no more after the last list than after the first (the track's own and the two fetched ahead)
if (flow === 'stereo') {
  console.log(`blob URLs alive by cycle ${JSON.stringify(blobsBy)}`);
  if (blobsBy.at(-1)! > blobsBy[0] + 2) {
    console.log('LEAK');
    process.exitCode = 1;
  }
}
// dressrace: the island's player alone holds textures after each cycle (its own top's few, one top or another): the
// holds no more at the end than after the first
if (flow === 'dressrace') {
  console.log(`player texture holds by cycle ${JSON.stringify(playerRefs)}`);
  if (playerRefs.at(-1)! > playerRefs[0] + 4) {
    console.log('LEAK');
    process.exitCode = 1;
  }
}
await browser.close();
