// Renders お金's own app's icons (its manifest's and the apple-touch-icon: static/money/) from design/icon/money.svg (a
// がま口 purse in the leaf greens on the app's cream, never ベル's gold bell) with Playwright + the installed Chrome, at
// exact pixel sizes, opaque (iOS fills transparency with black). The purse sits inside the maskable 80 % circle, so
// icon-512 is listed as `any` and `maskable`. Usage (from app/): node scripts/money-icons.ts (commit them; needs ffmpeg, as icons.ts).
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const APP = join(import.meta.dirname, '..');
const OUT = join(APP, 'static', 'money');
const svg = 'data:image/svg+xml;base64,' + readFileSync(join(APP, 'design', 'icon', 'money.svg')).toString('base64');

const browser = await chromium.launch({ channel: 'chrome' });
for (const px of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;overflow:hidden"><img src="${svg}" style="display:block;width:${px}px;height:${px}px"></body></html>`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  const png = join(OUT, `icon-${px}.png`), full = `${png}.full.png`;
  await page.screenshot({ path: full, omitBackground: false });
  await page.close();
  // flat colours: 256 of them, no dither (as icons.ts's icon-192)
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', full, '-vf', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none', '-compression_level', '100', png]);
  rmSync(full);
  console.log(`static/money/icon-${px}.png`);
}
await browser.close();
