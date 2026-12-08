// The real target, on this Mac (docs/ops/testing.md "The iOS Simulator check"): the app in the iOS Simulator's Safari
// (the latest installed iOS, an iPhone, Metal under it), driven over WebDriver (safaridriver, its Simulator support),
// opened as the demo on the 3D island; screenshots, the frames (idle and while scrolling), long frames, the load's
// time and the page's errors into a short report. CI's software GL is no judge of the phones' rendering: this is.
//
//   npm run ios:check -- [--url URL] [--device "iPhone 17"] [--out DIR] [--keep] [--seed FILE] [--then FILE]
//
//   --url     the page (default: the live site, https://island-fund.pages.dev/?demo)
//   --device  a simulator by name (default: the first available "iPhone 1…" of the newest iOS)
//   --out     where the report and screenshots go (default: app/test-results/ios-sim/<date>)
//   --keep    leave the simulator booted
//   --seed    a JSON file of localStorage entries ({key: value}) put in before the island loads (set on the site's
//             manifest page, then the page opened): a demo island with things on it (the gym's ten pieces: docs/design.md)
//   --then    a JS file run in the page once the island is up, before the measures (put my villager on a piece)
//   --boots   N warm launches instead of the measures: each launch's own clock (world3d/boot.ts), and their medians
//             (with a URL whose query has checks=0: npm run ios:check -- --boots 8 --url 'http://127.0.0.1:PORT/?demo&checks=0')
//   --money   お金's pages instead (the demo's ledger, by touch): the /money app's top and an add's banner, then the
//             island's お金 sheet's (money-*.png, their measures in the report); --url the site's root, a local build
//             (node scripts/serve-build.ts PORT): npm run ios:check -- --money --url http://127.0.0.1:PORT/
//             Each page's add first opens the form by touch and waits for the software keyboard: the whole screen
//             (simctl io, the keyboard in it; WebDriver's shot is the page alone) as *-form-kb.png, and where the
//             form sits (the focused field, the visible part, the title bar, 金額, メモ, any scroller moved).
// Once per Mac: nothing (the script turns on Safari's Remote Automation in the simulator); safaridriver ships with
// macOS. On demand only (no Mac runs it on a schedule).
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const URL_ = opt('--url', 'https://island-fund.pages.dev/?demo');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = opt('--out', join(import.meta.dirname, '..', 'test-results', 'ios-sim', stamp));
const PORT = 4730 + Math.floor(Math.random() * 50);
mkdirSync(OUT, { recursive: true });

// ---- the simulator ----
type Dev = { udid: string; name: string; state: string; isAvailable: boolean };
const list = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })) as { devices: Record<string, Dev[]> };
const runtimes = Object.keys(list.devices).filter((r) => r.includes('iOS')).sort((a, b) => {
  const v = (r: string) => (r.match(/iOS-(\d+)-(\d+)/) ?? []).slice(1).map(Number);
  const [a1, a2] = v(a), [b1, b2] = v(b);
  return b1 - a1 || b2 - a2;
});
const wantName = opt('--device', '');
let dev: Dev | undefined, runtime = '';
for (const r of runtimes) {
  dev = list.devices[r].find((d) => (wantName ? d.name === wantName : /^iPhone \d/.test(d.name)));
  if (dev) {
    runtime = r;
    break;
  }
}
if (!dev) throw new Error('no iPhone simulator available (Xcode → Settings → Platforms)');
const ios = runtime.replace(/.*iOS-/, '').replace('-', '.');
console.log(`simulator: ${dev.name}, iOS ${ios}`);
if (dev.state !== 'Booted') execFileSync('xcrun', ['simctl', 'boot', dev.udid]);
// --money: the software keyboard, as on a phone. The device's window shown, and I/O → Keyboard → Connect Hardware
// Keyboard turned off when it's on (⇧⌘K: a click on the menu item does nothing; System Events: the terminal's
// Accessibility permission). With it on, a focused field raises no keyboard and the visible part never shrinks.
const report0: Record<string, unknown> = {};
const osa = (...lines: string[]) => execFileSync('osascript', lines.flatMap((l) => ['-e', l]), { encoding: 'utf8' }).trim();
const KB_MENU = 'menu 1 of menu item "Keyboard" of menu 1 of menu bar item "I/O" of menu bar 1';
if (args.includes('--money')) {
  execFileSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', dev.udid]);
  try {
    await new Promise((r) => setTimeout(r, 2000));
    const marked = () => osa(`tell application "System Events" to tell process "Simulator" to get value of attribute "AXMenuItemMarkChar" of menu item "Connect Hardware Keyboard" of ${KB_MENU}`) !== 'missing value';
    if (marked()) osa('tell application "Simulator" to activate', 'delay 0.5', 'tell application "System Events" to keystroke "k" using {command down, shift down}', 'delay 1');
    report0.hardwareKeyboard = marked();
  } catch {
    console.log('could not turn the hardware keyboard off (System Events: Accessibility for this terminal)');
  }
}
/** I/O → Keyboard → Toggle Software Keyboard (⌘K): the keyboard up when the focus didn't raise it. */
const toggleSoftKeyboard = () => {
  try {
    osa('tell application "Simulator" to activate', 'delay 0.3', 'tell application "System Events" to keystroke "k" using {command down}');
  } catch {
    console.log('could not toggle the software keyboard');
  }
};
execFileSync('xcrun', ['simctl', 'bootstatus', dev.udid, '-b'], { stdio: 'ignore' });
execFileSync('xcrun', ['simctl', 'spawn', dev.udid, 'defaults', 'write', 'com.apple.mobilesafari', 'WebDriverEnabled', '-bool', 'YES']);

// ---- WebDriver ----
const driver = spawn('safaridriver', ['-p', String(PORT)], { stdio: 'ignore' });
const wd = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = (await r.json()) as { value: unknown };
  if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j.value).slice(0, 300)}`);
  return j.value;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let sid = '';
const run = async <T,>(script: string, ...a: unknown[]): Promise<T> => (await wd('POST', `/session/${sid}/execute/sync`, { script, args: a })) as T;
const runAsync = async <T,>(script: string, ...a: unknown[]): Promise<T> => (await wd('POST', `/session/${sid}/execute/async`, { script, args: a })) as T;
const shot = async (name: string) => writeFileSync(join(OUT, `${name}.png`), Buffer.from((await wd('GET', `/session/${sid}/screenshot`)) as string, 'base64'));

/** The frames over `ms`: their count, the gaps' median and 95th, the long ones (> 50 ms). */
const FRAMES = `const [ms, done] = arguments; const t = []; const end = performance.now() + ms;
  (function f(now) { t.push(now); if (now < end) requestAnimationFrame(f); else {
    const g = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b), q = (p) => g[Math.min(g.length - 1, Math.floor(p * g.length))] || 0;
    done({ fps: Math.round((t.length - 1) / (ms / 1000)), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), long: g.filter((x) => x > 50).length }); } })(performance.now());`;

const report: Record<string, unknown> = { when: new Date().toISOString(), device: dev.name, ios, url: URL_, ...report0 };
try {
  for (let i = 0; i < 20 && !sid; i++) {
    try {
      const s = (await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': dev.udid } } })) as { sessionId: string };
      sid = s.sessionId;
    } catch (e) {
      if (i === 19) throw e;
      await sleep(1000);
    }
  }
  // a page of the site that isn't the app first: test mode allowed (`?demo` works only with it, ui-state/testMode.ts),
  // the seed put in, then the page
  await wd('POST', `/session/${sid}/url`, { url: new URL('manifest.webmanifest', URL_).href });
  await run(`localStorage.setItem('e2e.testMode', '1');`);
  const seed = opt('--seed', '');
  if (seed) await run(`for (const [k, v] of Object.entries(arguments[0])) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));`, JSON.parse(readFileSync(seed, 'utf8')));
  if (args.includes('--money')) await moneyShots();
  else {
  const t0 = Date.now();
  await wd('POST', `/session/${sid}/url`, { url: URL_ });
  // the page's errors from here on (the load's own are in its console: the 3D island's loaded() says it came up)
  await run(`window.__iosErrs = []; addEventListener('error', (e) => __iosErrs.push(String(e.message).slice(0, 200))); addEventListener('unhandledrejection', (e) => __iosErrs.push('rejection: ' + String(e.reason).slice(0, 200)));`);
  let loaded = false;
  for (let i = 0; i < 120 && !loaded; i++) {
    loaded = await run<boolean>('return !!(window.__world3d && window.__world3d.loaded());').catch(() => false);
    if (!loaded) await sleep(500);
  }
  report.loadMs = loaded ? Date.now() - t0 : null;
  report.island3d = loaded;
  const boots = Number(opt('--boots', '0'));
  if (loaded && boots > 0) await bootRuns(boots);
  else await measures();
  }
} catch (e) {
  report.failure = String(e);
} finally {
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {});
  driver.kill();
  if (!args.includes('--keep')) execFileSync('xcrun', ['simctl', 'shutdown', dev.udid]);
}

/** `--boots N`: warm launches (the service worker controlling, its caches full: the first load registered it), each
 *  the launch's own clock (world3d/boot.ts, the log's perf.boot) as the island reports it; then their medians. Use a
 *  URL with `checks=0` (no shader checks: docs/ops/perf.md "Measuring"). */
async function bootRuns(n: number) {
  for (let i = 0; i < 60 && !(await run<boolean>('return !!navigator.serviceWorker && !!navigator.serviceWorker.controller;')); i++) {
    if (i % 10 === 9) await wd('POST', `/session/${sid}/url`, { url: URL_ });
    await sleep(1000);
  }
  await sleep(3000);
  const rows: Record<string, number | string | boolean>[] = [];
  for (let i = 0; i < n; i++) {
    await wd('POST', `/session/${sid}/url`, { url: `${URL_}${URL_.includes('?') ? '&' : '?'}boot=${i}` });
    let r: Record<string, number | string | boolean> | null = null;
    for (let k = 0; k < 60 && !r; k++) {
      r = await run<typeof r>('return window.__world3d && window.__world3d.boot ? window.__world3d.boot() : null;').catch(() => null);
      if (!r) await sleep(500);
    }
    if (r) rows.push(r);
    else console.log('no report:', JSON.stringify(await run('const w = window.__world3d; return w ? { loaded: w.loaded(), stats: w.stats(), hidden: document.hidden } : { up: false, hidden: document.hidden };').catch(String)));
    console.log(JSON.stringify(r));
    await sleep(1500);
  }
  const med = (k: string) => {
    const v = rows.map((r) => r[k]);
    return typeof v[0] === 'number' ? (v as number[]).sort((a, b) => a - b)[v.length >> 1] : [...new Set(v)].join('/');
  };
  report.boots = rows;
  report.bootMedian = rows.length ? Object.fromEntries(Object.keys(rows[0]).map((k) => [k, med(k)])) : null;
}

/** A finger's tap at an element's centre (W3C actions, pointerType touch: WebDriver's element click does nothing on
 *  the app's buttons in the Simulator's Safari). */
async function tap(sel: string) {
  const at = await run<[number, number] | null>(`const e = document.querySelector(arguments[0]); if (!e) return null; e.scrollIntoView({ block: 'nearest' });
    const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];`, sel);
  if (!at) throw new Error(`no ${sel} to tap`);
  await wd('POST', `/session/${sid}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [
    { type: 'pointerMove', duration: 0, origin: 'viewport', x: at[0], y: at[1] }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 80 }, { type: 'pointerUp', button: 0 }] }] });
  await wd('DELETE', `/session/${sid}/actions`).catch(() => {});
}
async function until(sel: string, ms = 20000) {
  for (let t = 0; t < ms; t += 250) {
    if (await run<boolean>(`return !!document.querySelector(${JSON.stringify(sel)});`).catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`${sel} never showed`);
}

/** `--money`: お金's pages by touch (the demo's ledger at a pinned day): each one's top, then an add of ¥500 and the
 *  banner it leaves (what it draws, its box, its padding, its type), the status bar's band and the page's ground. */
async function moneyShots() {
  const day = 'date=2026-11-20T12:00';
  const measure = `const b = document.querySelector('.banner[role=status]'), band = document.querySelector('[data-money] .topband'), s = b && getComputedStyle(b), r = b && b.getBoundingClientRect();
    return { banner: b && { text: b.textContent.trim(), cls: b.className, figures: b.querySelectorAll('img, svg, .pebble').length, font: s.fontFamily, padding: s.padding,
      left: Math.round(r.left), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), width: Math.round(r.width) },
      band: band && getComputedStyle(band).height, safeTop: getComputedStyle(document.documentElement).getPropertyValue('--safe-top'),
      html: getComputedStyle(document.documentElement).backgroundColor, viewport: [innerWidth, innerHeight] };`;
  // the form with the keyboard up: the screen's shot, and where its parts sit in the visible part
  const formUp = `const f = document.querySelector('[data-fin-sheet="money.form"]'), vv = visualViewport, r = (s) => { const e = f && f.querySelector(s);
      if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; };
    return { focused: document.activeElement && document.activeElement.getAttribute('data-fin-field'), visible: [Math.round(vv.offsetTop), Math.round(vv.height)],
      scrollY: Math.round(scrollY), header: r('.fsheet__header'), save: r('[data-fin-save]'), amt: r('[data-fin-field="amt"]'), desc: r('[data-fin-field="desc"]'),
      cat: r('[data-fin-field="cat"]'), scrolled: f ? [f.closest('dialog'), ...f.querySelectorAll('*')].filter((n) => n.scrollTop > 0).length : null,
      kbOpen: !!(f && f.closest('dialog[data-kb-open]')) };`;
  const forms: Record<string, unknown> = (report.forms = {});
  const addOne = async (name: string) => {
    await tap('[data-money] [data-fin-add]');
    await until('[data-fin-field="amt"]');
    await sleep(1500);
    execFileSync('xcrun', ['simctl', 'io', dev!.udid, 'screenshot', join(OUT, `${name}-form-kb.png`)], { stdio: 'ignore' });
    const up = await run<{ visible: number[] }>(formUp);
    forms[name] = up;
    // (no keyboard, the Simulator still taking the Mac's keyboard for the phone's: I/O → Keyboard → Toggle Software
    // Keyboard, in its window, the focus kept)
    if (up.visible[1] >= (await run<number>('return document.documentElement.clientHeight;'))) {
      toggleSoftKeyboard();
      await sleep(1500);
      execFileSync('xcrun', ['simctl', 'io', dev!.udid, 'screenshot', join(OUT, `${name}-form-kb-toggled.png`)], { stdio: 'ignore' });
      forms[`${name} (the software keyboard toggled)`] = await run(formUp);
    }
    await run(`const i = document.querySelector('[data-fin-field="amt"]'); i.value = '500'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
    await tap('[data-fin-save]');
    await until('.banner[role=status]');
    await sleep(500);
    await run(`document.activeElement && document.activeElement.blur();`);
    await shot(`${name}-toast`);
    return run(measure);
  };
  await wd('POST', `/session/${sid}/url`, { url: new URL(`money/?demo&${day}`, URL_).href });
  await until('[data-money-app="ready"] [data-money]');
  await sleep(1500);
  await shot('money-top');
  report.money = { top: await run(measure), toast: await addOne('money') };
  await wd('POST', `/session/${sid}/url`, { url: new URL(`?demo&${day}`, URL_).href });
  await until('[data-hud-menu]', 60000);
  await sleep(2500);
  if ((await run<string | null>(`return document.querySelector('[data-hud-menu]').getAttribute('aria-expanded');`)) !== 'true') await tap('[data-hud-menu]');
  await sleep(800);
  await tap('[data-hud-money]');
  await until('dialog[open] [data-money]');
  await sleep(1500);
  await shot('island-money-top');
  report.islandMoney = { top: await run(measure), toast: await addOne('island-money') };
  report.errors = await run('return window.__iosErrs || [];').catch(() => []);
  report.island3d = true; // (its island not measured: the run's success is the shots')
}

async function measures() {
  const then = opt('--then', '');
  if (then) report.then = await run(readFileSync(then, 'utf8'));
  await sleep(3000);
  await shot('island');
  report.idle = await runAsync(FRAMES, 5000);
  report.engine = await run('const s = window.__world3d && window.__world3d.stats(); return s && { fps: s.fps, cpu: s.cpu, gap: s.gap, calls: s.calls, tris: s.tris, dpr: s.dpr, why: s.why };');
  // a scroll up the island (the camera's own pan, as a finger's) and back, its frames meanwhile
  report.scroll = await runAsync(`const done = arguments[0]; const w = window.__world3d; const l = w.limits(); let k = 0;
    const t = []; (function f(now) { t.push(now); k++; w.pan(6); if (k < 150) requestAnimationFrame(f); else {
      const g = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b); done({ fps: Math.round((t.length - 1) / ((t[t.length - 1] - t[0]) / 1000)), p95: +(g[Math.floor(0.95 * g.length)] || 0).toFixed(1), long: g.filter((x) => x > 50).length, camZ: Math.round(w.view().camZ), max: Math.round(l.max) }); } })(performance.now());`);
  await sleep(800);
  await shot('scrolled');
  // けんこう and ごはん over the island (the HUD's buttons): what the island draws meanwhile (none: it pauses), the
  // CSS animations still running anywhere, and the sheet's own scroll (down and back by rAF steps, its frames)
  const quiet = async () => runAsync<{ drawn: number; anims: number }>(`const done = arguments[0]; const w = window.__world3d, f0 = w.stats().frames;
    setTimeout(() => done({ drawn: +((w.stats().frames - f0) / 4).toFixed(1), anims: document.getAnimations().filter((a) => a.playState === 'running').length }), 4000);`);
  const scrollSheet = async (sel: string) => runAsync<{ fps: number; p95: number; long: number }>(`const [sel, done] = arguments; const el = document.querySelector(sel);
    const max = el.scrollHeight - el.clientHeight, t = []; let dir = 1;
    (function f(now) { t.push(now); el.scrollTop += dir * 12; if (el.scrollTop >= max - 1) dir = -1; else if (el.scrollTop <= 0) dir = 1;
      if (now - t[0] < 4000) requestAnimationFrame(f); else { const g = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
        done({ fps: Math.round((t.length - 1) / ((t[t.length - 1] - t[0]) / 1000)), p95: +(g[Math.floor(0.95 * g.length)] || 0).toFixed(1), long: g.filter((x) => x > 50).length }); } })(performance.now());`, sel);
  const waitFor = async (sel: string) => {
    for (let i = 0; i < 40 && !(await run<boolean>(`return !!document.querySelector(${JSON.stringify(sel)});`)); i++) await sleep(250);
    await sleep(1500);
  };
  report.islandIdle = await quiet();
  // the island at rest as the phones' perf.rest has it (a few seconds after a touch, here the scroll): its frames a
  // second, those at the full rate and what asked for them (the engine's fullWhy), over 12 s
  report.rest = await runAsync(`const done = arguments[0]; const w = window.__world3d, a = w.stats(), why0 = { ...a.fullWhy }, t0 = performance.now();
    setTimeout(() => { const b = w.stats(), s = (performance.now() - t0) / 1000, why = {};
      for (const [k, v] of Object.entries(b.fullWhy)) if (v > (why0[k] || 0)) why[k] = v - (why0[k] || 0);
      done({ fps: +((b.frames - a.frames) / s).toFixed(1), full: +((b.full - a.full) / s).toFixed(1), why }); }, 12000);`);
  const sheets: Record<string, unknown> = {};
  await run(`document.querySelector('.hud-health').click();`);
  await waitFor('dialog[open] [data-health-sheet] .health .mc');
  sheets.health1w = { idle: await quiet(), scroll: await scrollSheet('dialog[open] [data-health-sheet]') };
  await shot('health');
  await run(`const s = document.querySelector('dialog[open] select[data-pick=period]'); s.value = 'year'; s.dispatchEvent(new Event('change', { bubbles: true }));`);
  await sleep(1500);
  sheets.health1y = { idle: await quiet(), scroll: await scrollSheet('dialog[open] [data-health-sheet]') };
  await run(`document.querySelector('dialog[open]').close();`);
  await sleep(1500);
  await run(`document.querySelector('.hud-health').click();`);
  await waitFor('dialog[open] [data-kenkou-tab=food]');
  await run(`document.querySelector('dialog[open] [data-kenkou-tab=food]').click();`);
  await waitFor('dialog[open] [data-food-summary]');
  sheets.foodLog = { idle: await quiet(), scroll: await scrollSheet('dialog[open] [data-food-sheet]') };
  await shot('food');
  await run(`document.querySelector('dialog[open] [data-tab=chart]').click();`);
  await sleep(1500);
  sheets.foodChart = { idle: await quiet(), scroll: await scrollSheet('dialog[open] [data-food-sheet]') };
  await run(`document.querySelector('dialog[open]').close();`);
  report.sheets = sheets;
  report.errors = await run('return window.__iosErrs;');
}

writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
const idle = report.idle as { fps: number; p50: number; p95: number; long: number } | undefined;
const scroll = report.scroll as { fps: number; p95: number; long: number } | undefined;
const md = [
  `# iOS Simulator check, ${report.when}`,
  '',
  `${dev.name}, iOS ${ios}, Safari; ${URL_}`,
  '',
  report.bootMedian ? `- warm launches (median of ${(report.boots as unknown[]).length}): ${JSON.stringify(report.bootMedian)}` : '',
  report.money ? '' : `- the 3D island: ${report.island3d ? `up in ${report.loadMs} ms` : 'did not come up'}`,
  idle ? `- idle: ${idle.fps} fps (frame p50 ${idle.p50} ms, p95 ${idle.p95} ms), ${idle.long} long frames in 5 s` : '',
  scroll ? `- scrolling: ${scroll.fps} fps (p95 ${scroll.p95} ms), ${scroll.long} long frames` : '',
  report.islandIdle ? `- the island idle: ${(report.islandIdle as { drawn: number }).drawn} frames/s drawn, ${(report.islandIdle as { anims: number }).anims} CSS animations running` : '',
  report.rest ? `- the island at rest, 12 s: ${(report.rest as { fps: number }).fps} frames/s, ${(report.rest as { full: number }).full} a second at the full rate (${JSON.stringify((report.rest as { why: unknown }).why)})` : '',
  ...Object.entries((report.sheets ?? {}) as Record<string, { idle: { drawn: number; anims: number }; scroll: { fps: number; p95: number; long: number } }>).map(([k, s]) =>
    `- ${k}: the island draws ${s.idle.drawn} frames/s under it, ${s.idle.anims} CSS animations running; its scroll ${s.scroll.fps} fps (p95 ${s.scroll.p95} ms), ${s.scroll.long} long frames`),
  report.money ? `- お金 (/money): ${JSON.stringify(report.money)}\n- お金 (the island's sheet): ${JSON.stringify(report.islandMoney)}\n- the forms, the keyboard up: ${JSON.stringify(report.forms)}` : '',
  `- errors: ${(report.errors as string[] | undefined)?.length ? (report.errors as string[]).join('; ') : 'none'}`,
  report.failure ? `- FAILED: ${report.failure}` : '',
  '',
  report.money ? '![money-top](money-top.png) ![money-toast](money-toast.png) ![island-money-top](island-money-top.png) ![island-money-toast](island-money-toast.png)\n\n![money-form-kb](money-form-kb.png) ![island-money-form-kb](island-money-form-kb.png)'
    : '![island](island.png) ![scrolled](scrolled.png)'
].filter((l) => l !== '').join('\n');
writeFileSync(join(OUT, 'report.md'), md + '\n');
console.log(md);
console.log(`\n${OUT}`);
if (report.failure || !report.island3d) process.exitCode = 1;
