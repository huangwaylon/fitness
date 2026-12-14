// The NH model converters' shared plumbing (docs/world3d-assets.md): the export's folder (NH_MODELS), its folders'
// names, copying a folder's Collada and textures into a scratch dir, cwebp, gltfpack, the short content hash the
// files are versioned by, and the Chrome page a converter's page script (scripts/*-page.js) runs in, served from memory
// with three.js and scripts/nh-page-kit.js (/kit.js). Nothing in the export is run: its files are read by three.js in
// the page.
import type { Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { SUFFIX } from './nh-folders.ts';

const req = createRequire(import.meta.url);

/** `--name=value` from the command line. */
export const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

/** The first 8 hex of a SHA-256: a file's version in its name or its manifest entry. */
export const sha8 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex').slice(0, 8);
export const sha8File = (f: string) => sha8(readFileSync(f));

/** A model `<Model>`'s folder in the export, `<Model>.Nin_NX_NVN`. */
export const F = (model: string) => `${model}${SUFFIX}`;
/** A model's name as the converters take it (a path segment: never `..`). */
export const SAFE = /^[A-Za-z0-9_]+$/;

/** NH_MODELS (~ expanded), the folder of the export's model folders; else the usage and exit 1. */
export function nhRoot(usage: string): string {
  const root = process.env.NH_MODELS?.replace(/^~(?=\/)/, process.env.HOME ?? '~');
  if (!root || !existsSync(root)) {
    console.error(`Set NH_MODELS to the folder of NH model folders (<Model>${SUFFIX}), e.g. NH_MODELS=~/Downloads/Model ${usage}`);
    process.exit(1);
  }
  return root;
}

/** A model folder's .dae and .png files (only those, plain names) into `scratch` once: `variants` takes the numbered
 *  ones too (`mEye_Alb.0.png`), `normals: false` leaves NH's normal maps (`_Nrm`) out. The copy's folder. */
export function copyFolder(root: string, scratch: string, model: string, o: { variants?: boolean; normals?: boolean } = {}): string {
  if (!SAFE.test(model)) throw new Error(`bad model name ${model}`);
  const dst = join(scratch, F(model));
  if (existsSync(dst)) return dst;
  mkdirSync(dst);
  const src = join(root, F(model));
  const name = o.variants ? /^[A-Za-z0-9_]+(\.[0-9]+)?\.(dae|png)$/ : /^[A-Za-z0-9_]+\.(dae|png)$/;
  for (const n of readdirSync(src)) if (name.test(n) && (o.normals !== false || !/_Nrm/.test(n)) && statSync(join(src, n)).isFile()) cpSync(join(src, n), join(dst, n));
  return dst;
}

/** A PNG → WebP as the models' textures are made (`extra`: cwebp's options before the input). */
export const cwebp = (png: string, out: string, q: number, extra: string[] = []) =>
  execFileSync('cwebp', ['-quiet', '-q', String(q), '-alpha_q', '90', '-m', '6', '-sharp_yuv', ...extra, png, '-o', out]);

const GLTFPACK = join(dirname(req.resolve('gltfpack/package.json')), 'cli.js');
/** gltfpack (the dev dependency's wasm CLI) with these arguments. */
export const gltfpack = (args: string[], o: { quiet?: boolean } = {}) => execFileSync('node', [GLTFPACK, ...args], o.quiet ? { stdio: 'pipe' } : {});

const THREE = join(dirname(req.resolve('three')), '..');
const KIT = join(import.meta.dirname, 'nh-page-kit.js');
const MIME: Record<string, string> = { '.js': 'text/javascript', '.png': 'image/png', '.dae': 'model/vnd.collada+xml', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };

/** `rel` inside `root` (a URL's path: never out of it with `..`), else null. */
export const within = (root: string, rel: string) => {
  const f = resolve(root, rel);
  return f.startsWith(root + sep) ? f : null;
};

/** Where a URL path is served from: a folder (a `/prefix/`: inside it only), a file, or a function of the rest. */
type Route = string | ((rel: string) => string | null);

/** `script` in the installed Chrome (GPU on unless `gpu: false`), at http://nh.local/: `/` an import map page (three),
 *  `/page.js` the script, `/kit.js` nh-page-kit.js, `/three/` three.js, and `routes`; a .ts file type-stripped, a .glb
 *  through `glb` when given; `consoleErrors`: the page's console errors printed too. Resolves once the page sets
 *  window.ready. */
export async function openConverterPage(script: string, o: { routes?: Record<string, Route>; gpu?: boolean; style?: string; viewport?: { width: number; height: number }; glb?: (bytes: Uint8Array) => Uint8Array; consoleErrors?: boolean } = {}): Promise<{ browser: Browser; page: Page }> {
  // (Playwright loaded here: the packers that only take sha8 never load it)
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', ...(o.gpu === false ? {} : { args: ['--enable-gpu', '--ignore-gpu-blocklist'] }) });
  const page = await browser.newPage(o.viewport ? { viewport: o.viewport } : {});
  page.on('pageerror', (e) => console.error('[page]', e.message));
  if (o.consoleErrors) page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
  // (#lib/: the app's src/lib, for an app module a page imports that imports one of its own: poses.ts's math.ts)
  const routes: Record<string, Route> = { '/page.js': script, '/kit.js': KIT, '/three/': THREE, '/lib/': join(import.meta.dirname, '..', 'src', 'lib'), ...o.routes };
  await page.route('http://nh.local/**', (route) => {
    const u = decodeURIComponent(new URL(route.request().url()).pathname);
    if (u === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/","#lib/":"/lib/"}}</script>${o.style ? `<style>${o.style}</style>` : ''}<script type="module" src="/page.js"></script>` });
    let f: string | null = null;
    for (const [k, r] of Object.entries(routes))
      if (k.endsWith('/') ? u.startsWith(k) : u === k) {
        f = typeof r === 'function' ? r(u.slice(k.length)) : k.endsWith('/') ? within(r, u.slice(k.length)) : r;
        break;
      }
    if (!f || !existsSync(f)) return route.fulfill({ status: 404, body: '' });
    if (f.endsWith('.ts')) return route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(readFileSync(f, 'utf8')) });
    const body = o.glb && f.endsWith('.glb') ? Buffer.from(o.glb(new Uint8Array(readFileSync(f)))) : readFileSync(f);
    return route.fulfill({ body, contentType: MIME[extname(f)] ?? 'application/octet-stream' });
  });
  await page.goto('http://nh.local/');
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  return { browser, page };
}
