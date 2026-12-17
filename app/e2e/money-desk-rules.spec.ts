// お金の管理's import rules (docs/finance.md "The desk's import"; contract/finRules.ts, lib/finance/import/, RulesPanel.svelte,
// RuleForm.svelte), at 1440×900 on the e2e record (e2e/record.ts: the relay's real code) seeded with made-up money
// (moneyDesk.ts) and MADE-UP shops, checking the wiring: a member's rules ready the import's lines (one shared, one
// personal, the row saying which rule, the line keeping its id `r`); Settings' rules editor (view only till Edit: add, delete, a money-in
// rule); Make a rule from an import row, which the other lines of that shop then follow. What a rule decides (both
// names of a shop, money in, its place among the steps, the memo never an old entry's): lib/finance/import/stage.test.ts.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { bankKey } from '../src/lib/contract/bankKey.ts';
import { DESK, dropStatement, openDesk, SEEDED, type BankLine, type Rec } from './moneyDesk.ts';

const W = '　';
/** A's rules (made-up shops): FRESHMART by both its names shared 80 : 20 as Groceries, WEBSHOP personal; money in personal. */
const RULES = {
  id: 'A:rules',
  rules: [{ id: 'r1', match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: 'Groceries' }, { id: 'r2', match: ['WEBSHOP'], set: { v: 'p' }, cat: 'Other' }, { id: 'r3', match: [], dir: 'in', set: { v: 'p' } }]
};
/** A stored line of A's (Oct 1, KAEDE BOOKS, shared 50 : 50 as the entry `kb-1`, its memo "Kaede · books"): the balance
 *  ¥300,000 after it. */
function stored(rec: Rec): void {
  expect(rec.event('A', 'fin_e', { id: 'kb-1', k: 'x', d: '2026-10-01', amt: 1500, payer: 'A', ps: 5000, desc: 'Kaede · books', cat: 'Other' }).ok).toBe(true);
  expect(rec.event('A', 'fin_b', { id: bankKey('A', 'sony', '2026-10-01', -1500, 0), acct: 'sony', d: '2026-10-01', yen: -1500, bal: 300_000, memo: `Visaデビット 01 111111 KAEDE BOOKS`, x: 'kb-1' }).ok).toBe(true);
}
/** The statement after it. */
const FILE: BankLine[] = [
  ['2026-11-10', `Visaデビット 01${W}222222${W}FRESHMART TOGOSHI`, -2480, 297_520],
  ['2026-11-11', 'フレッシュマート戸越店', -1980, 295_540],
  ['2026-11-12', `Visaデビット 01${W}333333${W}WEBSHOP.CO.JP`, -3200, 292_340],
  ['2026-11-13', `振込${W}ﾀﾅｶ ﾊﾅｺ`, 5000, 297_340],
  ['2026-11-14', `Visaデビット 01${W}444444${W}KAEDE BOOKS`, -1800, 295_540],
  ['2026-11-15', `Visaデビット 01${W}555555${W}CITY MART`, -640, 294_900],
  ['2026-11-16', `Visaデビット 01${W}555556${W}CITY MART`, -720, 294_180]
];

const at = (page: Page, i: number) => page.locator('[data-imp-line]').nth(i);
const memo = (page: Page, i: number) => at(page, i).locator('[data-col="desc"] .v');
async function importTab(page: Page, context: BrowserContext, more: (rec: Rec) => void) {
  const rec = await openDesk(page, context, { more, rows: SEEDED + 1 });
  await page.locator('[data-tab="import"]').click();
  await dropStatement(page, FILE);
  await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 7');
  return rec;
}

test.describe('the desk: import rules', () => {
  test.use(DESK);

  test('the member\'s rules ready the lines: a shop\'s ticked at its split and category, another\'s personal, each saying its rule; the commit sends them', async ({ page, context }) => {
    const rec = await importTab(page, context, (r) => (stored(r), r.event('A', 'fin_r', RULES)));
    await expect(at(page, 0)).toHaveAttribute('data-inc', 'true');
    await expect(at(page, 0).locator('[data-imp-preset="8000"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(at(page, 0).locator('[data-col="cat"]')).toHaveText('Groceries');
    await expect(at(page, 0).locator('[data-imp-why] .txt')).toHaveText('Rule: FRESHMART');
    await expect(memo(page, 0)).toHaveText('FRESHMART TOGOSHI');
    await expect(at(page, 2).locator('[data-col="ps"]')).toHaveText('Personal');
    await expect(at(page, 2).locator('[data-imp-why] .txt')).toHaveText('Rule: WEBSHOP');
    const n = rec.sent.length;
    await page.locator('[data-imp-commit]').click();
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.slice(n).filter((s) => s.ok && s.type === 'fin_b').length).toBe(FILE.length);
    expect(rec.sent.slice(n).filter((s) => s.ok && s.type === 'fin_e').map((s) => [s.data.desc, s.data.ps])).toEqual([['FRESHMART TOGOSHI', 8000], ['フレッシュマート戸越店', 8000]]);
    // (each rule's line keeps the rule's id, never a note)
    expect(rec.sent.slice(n).filter((s) => s.ok && s.type === 'fin_b').slice(0, 3).map((s) => [s.data.r ?? null, s.data.note ?? null])).toEqual([['r1', null], ['r1', null], ['r2', null]]);
  });

  test('Settings: the rules edited in place as the other cards, sent with the tab’s Save (one op, the member’s own; Revert drops them): a rule added, one deleted, a money-in rule', async ({ page, context }) => {
    const rec = await openDesk(page, context, { more: (r) => void r.event('A', 'fin_r', RULES) });
    await page.locator('[data-tab="settings"]').click();
    const box = page.locator('[data-cfg-rules]');
    await expect(box.locator('[data-rule]')).toHaveCount(3);
    await expect(box.locator('[data-rule="2"] [data-rule-match]')).toHaveText('Any money in');
    await expect(box.locator('[data-rule="0"] [data-rule-match]')).toHaveText('FRESHMART, フレッシュマート');
    await expect(box.locator('[data-rule="0"] [data-rule-does]')).toHaveText('Shared 80 : 20');
    // (no Edit of their own: Settings' one edit model, its Save and Revert)
    await expect(box.locator('[data-rules-edit]')).toHaveCount(0);
    const save = page.locator('[data-cfg-save]');
    await expect(save).toBeDisabled();
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('MIDORI MART, ミドリマート');
    await box.locator('[data-rule-pct]').fill('50');
    await box.locator('[data-rule-cat]').fill('Groceries');
    let n = rec.sent.length;
    await box.locator('[data-rule-save]').click();
    await expect(box.locator('[data-rule]')).toHaveCount(4);
    expect(rec.sent.length).toBe(n);
    // Revert drops it; added again, the tab's Save sends it
    await page.locator('[data-cfg-revert]').click();
    await expect(box.locator('[data-rule]')).toHaveCount(3);
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('MIDORI MART, ミドリマート');
    await box.locator('[data-rule-pct]').fill('50');
    await box.locator('[data-rule-cat]').fill('Groceries');
    await box.locator('[data-rule-save]').click();
    await save.click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect(rec.sent[n].data.rules).toEqual([...RULES.rules, { id: 'r4', match: ['MIDORI MART', 'ミドリマート'], set: { share: 5000 }, cat: 'Groceries' }]);
    await expect(box.locator('[data-rule]')).toHaveCount(4);
    await expect(save).toBeDisabled();
    // a pattern too short to match anything refused, said beside the form
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('・');
    await box.locator('[data-rule-save]').click();
    await expect(box.locator('[data-rule-error]')).toHaveText('A pattern needs letters or digits');
    await box.locator('[data-rule-cancel]').click();
    n = rec.sent.length;
    await box.locator('[data-rule="1"] [data-rule-del]').click();
    await save.click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect((rec.sent[n].data.rules as { id: string }[]).map((r) => r.id)).toEqual(['r1', 'r3', 'r4']);
    // money in from a shop: a direction, not spending (no category offered)
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('給与振込');
    await box.locator('[data-rule-dir]').selectOption('in');
    await box.locator('[data-rule-act]').selectOption('n');
    await expect(box.locator('[data-rule-cat]')).toHaveCount(0);
    n = rec.sent.length;
    await box.locator('[data-rule-save]').click();
    await save.click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect((rec.sent[n].data.rules as unknown[]).at(-1)).toEqual({ id: 'r5', match: ['給与振込'], dir: 'in', set: { v: 'n' } });
  });

  test('Make a rule from a row: its shop and its choice now prefilled; the other lines of that shop follow it', async ({ page, context }) => {
    const rec = await importTab(page, context, stored);
    // CITY MART's first line included at 50 : 50, then made a rule
    await at(page, 5).locator('[data-imp-inc]').click();
    await at(page, 5).locator('[data-imp-preset="5000"]').click();
    await expect(at(page, 5)).toHaveAttribute('data-inc', 'true');
    await expect(at(page, 6)).toHaveAttribute('data-inc', 'false');
    await at(page, 5).locator('[data-imp-make-rule]').click();
    const form = page.locator('[data-rule-form]');
    await expect(form.locator('[data-rule-pats]')).toHaveValue('CITY MART');
    // (laid out as every desk dialog: centred, its ✕ at the top-right corner, its buttons at the right)
    const dlg = (await page.locator('dialog[open]').boundingBox())!, x = (await page.locator('dialog[open] .navbar button').last().boundingBox())!;
    const save = (await form.locator('[data-rule-save]').boundingBox())!;
    expect([Math.abs(dlg.x + dlg.width / 2 - 720) < 4, dlg.x + dlg.width - (x.x + x.width) < 24, x.y - dlg.y < 24, dlg.x + dlg.width - (save.x + save.width) < 40]).toEqual([true, true, true, true]);
    await expect(form.locator('[data-rule-act]')).toHaveValue('share');
    await expect(form.locator('[data-rule-pct]')).toHaveValue('50');
    const n = rec.sent.length;
    await form.locator('[data-rule-save]').click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect(rec.sent[n].data).toEqual({ id: 'A:rules', rules: [{ id: 'r1', match: ['CITY MART'], set: { share: 5000 } }] });
    await expect(form).toHaveCount(0);
    // the other CITY MART line now the rule's: ticked at 50 : 50
    await expect(at(page, 6)).toHaveAttribute('data-inc', 'true');
    await expect(at(page, 6).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(at(page, 6).locator('[data-imp-why] .txt')).toHaveText('Rule: CITY MART');
    // a personal line's rule: Personal prefilled
    await at(page, 2).locator('[data-imp-make-rule]').click();
    await expect(form.locator('[data-rule-pats]')).toHaveValue('WEBSHOP.CO.JP');
    await expect(form.locator('[data-rule-act]')).toHaveValue('p');
    await form.locator('[data-rule-cancel]').click();
    await expect(form).toHaveCount(0);
  });
});
