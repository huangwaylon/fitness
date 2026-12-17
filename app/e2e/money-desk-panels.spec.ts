// お金の管理's other tabs and the key (docs/finance.md "The desktop"): 定期 (every template field, the 12-month grid,
// a due month recorded with a click, 停止), 設定 (categories, each person's default share, note presets; forward only:
// no past row rewritten, a new entry takes the new default), and the key on a shared computer (このセッションだけ,
// 忘れる, a pairing code, a browser holding another person's key replaced only on a confirm). On a record of its own
// (e2e/record.ts).
import { expect, test } from './fixtures.ts';
import { newRecord } from './record.ts';
import { KEY_OF } from './relay.ts';
import { backLater, balance, cell, DESK, openDesk, SEEDED, seeded, shot, table, toast } from './moneyDesk.ts';

test.use(DESK);

test('定期: the month grid shows what is recorded, a click records a due month; the editor: every field, then 停止', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  await page.locator('[data-tab="recurring"]').click();
  await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('recurring');
  const rent = page.locator('[data-grid-row="rent"]');
  await expect(rent.locator('[data-cell="2026-08"]')).toHaveAttribute('data-state', 'off');
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'due');
  await rent.locator('[data-cell="2026-11"] button').click();
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'rec');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'rent#2026-11').map((s) => [s.data.amt, s.data.ps, s.ok])).toEqual([[90000, 5000, true]]);
  await expect(rent.locator('[data-cell="2026-11"] button')).toHaveCount(0);
  await shot(page, 'desk-recur');
  // (a link with an older tab key opens the same tab)
  await page.goto('money/?tab=recur');
  await expect(page.locator('[data-tab="recurring"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'rec');

  // a new one (the phone's defaults: the one at the desk pays, the first category): うめ pays, the amount varies,
  // うめ's part 70 % (the payer's, as the phone's form and 追加), April and October, the 31st, from April
  await page.locator('[data-recur-new]').click();
  await expect(page.locator('[data-recur-form="new"]')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Paid by' })).toHaveValue('A');
  await expect(page.getByRole('combobox', { name: 'Category' })).toHaveValue('Groceries');
  const save = page.locator('[data-r-save]');
  await expect(save).toBeDisabled(); // (no name)
  await page.locator('[data-r-desc]').fill('保険');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Other');
  await page.getByRole('combobox', { name: 'Paid by' }).selectOption('B');
  await expect(page.locator('label:has([data-r-share])')).toHaveAttribute('title', /うめ’s share %/);
  await page.locator('[data-r-share]').fill('７０'); // (a Japanese keyboard's full-width digits, here and below)
  for (const m of ['Apr', 'Oct']) await page.getByRole('button', { name: m, exact: true }).click();
  await page.locator('[data-r-day]').fill('32');
  await expect(save).toBeDisabled();
  await page.locator('[data-r-day]').fill('３１');
  await page.locator('[data-r-from]').fill('2026-4');
  await expect(save).toBeDisabled();
  await page.locator('[data-r-from]').fill('2026-04');
  await save.click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_t').map((s) => [s.data.desc, s.ok])).toEqual([['保険', true]]);
  const made = rec.sent.find((s) => s.type === 'fin_t')!.data;
  expect(made).toMatchObject({ desc: '保険', cat: 'Other', payer: 'B', amt: null, ps: 7000, months: [4, 10], day: 31, from: '2026-04', to: null });
  // its grid: April and October due (no click to record: the amount varies), the rest not scheduled
  const ins = page.locator(`[data-grid-row="${made.id}"]`);
  await expect(ins.locator('[data-cell="2026-10"]')).toHaveAttribute('data-state', 'due');
  await expect(ins.locator('[data-cell="2026-10"] button')).toHaveCount(0);
  await expect(ins.locator('[data-cell="2026-04"]')).toHaveAttribute('data-state', 'due');
  await expect(ins.locator('[data-cell="2026-05"]')).toHaveAttribute('data-state', 'off');
  await expect(page.locator(`[data-recur-item="${made.id}"]`)).toContainText('Amount varies');

  // 家賃 opened: its fields; 停止 ends it last month, as the phone's 停止 does (recurring.ts retiredTemplate)
  await page.locator('[data-recur-item="rent"]').click();
  await expect(page.locator('[data-recur-form="rent"]')).toBeVisible();
  await expect(page.locator('[data-r-amt]')).toHaveValue('90000');
  await expect(page.locator('[data-r-day]')).toHaveValue('27');
  await expect(page.locator('[data-r-share]')).toHaveValue('');
  await page.getByRole('button', { name: 'Stop this cost' }).click();
  await expect(page.locator('[data-r-to]')).toHaveValue('2026-10');
  await save.click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_t' && s.data.id === 'rent').map((s) => [s.data.to, s.data.amt, s.ok])).toEqual([['2026-10', 90000, true]]);
  await expect(page.locator('[data-recur-item="rent"]')).toContainText('until 2026-10');
});

test('定期: a cost whose category Settings dropped ("rows as they are") is never recorded as it is: its due month says pick a category, and opens the cost', async ({ page, context }) => {
  const rec = await openDesk(page, context, { more: (r) => void r.event('A', 'fin_c', { id: 'cfg', cats: ['Groceries', 'Dining', 'Household', 'Travel', 'Other'], split: { A: 5000, B: 5000 }, notes: [] }) });
  await page.locator('[data-tab="recurring"]').click();
  const rent = page.locator('[data-grid-row="rent"]');
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'due');
  await expect(rent.locator('[data-cell="2026-11"] [data-cat-gone]')).toHaveAttribute('title', /“Rent” isn't in Settings/);
  const n = rec.sent.length;
  await rent.locator('[data-cell="2026-11"] [data-cat-gone]').click();
  await expect(page.locator('[data-recur-form="rent"]')).toBeVisible();
  expect(rec.sent.length).toBe(n);
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Household');
  await page.locator('[data-r-save]').click();
  await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.data.cat, s.ok])).toEqual([['fin_t', 'Household', true]]);
  await rent.locator('[data-cell="2026-11"] button').click();
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'rec');
  await expect.poll(() => rec.sent.slice(n).map((s) => [s.data.id, s.data.cat, s.ok])).toEqual([['rent', 'Household', true], ['rent#2026-11', 'Household', true]]);
});

test('a share stored to the hundredth (33.33 %) is shown and kept exact: 定期 and 設定 save only what changed; the grid\'s legend and its year', async ({ page, context }) => {
  const rec = await openDesk(page, context, {
    more: (r) => {
      r.event('A', 'fin_c', { id: 'cfg', cats: ['Groceries', 'Rent'], split: { A: 3333, B: 5000 }, notes: [] });
      r.event('A', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 90000, ps: 3333, months: [], day: 27, from: '2026-09', to: null });
    }
  });
  await page.locator('[data-tab="recurring"]').click();
  await expect(page.locator('[data-desk-recur] h2 small')).toHaveText('✓ recorded · • not recorded (click to record)');
  // (the 12 months to 2026-11: January carries its year)
  await expect(page.locator('.gh [role="columnheader"]').nth(2)).toHaveText('Jan 2026');
  await expect(page.locator('.gh [role="columnheader"]').nth(1)).toHaveText('Dec');
  await page.locator('[data-recur-item="rent"]').click();
  // the open cost on the accent's wash in the ink (never the pressed fill's white)
  await expect(page.locator('[data-recur-item="rent"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('[data-recur-item="rent"]').evaluate((el) => getComputedStyle(el).color === getComputedStyle(el.closest('.desk')!).color)).toBe(true);
  await expect(page.locator('[data-r-share]')).toHaveValue('33.33');
  await page.locator('[data-r-day]').fill('25');
  await page.locator('[data-r-save]').click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_t').map((s) => [s.data.day, s.data.ps, s.ok])).toEqual([[25, 3333, true]]);

  await page.locator('[data-tab="settings"]').click();
  await expect(page.locator('[data-cfg-a]')).toHaveValue('33.33');
  await expect(page.locator('[data-desk-config]')).toContainText('ウェイ pays');
  await page.locator('[data-cfg-cat]').fill('ペット');
  await page.locator('[data-cfg-cat]').press('Enter');
  await page.locator('[data-cfg-save]').click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_c' && s.ok).map((s) => s.data)).toEqual([{ id: 'cfg', cats: ['Groceries', 'Rent', 'ペット'], split: { A: 3333, B: 5000 }, notes: [] }]);
  // typed to the hundredth: saved so
  await page.locator('[data-cfg-b]').fill('66.67');
  await page.locator('[data-cfg-save]').click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_c' && s.ok).map((s) => s.data.split)).toEqual([{ A: 3333, B: 5000 }, { A: 3333, B: 6667 }]);
});

test('定期: a cost changed on a phone since the form opened is never written over: the save refused, the form shows it as it is now', async ({ page, context }) => {
  const rec = await openDesk(page, context, { clock: true });
  await page.locator('[data-tab="recurring"]').click();
  await page.locator('[data-recur-item="rent"]').click();
  await expect(page.locator('[data-r-amt]')).toHaveValue('90000');
  rec.event('B', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 95000, ps: null, months: [], day: 27, from: '2026-09', to: null });
  await backLater(page);
  await expect(page.locator('[data-recur-item="rent"]')).toContainText('¥95,000');
  await page.locator('[data-r-day]').fill('25');
  await page.locator('[data-r-save]').click();
  await expect(toast(page)).toContainText('Changed elsewhere');
  await expect(page.locator('[data-r-amt]')).toHaveValue('95000');
  await expect(page.locator('[data-r-day]')).toHaveValue('27');
  expect(rec.sent.filter((s) => s.type === 'fin_t')).toEqual([]);
  // an amount past ¥100,000,000: nothing said while typed; Save refused says the bound at the field (as every form),
  // the box focused and described by it, nothing sent; gone as the box is edited
  await page.locator('[data-r-amt]').fill('200000000');
  await expect(page.locator('[data-r-error="amt"]')).toHaveCount(0);
  await page.locator('[data-r-save]').click();
  await expect(page.locator('[data-r-error="amt"]')).toHaveText('Enter an amount up to ¥100,000,000.');
  await expect(page.locator('[data-r-amt]')).toBeFocused();
  expect(rec.sent.filter((s) => s.type === 'fin_t')).toEqual([]);
  await page.locator('[data-r-amt]').fill('95000');
  await expect(page.locator('[data-r-error="amt"]')).toHaveCount(0);
  // saved again over what it is now: taken
  await page.locator('[data-r-day]').fill('25');
  await page.locator('[data-r-save]').click();
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_t').map((s) => [s.data.amt, s.data.day, s.ok])).toEqual([[95000, 25, true]]);
});

test('設定: a category renamed moves its rows (entries, the recurring cost, my bank lines and rules) with Settings, previewed with counts, one group', async ({ page, context }) => {
  const rec = await openDesk(page, context, {
    more: (r) => {
      r.event('A', 'fin_b', { id: 'A:sony:2026-11-02:-700:0', acct: 'sony', d: '2026-11-02', yen: -700, bal: 10_000, memo: 'RENTALS', v: 'p', cat: 'Rent' });
      r.event('A', 'fin_r', { id: 'A:rules', rules: [{ id: 'r1', match: ['RENTALS'], set: { v: 'p' }, cat: 'Rent' }] });
    }
  });
  await page.locator('[data-tab="settings"]').click();
  const cfg = page.locator('[data-desk-config]');
  await cfg.locator('[data-cfg-rename="Rent"]').click();
  await cfg.locator('[data-cfg-rename-input]').fill('Housing');
  await cfg.locator('[data-cfg-rename-input]').press('Enter');
  await expect(cfg.locator('.cats li > span')).toHaveText(['Groceries', 'Dining', 'Household', 'Travel', 'Housing', 'Other']);
  await page.locator('[data-cfg-save]').click();
  // (the seed's 36 entries: every sixth Rent; the rent cost; A's one line and one rule)
  await expect(cfg.locator('[data-cfg-move="Rent"]')).toContainText('Rent (6 entries, 1 recurring, 1 bank line, 1 rule) → Housing');
  const n = rec.sent.length;
  await cfg.locator('[data-cfg-move-yes]').click();
  await expect.poll(() => rec.sent.slice(n).map((s) => [s.type, s.ok])).toEqual([['fin_c', true], ...Array(6).fill(['fin_e', true]), ['fin_t', true], ['fin_b', true], ['fin_r', true]]);
  const sent = rec.sent.slice(n);
  expect(new Set(sent.map((s) => s.group)).size).toBe(1);
  expect(sent[0].data.cats).toEqual(['Groceries', 'Dining', 'Household', 'Travel', 'Housing', 'Other']);
  expect(sent.slice(1).map((s) => (s.type === 'fin_r' ? (s.data.rules as { cat?: string }[])[0].cat : s.data.cat))).toEqual(Array(9).fill('Housing'));
  await page.locator('[data-tab="entries"]').click();
  await expect(cell(page, 'e2e-04', 'cat')).toHaveText('Housing');
  await expect(page.locator('[data-f="cat"] option[value="Rent"]')).toHaveCount(0);
});

test('設定: unsaved edits survive a read of the record (the window back, another device\'s change read in)', async ({ page, context }) => {
  const rec = await openDesk(page, context, { clock: true });
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-cfg-cat]').fill('ペット');
  await page.locator('[data-cfg-cat]').press('Enter');
  await page.locator('[data-cfg-a]').fill('70');
  const before = await balance(page);
  rec.event('B', 'fin_e', { ...seeded(0), amt: 1234 });
  await backLater(page);
  // (the read in: the balance moved by the other device's change)
  await expect.poll(() => balance(page)).not.toBe(before);
  await expect(page.locator('[data-desk-config] .cats li > span').last()).toHaveText('ペット');
  await expect(page.locator('[data-cfg-a]')).toHaveValue('70');
  await expect(page.locator('[data-cfg-save]')).toBeEnabled();
});

test('設定: categories, default shares and note presets saved as one; forward only: past rows kept, a new entry takes the new default', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  await page.locator('[data-tab="settings"]').click();
  const cfg = page.locator('[data-desk-config]');
  await expect(cfg.locator('.cats li')).toHaveCount(6);
  await shot(page, 'desk-settings');
  const save = page.locator('[data-cfg-save]');
  await expect(save).toBeDisabled(); // (nothing changed)
  // a new category; a duplicate and a blank add nothing; one removed, one moved up
  for (const c of ['ペット', 'Rent', '   ']) {
    await page.locator('[data-cfg-cat]').fill(c);
    await page.locator('[data-cfg-cat]').press('Enter');
  }
  await page.getByRole('button', { name: 'Remove Travel' }).click();
  await page.getByRole('button', { name: 'Move Other up' }).click();
  await expect(cfg.locator('.cats li > span')).toHaveText(['Groceries', 'Dining', 'Household', 'Other', 'Rent', 'ペット']);
  // ウェイ keeps 60 % of what ウェイ pays; a share over 100 can't be saved
  await page.locator('[data-cfg-a]').fill('101');
  await expect(save).toBeDisabled();
  await page.locator('[data-cfg-a]').fill('６０％'); // (full-width, a Japanese keyboard's)
  // a preset added (its duplicate not), one removed
  const note = page.getByPlaceholder('New memo');
  for (const n of ['カフェ', 'ランチ']) {
    await note.fill(n);
    await note.press('Enter');
  }
  await page.getByRole('button', { name: 'Remove コンビニ' }).click();
  // Travel's rows offered a move (counted); kept as they are here
  await save.click();
  await expect(cfg.locator('[data-cfg-move="Travel"]')).toContainText('Travel (6 entries)');
  await cfg.locator('[data-cfg-move-skip]').click();
  await expect.poll(() => rec.sent.map((s) => [s.type, s.ok])).toEqual([['fin_c', true]]);
  expect(rec.sent[0].data).toEqual({ id: 'cfg', cats: ['Groceries', 'Dining', 'Household', 'Other', 'Rent', 'ペット'], split: { A: 6000, B: 5000 }, notes: ['ランチ', 'カフェ'] });
  await expect(save).toBeDisabled();

  // no past row rewritten: a Travel entry keeps its category; Travel still a filter (an entry has it)
  await page.locator('[data-tab="entries"]').click();
  await expect(cell(page, 'e2e-33', 'cat')).toHaveText(seeded(33).cat);
  await expect(page.locator('[data-f="cat"] option[value="Travel"]')).toHaveCount(1);
  // a new expense: ウェイ's new default share; a full-width amount (a Japanese keyboard's) read as its digits
  await page.locator('[data-desk-add]').click();
  await expect(page.locator('[data-f-share]')).toHaveValue('60');
  // the share is the payer's (the phone's): untyped, it follows the payer's default; typed (to two decimals), it stays
  const share = page.locator('[data-f-share]'), payer = page.locator('[data-f-payer]');
  await payer.selectOption('B');
  await expect(share).toHaveValue('50');
  await share.fill('33.33');
  await payer.selectOption('A');
  await expect(share).toHaveValue('33.33');
  await share.fill('60');
  await expect(page.locator('[data-f-cat] option')).toHaveText(['Uncategorized', 'Groceries', 'Dining', 'Household', 'Other', 'Rent', 'ペット']);
  await page.locator('[data-f-amt]').fill('￥１，２００');
  await page.locator('[data-f-desc]').fill('ランチ');
  await page.locator('[data-f-save]').click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 1));
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e').map((s) => [s.data.amt, s.data.ps, s.data.payer, s.data.d, s.ok])).toEqual([[1200, 6000, 'A', '2026-11-04', true]]);
  expect(rec.sent.filter((s) => s.type === 'fin_e')).toHaveLength(1);
});

test('この端末: このセッションだけ copies the key to the tab (the island’s kept), back again; 忘れる asks, then lets /money go as the phone does', async ({ page, context }) => {
  await openDesk(page, context);
  const storage = () => page.evaluate(() => ({ key: localStorage.getItem('island.key'), me: localStorage.getItem('island.me'), off: localStorage.getItem('island.moneyOff'), tab: sessionStorage.getItem('island.money.sessionKey') }));
  await page.locator('[data-desk-key]').click();
  await page.locator('[data-desk-session]').check();
  await expect.poll(storage).toMatchObject({ key: KEY_OF.A, off: '1', tab: KEY_OF.A });
  await page.locator('[data-desk-session]').uncheck();
  await expect.poll(storage).toMatchObject({ key: KEY_OF.A, off: null, tab: null });

  // 忘れる: refused at the question, nothing goes; confirmed, all of it
  await page.locator('[data-desk-forget]').click();
  await page.locator('[data-desk-forget-no]').click();
  await expect(page.locator('[data-desk-forget-ask]')).toHaveCount(0);
  await expect(table(page)).toBeVisible();
  expect((await storage()).key).toBe(KEY_OF.A);
  await page.locator('[data-desk-key]').click();
  await page.locator('[data-desk-forget]').click();
  await page.locator('[data-desk-forget-yes]').click();
  await expect(page.locator('[data-desk-pair]')).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await expect.poll(storage).toEqual({ key: KEY_OF.A, me: '"A"', off: '1', tab: null });
  await page.reload();
  await expect(page.locator('[data-desk-pair]')).toBeVisible();
});

test('pairing with a code: このセッションだけ (the default) writes nothing to localStorage; a wrong code says so', async ({ page, context }) => {
  const rec = newRecord();
  rec.event('A', 'fin_e', { id: 'p1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: 'パン', cat: '' });
  await rec.pair(context, 'A', { key: false });
  await page.goto('money/');
  const form = page.locator('[data-desk-pair]');
  await expect(form).toBeVisible();
  const go = form.getByRole('button', { name: 'Connect' });
  await page.locator('[data-pair-code]').fill('ABCD-EF');
  await expect(go).toBeDisabled();
  await page.locator('[data-pair-code]').fill('ABCD-EFGH');
  await go.click();
  await expect(form.locator('.err')).toHaveText('That code is wrong or has expired');
  await page.locator('[data-pair-code]').fill(rec.paircode('A').toLowerCase());
  await go.click();
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('island.') && k !== 'island.log'))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('island.money.sessionKey'))).toBe(KEY_OF.A);
  await expect(page.locator('[data-desk]')).toHaveAttribute('data-me', 'A');
});

test('pairing on a browser holding another person’s island key: replaced only on a confirm; refused, nothing kept (as the phone view)', async ({ page, context }) => {
  const rec = newRecord();
  await rec.pair(context, 'A', { key: false });
  // うめ's island signed in here once, with a key the record no longer takes
  await context.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('island.key', 'stale-key');
    localStorage.setItem('island.me', '"B"');
    localStorage.setItem('island.queue', '[{"id":"unsent"}]');
  });
  await page.goto('money/');
  await expect(page.locator('[data-desk-pair]')).toBeVisible();
  await page.getByRole('checkbox', { name: /This session only/ }).uncheck();
  await page.locator('[data-pair-code]').fill(rec.paircode('A'));
  await page.locator('[data-desk-pair]').getByRole('button', { name: 'Connect' }).click();
  await expect(page.locator('[data-desk-replace-ask]')).toContainText('うめ\'s key');
  await page.locator('[data-desk-replace-no]').click();
  await expect(page.locator('[data-desk-pair] .err')).toBeVisible();
  const kept = await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me'), localStorage.getItem('island.queue'), sessionStorage.getItem('island.money.sessionKey')]);
  expect(kept).toEqual(['stale-key', '"B"', '[{"id":"unsent"}]', null]);

  // confirmed (a fresh code): replaced, うめ's unsent island events dropped
  await page.locator('[data-pair-code]').fill(rec.paircode('A'));
  await page.locator('[data-desk-pair]').getByRole('button', { name: 'Connect' }).click();
  await page.locator('[data-desk-replace-yes]').click();
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  const replaced = await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me'), localStorage.getItem('island.queue')]);
  expect(replaced).toEqual([KEY_OF.A, '"A"', null]);
});
