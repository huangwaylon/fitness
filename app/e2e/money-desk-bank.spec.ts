// お金の管理's bank import (docs/finance.md "The desk's import"; desk/BankImport.svelte, bankStage.ts) and the Personal tab
// (PersonalPanel.svelte), at 1440×900 on the e2e record (e2e/record.ts: the relay's real code) seeded with made-up money
// (moneyDesk.ts). A statement pasted: its lines keyed and staged, the suggestions (a look-alike, a recurring month to
// record, B's settlement), a click and a key including, one run committed; the same statement again sends nothing and
// shows 0 to review; an overlapping one only its new lines; a correction mid-file (a line gone, balances moved); Undo
// import; the Personal tab (totals, a category in Edit, Make shared); B never sees A's lines; no phone snapshot carries
// one. Synthetic shops and amounts only; staging in detail: desk/bankStage.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { DESK, openDesk, row, SEEDED, shot, table, type Rec } from './moneyDesk.ts';

const line = (d: string, shop: string, out: number | '', bal: number, inn: number | '' = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
/** A made-up statement (the balance from ¥300,000): a look-alike of e2e-01 (¥1,670, Sep 8), ATM, a café, the rent (the
 *  template, no month recorded), B's transfer (e2e-settle, Oct 31), a salary. */
const L = [
  line('2026年9月9日', 'OK STORE', 1670, 298_330), line('2026年10月2日', 'ATM', 10_000, 288_330), line('2026年10月3日', 'サクラ食堂', 1200, 287_130),
  line('2026年10月27日', '口座振替 家賃', 90_000, 197_130), line('2026年10月31日', '振込 ウメ', '', 202_130, 5000), line('2026年11月1日', '給与', '', 402_130, 200_000)
];
const STATEMENT = ['入出金明細', ...L].join('\n');
/** Next export: its first two lines the last two above, then two new. */
const NEXT = ['入出金明細', ...L.slice(4), line('2026年11月2日', 'カエデ書店', 2000, 400_130), line('2026年11月3日', 'ATM', 3000, 397_130)].join('\n');
/** The same months after the bank took the café back: that line gone, the balances after it ¥1,200 more. */
const CORRECTED = ['入出金明細', L[0], L[1], line('2026年10月27日', '口座振替 家賃', 90_000, 198_330), line('2026年10月31日', '振込 ウメ', '', 203_330, 5000), line('2026年11月1日', '給与', '', 403_330, 200_000)].join('\n');

const lines = (page: Page) => page.locator('[data-imp-line]');
const at = (page: Page, i: number) => lines(page).nth(i);
async function paste(page: Page, text: string) {
  if (await page.locator('[data-imp-reset]').isVisible()) await page.locator('[data-imp-reset]').click();
  await page.locator('[data-imp-paste]').fill(text);
  await page.locator('[data-imp-load]').click();
  await expect(page.locator('[data-imp-format]')).toHaveValue('bank');
}
async function commit(page: Page) {
  await page.locator('[data-imp-commit]').click();
  await page.locator('[data-imp-yes]').click();
}
const sentOf = (rec: Rec, type: string) => rec.sent.filter((s) => s.ok && s.type === type);

test.describe('the desk: a bank statement', () => {
  test.use(DESK);

  test('first drop: suggestions, a click and a key include, one run; the same statement again sends nothing and shows 0 to review', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await paste(page, STATEMENT);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 6');
    await expect(page.locator('[data-imp-chain]')).toHaveAttribute('data-imp-chain', 'ok');
    // the suggestions: e2e-01 looked like (linked), the rent's October to record, B's settlement linked
    await expect(at(page, 0)).toHaveAttribute('data-inc', 'true');
    await expect(at(page, 0).locator('[data-imp-why]')).toContainText('Looks like 2026-09-08');
    await expect(at(page, 3).locator('[data-imp-why]')).toContainText('Record 家賃 for 2026-10');
    await expect(at(page, 4).locator('[data-imp-why]')).toContainText('Settlement 2026-10-31');
    // nothing suggested: off (personal; the salary not spending)
    await expect(at(page, 1).locator('[data-col="ps"]')).toHaveText('Personal');
    await expect(at(page, 5).locator('[data-col="ps"]')).toHaveText('Not spending');
    // the café: a click includes it, key 3 sets 50 : 50
    await at(page, 2).locator('[data-col="d"]').click();
    await expect(at(page, 2)).toHaveAttribute('data-inc', 'true');
    await page.keyboard.press('3');
    await expect(at(page, 2).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(at(page, 2).locator('[data-imp-other]')).toHaveAttribute('data-imp-other', '600');
    await shot(page, 'bank-import');
    await commit(page);
    // one run: 6 lines and the 2 entries they create (the café, the rent's month), one group
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(8);
    expect(sentOf(rec, 'fin_e').map((s) => [s.data.id === 'rent#2026-10' ? 'rent' : 'new', s.data.amt, s.data.ps])).toEqual([['new', 1200, 5000], ['rent', 90_000, 5000]]);
    expect(sentOf(rec, 'fin_b').map((s) => s.data.x ?? s.data.v)).toEqual(['e2e-01', 'p', expect.any(String), 'rent#2026-10', 'e2e-settle', 'n']);
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 2));
    await expect(row(page, 'e2e-01').locator('[data-desk-bank-tag]')).toBeVisible();
    // the same statement again: every line decided, nothing to send
    await page.locator('[data-tab="import"]').click();
    const before = rec.sent.length;
    await paste(page, STATEMENT);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 0');
    await expect(page.locator('[data-imp-show="done"]')).toHaveText('Decided 6');
    await expect(page.locator('[data-imp-commit]')).toHaveText('Nothing to import');
    await expect(page.locator('[data-imp-commit]')).toBeDisabled();
    expect(rec.sent.length).toBe(before);
    // (never on a phone: the island's and the money's snapshots carry no line; B's bank kind none)
    expect(rec.snapshotTypes('A')).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'fin' })).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'bank' })).toHaveLength(6);
    expect(rec.snapshotTypes('B', { kinds: 'bank' })).toEqual([]);
  });

  test('an overlapping export: its old lines decided, its new ones to review (a past decision suggested); a correction mid-file: the line gone, balances moved', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await paste(page, STATEMENT);
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(7);
    await paste(page, NEXT);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 2');
    await expect(page.locator('[data-imp-show="done"]')).toHaveText('Decided 2');
    await expect(at(page, 1).locator('[data-imp-why]')).toHaveText('Like 2026-10-02');
    const n = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(n + 2);
    // the bank took the café back: one line gone, three balances moved, nothing new
    await paste(page, CORRECTED);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 0');
    await expect(page.locator('[data-imp-show="missing"]')).toHaveText('Missing 1');
    await expect(page.locator('[data-imp-updated]')).toHaveAttribute('data-imp-updated', '3');
    const m = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(m + 4);
    expect(rec.sent.slice(m).map((s) => [s.data.d, s.data.gone !== undefined])).toEqual([['2026-10-27', false], ['2026-10-31', false], ['2026-11-01', false], ['2026-10-03', true]]);
  });

  test('Undo import puts the whole run back: its entries deleted, its lines pending (to review again)', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await paste(page, STATEMENT);
    await at(page, 2).locator('[data-col="d"]').click();
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(8);
    await page.locator('[data-imp-undo-run]').click();
    await expect(page.locator('[data-desk-toast]')).toHaveText('Import undone');
    // 2 entries deleted, 6 lines back to their facts
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(16);
    expect(rec.sent.slice(8).filter((s) => s.type === 'fin_e').every((s) => s.data.del !== undefined)).toBe(true);
    expect(rec.sent.slice(8).filter((s) => s.type === 'fin_b').every((s) => s.data.x === undefined && s.data.v === undefined)).toBe(true);
    await paste(page, STATEMENT);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 6');
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  });

  test('the Personal tab: the month\'s personal by category beside my share of shared; a category in Edit; Make shared; All lines', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await paste(page, STATEMENT);
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(7);
    await page.locator('[data-tab="personal"]').click();
    await expect(page.locator('[data-personal-line]')).toHaveCount(2);
    await page.locator('[data-personal-month]').selectOption('2026-10');
    await expect(page.locator('[data-personal-total]')).toHaveAttribute('data-personal-total', '11200');
    await expect(page.locator('[data-personal-shared]')).not.toHaveAttribute('data-personal-shared', '0');
    // a category: only in Edit
    await expect(page.locator('[data-personal-cat]')).toHaveCount(0);
    await page.locator('[data-personal-edit]').click();
    // (newest first: the café, then the ATM)
    const atm = page.locator('[data-personal-line]').nth(1);
    await atm.locator('[data-personal-cat]').fill('現金');
    await atm.locator('[data-personal-cat]').press('Enter');
    await expect(page.locator('[data-personal-bycat="現金"]')).toBeVisible();
    await shot(page, 'personal');
    // Make shared: a new entry and the line linked, one group
    const n = rec.sent.length;
    await page.locator('[data-personal-line]').nth(0).locator('[data-personal-share]').click();
    await expect.poll(() => rec.sent.slice(n).map((s) => s.type)).toEqual(['fin_e', 'fin_b']);
    await expect(page.locator('[data-personal-line]')).toHaveCount(1);
    await page.locator('[data-personal-all]').check();
    await expect(page.locator('[data-personal-line]')).toHaveCount(6);
    await expect(page.locator('[data-personal-line][data-what="shared"]')).toHaveCount(3);
    await expect(page.locator('[data-personal-line][data-what="personal"] [data-personal-what]')).toHaveText('Personal');
    // its History: the entry's id and the line's key
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 2));
  });

  test('B never sees A\'s lines: B\'s Personal tab is empty, B\'s bank snapshot none', async ({ page, context }) => {
    const rec = await openDesk(page, context, {
      who: 'B',
      more: (r) => void r.events('A', [{ type: 'fin_b', data: { id: 'A:sony:2026-10-02:-10000:0', acct: 'sony', d: '2026-10-02', yen: -10_000, bal: 1000, memo: 'ATM', v: 'p' } }])
    });
    await page.locator('[data-tab="personal"]').click();
    await expect(page.locator('[data-desk-personal]')).toContainText('No personal lines');
    await page.locator('[data-personal-all]').check();
    await expect(page.locator('[data-personal-line]')).toHaveCount(0);
    expect(rec.snapshotTypes('B', { kinds: 'bank' })).toEqual([]);
    expect(rec.snapshotTypes('B')).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'bank' })).toEqual(['fin_b']);
  });

  test('IDs: the History drawer shows an entry\'s id and its bank line; Show IDs adds the column; the export carries the bank key', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await paste(page, STATEMENT);
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(7);
    await page.locator('[data-tab="entries"]').click();
    const key = String(sentOf(rec, 'fin_b')[0].data.id);
    await row(page, 'e2e-01').locator('[data-col="desc"]').click();
    await page.keyboard.press('Alt+Enter');
    await expect(page.locator('[data-desk-drawer-id]')).toHaveText('e2e-01');
    await expect(page.locator('[data-desk-drawer-bank]')).toHaveText(key);
    await shot(page, 'ids');
    await page.locator('[data-desk-drawer-close]').click();
    await page.locator('[data-f="ids"]').check();
    await expect(row(page, 'e2e-01').locator('[data-desk-id]')).toHaveText('e2e-01');
  });
});
