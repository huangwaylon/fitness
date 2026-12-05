// お金の管理's e2e (money-desk*.spec.ts; components/finance/desk/, docs/finance.md "The desktop"): the desk at 1440×900
// with a mouse on a record of its own (e2e/record.ts: the relay's real code) seeded with made-up money, and the
// table's locators. No randomness: amounts and splits from the index.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import type { Who } from './relay.ts';

export const DESK = { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 } as const;
export const CATS = ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Other'];
const DESCS = ['スーパー', 'カフェ', 'ドラッグストア', '電車', '家賃', '日用品', 'パン屋', '映画'];
/** The live rows the seed shows (36 entries and a settlement; one deleted hidden). */
export const SEEDED = 37;

/** The seed's entry `i` (0…35): Sep–Nov 2026, B paid every third. */
export function seeded(i: number) {
  const m = 9 + Math.floor(i / 12), day = 1 + ((i * 7) % 28);
  return {
    id: `e2e-${String(i).padStart(2, '0')}`, k: 'x', d: `2026-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    amt: 300 + ((i * 1370) % 9000), payer: i % 3 ? 'A' : 'B', ps: [5000, 6000, 7000][i % 3], desc: DESCS[i % DESCS.length], cat: CATS[i % CATS.length]
  } as const;
}

export type Rec = ReturnType<typeof newRecord>;

/** Made-up money: the 36 entries, a settlement and one deleted row, a template and the config. */
function seed(rec: Rec): void {
  rec.event('A', 'fin_c', { id: 'cfg', cats: CATS, split: { A: 5000, B: 5000 }, notes: ['ランチ', 'コンビニ'] });
  for (let i = 0; i < 36; i++) expect(rec.event(seeded(i).payer, 'fin_e', { ...seeded(i) }).ok).toBe(true);
  rec.event('B', 'fin_e', { id: 'e2e-settle', k: 's', d: '2026-10-31', amt: 5000, payer: 'B', ps: 0, desc: '精算', cat: '' });
  rec.event('A', 'fin_e', { id: 'e2e-gone', k: 'x', d: '2026-10-05', amt: 999, payer: 'A', ps: 5000, desc: '二重', cat: 'Other', del: Date.parse('2026-10-06T00:00:00Z') });
  rec.event('A', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 90000, ps: null, months: [], day: 27, from: '2026-09', to: null });
}

/** The desk open as `who` on a seeded record (`more`: rows added first, `rows` the table's count then; `query` the
 *  URL's; `edit`: Edit pressed, the grid open to changes). */
export async function openDesk(page: Page, context: BrowserContext, o: { who?: Who; more?: (rec: Rec) => void; rows?: number; query?: string; edit?: boolean } = {}) {
  const rec = newRecord();
  seed(rec);
  o.more?.(rec);
  await rec.pair(context, o.who ?? 'A');
  await page.goto(`money/${o.query ?? ''}`);
  if (o.who !== 'G') await expect(table(page)).toHaveAttribute('data-rows', String(o.rows ?? SEEDED));
  if (o.edit) await editMode(page);
  return rec;
}

/** Edit pressed (the grid's view only by default: docs/finance.md "The desktop"), the keys back on the cursor cell. */
export async function editMode(page: Page): Promise<void> {
  await page.locator('[data-desk-editmode]').click();
  await expect(table(page)).toHaveAttribute('data-editable', 'true');
  await expect(page.locator('[data-desk-table] [data-c][tabindex="0"]')).toBeFocused();
}

export const table = (page: Page) => page.locator('[data-desk-table]');
export const row = (page: Page, id: string) => page.locator(`[data-desk-table] [data-id="${id}"]`);
export const cell = (page: Page, id: string, col: string) => row(page, id).locator(`[data-col="${col}"]`);
export const editor = (page: Page) => page.locator('[data-desk-edit]');
export const toast = (page: Page) => page.locator('[data-desk-toast]');
export const balance = async (page: Page) => Number(await page.locator('[data-desk-balance]').getAttribute('data-desk-balance'));
export const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

/** The window back after 31 s away (focus): the desk reads what changed since (deskStore refreshBack: none within
 *  30 s). The device clock moved on, not waited for. */
export async function backLater(page: Page): Promise<void> {
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 31_000;
    window.dispatchEvent(new Event('focus'));
  });
}

export async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` });
}
