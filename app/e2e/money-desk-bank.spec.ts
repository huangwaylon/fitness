// お金の管理's bank import (docs/finance.md "The desk's import"; desk/ImportPanel.svelte, BankImport.svelte, lib/finance/import/)
// and the Bank tab (BankPanel.svelte, bankTab.ts), at 1440×900 on the e2e record (e2e/record.ts: the relay's real code)
// seeded with made-up money (moneyDesk.ts). MADE-UP statements chosen as Shift_JIS files (FutsuRireki.csv's
// columns). One path a feature, checking the wiring (a drop, the views' counts, a click, what's sent): the first drop
// (suggestions never ticked, each a click away; a click and a key including; one run; the same file again sends
// nothing), an overlap and a correction, a tail that doesn't lead in, a same-day shift (a new entry waits on the old),
// a refund, a settlement to うめ, Undo import, every memo shape shown clean, the Bank tab, the bank's renames, B never
// seeing A's lines, IDs. What staging decides (the chain, the precedence, refunds' running totals, renames, an account
// that leaves lines out) is lib/finance/import/stage.test.ts's; the Bank tab's logic bankTab.test.ts's.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { bankKey } from '../src/lib/contract/bankKey.ts';
import { balance, DESK, dropStatement, openDesk, row, SEEDED, shot, table, type BankLine, type Rec } from './moneyDesk.ts';

/** A's Sony line's key (contract/bankKey.ts): its day, signed yen and order among the same day and yen. */
const key = (d: string, yen: number, n = 0) => bankKey('A', 'sony', d, yen, n);

/** A made-up statement (the balance from ¥300,000): a look-alike of e2e-01 (¥1,670, Sep 8), ATM, a café, the rent (the
 *  template, no month recorded), B's transfer (e2e-settle, Oct 31), a salary. */
const L: BankLine[] = [
  ['2026-09-09', 'OK STORE', -1670, 298_330], ['2026-10-02', 'ATM', -10_000, 288_330], ['2026-10-03', 'サクラ食堂', -1200, 287_130],
  ['2026-10-27', '口座振替 家賃', -90_000, 197_130], ['2026-10-31', '振込 ウメ', 5000, 202_130], ['2026-11-01', '給与', 200_000, 402_130]
];
/** Next export: its first two lines the last two above, then two new. */
const NEXT: BankLine[] = [...L.slice(4), ['2026-11-02', 'カエデ書店', -2000, 400_130], ['2026-11-03', 'ATM', -3000, 397_130]];
/** The same months after the bank took the café back: that line gone, the balances after it ¥1,200 more (NEXT's
 *  too, else the file's last wouldn't lead into them). */
const CORRECTED_ALL: BankLine[] = [L[0], L[1], ['2026-10-27', '口座振替 家賃', -90_000, 198_330], ['2026-10-31', '振込 ウメ', 5000, 203_330], ['2026-11-01', '給与', 200_000, 403_330],
  ['2026-11-02', 'カエデ書店', -2000, 401_330], ['2026-11-03', 'ATM', -3000, 398_330]];

/** Every memo shape of the bank's (bankMemo.ts), made-up shops: U+3000 in the Visa prefix, a padded one with no approval
 *  number, a digit-led shop, contactless, Rakuten Pay, a romanized name; a 参考情報 on the salary. */
const W = '\u3000';
const SHAPES: BankLine[] = [
  ['2026-11-01', `Visaデビット 01${W}482913${W}ミドリ食堂 中目黒店`, -1200, 298_800], ['2026-11-01', `Visaデビット 01${W}104752${W}ツバキ亭 恵比寿西口店/NFC`, -2400, 296_400],
  ['2026-11-02', `Visaデビット 01${W}551020${W}EXAMPLE.CO.JP`, -3300, 293_100], ['2026-11-02', `Visaデビット 01${W}551021${W}KAEDE CAFE/NFC`, -480, 292_620],
  ['2026-11-03', `Visaデビット 01${W}        ${W}EXAMPLE.CO.JP`, -990, 291_630], ['2026-11-03', `Visaデビット 01${W}300118${W}0770アオバ薬局 池袋Part2店`, -1500, 290_130],
  ['2026-11-04', `Visaデビット 01${W}777001${W}ラクテンペイ${W}サクラ書房`, -800, 289_330], ['2026-11-05', `振込${W}ﾔﾏﾀﾞ ﾀﾛｳ`, 10_000, 299_330],
  ['2026-11-06', `給与振込${W}ｶ)ﾚｲｼｮｳｼﾞ`, 200_000, 499_330, 'NOVEMBER'], ['2026-11-07', 'ﾗｸﾃﾝｶ-ﾄﾞｻ-ﾋﾞｽ', -5000, 494_330], ['2026-11-08', 'ﾃﾞﾋﾞﾂﾄﾘﾖｳｷﾔﾂｼﾕﾊﾞﾂｸ', 120, 494_450],
  ['2026-11-09', `カード${W}セブンATM`, -10_000, 484_450], ['2026-11-10', '円リッチプログラム利息特典', 3, 484_453], ['2026-11-10', '決算利息', 2, 484_455]
];
const CLEAN = ['ミドリ食堂 中目黒店', 'ツバキ亭 恵比寿西口店', 'EXAMPLE.CO.JP', 'KAEDE CAFE', 'EXAMPLE.CO.JP', '0770アオバ薬局 池袋Part2店', 'サクラ書房', '振込 ヤマダ タロウ',
  '給与振込 カ)レイショウジ · NOVEMBER', 'ラクテンカ-ドサ-ビス', 'デビツトリヨウキヤツシユバツク', 'カード セブンATM', '円リッチプログラム利息特典', '決算利息'];

const lines = (page: Page) => page.locator('[data-imp-line]');
const at = (page: Page, i: number) => lines(page).nth(i);
/** A suggestion accepted (the line included as it readied). */
async function accept(page: Page, ...is: number[]) {
  for (const i of is) {
    await at(page, i).locator('[data-imp-accept]').click();
    await expect(at(page, i)).toHaveAttribute('data-inc', 'true');
  }
}
async function commit(page: Page) {
  await page.locator('[data-imp-commit]').click();
  await page.locator('[data-imp-yes]').click();
}
const sentOf = (rec: Rec, type: string) => rec.sent.filter((s) => s.ok && s.type === type);
const okN = (rec: Rec) => rec.sent.filter((s) => s.ok).length;
async function importTab(page: Page, context: BrowserContext, more?: (rec: Rec) => void, rows?: number) {
  const rec = await openDesk(page, context, { more, rows });
  await page.locator('[data-tab="import"]').click();
  return rec;
}

test.describe('the desk: a bank statement', () => {
  test.use(DESK);

  test('first drop: suggestions never ticked, each accepted by a click; a click and a key include, one run; the same statement again sends nothing and shows 0 to review', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 6');
    await expect(page.locator('[data-imp-chain]')).toHaveAttribute('data-imp-chain', 'ok');
    await expect(page.locator('[data-imp-summary]')).toHaveText('6 lines, 2026-09-09 – 2026-11-01: 6 new');
    // the account's months: Sep to Nov, each with new lines
    await expect(page.locator('[data-imp-months] [data-month]')).toHaveCount(3);
    await expect(page.locator('[data-month="2026-10"]')).toHaveAttribute('data-cover', 'new');
    // the suggestions, none ticked: e2e-01 looked like (to link), the rent's October to record, B's settlement to link
    await expect(page.locator('[data-imp-line][data-inc="true"]')).toHaveCount(0);
    await expect(page.locator('[data-imp-show="in"]')).toHaveText('Included 0');
    await expect(at(page, 0)).toHaveAttribute('data-offer', 'link');
    await expect(at(page, 0).locator('[data-imp-why]')).toContainText('Looks like 2026-09-08');
    await expect(at(page, 3)).toHaveAttribute('data-offer', 'recur');
    await expect(at(page, 3).locator('[data-imp-why]')).toContainText('Record 家賃 for 2026-10');
    await expect(at(page, 4).locator('[data-imp-why]')).toContainText('Settlement 2026-10-31');
    await expect(at(page, 0).locator('[data-col="ps"]')).toHaveText('Personal');
    // each a click away
    await accept(page, 0, 3, 4);
    await expect(at(page, 0).locator('[data-col="ps"]')).toHaveText('Linked');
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
    // one run: 6 lines and the 2 entries they create (the café, the rent's month)
    await expect.poll(() => okN(rec)).toBe(8);
    expect(sentOf(rec, 'fin_e').map((s) => [s.data.id === 'rent#2026-10' ? 'rent' : 'new', s.data.amt, s.data.ps])).toEqual([['new', 1200, 5000], ['rent', 90_000, 5000]]);
    expect(sentOf(rec, 'fin_b').map((s) => s.data.x ?? s.data.v)).toEqual(['e2e-01', 'p', expect.any(String), 'rent#2026-10', 'e2e-settle', 'n']);
    // (the lines' keys readable, their memos as printed)
    expect(sentOf(rec, 'fin_b').map((s) => [s.data.id, s.data.memo]).slice(0, 2)).toEqual([[key('2026-09-09', -1670), 'OK STORE'], [key('2026-10-02', -10_000), 'ATM']]);
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 2));
    await expect(row(page, 'e2e-01').locator('[data-desk-bank-tag]')).toBeVisible();
    // the same statement again: every line decided, nothing to send
    await page.locator('[data-tab="import"]').click();
    const before = rec.sent.length;
    await dropStatement(page, L);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 0');
    await expect(page.locator('[data-imp-show="done"]')).toHaveText('Decided 6');
    await expect(page.locator('[data-month="2026-10"]')).toHaveAttribute('data-cover', 'file');
    await expect(page.locator('[data-imp-commit]')).toHaveText('Nothing to import');
    await expect(page.locator('[data-imp-commit]')).toBeDisabled();
    expect(rec.sent.length).toBe(before);
    // (never on a phone: the island's and the money's snapshots carry no line; B's bank kind none)
    expect(rec.snapshotTypes('A')).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'fin' })).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'bank' })).toHaveLength(6);
    expect(rec.snapshotTypes('B', { kinds: 'bank' })).toEqual([]);
  });

  test('an overlapping export: only its new lines sent; a correction mid-file: the line gone, the balances moved', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(6);
    await dropStatement(page, NEXT);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 2');
    await expect(page.locator('[data-imp-show="done"]')).toHaveText('Decided 2');
    const n = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(n + 2);
    // the bank took the café back: one line gone, five balances moved, nothing new
    await dropStatement(page, CORRECTED_ALL);
    await expect(page.locator('[data-imp-show="missing"]')).toHaveText('Missing 1');
    await expect(page.locator('[data-imp-updated]')).toHaveAttribute('data-imp-updated', '5');
    const m = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(m + 6);
    expect(rec.sent.slice(m).filter((s) => s.data.gone !== undefined).map((s) => s.data.id)).toEqual([key('2026-10-03', -1200)]);
  });

  test('the chain: a file that doesn\'t lead into the lines stored after it is shown as a break, its lines still go in', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(6);
    // an older export (August) whose last balance doesn't lead into Sep 9's (a line between never imported)
    await dropStatement(page, [['2026-08-20', 'パン', -500, 300_500], ['2026-08-25', 'パン', -500, 300_000], ['2026-09-01', 'パン', -500, 299_500]]);
    await expect(page.locator('[data-imp-chain]')).toHaveAttribute('data-imp-chain', 'tail');
    await expect(page.locator('[data-imp-break]')).toBeVisible();
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 3');
    const n = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(n + 3);
  });

  test('a same-day shift: the balance moved in a group of the same day and yen differs; a new entry waits till its old one is relinked or deleted', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, [['2026-11-10', 'アオバ', -500, 99_500], ['2026-11-10', 'ツバキ', -300, 99_200], ['2026-11-10', 'カエデ', -500, 98_700]]);
    await at(page, 0).locator('[data-col="d"]').click();
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(4);
    const old = String(sentOf(rec, 'fin_e')[0].data.id);
    // the bank lists the ¥300 first now: the first ¥500's balance moved
    await dropStatement(page, [['2026-11-10', 'ツバキ', -300, 99_700], ['2026-11-10', 'アオバ', -500, 99_200], ['2026-11-10', 'カエデ', -500, 98_700]]);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 1');
    const shifted = page.locator(`[data-imp-line="${key('2026-11-10', -500)}"]`);
    await expect(shifted).toHaveAttribute('data-state', 'differs');
    // a new entry instead: Import waits on the old one
    await shifted.locator('[data-imp-asnew]').click();
    await expect(page.locator('[data-imp-unresolved]')).toHaveAttribute('data-imp-unresolved', '1');
    await expect(page.locator('[data-imp-commit]')).toBeDisabled();
    await shifted.locator('[data-imp-delold]').click();
    await expect(page.locator('[data-imp-unresolved]')).toHaveCount(0);
    const n = rec.sent.length;
    await commit(page);
    // the ¥300's balance (a correction), then the old entry deleted, the new one, the line linked to it
    await expect.poll(() => rec.sent.length).toBe(n + 4);
    const s = rec.sent.slice(n);
    expect([s.every((x) => x.ok), s[1].data.id, s[1].data.del !== undefined, s[3].data.x]).toEqual([true, old, true, s[2].data.id]);
  });

  test('a refund of a debit included: suggested, accepted at the debit\'s split', async ({ page, context }) => {
    await importTab(page, context);
    const shop = 'Visaデビット 12 222222 カエデ雑貨';
    await dropStatement(page, [['2026-11-01', shop, -3100, 96_900], ['2026-11-03', shop, 1100, 98_000]]);
    await at(page, 0).locator('[data-col="d"]').click();
    await page.keyboard.press('3');
    await expect(at(page, 1).locator('[data-imp-why] .txt')).toHaveText('Refund of 2026-11-01');
    await accept(page, 1);
    await expect(at(page, 1).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a debit to うめ with no entry: Record settlement to うめ (A\'s settlement and the link, one run); the balance moves by it', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, [['2026-11-10', '振込 ウメ', -8000, 92_000]]);
    await expect(at(page, 0)).toHaveAttribute('data-offer', 'settle');
    const was = await balance(page);
    await accept(page, 0);
    await expect(page.locator('[data-imp-net-after]')).toHaveAttribute('data-imp-net-after', String(was + 8000));
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(2);
    const [e, b] = rec.sent.filter((s) => s.ok);
    expect([e.type, e.data.k, e.data.payer, e.data.amt, b.type, b.data.x]).toEqual(['fin_e', 's', 'A', 8000, 'fin_b', e.data.id]);
    await expect.poll(() => balance(page)).toBe(was + 8000);
  });

  test('Undo import puts the whole run back: its entries deleted, its lines pending (to review again)', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await at(page, 2).locator('[data-col="d"]').click();
    await accept(page, 3);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(8);
    await page.locator('[data-imp-undo-run]').click();
    await expect(page.locator('[data-desk-toast]')).toHaveText('Import undone');
    // 2 entries deleted, 6 lines back to their facts
    await expect.poll(() => okN(rec)).toBe(16);
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  });

  test('the review\'s words: the month chips whole, Not shared, this computer\'s split; a settlement\'s line only unlinked from the Bank tab, its entry kept; the totals named by month', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await expect(page.locator('[data-month="2026-10"]')).toHaveText('2026-10');
    await expect(page.locator('[data-imp-show="off"]')).toHaveAttribute('data-n', '6');
    await expect(page.locator('[data-imp-split-label]')).toBeVisible();
    await expect(page).toHaveTitle('お金の管理 · Money');
    await accept(page, 4);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(6);
    await page.locator('[data-tab="bank"]').click();
    await page.locator('[data-bank-status]').selectOption('all');
    const settle = page.locator(`[data-bank-line="${key('2026-10-31', 5000)}"]`);
    await expect(settle).toHaveAttribute('data-what', 'settle');
    await expect(settle).toHaveAttribute('data-unlinks', '');
    await expect(page.locator('[data-bank-totals-month]')).toHaveAttribute('data-bank-totals-month', '2026-11');
    await page.locator('[data-bank-edit]').click();
    const n = rec.sent.length;
    await settle.locator('[data-bank-set]').selectOption('p');
    await expect.poll(() => rec.sent.slice(n).map((x) => [x.type, x.ok])).toEqual([['fin_b', true]]);
    expect([rec.sent[n].data.v, rec.sent[n].data.x]).toEqual(['p', undefined]);
    await expect(settle).toHaveAttribute('data-status', 'personal');
    // (the settlement itself stays: still in Entries)
    await page.locator('[data-tab="entries"]').click();
    await expect(row(page, 'e2e-settle')).toHaveCount(1);
    await expect(row(page, 'e2e-settle').locator('[data-desk-bank-tag]')).toHaveCount(0);
  });

  test('every memo shape shown clean, stored as printed; committed with nothing included, its lines left out open in the Bank tab', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, SHAPES);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText(`To review ${SHAPES.length}`);
    await expect(page.locator('[data-imp-grid] [data-col="desc"] .v')).toHaveText(CLEAN);
    await expect(at(page, 1).locator('[data-col="desc"]')).toHaveAttribute('title', 'Visaデビット 01 104752 ツバキ亭 恵比寿西口店/NFC');
    await expect(page.locator('[data-imp-line][data-inc="true"]')).toHaveCount(0);
    await shot(page, 'bank-memos');
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(SHAPES.length);
    // the memos as printed (NFKC), the 参考情報 after a middle dot
    expect(sentOf(rec, 'fin_b').map((x) => x.data.memo).filter((m) => /NFC|NOVEMBER|ラクテンペイ/.test(String(m)))).toEqual([
      'Visaデビット 01 104752 ツバキ亭 恵比寿西口店/NFC', 'Visaデビット 01 551021 KAEDE CAFE/NFC', 'Visaデビット 01 777001 ラクテンペイ サクラ書房', '給与振込 カ)レイショウジ · NOVEMBER'
    ]);
    await page.locator('[data-imp-see-excluded]').click();
    await expect(page.locator('[data-desk-bank]')).toBeVisible();
    await expect(page.locator('[data-bank-status]')).toHaveValue('run');
    await expect(page.locator('[data-bank-line]')).toHaveCount(SHAPES.length);
    await expect(page.locator('[data-bank-line]').first().locator('[data-bank-memo]')).toHaveText('決算利息');
  });

  test('the Bank tab: Excluded by default; one included later (an entry linked), one made personal again (its entry deleted), relinked; a bulk split; the month\'s totals', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, SHAPES);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(SHAPES.length);
    await page.locator('[data-tab="bank"]').click();
    await expect(page.locator('[data-bank-status]')).toHaveValue('excluded');
    await expect(page.locator('[data-bank-line]')).toHaveCount(SHAPES.length);
    await expect(page.locator('[data-bank-by="personal"]')).toHaveAttribute('data-yen', '25670');
    await expect(page.locator('[data-bank-by="notspend"]')).toHaveAttribute('data-yen', '-210125');
    // view only: no Change to… till Edit
    await expect(page.locator('[data-bank-set]')).toHaveCount(0);
    await page.locator('[data-bank-edit]').click();
    await shot(page, 'bank-tab');
    await page.locator('[data-bank-q]').fill('ミドリ');
    await expect(page.locator('[data-bank-line]')).toHaveCount(1);
    const midori = page.locator(`[data-bank-line="${key('2026-11-01', -1200)}"]`);
    let n = rec.sent.length;
    await midori.locator('[data-bank-set]').selectOption('s:8000');
    await expect.poll(() => rec.sent.slice(n).map((x) => [x.type, x.ok])).toEqual([['fin_e', true], ['fin_b', true]]);
    const made = rec.sent[n].data;
    expect([made.amt, made.ps, made.payer, made.desc, rec.sent[n + 1].data.x]).toEqual([1200, 8000, 'A', 'ミドリ食堂 中目黒店', made.id]);
    // (shared now: out of Excluded)
    await expect(page.locator('[data-bank-line]')).toHaveCount(0);
    await page.locator('[data-bank-status]').selectOption('shared');
    await expect(midori.locator('[data-bank-what]')).toHaveText('Shared 80 : 20');
    await expect(page.locator('[data-bank-by="shared"]')).toHaveAttribute('data-yen', '1200');
    // back to personal: its entry deleted, the line personal
    n = rec.sent.length;
    await midori.locator('[data-bank-set]').selectOption('p');
    await expect.poll(() => rec.sent.slice(n).map((x) => [x.type, x.ok])).toEqual([['fin_e', true], ['fin_b', true]]);
    expect([rec.sent[n].data.id, rec.sent[n].data.del !== undefined, rec.sent[n + 1].data.v, rec.sent[n + 1].data.x]).toEqual([made.id, true, 'p', undefined]);
    await page.locator('[data-bank-status]').selectOption('excluded');
    await expect(midori).toHaveAttribute('data-status', 'personal');
    // included again: its deleted entry relinked (brought back), never a second one
    n = rec.sent.length;
    await midori.locator('[data-bank-set]').selectOption('relink');
    await expect.poll(() => rec.sent.slice(n).map((x) => [x.type, x.ok])).toEqual([['fin_e', true], ['fin_b', true]]);
    expect([rec.sent[n].data.id, rec.sent[n].data.del, rec.sent[n + 1].data.x]).toEqual([made.id, undefined, made.id]);
    // a bulk split: the two contactless lines
    await page.locator('[data-bank-q]').fill('');
    await page.locator(`[data-bank-line="${key('2026-11-01', -2400)}"] [data-bank-tick]`).check();
    await page.locator(`[data-bank-line="${key('2026-11-02', -480)}"] [data-bank-tick]`).check();
    await expect(page.locator('[data-bank-bulk]')).toHaveAttribute('data-bank-bulk', '2');
    n = rec.sent.length;
    await page.locator('[data-bank-bulk-preset="5000"]').click();
    await expect.poll(() => rec.sent.slice(n).filter((x) => x.ok).map((x) => [x.type, x.data.ps ?? x.data.x !== undefined])).toEqual([['fin_e', 5000], ['fin_b', true], ['fin_e', 5000], ['fin_b', true]]);
    await expect(page.locator('[data-bank-by="personal"]')).toHaveAttribute('data-yen', String(25_670 - 1200 - 2400 - 480));
    await page.locator('[data-tab="entries"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 3));
  });

  test('a re-import with the shops renamed by the bank: the entry\'s memo updated only where nobody edited it', async ({ page, context }) => {
    // stored: two lines linked to entries, their memos romanized; one entry's memo the shop's (the import's default), one a person wrote
    const line = (memo: string, x: string, d: string, yen: number, bal: number) => ({ type: 'fin_b', data: { id: key(d, yen), acct: 'sony', d, yen, bal, memo, x } });
    const rec = await importTab(page, context, (r) => {
      r.events('A', [
        { type: 'fin_e', data: { id: 'r1', k: 'x', d: '2026-11-02', amt: 3300, payer: 'A', ps: 8000, desc: 'EXAMPLE.CO.JP', cat: '' } },
        { type: 'fin_e', data: { id: 'r2', k: 'x', d: '2026-11-03', amt: 480, payer: 'A', ps: 8000, desc: 'コーヒー', cat: '' } }
      ]);
      r.events('A', [line('Visaデビット 01 551020 EXAMPLE.CO.JP', 'r1', '2026-11-02', -3300, 96_700), line('Visaデビット 01 551021 KAEDE CAFE/NFC', 'r2', '2026-11-03', -480, 96_220)]);
    }, SEEDED + 2);
    await dropStatement(page, [['2026-11-02', `Visaデビット 01${W}551020${W}サンプル通販`, -3300, 96_700], ['2026-11-03', `Visaデビット 01${W}551021${W}カエデカフェ/NFC`, -480, 96_220]]);
    await expect(page.locator('[data-imp-show="done"]')).toHaveText('Decided 2');
    await expect(page.locator('[data-imp-renamed]')).toHaveText('1 memo renamed by the bank');
    await page.locator('[data-imp-show="renamed"]').click();
    await expect(lines(page)).toHaveCount(1);
    await expect(at(page, 0).locator('[data-imp-rename]')).toBeChecked();
    await shot(page, 'bank-renamed');
    const n = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.length).toBe(n + 3);
    expect(rec.sent.slice(n).filter((x) => x.type === 'fin_e').map((x) => [x.ok, x.data.id, x.data.desc])).toEqual([[true, 'r1', 'サンプル通販']]);
  });

  test('B never sees A\'s lines: B\'s Bank tab is empty, B\'s bank snapshot none', async ({ page, context }) => {
    const rec = await openDesk(page, context, {
      who: 'B',
      more: (r) => void r.events('A', [{ type: 'fin_b', data: { id: key('2026-10-02', -10_000), acct: 'sony', d: '2026-10-02', yen: -10_000, bal: 1000, memo: 'ATM', v: 'p' } }])
    });
    await page.locator('[data-tab="bank"]').click();
    await expect(page.locator('[data-bank-empty]')).toHaveText('No bank lines yet: import a statement');
    await page.locator('[data-bank-status]').selectOption('all');
    await expect(page.locator('[data-bank-line]')).toHaveCount(0);
    expect(rec.snapshotTypes('B', { kinds: 'bank' })).toEqual([]);
    expect(rec.snapshotTypes('B')).not.toContain('fin_b');
    expect(rec.snapshotTypes('A', { kinds: 'bank' })).toEqual(['fin_b']);
  });

  test('IDs: the History drawer shows an entry\'s id and its bank line; Show IDs adds the column', async ({ page, context }) => {
    const rec = await importTab(page, context);
    await dropStatement(page, L);
    await accept(page, 0);
    await commit(page);
    await expect.poll(() => okN(rec)).toBe(6);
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
