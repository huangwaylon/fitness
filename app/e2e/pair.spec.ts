// Pairing (routes/pair): the key field takes hex only, and a key that can't be right yet says what a key is, as the
// check has it (32+ characters, 0-9 and a-f), and where it comes from (the link fills it in); 接続 waits till then.
// No relay: never sent (a refused key's answer routed here).
import { expect, test } from './fixtures.ts';
import { RELAY_ORIGIN } from './relay.ts';

test.use({ viewport: { width: 393, height: 852 } });

test('the key\'s rule as the check has it; 接続 not yet till then', async ({ page }) => {
  await page.goto('pair?date=2026-11-12T12:00');
  const key = page.locator('#code'), msg = page.locator('#pair-msg'), go = page.locator('form button[type=submit]');
  await key.fill('abcxyz12');
  await expect(key).toHaveValue('abc12'); // not hex: dropped
  await expect(msg).toHaveText('32文字以上（0〜9とa〜f）のキーです。届いたリンクを開くと自動で入ります');
  await expect(go).toHaveAttribute('aria-disabled', 'true');
  await key.fill('0123456789abcdef0123456789abcdef');
  await expect(msg).toHaveText('');
  await expect(go).toHaveAttribute('aria-disabled', 'false');
  await expect(go).toHaveCSS('outline-style', 'none');
});

// The language: the kit's Segmented s (the viewer's switch's look), 日本語 | English as 設定 and お金 name them, each in its
// own voice; a pick is the app's language at once.
test('日本語 | English: one segmented switch, each name in its own language', async ({ page }) => {
  await page.goto('pair?date=2026-11-12T12:00');
  const ja = page.locator('[data-pair-lang="ja"]'), en = page.locator('[data-pair-lang="en"]');
  await expect(page.locator('.lang .seg')).toHaveAccessibleName('言語');
  await expect(ja).toHaveText('日本語');
  await expect(ja).toHaveAttribute('lang', 'ja');
  await expect(en).toHaveAttribute('lang', 'en');
  await expect(ja).toHaveAttribute('aria-pressed', 'true');
  await en.click();
  await expect(en).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('form button[type=submit]')).toHaveText('Connect');
});

// A refused key: Copper turns it away (Booker only while it can't be checked); the page's 言語 switched after keeps
// the guard and says it in the new language.
test('a wrong key: Copper and its line, both kept through a 言語 switch', async ({ page }) => {
  await page.route(`${RELAY_ORIGIN}/**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'unauthorized' }) }));
  await page.goto('pair?date=2026-11-12T12:00');
  await page.locator('#code').fill('0123456789abcdef0123456789abcdef');
  await page.locator('form button[type=submit]').click();
  const msg = page.locator('#pair-msg'), gate = page.locator('[data-gate]');
  await expect(msg).toHaveText('キーをもう一度ご確認ください');
  await expect(gate).toHaveAttribute('data-gate', 'copper');
  await page.locator('[data-pair-lang="en"]').click();
  await expect(msg).toHaveText("That key didn't work. Take another look");
  await expect(gate).toHaveAttribute('data-gate', 'copper');
});
