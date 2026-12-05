// お金の管理's changes (docs/finance.md "The desktop", "Batches"): a bulk change previewed (its count, the balance before
// → after, the preview's change the one the record then shows) and sent as ONE group, ⌘Z sending the inverse and
// leaving a row someone else changed since alone, a preview made stale by another device's edit planned again, never
// written over it, the 256-row cap, a delete's typed 「削除」, a restore, a row's 履歴, and a send the record can't
// reach (未送信, 再送) or refuses (put back). On a record of its own (e2e/record.ts); the rules: desk/*.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { backLater, balance, cell, DESK, editor, openDesk, row, SEEDED, seeded, shot, table, toast, UNDO } from './moneyDesk.ts';
import { RELAY } from './relay.ts';

test.use(DESK);

/** The カフェ entries (01, 09, 17, 25, 33) selected. */
async function cafes(page: Page) {
  await page.locator('[data-f="q"]').fill('カフェ');
  await expect(table(page)).toHaveAttribute('data-rows', '5');
  await page.locator('[data-desk-all]').check();
  await expect(page.locator('[data-desk-bulk]')).toHaveAttribute('data-desk-bulk', '5');
}
const preview = (page: Page) => page.locator('[data-desk-preview]');
const yes = (page: Page) => page.locator('[data-desk-bulk-yes]');

test('a bulk change: previewed with its count and balance change, sent as one batch, undone with ⌘Z', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await cafes(page);
  // (the URL written once the typing pauses: deskParts debounced)
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('カフェ');
  // (a select applies on its change)
  await page.locator('[data-bulk-payer]').selectOption('B');
  await expect(preview(page)).toHaveAttribute('data-count', '3'); // e2e-09 and -33 were B's already (i % 3 = 0)
  await expect(preview(page)).toContainText('2 left as they are');
  const delta = Number(await preview(page).getAttribute('data-delta'));
  expect(delta).toBeLessThan(0);
  await shot(page, 'desk-preview');
  const before = await balance(page);
  await yes(page).click();
  for (const id of ['e2e-01', 'e2e-09', 'e2e-17', 'e2e-25', 'e2e-33']) await expect(cell(page, id, 'payer')).toHaveText('うめ');
  await expect.poll(() => rec.sent.filter((s) => s.data.payer === 'B' && s.ok).length).toBe(3);
  // the balance moved by what the preview said
  await expect.poll(() => balance(page)).toBe(before + delta);
  await expect(page.locator('[data-desk-bulk]')).toHaveCount(0); // (the selection let go)

  await expect(page.locator('[data-desk-undo]')).toBeEnabled(); // (the record took it)
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('body').press(UNDO);
  for (const id of ['e2e-01', 'e2e-17', 'e2e-25']) await expect(cell(page, id, 'payer')).toHaveText('ウェイ');
  for (const id of ['e2e-09', 'e2e-33']) await expect(cell(page, id, 'payer')).toHaveText('うめ');
  await expect.poll(() => balance(page)).toBe(before);
  await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(6);
  await expect(toast(page)).toContainText('Undone');
  // nothing more to undo
  await page.locator('body').press(UNDO);
  await expect(toast(page)).toHaveText('Nothing to undo');
});

test('a category and a share in bulk: a category moves no balance; a share leaves the settlement as it is, and moves it as previewed', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await cafes(page);
  await page.locator('[data-bulk-cat]').selectOption('Rent');
  await expect(preview(page)).toHaveAttribute('data-count', '5');
  await expect(preview(page)).toHaveAttribute('data-delta', '0');
  await expect(preview(page)).toContainText('(no change)');
  await yes(page).click();
  await expect.poll(() => rec.sent.filter((s) => s.data.cat === 'Rent' && s.ok).length).toBe(5);

  // October's rows, the settlement among them; ウェイ takes all of each
  await page.locator('[data-f="q"]').fill('');
  await page.locator('[data-f="from"]').selectOption('2026-10');
  await page.locator('[data-f="to"]').selectOption('2026-10');
  await expect(table(page)).toHaveAttribute('data-rows', '13');
  await page.locator('[data-desk-all]').check();
  // Split % (the payer's share) previewed on Enter; 101 is no split
  const share = page.locator('[data-bulk-share]');
  await share.fill('101');
  await share.press('Enter');
  await expect(preview(page)).toHaveCount(0);
  await expect(page.locator('[data-bulk-share-error]')).toHaveText('Split: the payer’s share, 0 to 100');
  await expect(share).toHaveAttribute('aria-invalid', 'true');
  // a split to the basis point (33.33, the old app's thirds) kept as typed; the dialog centred like 追加, with its ✕;
  // closed, the focus back on the box that opened it
  await share.fill('33.33');
  await share.press('Enter');
  await expect(preview(page)).toContainText('33.33 : 66.67');
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const box = (await page.locator('dialog[open]').boundingBox())!;
  expect(900 - (box.y + box.height)).toBeGreaterThanOrEqual(32);
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  await expect(page.locator('dialog[open] .nav.close')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  await expect(share).toBeFocused();
  await share.fill('１００'); // (full-width, a Japanese keyboard's)
  await share.press('Enter');
  await expect(preview(page)).toHaveAttribute('data-count', '12');
  await expect(preview(page)).toContainText('1 left as they are');
  const delta = Number(await preview(page).getAttribute('data-delta')), before = await balance(page);
  await yes(page).click();
  await expect.poll(() => balance(page)).toBe(before + delta);
  for (const i of [12, 13]) await expect(cell(page, seeded(i).id, 'ps')).toHaveText('100 : 0');
  await expect(cell(page, 'e2e-settle', 'ps')).toHaveText('—');
  expect(rec.sent.filter((s) => s.data.id === 'e2e-settle')).toEqual([]);
});

test('a delete asks for 「削除」 typed first; 履歴 lists who changed what; 元に戻す brings it back', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const before = await balance(page);
  await row(page, 'e2e-30').locator('[data-desk-check]').click();
  await page.locator('[data-bulk-del]').click();
  await expect(yes(page)).toBeDisabled();
  await page.locator('[data-desk-word]').fill('del');
  await expect(yes(page)).toBeDisabled();
  await page.locator('[data-desk-word]').fill('delete');
  await yes(page).click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED - 1));
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-30' && typeof s.data.del === 'number').length).toBe(1);
  await expect.poll(() => balance(page)).not.toBe(before);

  await page.locator('[data-f="del"]').check();
  await row(page, 'e2e-30').locator('[data-desk-history]').click();
  const drawer = page.locator('[data-desk-drawer="e2e-30"]');
  const entries = drawer.locator('[data-log-seq]');
  await expect(entries).toHaveCount(2);
  // newest first: the delete (有効 → 削除) by ウェイ; then the entry's making by うめ (B paid: i % 3 = 0)
  const del = entries.filter({ has: page.locator('[data-log-field="del"]') });
  await expect(del.locator('[data-log-field="del"]')).toContainText('Active');
  await expect(del.locator('[data-log-field="del"] .now')).toHaveText('Deleted');
  await expect(del.locator('.who')).toHaveText('ウェイ');
  const made = entries.filter({ has: page.locator('.tag') });
  await expect(made.locator('.who')).toHaveText('うめ');
  await expect(made.locator('[data-log-field="amt"] .now')).toHaveText(`¥${seeded(30).amt.toLocaleString('en-US')}`);
  await shot(page, 'desk-history');
  // the drawer takes the focus (its ✕) and gives it back to the row's 履歴
  await expect(drawer.locator('[data-desk-drawer-close]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(cell(page, 'e2e-30', 'desc')).toBeFocused(); // (History from a row: the cursor on its memo first)

  await row(page, 'e2e-30').locator('[data-desk-check]').click();
  await page.locator('[data-bulk-restore]').click();
  await expect(preview(page)).toHaveAttribute('data-count', '1');
  await expect(page.locator('[data-desk-word]')).toHaveCount(0); // (a restore asks no word)
  await yes(page).click();
  await expect(row(page, 'e2e-30')).not.toHaveClass(/gone/);
  await expect.poll(() => balance(page)).toBe(before);
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-30').map((s) => 'del' in s.data)).toEqual([true, false]);
});

test('the cap: 257 rows changed at once are refused (narrow it); 256 go as one group, all taken', async ({ page, context }) => {
  const many = 257;
  const rec = await openDesk(page, context, { edit: true,
    rows: SEEDED + many,
    more: (r) => {
      // (as groups: the record takes 120 requests a minute from a key)
      const rows = Array.from({ length: many }, (_, i) => ({
        type: 'fin_e', data: { id: `bulk-${String(i).padStart(3, '0')}`, k: 'x', d: `2026-08-${String(1 + (i % 28)).padStart(2, '0')}`, amt: 100 + i, payer: 'A', ps: 5000, desc: 'まとめ', cat: 'Other' }
      }));
      for (const part of [rows.slice(0, 200), rows.slice(200)]) expect(r.events('A', part).ok).toBe(true);
    }
  });
  await page.locator('[data-f="q"]').fill('まとめ');
  await expect(table(page)).toHaveAttribute('data-rows', String(many));
  await page.locator('[data-desk-all]').check();
  await page.locator('[data-bulk-cat]').selectOption('Groceries');
  await expect(preview(page)).toHaveAttribute('data-count', String(many));
  await expect(preview(page)).toContainText('At most 256 rows can change at once');
  await expect(yes(page)).toBeDisabled();
  await page.locator('[data-desk-bulk-no]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  await table(page).locator('[data-r="0"] [data-desk-check]').click();
  await expect(page.locator('[data-desk-bulk]')).toHaveAttribute('data-desk-bulk', String(many - 1));
  await page.locator('[data-bulk-cat]').selectOption('Groceries');
  await expect(preview(page)).toHaveAttribute('data-count', '256');
  await yes(page).click();
  await expect.poll(() => rec.sent.filter((s) => s.data.cat === 'Groceries' && s.ok).length).toBe(256);
  expect(rec.sent.filter((s) => !s.ok)).toEqual([]);
});

test('another device’s edit during a preview: planned again and shown again, its edit kept, never written over', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await cafes(page);
  await page.locator('[data-bulk-cat]').selectOption('Rent');
  await expect(preview(page)).toHaveAttribute('data-count', '5');
  // うめ's phone changes e2e-17's amount meanwhile; the desk reads it as the window comes back
  expect(rec.event('B', 'fin_e', { ...seeded(17), amt: 4321 }).ok).toBe(true);
  await backLater(page);
  await expect(cell(page, 'e2e-17', 'amt')).toHaveText('¥4,321');
  await yes(page).click();
  await expect(toast(page)).toHaveText('Changed elsewhere, so the preview was updated');
  await expect(preview(page)).toHaveAttribute('data-count', '5');
  expect(rec.sent).toEqual([]);
  await yes(page).click();
  await expect.poll(() => rec.sent.filter((s) => s.ok).map((s) => [s.data.id, s.data.cat, s.data.amt])).toContainEqual(['e2e-17', 'Rent', 4321]);
  await expect(cell(page, 'e2e-17', 'amt')).toHaveText('¥4,321');
});

test('⌘Z after another device changed one of the rows: the rest put back, that row left as they made it', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await cafes(page);
  await page.locator('[data-bulk-cat]').selectOption('Rent');
  await yes(page).click();
  await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(5);
  expect(rec.event('B', 'fin_e', { ...seeded(25), cat: 'Rent', desc: 'カフェ（うめ）' }).ok).toBe(true);
  await backLater(page);
  await expect(cell(page, 'e2e-25', 'desc')).toHaveText('カフェ（うめ）');
  await page.locator('body').press(UNDO);
  await expect(toast(page)).toContainText('1 left as they are: changed elsewhere since');
  for (const i of [1, 9, 17, 33]) await expect(cell(page, seeded(i).id, 'cat')).toHaveText(seeded(i).cat);
  await expect(cell(page, 'e2e-25', 'cat')).toHaveText('Rent');
  await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(9);
  expect(rec.sent.filter((s) => s.data.id === 'e2e-25' && s.who === 'A')).toHaveLength(1);
});

test('履歴 a page at a time: もっと見る reads the older changes, then is gone', async ({ page, context }) => {
  // e2e-35 (on screen: the newest) changed 40 times since its making: 41 rows of fin_log, 30 shown then the 11 older
  await openDesk(page, context, { edit: true, more: (rec) => { for (let n = 1; n <= 40; n++) rec.event('A', 'fin_e', { ...seeded(35), amt: 1000 + n }); } });
  const finlogs: unknown[] = [];
  page.on('request', (r) => {
    const body = r.postDataJSON?.() as { action?: string } | null;
    if (body?.action === 'finlog') finlogs.push(body);
  });
  await row(page, 'e2e-35').locator('[data-desk-history]').click();
  const drawer = page.locator('[data-desk-drawer="e2e-35"]');
  await expect(drawer.locator('[data-log-seq]')).toHaveCount(30);
  await expect(drawer.locator('[data-log-seq]').first().locator('[data-log-field="amt"] .now')).toHaveText('¥1,040');
  await drawer.locator('[data-log-more]').click();
  await expect(drawer.locator('[data-log-seq]')).toHaveCount(41);
  await expect(drawer.locator('[data-log-seq]').last().locator('.tag')).toHaveText('Added');
  await expect(drawer.locator('[data-log-more]')).toHaveCount(0);
  // (one read of the row's history: a page of the record's holds all 41; もっと見る shows the rest)
  expect(finlogs).toEqual([expect.objectContaining({ id: 'e2e-35', type: 'fin_e', limit: 100 })]);
});

test('the record out of reach: 未送信 with 再送 (the same change, taken once); the record refusing: the row put back', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  rec.offline(true);
  await cell(page, 'e2e-35', 'amt').dblclick();
  await editor(page).fill('4500');
  await editor(page).press('Enter');
  await expect(cell(page, 'e2e-35', 'amt')).toHaveText('¥4,500');
  await expect(toast(page)).toContainText('Not sent');
  await expect(page.locator('[data-desk-badge]')).toHaveText('Offline · Not sent (1)'); // (the network up, the record not: never Live)
  await expect(page.locator('[data-desk-badge]')).toHaveAttribute('data-desk-badge', 'off');
  await expect(cell(page, 'e2e-35', 'desc')).toContainText('Saving…');
  expect(rec.sent).toEqual([]);
  // still away: 再送 keeps it
  await page.locator('[data-desk-resend]').click();
  await expect(page.locator('[data-desk-badge]')).toContainText('Not sent (1)');
  rec.offline(false);
  await page.locator('[data-desk-resend]').click();
  await expect(page.locator('[data-desk-badge]')).toHaveText('Live');
  await expect(page.locator('[data-desk-resend]')).toHaveCount(0);
  await expect(cell(page, 'e2e-35', 'desc')).not.toContainText('Saving…');
  expect(rec.sent.map((s) => [s.data.id, s.data.amt, s.ok])).toEqual([['e2e-35', 4500, true]]);

  // refused (all or none: the record keeps none of it): said, and the record's value read again and shown
  await page.route(`${RELAY}/**`, (route) => {
    const body = JSON.parse(route.request().postData() || '{}') as { action?: string; events?: unknown[] };
    if (body.action !== 'events') return route.fallback();
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, results: (body.events ?? []).map(() => ({ ok: false, error: 'bad_request', detail: 'amt' })) }) });
  });
  await cell(page, 'e2e-34', 'amt').dblclick();
  await editor(page).fill('777');
  await editor(page).press('Enter');
  await expect(toast(page)).toContainText('Couldn’t send');
  await expect(cell(page, 'e2e-34', 'amt')).toHaveText(`¥${seeded(34).amt.toLocaleString('en-US')}`);
  await expect(page.locator('[data-desk-undo]')).toBeEnabled(); // (only the taken change to undo)
  await expect(page.locator('[data-desk-badge]')).not.toContainText('Not sent');
});

test('a row picked by its box shows ticked, as highlighted; picked again, both go; a shift-click ticks the range', async ({ page, context }) => {
  await openDesk(page, context, { edit: true });
  const box = (r: number) => table(page).locator(`[data-r="${r}"] [data-desk-check]`);
  await box(0).click();
  await expect(box(0)).toBeChecked();
  await expect(table(page).locator('[data-r="0"]')).toHaveAttribute('aria-selected', 'true');
  await box(3).click({ modifiers: ['Shift'] });
  for (const r of [0, 1, 2, 3]) await expect(box(r), `row ${r}`).toBeChecked();
  await expect(page.locator('[data-desk-bulk]')).toHaveAttribute('data-desk-bulk', '4');
  await box(0).click();
  await expect(box(0)).not.toBeChecked();
  await expect(table(page).locator('[data-r="0"]')).toHaveAttribute('aria-selected', 'false');
});

test('a bulk select with the keys: a typed letter previews nothing, Enter does; Mark as settlement and back', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await cafes(page);
  // (a letter picks an option at once: no preview mid-typing)
  const cat = page.locator('[data-bulk-cat]');
  await cat.focus();
  await page.keyboard.press('r');
  await expect(cat).toHaveValue('Rent');
  await expect(preview(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(preview(page)).toHaveAttribute('data-count', '5');
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  expect(rec.sent).toEqual([]);

  // the type: e2e-01 marked as a settlement (its share 0, the balance moved as previewed), then an expense again
  await page.locator('[data-bulk-clear]').click();
  await page.locator('[data-f="q"]').fill('');
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  await row(page, 'e2e-01').locator('[data-desk-check]').click();
  await page.locator('[data-bulk-type]').selectOption('s');
  await expect(preview(page)).toContainText('Mark as settlement');
  await expect(preview(page)).toHaveAttribute('data-count', '1');
  const delta = Number(await preview(page).getAttribute('data-delta')), before = await balance(page);
  await yes(page).click();
  await expect(cell(page, 'e2e-01', 'desc')).toContainText('Settlement');
  await expect(cell(page, 'e2e-01', 'ps')).toHaveText('—');
  await expect.poll(() => balance(page)).toBe(before + delta);
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-01' && s.ok).map((s) => [s.data.k, s.data.ps])).toEqual([['s', 0]]);
  await row(page, 'e2e-01').locator('[data-desk-check]').click();
  await page.locator('[data-bulk-type]').selectOption('x');
  await expect(preview(page)).toContainText('Mark as expense');
  await yes(page).click();
  // (an expense again: the payer's default split, the config's 50 : 50)
  await expect(cell(page, 'e2e-01', 'ps')).toHaveText('50 : 50');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-01' && s.ok).map((s) => [s.data.k, s.data.ps])).toEqual([['s', 0], ['x', 5000]]);
});
