// The runtime player (src/lib/components/player3d) drawn in headless Chrome off the app's own modules (type-stripped)
// and the converted parts (static/room/player): A and B in their states, faces and a swap, as PNGs in /tmp/player3d/.
// A look at it before the phone (rendering is judged on the iOS Simulator; this is the quick one).
// Usage (from app/): [E2E_PORT=5196] [CHECK_ENGINE=webkit] node design/avatar/player3d/check.ts [--hair ['{"hairColor":"#d8b070"}']]
//   --hair: every hairstyle on A's look (or over it, a look's fields as JSON), front, side and back: /tmp/player3d/hairs.png
import { chromium, webkit } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', '..');
const OUT = '/tmp/player3d';
mkdirSync(OUT, { recursive: true });
// the app's own dev server (its modules as Vite serves them: the aliases, the JSON, SvelteKit's), or CHECK_URL's
const PORT = Number(process.env.E2E_PORT ?? 5196);
const vite = process.env.CHECK_URL ? null : spawn('npx', ['vite', 'dev', '--port', String(PORT), '--strictPort'], { cwd: APP, stdio: ['ignore', 'pipe', 'inherit'] });
const BASE = process.env.CHECK_URL ?? `http://localhost:${PORT}`;
if (vite) await new Promise<void>((ok, no) => {
  vite.stdout!.on('data', (d: Buffer) => d.toString().includes('Local:') && ok());
  vite.on('exit', (c) => no(new Error(`vite exited ${c}`)));
});
// (CHECK_ENGINE=webkit: Playwright's WebKit, the phones' engine, its KTX2s as a phone's)
const browser = process.env.CHECK_ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.error('[page]', e.message));
page.on('console', (m) => console.log('[page]', m.text()));
// (a plain page on the server's origin, for its modules)
await page.goto(`${BASE}/manifest.webmanifest`);
// (inline: Vite serves src/ and node_modules/, not design/; its 'three' the copy the app's modules import, as Vite
// names it in them)
const three = /from "(\/node_modules\/\.vite\/deps\/three\.js[^"]*)"/.exec(await (await fetch(`${BASE}/src/lib/components/player3d/player3d.ts`)).text())?.[1];
if (!three) throw new Error('three: not found in the served player3d.ts');
const PAGE = readFileSync(join(import.meta.dirname, 'check-page.js'), 'utf8').replace("from 'three'", `from '${three}'`);
await page.setContent(`<!doctype html><style>body{margin:0}</style><script type="module">${PAGE}</script>`);
await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready, null, { timeout: 120000 });
const hairAt = process.argv.indexOf('--hair'), over = hairAt > 0 && process.argv[hairAt + 1] ? JSON.parse(process.argv[hairAt + 1]) : {};
type Run = { run: () => Promise<Record<string, string>>; hairs: (o: object) => Promise<Record<string, string>> };
const shots = await page.evaluate((o) => (o ? (window as unknown as Run).hairs(o) : (window as unknown as Run).run()), hairAt > 0 ? over : null);
for (const [k, v] of Object.entries(shots)) {
  writeFileSync(join(OUT, `${k}.png`), Buffer.from(v.split(',')[1], 'base64'));
  console.log('wrote', join(OUT, `${k}.png`));
}
await browser.close();
vite?.kill();
