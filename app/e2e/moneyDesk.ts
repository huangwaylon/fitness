// お金の管理's e2e (money-desk*.spec.ts; components/finance/desk/, docs/finance.md "The desktop"): the desk at 1440×900
// with a mouse on a record of its own (e2e/record.ts: the relay's real code) seeded with made-up money, and the
// table's locators. No randomness: amounts and splits from the index.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import type { Who } from './relay.ts';

export const DESK = { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 } as const;
export const CATS = ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Other'];
const DESCS = ['スーパー', 'カフェ', 'ドラッグストア', '電車', '家賃', '日用品', 'パン屋', '映画'];
/** The seed's entry `i` (0…35): Sep–Nov 2026, B paid every third. */
export function seeded(i: number) {
  const m = 9 + Math.floor(i / 12), day = 1 + ((i * 7) % 28);
  return {
    id: `e2e-${String(i).padStart(2, '0')}`, k: 'x', d: `2026-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    amt: 300 + ((i * 1370) % 9000), payer: i % 3 ? 'A' : 'B', ps: [5000, 6000, 7000][i % 3], desc: DESCS[i % DESCS.length], cat: CATS[i % CATS.length]
  } as const;
}

export type Rec = ReturnType<typeof newRecord>;

/** The seed's entries: the 36, a settlement and one deleted row (each sent by its payer). */
const ENTRIES: readonly (Record<string, unknown> & { payer: Who; del?: number })[] = [
  ...Array.from({ length: 36 }, (_, i) => seeded(i)),
  { id: 'e2e-settle', k: 's', d: '2026-10-31', amt: 5000, payer: 'B', ps: 0, desc: '精算', cat: '' },
  { id: 'e2e-gone', k: 'x', d: '2026-10-05', amt: 999, payer: 'A', ps: 5000, desc: '二重', cat: 'Other', del: Date.parse('2026-10-06T00:00:00Z') }
];
/** The live rows the seed shows (its entries but the deleted one). */
export const SEEDED = ENTRIES.filter((e) => e.del === undefined).length;

/** Made-up money: the entries, a template and the config. */
function seed(rec: Rec): void {
  rec.event('A', 'fin_c', { id: 'cfg', cats: CATS, split: { A: 5000, B: 5000 }, notes: ['ランチ', 'コンビニ'] });
  for (const e of ENTRIES) expect(rec.event(e.payer, 'fin_e', { ...e }).ok).toBe(true);
  rec.event('A', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 90000, ps: null, months: [], day: 27, from: '2026-09', to: null });
}

/** The desk open as `who` on a seeded record (`more`: rows added first, `rows` the table's count then; `query` the
 *  URL's; `edit`: Edit pressed, the grid open to changes; `clock`: the device clock Playwright's, running, so a test
 *  moves it on (backLater)). */
export async function openDesk(page: Page, context: BrowserContext, o: { who?: Who; more?: (rec: Rec) => void; rows?: number; query?: string; edit?: boolean; clock?: boolean } = {}) {
  const rec = newRecord();
  seed(rec);
  o.more?.(rec);
  // (before the pairing's device clock, which takes the Date it finds: Playwright's then)
  if (o.clock) await page.clock.install();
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
 *  30 s). The device clock (openDesk's `clock`) moved on, not waited for; the table's sends answered first (the jump
 *  fires due timers: a send's own timeout would cut one still in flight). */
export async function backLater(page: Page): Promise<void> {
  await expect(page.locator('[data-desk-saving]')).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

export async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` });
}

/** A statement line: `[YYYY-MM-DD, memo (the 摘要), signed yen (out < 0), balance after, 参考情報?]`. */
export type BankLine = readonly [string, string, number, number, string?];

/** A made-up Sony statement in FutsuRireki.csv's columns. */
export function sonyCsv(lines: readonly BankLine[]): string {
  const day = (d: string) => `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日`;
  const row = (cells: readonly (string | number)[]) => cells.map((c) => `"${c}"`).join(',');
  const head = row(['取引日', '摘要', '参考情報', '通貨', '預入額', '引出額', '差引残高']);
  return [head, ...lines.map(([d, memo, yen, bal, info = '']) => row([day(d), memo, info, 'JPY', yen > 0 ? `${yen}.0` : '', yen < 0 ? `${-yen}.0` : '', `${bal}.0`]))].join('\r\n') + '\r\n';
}

let SJIS: Map<string, number[]> | null = null;
/** A text in Shift_JIS, as the bank's export is (the table read back from the decoder: Node ships no encoder). */
export function sjis(text: string): Buffer {
  if (!SJIS) {
    const map = new Map<string, number[]>(), dec = new TextDecoder('shift_jis');
    for (let b = 0xa1; b <= 0xdf; b++) map.set(dec.decode(new Uint8Array([b])), [b]);
    for (let a = 0x81; a <= 0xfc; a++) {
      if (a > 0x9f && a < 0xe0) continue;
      for (let b = 0x40; b <= 0xfc; b++) {
        const c = dec.decode(new Uint8Array([a, b]));
        if (b !== 0x7f && [...c].length === 1 && c !== '�' && !map.has(c)) map.set(c, [a, b]);
      }
    }
    SJIS = map;
  }
  const out: number[] = [];
  for (const c of text) {
    const bytes = c.charCodeAt(0) < 0x80 ? [c.charCodeAt(0)] : SJIS.get(c);
    if (!bytes) throw new Error(`not in Shift_JIS: ${c}`);
    out.push(...bytes);
  }
  return Buffer.from(out);
}

/** A Sony statement chosen on the import as its Shift_JIS file (Start over first when one is open). */
export async function dropStatement(page: Page, lines: readonly BankLine[], name = 'FutsuRireki.csv'): Promise<void> {
  if (await page.locator('[data-imp-reset]').isVisible()) await page.locator('[data-imp-reset]').click();
  await page.locator('[data-imp-file]').setInputFiles({ name, mimeType: 'text/csv', buffer: sjis(sonyCsv(lines)) });
  await expect(page.locator('[data-imp-enc]')).toHaveAttribute('data-imp-enc', 'converted from Shift_JIS');
  await expect(page.locator('[data-imp-acct]')).toHaveValue('sony');
}
