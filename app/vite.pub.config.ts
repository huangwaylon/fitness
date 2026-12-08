// The friends' viewer (docs/sharing.md "The viewer"): its own static build, not the app's (`npm run build:pub` →
// build-pub/, served at https://umeway.github.io/ by the umeway repo's workflow, docs/ops/umeway-publish.yml): a
// `trips` share's trips pages and a `trails` share's trails.
// Plain Vite + Svelte (no SvelteKit, no service worker), its entry src/pub/index.html; the app's hiking and map
// components and tokens reused as they are, with SvelteKit's `$app/env`, `$app/paths` and the app's log stood in for
// (src/pub/shims.ts: the viewer has no relay, no log, no deploys to reload for). MapLibre only in the 地図 tab's chunk.
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SHARE_GUIDE_FIELDS } from './src/lib/contract/share.ts';
import { TRAILS } from './src/lib/hiking/trails.ts';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** SvelteKit's `$app/env`, `$app/paths` and the app's log (lib/sync/log.ts, by its resolved file: a relative import of
 *  it too) swapped for src/pub/shims.ts. */
const SHIMS = here('src/pub/shims.ts');
/** components/hiking/open.svelte.ts (the trips' day lines import the app's トレイル sheet opener) swapped for src/pub/hikingOpen.ts. */
const HIKING_OPEN = here('src/pub/hikingOpen.ts');
const standIns: Plugin = {
  name: 'pub-stand-ins',
  enforce: 'pre',
  async resolveId(source, importer, opts) {
    if (source === '$app/env' || source === '$app/paths') return SHIMS;
    if (!importer || importer === SHIMS) return null;
    const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
    const id = r?.id.split('?')[0] ?? '';
    return /\/src\/lib\/sync\/log\.ts$/.test(id) ? SHIMS : /\/src\/lib\/components\/hiking\/open\.svelte\.ts$/.test(id) ? HIKING_OPEN : null;
  }
};

/** The guide (lib/hiking/trails.ts) as the viewer has it: each trail's SHARE_GUIDE_FIELDS alone, never its YAMAP `plan`
 *  or `walked` (src/pub/share.ts reads TRAILS only; another of the module's exports asked for fails the build). */
const TRAILS_TS = here('src/lib/hiking/trails.ts');
const guideOnly: Plugin = {
  name: 'pub-guide-only',
  load(id) {
    if (id.split('?')[0] !== TRAILS_TS) return null;
    const keep = new Set<string>(SHARE_GUIDE_FIELDS);
    return `export const TRAILS = ${JSON.stringify(TRAILS.map((t) => Object.fromEntries(Object.entries(t).filter(([k]) => keep.has(k)))))};`;
  }
};

/** The static files the viewer's pages ask for by URL (staticUrl: the trips' photos, the trails' tracks and pictures),
 *  copied into the build at their paths; nothing else of static/ (the island's art, rooms and sounds). */
const STATIC_DIRS = ['travel', 'hiking'];
const staticCopy: Plugin = {
  name: 'pub-static',
  apply: 'build',
  writeBundle(opts) {
    for (const d of STATIC_DIRS) cpSync(here(`static/${d}`), `${opts.dir}/${d}`, { recursive: true });
  }
};

export default defineConfig({
  root: here('src/pub'),
  base: '/',
  publicDir: false,
  envDir: here('.'),
  plugins: [standIns, guideOnly, staticCopy, svelte({ configFile: false })],
  define: { __APP_BUILD__: JSON.stringify('pub'), __SEATS_V__: JSON.stringify('') },
  worker: { format: 'es' },
  build: {
    outDir: here('build-pub'),
    emptyOutDir: true,
    target: ['safari17', 'ios17'],
    // (every asset a file of our own origin: the CSP's default-src 'self'; no inline preload script)
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
    // (MapLibre's own chunk, the 地図 tab's: ~1 MB, ~290 KB gz, never in the first load)
    chunkSizeWarningLimit: 1200
  }
});
