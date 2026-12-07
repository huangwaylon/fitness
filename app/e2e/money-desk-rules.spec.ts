// お金の管理's import rules (docs/finance.md "The desk's import"; contract/finRules.ts, desk/bankStage.ts, RulesPanel.svelte,
// RuleForm.svelte), at 1440×900 on the e2e record (e2e/record.ts: the relay's real code) seeded with made-up money
// (moneyDesk.ts) and MADE-UP shops: a member's rules make a shop's lines ticked at its split (its romanized and Japanese
// names alike) and another's personal, money in personal by default, each Note saying the rule; a past decision's
// suggestion, ticked, keeps the line's own memo (the 摘要's shop, never the old entry's memo); Settings' rules editor
// (view only till Edit: add, delete, the money-in default); Make a rule from an import row, which the other lines of
// that shop then follow. Staging in detail: desk/bankStage.test.ts.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { DESK, dropStatement, openDesk, type BankLine, type Rec } from './moneyDesk.ts';

const W = '　';
/** A's rules (made-up shops): FRESHMART by both its names shared 80 : 20 as Groceries, WEBSHOP personal; money in personal. */
const RULES = {
  id: 'A:rules',
  rules: [{ match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: 'Groceries' }, { match: ['WEBSHOP'], set: { v: 'p' }, cat: 'Other' }],
  credit: 'p'
};
/** A stored line of A's (Oct 1, KAEDE BOOKS, shared 50 : 50 as the entry `kb-1`, its memo "Kaede · books"): the balance
 *  ¥300,000 after it. */
function stored(rec: Rec): void {
  expect(rec.event('A', 'fin_e', { id: 'kb-1', k: 'x', d: '2026-10-01', amt: 1500, payer: 'A', ps: 5000, desc: 'Kaede · books', cat: 'Other' }).ok).toBe(true);
  expect(rec.event('A', 'fin_b', { id: 'A:sony:2026-10-01:-1500:0', acct: 'sony', d: '2026-10-01', yen: -1500, bal: 300_000, memo: `Visaデビット 01 111111 KAEDE BOOKS`, x: 'kb-1' }).ok).toBe(true);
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
  const rec = await openDesk(page, context, { more, rows: 38 });
  await page.locator('[data-tab="import"]').click();
  await dropStatement(page, FILE);
  await expect(page.locator('[data-imp-show="new"]')).toHaveText('To review 7');
  return rec;
}

test.describe('the desk: import rules', () => {
  test.use(DESK);

  test('the rules are the default: a shop by either name ticked at 80 : 20, another personal, money in personal, each Note the rule; a past decision ticked keeps the 摘要’s memo', async ({ page, context }) => {
    const rec = await importTab(page, context, (r) => (stored(r), r.event('A', 'fin_r', RULES)));
    await expect(page.locator('[data-imp-line]')).toHaveCount(7);
    for (const i of [0, 1]) {
      await expect(at(page, i)).toHaveAttribute('data-inc', 'true');
      await expect(at(page, i).locator('[data-imp-preset="8000"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(at(page, i).locator('[data-col="cat"]')).toHaveText('Groceries');
      await expect(at(page, i).locator('[data-imp-why] .txt')).toHaveText('Rule: FRESHMART');
    }
    await expect(memo(page, 0)).toHaveText('FRESHMART TOGOSHI');
    await expect(memo(page, 1)).toHaveText('フレッシュマート戸越店');
    await expect(at(page, 2)).toHaveAttribute('data-inc', 'false');
    await expect(at(page, 2).locator('[data-col="ps"]')).toHaveText('Personal');
    await expect(at(page, 2).locator('[data-imp-why] .txt')).toHaveText('Rule: WEBSHOP');
    await expect(at(page, 3).locator('[data-col="ps"]')).toHaveText('Personal');
    await expect(at(page, 3).locator('[data-imp-why] .txt')).toHaveText('Rule: money in');
    // the past decision: suggested, never ticked; ticked, its memo the line's (KAEDE BOOKS), never the old entry's
    await expect(at(page, 4)).toHaveAttribute('data-inc', 'false');
    await expect(at(page, 4).locator('[data-imp-why] .txt')).toHaveText('Like 2026-10-01 · shared 50 : 50');
    await at(page, 4).locator('[data-imp-inc]').click();
    await expect(at(page, 4)).toHaveAttribute('data-inc', 'true');
    await expect(memo(page, 4)).toHaveText('KAEDE BOOKS');
    await expect(at(page, 4).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    // the commit: the entries' memos the lines', the rule kept as each line's note
    const n = rec.sent.length;
    await page.locator('[data-imp-commit]').click();
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.length).toBe(n + 10);
    const sent = rec.sent.slice(n).filter((s) => s.ok);
    expect(sent.filter((s) => s.type === 'fin_e').map((s) => [s.data.desc, s.data.ps, s.data.cat])).toEqual([
      ['FRESHMART TOGOSHI', 8000, 'Groceries'], ['フレッシュマート戸越店', 8000, 'Groceries'], ['KAEDE BOOKS', 5000, 'Other']
    ]);
    expect(sent.filter((s) => s.type === 'fin_b').map((s) => [s.data.v ?? 'x', s.data.note ?? null]).slice(0, 4)).toEqual([
      ['x', 'Rule: FRESHMART'], ['x', 'Rule: FRESHMART'], ['p', 'Rule: WEBSHOP'], ['p', 'Rule: money in']
    ]);
    // the Bank tab's Note says the rule
    await page.locator('[data-tab="bank"]').click();
    await page.locator('[data-bank-status]').selectOption('all');
    await expect(page.locator('[data-bank-line="A:sony:2026-11-12:-3200:0"] [data-bank-note]')).toHaveText('· Rule: WEBSHOP');
  });

  test('Settings: the rules view only till Edit; a rule added, one deleted, the money-in default set (each one op, the member’s own)', async ({ page, context }) => {
    const rec = await openDesk(page, context, { more: (r) => void r.event('A', 'fin_r', RULES) });
    await page.locator('[data-tab="settings"]').click();
    const box = page.locator('[data-cfg-rules]');
    await expect(box.locator('[data-rule]')).toHaveCount(2);
    await expect(box.locator('[data-rule="0"] [data-rule-match]')).toHaveText('FRESHMART, フレッシュマート');
    await expect(box.locator('[data-rule="0"] [data-rule-does]')).toHaveText('Shared 80 : 20');
    await expect(box.locator('[data-rule-del], [data-rules-add]')).toHaveCount(0);
    await expect(box.locator('[data-rules-credit]')).toBeDisabled();
    await box.locator('[data-rules-edit]').click();
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('MIDORI MART, ミドリマート');
    await box.locator('[data-rule-pct]').fill('50');
    await box.locator('[data-rule-cat]').fill('Groceries');
    let n = rec.sent.length;
    await box.locator('[data-rule-save]').click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect(rec.sent[n].data.rules).toEqual([...RULES.rules, { match: ['MIDORI MART', 'ミドリマート'], set: { share: 5000 }, cat: 'Groceries' }]);
    await expect(box.locator('[data-rule]')).toHaveCount(3);
    // a pattern too short to match anything refused, said beside the form
    await box.locator('[data-rules-add]').click();
    await box.locator('[data-rule-pats]').fill('・');
    await box.locator('[data-rule-save]').click();
    await expect(box.locator('[data-rule-error]')).toHaveText('A pattern needs letters or digits');
    await box.locator('[data-rule-cancel]').click();
    n = rec.sent.length;
    await box.locator('[data-rule="1"] [data-rule-del]').click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect((rec.sent[n].data.rules as { match: string[] }[]).map((r) => r.match[0])).toEqual(['FRESHMART', 'MIDORI MART']);
    n = rec.sent.length;
    await box.locator('[data-rules-credit]').selectOption('n');
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok, s.data.credit])).toEqual([['fin_r', true, 'n']]);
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
    await expect(form.locator('[data-rule-act]')).toHaveValue('share');
    await expect(form.locator('[data-rule-pct]')).toHaveValue('50');
    const n = rec.sent.length;
    await form.locator('[data-rule-save]').click();
    await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_r', true]]);
    expect(rec.sent[n].data).toEqual({ id: 'A:rules', rules: [{ match: ['CITY MART'], set: { share: 5000 } }] });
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
