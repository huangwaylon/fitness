// A contact sheet of the island's converted NH models (docs/world3d-assets.md "Validation"): every model of
// src/lib/components/world3d/assets.json at its world scale beside an 80u villager card, at the island's 30° pitch,
// a close-up in each cell's corner, one sheet per kind, to /tmp/world3d-assets/sheet-<kind>-<n>.png.
//
// Usage (from app/): node scripts/world3d-sheet.ts [-- --only=bug,fish] [-- --dir=<GLB folder> --s=5.4] [-- --garden] [-- --night]
// (--garden: world3d/garden.json's pack members, a sheet a pack)
// Needs Google Chrome (Playwright's channel 'chrome'). Reads only the repo's own files.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withWebps } from './glb-webp.ts';
import { arg, openConverterPage } from './nh.ts';

const APP = join(import.meta.dirname, '..');
const W3D = join(APP, 'static', 'room', 'world3d');
const OUT = '/tmp/world3d-assets';
const only = (arg('only') ?? '').split(',').filter(Boolean);
const night = process.argv.includes('--night');
const PER = 30;

interface Item { url: string; label: string; s: number; anchor?: string; night?: boolean; node?: string }
const groups = new Map<string, Item[]>();
const roots: [string, string][] = [];
const route = (prefix: string, root: string) => roots.push([prefix, root]);
const dir = arg('dir');
if (dir) {
  const root = resolve(dir);
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.glb') ? [join(d, e.name)] : []));
  groups.set('probe', walk(root).map((f) => ({ url: `/probe/${f.slice(root.length + 1)}`, label: f.slice(root.length + 1), s: Number(arg('s') ?? 3), anchor: arg('anchor'), night })));
  route('/probe/', root);
} else if (process.argv.includes('--garden')) {
  // the garden's (world3d/garden.json): each pack's members, one cell each, at NH's furniture scale
  const G = JSON.parse(readFileSync(join(APP, 'src', 'lib', 'components', 'world3d', 'garden.json'), 'utf8')) as { models: Record<string, { kb: number; pack: string }> };
  for (const [name, m] of Object.entries(G.models)) {
    const id = name.slice(name.lastIndexOf('/') + 1), cat = m.pack.slice(m.pack.lastIndexOf('/') + 1);
    if (only.length && !only.some((o) => id.includes(o) || cat.includes(o))) continue;
    (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push({ url: `/w3d/${m.pack}.glb`, node: id, label: `${id} ${m.kb}KB`, s: 3, night: night || undefined });
  }
  route('/w3d/', W3D);
} else {
  const A = JSON.parse(readFileSync(join(APP, 'src', 'lib', 'components', 'world3d', 'assets.json'), 'utf8')) as {
    models: Record<string, { kb: number }>; keys: Record<string, { m: string; cat: string; s: number; anchor: string; lit?: number }>;
  };
  const seen = new Set<string>();
  for (const [key, k] of Object.entries(A.keys)) {
    if (only.length && !only.includes(k.cat)) continue;
    // one cell a model (a flower's colours: one cell each, they're separate models)
    const id = `${k.m}|${k.s}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const list = groups.get(k.cat) ?? groups.set(k.cat, []).get(k.cat)!;
    list.push({ url: `/w3d/${k.m}.glb`, label: `${key.replace(/^[a-z]+\//, '')} ${A.models[k.m]?.kb ?? '?'}KB`, s: k.s, anchor: k.anchor, night: night || undefined });
  }
  route('/w3d/', W3D);
}

const PAGE = join(import.meta.dirname, 'world3d-sheet-page.js');
// (an island model with its WebPs back in: three's own loader draws them)
const { browser, page } = await openConverterPage(PAGE, {
  viewport: { width: 400, height: 400 },
  routes: { '/villager.webp': join(APP, 'static', 'art', 'villagers', 'raymond.webp'), ...Object.fromEntries(roots) },
  glb: (b) => withWebps(b, join(APP, 'static', 'room', 'tex'))
});
page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
mkdirSync(OUT, { recursive: true });
for (const [cat, items] of groups) {
  for (let p = 0; p * PER < items.length; p++) {
    const part = items.slice(p * PER, (p + 1) * PER);
    const url = await page.evaluate((o) => (window as unknown as { sheet: (o: unknown) => Promise<string> }).sheet(o), {
      items: part, villager: '/villager.webp', cols: 6, title: `${cat} ${p + 1}/${Math.ceil(items.length / PER)} — each beside an 80u villager card, at world scale (inset: close-up)`
    });
    const file = join(OUT, `sheet-${cat}${night ? '-night' : ''}-${p + 1}.png`);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file);
  }
}
await browser.close();
