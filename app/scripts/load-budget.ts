// The first load's budget, after scripts/headers.ts (npm run build runs it): what build-pages/index.html loads before
// the island can paint (its scripts, modulepreloads and stylesheets: the root layout's and the island page's, the
// static imports of each) ≤ FIRST_JS / FIRST_CSS gzipped; none of it three.js, MapLibre nor a feature's sheet (each
// lazy: imported when opened); and the service worker's install-time precache (service-worker/caches.ts precachable)
// ≤ PRECACHE_FILES files and PRECACHE bytes. Bytes only, no timing (docs/ops/testing.md): deterministic per build. Over a
// cap the build fails: make what grew lazy, or raise the cap here with the reason. Each hard cap sits ≥ 4 % over what
// the build measures (a few KB of drift is no red gate); the island's first JS has a soft target too (FIRST_JS_SOFT, a
// warning: launch speed itself is judged from the phones' perf.boot).
// Sized by CI's zlib: off it (a Mac's Homebrew Node), it runs itself again under Node 24 (CI's), npx's cached copy
// (`npx -y node@24` fetches one, once).
//   node scripts/load-budget.ts
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { precachable } from '../src/service-worker/caches.ts';
import { SHARDS } from '../src/lib/english/catalog.ts';

/** Node 24's binary as npx keeps it (~/.npm/_npx/<hash>/node_modules/node, the newest 24.x), else fetched by
 *  `npx -y node@24` (~50 MB, once: a cached run costs nothing, npx's own registry check ~3 s); null offline. */
const node24 = (): string | null => {
  const npx = join(homedir(), '.npm/_npx');
  const found = (existsSync(npx) ? readdirSync(npx) : []).flatMap((h) => {
    try {
      const v = (JSON.parse(readFileSync(join(npx, h, 'node_modules/node/package.json'), 'utf8')) as { version: string }).version;
      const bin = join(npx, h, 'node_modules/node/bin/node');
      return v.startsWith('24.') && existsSync(bin) ? [{ v: v.split('.').map(Number), bin }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => b.v[1] - a.v[1] || b.v[2] - a.v[2]);
  if (found.length) return found[0].bin;
  const r = spawnSync('npx', ['-y', 'node@24', '-p', 'process.execPath'], { encoding: 'utf8', timeout: 180_000 });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
};
// (once: the run under Node 24 never runs itself again, whatever its zlib says. Node 24.24's bundled zlib is `1.4-…`,
// not `motley`: on mbp3, 2026-12-10, each run re-ran itself under the same binary, hundreds deep, load 600)
const ON_24 = process.version.startsWith('v24.');
if (!ON_24 && !/motley/.test(process.versions.zlib ?? '') && !process.env.LOAD_BUDGET_RERUN) {
  const bin = node24();
  if (bin) {
    console.log(`load-budget: zlib ${process.versions.zlib}, not CI's: under Node 24 (${bin.replace(homedir(), '~')})`);
    const r = spawnSync(bin, [import.meta.filename, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, LOAD_BUDGET_RERUN: '1' } });
    if (r.status !== null) process.exit(r.status);
  }
}

const APP = join(import.meta.dirname, '..');
const BUILD = join(APP, 'build-pages');
const MANIFEST = join(APP, '.svelte-kit/output/client/.vite/manifest.json');
/** The first load's caps (gzipped) and the install-time precache's. Why each is what it is: `git log -p` on this file.
 *  (Gzipped as CI gzips: Node's own builds bundle Chromium's zlib (`1.3.x-motley`), which comes out ~0.4 % larger than
 *  a Mac's Homebrew Node on the system's zlib 1.2.12, ~1.5 KB of the first load. On any other zlib each size is scaled
 *  by ZLIB_SCALE, so a local run fails where CI would, when no Node 24 is to be had (offline, before npx fetched one);
 *  else the run above is under Node 24, CI's numbers exactly.) */
// (360 on 2026-12-05: the bare pages' first loads lost the island's figures, log and copy (お金 146 → 104.5 KB), and
// Rolldown split the modules then shared by fewer pages into more, smaller chunks, ~5 KB of chunk overhead. 355 again
// on 12-07: the rooms' seat shapes out of the first load (tent/seats-own.json, ~3 KB) and homes.json slimmed:
// 355.6 → 351.9 KB. 12-08: CI's 355.0 (the 共有 opener's preload list), 349.5 with the lazy imports' preload lists
// leaving out what their chunk has loaded (vite.config.ts preloadSkipLoaded, ~5.5 KB))
// (2026-12-10, the limits audit: 370 hard, 355 the soft target; the CSS 70 → 32, ~24 measured, so it catches a regression;
// the precache by its file count, what an install's launch pays per entry, ≤ 600 (563), and 4.5 MiB (3.52): an update
// copies unchanged chunks, so the bytes are a fresh install's only)
const FIRST_JS = 370 * 1024;
const FIRST_JS_SOFT = 355 * 1024;
const FIRST_CSS = 32 * 1024;
const PRECACHE = 4.5 * 1024 * 1024;
const PRECACHE_FILES = 600;
/** English Study's sheet chunk with the library's index. */
const ENGLISH_SHEET = 80 * 1024;
/** ジム's page (/gym, build-pages/gym.html: the LINE menu's link, LINE's browser, cold, no service worker, often on
 *  mobile data): its JS and CSS, and the fonts it draws with (its own Zen Maru Gothic, styles/fonts-gym.css, and
 *  Fredoka's two), on the wire. */
const GYM_FIRST_JS = 153 * 1024;
const GYM_FIRST_CSS = 21 * 1024;
const GYM_FONTS = 170 * 1024;
/** お金's own app (/money/, build-pages/money/index.html: its own home-screen app, docs/finance.md): its first load's
 *  JS and CSS, and what a fresh container fetches whole (its shell, that first load, the fonts it draws with, its
 *  manifest: service-worker/money.ts's list, money/precache.json, and the worker's script, on the wire), never
 *  the island's precache. The JS: the bare root layout alone (Kit, Svelte, the app's i18n and toasts) was 116.5 KB of
 *  it on 2026-11-28 with a placeholder page (/gym's is ~153); お金's whole UI with its queue and copy came to 145.3 (the
 *  kit's Sheet, Lazy and bars ~8, its own ~21: the form and the pairing are chunks of their own, precached), so 147.
 *  2026-12-05: 104.5 (CI's Node ~105), so 107: the toasts' and the error page's figures (ui/islandKit.svelte.ts), the log
 *  (sync/logLite.ts) and the island's copy (i18n/island.ts) out of every bare page's first load. */
// (112 on 2026-12-10: 106.1 measured, 0.8 % headroom; the ≥ 4 % rule)
const MONEY_FIRST_JS = 112 * 1024;
const MONEY_FIRST_CSS = 21 * 1024;
const MONEY_FRESH = 300 * 1024;
/** フレーズ's deck files (lib/english/catalog.ts SHARDS), each gzipped at most. */
const ENGLISH_SHARD = 32 * 1024;
/** Chunks the first load never holds (vite's manifest: a chunk's `name`, or its source). A module the lazy features import
 *  statically too is a shared chunk, keyed by its file, not its source: by its name (`critters`: world/critters.ts, the
 *  critters' tables; the first load has world/critterBits.ts, the catch line imports the tables for its caption). */
const LAZY_NAMES = ['three.module', 'critters'];
const LAZY_SOURCES = [
  'src/lib/components/world3d/Island3D.svelte', 'src/lib/components/travel/TravelSheet.svelte', 'src/lib/components/hiking/HikingSheet.svelte',
  'src/lib/components/wedding/WeddingSheet.svelte', 'src/lib/components/health/HealthSheet.svelte', 'src/lib/components/places/PlacesSheet.svelte',
  'src/lib/components/food/FoodScan.svelte', 'src/lib/scan/decode.ts', 'src/lib/sugoroku/board3d/engine.ts',
  // the sound's player and engine (sound.svelte.ts loads them: at launch with a setting on, else at the first tap)
  'src/lib/sound/player.svelte.ts',
  // the look's part table (store/partTable.svelte.ts: asked for at launch, off the first load)
  'src/lib/contract/partIds.json',
  // the editor's 川の道 (and layout/riverPath.ts with it), imported as the tool opens
  'src/lib/components/editor/RiverTool.svelte',
  // the scene's taps, balloons and board (IslandScene asks for them beside the 3D island's chunk; the phrase balloon and
  // picker share a chunk with others, no manifest key of their own)
  'src/lib/components/island/SceneTaps.svelte', 'src/lib/components/island/Talk.svelte', 'src/lib/components/board/Board.svelte',
  // お金's sheet (a member's tile; the /money app has its own entry)
  'src/lib/components/finance/MoneySheet.svelte'
];

/** 1 on CI's zlib (Node's bundled one); else (no Node 24 to run under) a little over the ~0.4 % it gzips larger. */
const ZLIB_SCALE = ON_24 || /motley/.test(process.versions.zlib ?? '') ? 1 : 1.005;
/** Bytes gzipped, as CI's zlib would size them. */
const gzLen = (b: Buffer | string): number => Math.ceil(gzipSync(b).length * ZLIB_SCALE);
const base = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
const html = readFileSync(join(BUILD, 'index.html'), 'utf8');
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const fail: string[] = [];

// the first load: index.html's own files and, transitively, their static imports (a chunk's import names a stable key:
// index.html's import map gives its file, scripts/headers.ts)
const importMap = JSON.parse(/<script type="importmap">([^<]*)<\/script>/.exec(html)?.[1] ?? '{"imports":{}}') as { imports: Record<string, string> };
/** A page's first load: its own files and their static imports. */
const firstOf = (page: string): Set<string> => closure([...page.matchAll(/(?:href|src)="([^"]+\.(?:js|css))"/g)].map((m) => m[1].slice(base.length + 1)));
/** Files and, transitively, their static imports. */
function closure(queue: string[]): Set<string> {
  const seen = new Set<string>();
  while (queue.length) {
    const f = queue.shift()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (!f.endsWith('.js')) continue;
    const dir = f.slice(0, f.lastIndexOf('/') + 1);
    for (const m of readFileSync(join(BUILD, f), 'utf8').matchAll(/(?:import|from)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) {
      const at = new URL(m[1], `http://x${base}/${dir}`).pathname;
      queue.push((importMap.imports[at] ?? at).slice(base.length + 1));
    }
  }
  return seen;
}
/** Its JS and CSS, gzipped. */
function sizes(files: Set<string>): { js: number; css: number } {
  let js = 0, css = 0;
  for (const f of files) {
    const n = gzLen(readFileSync(join(BUILD, f)));
    if (f.endsWith('.css')) css += n;
    else js += n;
  }
  return { js, css };
}
const first = firstOf(html);
const { js, css } = sizes(first);
if (js > FIRST_JS) fail.push(`the first load's JS is ${kb(js)} gzipped (≤ ${kb(FIRST_JS)})`);
if (css > FIRST_CSS) fail.push(`the first load's CSS is ${kb(css)} gzipped (≤ ${kb(FIRST_CSS)})`);
// ジム's page (build-pages/gym.html): the root layout bare and the page, no app shell, no island
const gymFirst = firstOf(readFileSync(join(BUILD, 'gym.html'), 'utf8'));
const gym = sizes(gymFirst);
if (gym.js > GYM_FIRST_JS) fail.push(`/gym's first load's JS is ${kb(gym.js)} gzipped (≤ ${kb(GYM_FIRST_JS)})`);
if (gym.css > GYM_FIRST_CSS) fail.push(`/gym's first load's CSS is ${kb(gym.css)} gzipped (≤ ${kb(GYM_FIRST_CSS)})`);
for (const f of gymFirst) if (/\/(maplibre|three\.module|AppShell)\./.test(f)) fail.push(`${f} is in /gym's first load`);
// its fonts: the faces its CSS draws it with, its own Zen Maru Gothic first (--font-zmg) and Fredoka's (the numbers'),
// not the app's six (kana, 常用, extra: a character outside its own only)
const gymCss = [...gymFirst].filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(BUILD, f), 'utf8')).join('\n');
if (!/--font-zmg:\s*["']?Zen Maru Gothic Gym["']?,/.test(gymCss)) fail.push("/gym's CSS doesn't put its own Zen Maru Gothic first (--font-zmg: styles/fonts-gym.css)");
const gymFaces = [...gymCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((b) => /font-family:\s*["']?(Zen Maru Gothic Gym|Fredoka)["']?;/.test(b));
const gymFonts = new Set(gymFaces.flatMap((b) => [...b.matchAll(/url\(\.\/([^)]+\.woff2)\)/g)].map((m) => m[1])));
if (gymFonts.size !== 4) fail.push(`/gym draws with ${gymFonts.size} font files, not 4 (its own two weights, Fredoka's two)`);
const gymFontBytes = [...gymFonts].reduce((n, f) => n + statSync(join(BUILD, '_app/immutable/assets', f)).size, 0);
if (gymFontBytes > GYM_FONTS) fail.push(`/gym's fonts are ${kb(gymFontBytes)} (≤ ${kb(GYM_FONTS)})`);

// お金's own app (build-pages/money/index.html): the root layout bare and its page, no app shell, no island, no map
const moneyHtml = readFileSync(join(BUILD, 'money', 'index.html'), 'utf8');
const moneyFirst = firstOf(moneyHtml);
const money = sizes(moneyFirst);
if (money.js > MONEY_FIRST_JS) fail.push(`/money's first load's JS is ${kb(money.js)} gzipped (≤ ${kb(MONEY_FIRST_JS)})`);
if (money.css > MONEY_FIRST_CSS) fail.push(`/money's first load's CSS is ${kb(money.css)} gzipped (≤ ${kb(MONEY_FIRST_CSS)})`);
// (by its JS: Kit's root stylesheet is a shared CSS chunk Vite names Island3D.*.css, in every page's first load, /gym's too)
for (const f of moneyFirst) if (/\/(maplibre|three\.module|AppShell|Island3D)\.[\w-]+\.js$/.test(f)) fail.push(`${f} is in /money's first load`);
// (the desk, its import and rules: a chunk of its own, loaded on a wide window; never the phone's or the island's)
for (const f of [...moneyFirst, ...first]) if (/\/DeskApp\.[\w-]+\.js$/.test(f)) fail.push(`${f} (the desk's chunk) is in a first load`);
if (!moneyHtml.includes('/money/manifest.webmanifest') || moneyHtml.includes('href="/manifest.webmanifest"')) fail.push("money/index.html doesn't link お金's own manifest alone");
// a fresh container: everything its worker's list names (its first load must be in it), on the wire
const moneyList = JSON.parse(readFileSync(join(BUILD, 'money', 'precache.json'), 'utf8')) as string[];
for (const f of moneyFirst) if (!moneyList.includes(f)) fail.push(`${f} (/money's first load) isn't in money/precache.json`);
if (moneyList.some((f) => /zen-maru-gothic-[57]00-(kana|joyo|extra)\./.test(f))) fail.push("money/precache.json holds the app's six Zen Maru Gothic files");
const wire = (f: string) => {
  const b = readFileSync(join(BUILD, f.endsWith('/') ? `${f}index.html` : f));
  return /\.(js|css|json|html|svg|webmanifest)$|\/$/.test(f) ? gzLen(b) : b.length;
};
// (and the list itself, and the worker's script: the one service-worker.js, the island's code in it too)
const moneyFresh = moneyList.reduce((n, f) => n + wire(f), 0) + wire('money/precache.json') + wire('service-worker.js');
if (moneyFresh > MONEY_FRESH) fail.push(`a fresh /money container fetches ${kb(moneyFresh)} (≤ ${kb(MONEY_FRESH)})`);

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, { file: string; name?: string; imports?: string[]; assets?: string[] }>;
for (const name of LAZY_NAMES) {
  const c = Object.values(manifest).find((x) => x.name === name);
  if (!c) fail.push(`no ${name} chunk in the build`);
  else if (first.has(c.file)) fail.push(`${name} is in the first load (it must stay lazy)`);
}
for (const src of LAZY_SOURCES) {
  const c = manifest[src];
  if (!c) fail.push(`no ${src} chunk in the build (it must stay lazy)`);
  else if (first.has(c.file)) fail.push(`${src} is in the first load (it must stay lazy)`);
}
for (const f of first) if (/\/maplibre\./.test(f)) fail.push(`${f} (MapLibre) is in the first load`);
// nor the maps' data (vite.config.ts names every map engine's chunk maplibre.*, above): by what only it holds, the
// places' store (its '/places/sync') and the basemap's style (its tile host); chunks shared with the island would
// carry them in unnamed
for (const [what, mark] of [["the places' store", '/places/sync'], ["the basemap's style", 'tiles.openfreemap.org']]) {
  for (const f of first) if (f.endsWith('.js') && readFileSync(join(BUILD, f), 'utf8').includes(mark)) fail.push(`${f} (${what}) is in the first load`);
}

// what a phone may never open (the English catalogs, the wedding board, ごはん's scanner, すごろく's word lists:
// vite.config.ts feature-names): carried
const feats = readdirSync(join(BUILD, '_app/immutable/chunks')).filter((f) => /^(en|en-[\w-]+|wedding|scan|sg|fin|museum|editor)\./.test(f)).map((f) => `_app/immutable/chunks/${f}`);
for (const f of feats) if (first.has(f) || precachable(f)) fail.push(`${f} (a feature carried once used) is in the first load or the precache`);

// English Study: its banks are files fetched on use (caches.ts isEnglishData), never precached; its sheet's chunk holds
// the library's index, which grows with the clips (~41 KB gzipped at 1,000), so it's capped
const banks = readdirSync(join(BUILD, 'english/c'));
if (!banks.length) fail.push('no English Study banks in build-pages/english/c/');
for (const b of banks) if (precachable(`english/c/${b}`)) fail.push(`english/c/${b} (an English Study bank) is precachable`);
// フレーズ's deck: SHARDS files, never precached, each ≤ ENGLISH_SHARD (past it: raise SHARDS, a constant)
const deck = readdirSync(join(BUILD, 'english/p'));
if (deck.length !== SHARDS) fail.push(`build-pages/english/p/ has ${deck.length} deck files, not ${SHARDS}`);
let deckGz = 0;
for (const f of deck) {
  const gz = gzLen(readFileSync(join(BUILD, 'english/p', f)));
  deckGz = Math.max(deckGz, gz);
  if (precachable(`english/p/${f}`)) fail.push(`english/p/${f} (a フレーズ deck file) is precachable`);
  if (gz > ENGLISH_SHARD) fail.push(`english/p/${f} is ${kb(gz)} gzipped (≤ ${kb(ENGLISH_SHARD)}: raise catalog.ts SHARDS)`);
}
const englishSheet = manifest['src/lib/english/components/EnglishSheet.svelte'];
const englishGz = englishSheet ? gzLen(readFileSync(join(BUILD, englishSheet.file))) : 0;
if (!englishSheet) fail.push('no English Study sheet chunk in the build');
else if (englishGz > ENGLISH_SHEET) fail.push(`English Study's sheet chunk is ${kb(englishGz)} gzipped (≤ ${kb(ENGLISH_SHEET)}: its banks bundled?)`);

// 保存した場所's search lexicon (lib/places/facets.ts loadLexicon): kinds.ts's table and romaji.ts's gazetteer, as
// hashed assets fetched when the sheet opens, never in the first load nor precached (caches.ts isFeatureChunk).
const PLACES_KINDS = 24 * 1024, PLACES_GAZETTEER = 32 * 1024;
const assetDir = join(BUILD, '_app/immutable/assets');
for (const [name, cap] of [['places-kinds', PLACES_KINDS], ['places-gazetteer', PLACES_GAZETTEER]] as const) {
  const f = readdirSync(assetDir).find((x) => x.startsWith(`${name}.`) && x.endsWith('.json'));
  if (!f) {
    fail.push(`no ${name} asset in the build`);
    continue;
  }
  const path = `_app/immutable/assets/${f}`, gz = gzLen(readFileSync(join(assetDir, f)));
  if (gz > cap) fail.push(`${path} is ${kb(gz)} gzipped (≤ ${kb(cap)})`);
  if (first.has(path) || precachable(path)) fail.push(`${path} (the places' search ${name}) is in the first load or the precache`);
}

// the precache: what the worker fetches at install (its index.html and its own script aside; the bare pages' shells,
// gym.html, is no file of Kit's: never precached)
let pre = 0, preFiles = 0;
const walk = (d: string) => {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const r = relative(BUILD, p);
      if (/^(index|404|s|gym)\.html$|^money\/(index\.html|precache\.json)$|^_headers$|^service-worker\.js$/.test(r) || !precachable(r)) continue;
      const b = readFileSync(p);
      pre += /\.(js|css|json|html|svg|webmanifest)$/.test(r) ? gzLen(b) : b.length;
      preFiles++;
    }
  }
};
walk(BUILD);
if (pre > PRECACHE) fail.push(`the precache is ${kb(pre)} on the wire (≤ ${kb(PRECACHE)})`);
if (preFiles > PRECACHE_FILES) fail.push(`the precache is ${preFiles} files (≤ ${PRECACHE_FILES})`);

if (ZLIB_SCALE !== 1) console.log(`load-budget: zlib ${process.versions.zlib}, not CI's, and no Node 24 (npx -y node@24 fetches it): sizes scaled ×${ZLIB_SCALE}`);
console.log(`first load (gzipped): JS ${kb(js)}, CSS ${kb(css)}, ${first.size} files, index.html ${kb(gzLen(html))} (its import map); /gym JS ${kb(gym.js)}, CSS ${kb(gym.css)}, fonts ${kb(gymFontBytes)}; /money JS ${kb(money.js)}, CSS ${kb(money.css)}, a fresh container ${kb(moneyFresh)} (${moneyList.length} files); precache ${preFiles} files, ${(pre / 1048576).toFixed(2)} MB on the wire; English Study's sheet ${kb(englishGz)}, ${banks.length} banks, ${deck.length} deck files ≤ ${kb(deckGz)}`);
if (js > FIRST_JS_SOFT && js <= FIRST_JS) console.log(`load-budget: warn: the first load's JS is ${kb(js)} gzipped, past the ${kb(FIRST_JS_SOFT)} target (≤ ${kb(FIRST_JS)} fails): make something lazy soon`);
if (fail.length) {
  console.error(`load-budget: ${fail.join('; ')}`);
  process.exit(1);
}
