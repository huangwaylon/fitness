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

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** SvelteKit's `$app/env`, `$app/paths` and the app's log (lib/sync/log.ts, by its resolved file: a relative import of
 *  it too) swapped for src/pub/shims.ts. */
const SHIMS = here('src/pub/shims.ts');
/** components/hiking/open.svelte.ts (the trips' day lines import the app's トレイル sheet opener) swapped for src/pub/hikingOpen.ts. */
const HIKING_OPEN = here('src/pub/hikingOpen.ts');
/** lib/sound/sound.svelte.ts (the kit's cues: Sheet, NavButton's sfx) swapped for src/pub/soundOff.ts: no sound here. */
const SOUND_OFF = here('src/pub/soundOff.ts');
/** The static files the viewer has (copied in: staticCopy; the umeway workflow's sparse checkout the same). */
const STATIC_DIRS = ['travel', 'hiking'];
/** Each module stood in for, by its resolved file. */
const STAND_INS: [RegExp, string][] = [
  [/\/src\/lib\/sync\/log\.ts$/, SHIMS],
  [/\/src\/lib\/components\/hiking\/open\.svelte\.ts$/, HIKING_OPEN],
  [/\/src\/lib\/sound\/sound\.svelte\.ts$/, SOUND_OFF]
];
const standIns: Plugin = {
  name: 'pub-stand-ins',
  enforce: 'pre',
  async resolveId(source, importer, opts) {
    if (source === '$app/env' || source === '$app/paths') return SHIMS;
    if (!importer || importer === SHIMS) return null;
    const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
    const id = r?.id.split('?')[0] ?? '';
    // (the umeway workflow checks out static/ but STATIC_DIRS: a module reaching another of its files builds here and
    // fails there, as K.K.'s list did on 2026-12-08; refused here alike)
    const off = /\/app\/static\/([^/]+)\//.exec(id)?.[1];
    if (off && !STATIC_DIRS.includes(off)) this.error(`${importer.replace(/.*\/app\//, '')} imports static/${off}/, outside the viewer's files (vite.pub.config.ts STATIC_DIRS, the umeway checkout): stand it in`);
    return STAND_INS.find(([re]) => re.test(id))?.[1] ?? null;
  }
};

/** The static files the viewer's pages ask for by URL (staticUrl: the trips' photos, the trails' tracks and pictures),
 *  copied into the build at their paths; nothing else of static/ (the island's art, rooms and sounds). */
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
  plugins: [standIns, staticCopy, svelte({ configFile: false })],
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
