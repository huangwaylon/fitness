// 共有 (docs/sharing.md "The 共有 page", docs/travel.md "Sharing"): the trips list → the share disc → the 共有 sheet over it, on a
// phone paired with a record of its own (e2e/record.ts: the relay's real code, `POST /share` by its real gate). Made
// (新しい共有, 旅行 picked) with the default 1年, コピー and 共有… (navigator.share and the clipboard stubbed: https://umeway.github.io/#<token>), then a FRESH phone with no key reads
// the link as the friends' viewer does (`POST /share {t}`: the viewer itself, another build, is e2e-pub's): every trip's
// 持ち物 and notes, a planted booking ref 🔒, the {p:} values never sent (the guest's item as anyone's), no key in any
// request; the owner's list shows the visit; 無効にする → the read is gone; 期限を変更 brings it back; an ended share 削除
// (取り消す), the ended ones all deleted after a confirm, a calendar's link without its calendar.
// The guest's share disc as a member's (2026-11-24). Day and night shots at 393×659 (SHOTS=<dir>).
import { expect, howOf, test, type Browser, type BrowserContext, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { openTrips, tripsSheet } from './trips.ts';
import { newRecord } from './record.ts';
import { KEYS, RELAY_ORIGIN } from './relay.ts';
import { fromMenu } from './hud.ts';
import { shot } from './shots.ts';
import { friendRead, sentAfter, sentOf, stubSend } from './sendStubs.ts';

test.use({ viewport: { width: 393, height: 659 } });
type Rec = ReturnType<typeof newRecord>;
const VIEW = { width: 393, height: 659 };

/** WebKit taps (the phones' input), Chromium clicks. */

/** A member's (or the guest's) phone on `rec`, the trips list open; navigator.share and the clipboard stubbed (what they were
 *  given in window.__shared / __copied). */
async function member(browser: Browser, rec: Rec, who: 'A' | 'B' | 'G', touch: boolean, to: 'trips' | 'hiking' | 'shares' = 'trips'): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEW, hasTouch: touch });
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await stubSend(context);
  await rec.pair(context, who);
  const page = await context.newPage();
  // (the trail photos' pictures: a 1×1 PNG, never the relay)
  await page.route(`${RELAY_ORIGIN}/himg/**`, (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
  await page.goto('');
  await islandUp(page);
  if (to === 'trips') await openTrips(page);
  else await fromMenu(page, to, touch ? 'tap' : 'click');
  return page;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** A friend's phone: never paired, no key; on one of the site's static files (a page of the origin, nothing of the app). */
async function visitor(browser: Browser, rec: Rec, touch: boolean): Promise<{ context: BrowserContext; page: Page; posted: string[] }> {
  const context = await browser.newContext({ viewport: VIEW, hasTouch: touch });
  await rec.visitor(context);
  const page = await context.newPage();
  const posted: string[] = [];
  page.on('request', (r) => posted.push(`${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}`));
  await page.goto('robots.txt');
  return { context, page, posted };
}

/** Day and night pictures (SHOTS=<dir>): the theme's night set by hand for the second (the record's clock is noon). */
async function shots(page: Page, name: string, project: string) {
  if (!process.env.SHOTS) return;
  await shot(page, `${name}-day-${project}`);
  const was = await page.evaluate(() => document.documentElement.dataset.tod);
  await page.evaluate(() => (document.documentElement.dataset.tod = 'night'));
  await shot(page, `${name}-night-${project}`);
  await page.evaluate((t) => (document.documentElement.dataset.tod = t), was ?? 'day');
}

const level = (page: Page) => page.locator('dialog[open] [data-shares]');
const row = (page: Page) => level(page).locator('[data-share-row]').first();

/** What the record holds besides the guides: notes with private values and free text, a member's packing item with a
 *  booking ref in its note, the guest's item (shared as anyone's, 2026-11-24). */
function plant(rec: Rec) {
  const at = rec.now();
  for (const [who, type, data] of [
    ['A', 'trip_note', { trip: 'okinawa', at, v: { flightRef: 'SECRETPNR1', meet: '集合 那覇空港 9:00', memo: 'レンタカー 予約 XK7Q2P' } }],
    ['A', 'trip_note', { trip: 'nz', at, v: { flightRef: 'NZSECRET1', traveller1: 'HUANG/WAYLON', plan: 'Taupō は天気次第' } }],
    ['A', 'pack', { trip: 'okinawa', id: '_e2eitem1', at, kind: 'item', cat: 'ok-0', ord: 9, name: { ja: 'お土産リスト' }, note: { ja: '確認番号 4F7K9Z' }, by: 'A' }],
    ['G', 'pack', { trip: 'nz', id: '_e2eguest1', at, kind: 'item', cat: 'nz-0', ord: 9, name: { ja: 'GUESTITEM' }, by: 'G' }]
  ] as const) expect(rec.event(who, type, data as Record<string, unknown>)).toMatchObject({ ok: true });
}
const SECRETS = ['SECRETPNR1', 'XK7Q2P', 'NZSECRET1', 'HUANG', '4F7K9Z'];
const TRAILS_WHAT = 'すべてのトレイルと、その写真（だれのものも）';

test('a member makes a 1年 link to the trips page; a fresh phone with no key reads every trip with 持ち物 and notes (🔒)', async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  plant(rec);
  const a = await member(browser, rec, 'A', touch);
  // the share disc: 共有 a paper sheet over 旅行 (✕ back to it, 旅行 still open under it)
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await expect(level(a)).toHaveAttribute('data-over', 'true');
  await level(a).locator('[data-nav-close]')[how]();
  await expect(level(a)).toHaveCount(0);
  await expect(tripsSheet(a).locator('[data-trip-list]')).toBeVisible();
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await expect(level(a).locator('[data-share-new]')).toBeVisible();
  await shots(a, 'owner-empty', browserName);
  await level(a).locator('[data-share-new]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'new');
  await expect(level(a).locator('[data-share-kind-pick="trips"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(level(a).locator('[data-share-days="365"]')).toHaveAttribute('aria-pressed', 'true');
  await shots(a, 'owner-new', browserName);
  await level(a).locator('[data-share-label]').fill('両親へ');
  // a name typed: ‹ asks before it's thrown away (編集を続ける keeps it)
  await level(a).getByRole('button', { name: '戻る' })[how]();
  await a.locator('dialog[open] [data-discard-keep]')[how]();
  await expect(level(a).locator('[data-share-label]')).toHaveValue('両親へ');
  await level(a).locator('[data-share-make]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await expect(row(a).locator('[data-share-name]')).toHaveText('両親へ');
  await expect(row(a).locator('[data-share-kind-label]')).toHaveText('旅行');
  await expect(row(a)).toContainText('2027/11/4まで');
  // 共有… first (the stub shares it: no banner), then コピー: its 「コピーしました」 comes up at the foot over 共有…'s button,
  // and a click on that button whose pointer was moved there as the banner came up held it (a hover holds a banner) and
  // waited on it for good (the gate's 30 s timeout, 12-15)
  await row(a).locator('[data-share-send]')[how]();
  await row(a).locator('[data-share-copy]')[how]();
  const { copied, shared } = await sentAfter(a, { copied: 1, shared: 1 });
  expect(copied).toHaveLength(1);
  expect(copied[0]).toMatch(/^https:\/\/umeway\.github\.io\/#[A-Za-z0-9_-]{22}$/);
  expect(shared).toEqual([{ url: copied[0], title: '旅行' }]);
  await shots(a, 'owner-made', browserName);

  // a fresh phone, no key, reads it as the friends' viewer does: every trip's 持ち物 and notes, the {p:} values never sent
  const v = await visitor(browser, rec, touch);
  const r = await friendRead(v.page, copied[0]);
  expect(r).toMatchObject({ ok: true, kind: 'trips' });
  const trips = r.data.trips as Record<string, { pack: { id: string; name: { ja: string }; note?: { ja: string } }[]; notes: string[] }>;
  // a coming trip (NZ): its notes' free value; 持ち物 the guest's item (the seed is the bundle's)
  expect(trips.nz.notes).toContain('Taupō は天気次第');
  expect(trips.nz.pack.map((p) => p.name.ja)).toContain('GUESTITEM');
  // a past trip (Okinawa): the member's item, its booking ref 🔒; the notes with the ref 🔒
  expect(trips.okinawa.pack.find((p) => p.id === '_e2eitem1')).toMatchObject({ name: { ja: 'お土産リスト' }, note: { ja: expect.stringContaining('🔒') } });
  expect(trips.okinawa.notes).toContain('集合 那覇空港 9:00');
  expect(trips.okinawa.notes.filter((n) => n.includes('🔒'))).toHaveLength(1);
  // what came over the wire: none of it, and no key
  const wire = JSON.stringify(r);
  for (const x of SECRETS) expect(wire).not.toContain(x);
  expect(rec.shareReads.length).toBeGreaterThan(0);
  for (const key of Object.values(KEYS)) expect(v.posted.filter((p) => p.includes(key))).toEqual([]);
  expect(v.posted.filter((p) => /island\.key|"key"/.test(p))).toEqual([]);

  await v.context.close();
});

test("the link's life: a visit counted on the owner's list, 無効にする ends it (取り消す on the banner), 期限を変更 brings it back; a trip's own level has no disc", async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const a = await member(browser, rec, 'A', touch);
  await tripsSheet(a).locator('[data-trip="nz"]')[how]();
  await expect(tripsSheet(a).locator('[data-trip-view="nz"]')).toBeVisible();
  await expect(tripsSheet(a).locator('[data-share-disc]')).toHaveCount(0);
  await tripsSheet(a).getByRole('button', { name: '戻る' }).first()[how]();
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await level(a).locator('[data-share-new]')[how]();
  await level(a).locator('[data-share-make]')[how]();
  await expect(row(a)).toContainText('2027/11/4まで');
  await row(a).locator('[data-share-copy]')[how]();
  const { copied } = await sentAfter(a, { copied: 1 });
  const v = await visitor(browser, rec, touch);
  expect(await friendRead(v.page, copied[0])).toMatchObject({ ok: true, kind: 'trips' });

  // the owner's list (read again at the next opening): one view
  await level(a).getByRole('button', { name: '閉じる' })[how]();
  await expect(level(a)).toHaveCount(0);
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await expect(row(a).locator('[data-share-views]')).toHaveText(/閲覧 1回（約1人）/);
  await row(a).locator('[data-share-open]')[how]();
  await expect(row(a).locator('[data-share-visit]')).toHaveCount(1);
  await expect(row(a).locator('[data-share-visit]')).toContainText('JP');
  await shots(a, 'owner-visits', browserName);

  // 無効にする: at once, 取り消す on the banner; the friend's read is gone
  await row(a).locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-off]')[how]();
  await expect(a.getByRole('button', { name: '取り消す' })).toBeVisible();
  await expect(level(a).locator('[data-share-state="live"]')).toHaveCount(0);
  expect(await friendRead(v.page, copied[0])).toEqual({ ok: false, error: 'gone', why: 'off' });

  // 期限を変更 on the ended link: live again, the friend reads the trips
  await level(a).locator('[data-share-ended]')[how]();
  await shots(a, 'owner-ended', browserName);
  await level(a).locator('[data-share-state="off"] [data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-renew]')[how]();
  await a.locator('dialog[open] [data-share-renew-30]')[how]();
  await expect(level(a).locator('[data-share-state="live"]')).toHaveCount(1);
  await expect(row(a)).toContainText('2026/12/4まで');
  expect(await friendRead(v.page, copied[0])).toMatchObject({ ok: true, kind: 'trips' });
  await v.context.close();
});

test('ended shares: 削除 at once (取り消す puts it back; sent once the banner ends), 終了した共有を全部削除 after a confirm; a calendar’s link deleted, never its calendar', async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const mk = (b: Record<string, unknown>) => rec.act('A', 'share_make', { kind: 'trips', days: 30, ...b }).row as { id: string };
  const live = mk({ label: '今のリンク' }), old1 = mk({ label: '古いリンク1' }), old2 = mk({ kind: 'trails', label: '古いリンク2' });
  const cal = rec.act('A', 'cal_save', { title: '忘年会', months: ['2026-12'], members: [{ name: 'さくら' }] }) as { cal: { id: string }; share: { id: string } };
  for (const id of [old1.id, old2.id, cal.share.id]) expect(rec.act('A', 'share_set', { id, off: true }).ok).toBe(true);
  const s = await member(browser, rec, 'A', touch, 'shares');
  const card = (id: string) => level(s).locator(`[data-share-row="${id}"]`);
  const dels: string[] = [];
  s.on('request', (r) => void ((r.postData() ?? '').includes('"share_del"') && dels.push(r.postData() ?? '')));
  // a live share's ⋯ has no 削除 (無効にする first)
  await card(live.id).locator('[data-share-more]')[how]();
  await expect(s.locator('dialog[open] [data-share-act-off]')).toBeVisible();
  await expect(s.locator('dialog[open] [data-share-act-del]')).toHaveCount(0);
  await s.locator('dialog[open] [data-nav-close]').last()[how]();
  await expect(s.locator('dialog[open] [data-share-act-off]')).toHaveCount(0);
  await level(s).locator('[data-share-ended]')[how]();
  await expect(level(s).locator('[data-share-state="off"]')).toHaveCount(3);

  // 削除: the card gone at once; 取り消す puts it back, nothing sent
  await card(old1.id).locator('[data-share-more]')[how]();
  await s.locator('dialog[open] [data-share-act-del]')[how]();
  await expect(card(old1.id)).toHaveCount(0);
  await s.getByRole('button', { name: '取り消す' })[how]();
  await expect(card(old1.id)).toHaveCount(1);
  expect(rec.shareRow(old1.id)).not.toBeNull();
  // again, the banner left to end: share_del sent (once: never for the 取り消す), the link gone from the record
  await card(old1.id).locator('[data-share-more]')[how]();
  await s.locator('dialog[open] [data-share-act-del]')[how]();
  // (the pointer off the banner: a hover holds it, and the tap's pointer is where the banner slides in)
  await s.mouse.move(0, 0);
  await expect(s.locator('.banner')).toContainText('共有を削除しました');
  await expect.poll(() => rec.shareRow(old1.id), { timeout: 10_000 }).toBeNull();
  expect(dels).toHaveLength(1);
  await expect(card(old1.id)).toHaveCount(0);

  // 終了した共有を全部削除: a confirm (キャンセル deletes nothing), the calendar's stays said
  await level(s).locator('[data-share-clear]')[how]();
  const ask = s.locator('dialog[open]').last();
  await expect(ask).toContainText('終了した共有2件を削除しますか？');
  await expect(ask.locator('[data-share-clear-ask]')).toContainText('カレンダーは消えません。');
  await ask.locator('[data-confirm-no]')[how]();
  await expect(level(s).locator('[data-share-state="off"]')).toHaveCount(2);
  await level(s).locator('[data-share-clear]')[how]();
  await s.locator('dialog[open] [data-share-clear-yes]')[how]();
  await expect(level(s).locator('[data-share-ended]')).toHaveCount(0);
  await expect(level(s).locator('[data-share-row]')).toHaveCount(1);
  await expect(card(live.id)).toHaveCount(1);
  expect((rec.act('A', 'share_list').rows as { id: string }[]).map((r) => r.id)).toEqual([live.id]);
  expect(rec.act('A', 'cal_get', { id: cal.cal.id })).toMatchObject({ ok: true, cal: { title: '忘年会' }, share: null });
});

test('the guest’s share disc opens the form as a member’s; a member’s level offline says so', async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const g = await member(browser, rec, 'G', touch);
  await expect(tripsSheet(g).locator('[data-trip-list]')).toBeVisible();
  await tripsSheet(g).locator('[data-share-disc]')[how]();
  await level(g).locator('[data-share-new]')[how]();
  await expect(level(g).locator('[data-share-form]')).toBeVisible();
  const b = await member(browser, rec, 'B', touch);
  rec.offline(true);
  await tripsSheet(b).locator('[data-share-disc]')[how]();
  await expect(level(b).locator('[data-share-offline]')).toBeVisible();
  rec.offline(false);
  await level(b).getByRole('button', { name: 'もう一度' })[how]();
  await expect(level(b).locator('[data-share-new]')).toBeVisible();
});

// (sharing redesign 2026-12-08: a share is a kind, nothing picked, no 内容を変更; the 共有 page's sibling rewrites this)
test("トレイル's share disc and the menu's 共有 tile open 共有; a new トレイル share (no picking): every trail, each with every photo on it (anyone's)", async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const at = rec.now();
  // (lake-22's photos: B's and the guest's; A shares them)
  (['B', 'G'] as const).forEach((who, i) => expect(rec.event(who, 'hike_pic', { id: `pe2epic00${i}`, at: at - 1000 + i, slug: 'lake-22', img: `${i}`.repeat(32), th: `${i + 2}`.repeat(32), w: 1600, h: 1200 })).toMatchObject({ ok: true }));
  const a = await member(browser, rec, 'A', touch, 'hiking');
  await a.locator('dialog[open] [data-hiking] [data-trail-share]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await level(a).locator('[data-share-new]')[how]();
  // the opener's kind first and what it shows; then the name and the expiry, 作成
  await expect(level(a).locator('[data-share-kind-pick="trails"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(level(a).locator('[data-share-what]')).toHaveText(TRAILS_WHAT);
  await shots(a, 'owner-trails-new', browserName);
  await level(a).locator('[data-share-label]').fill('友だちへ');
  const made = a.waitForRequest((r) => r.method() === 'POST' && (r.postData() ?? '').includes('"share_make"'));
  await level(a).locator('[data-share-make]')[how]();
  const body = JSON.parse((await made).postData() ?? '{}') as Record<string, unknown>;
  expect(Object.keys(body).filter((k) => !['key', 'action', 'rid', 'sid'].includes(k)).sort()).toEqual(['days', 'kind', 'label']);
  expect(body).toMatchObject({ kind: 'trails', days: 365, label: '友だちへ' });
  // made: its card on the list (the kind, what it shows, its visits: none yet); 今日の閲覧 at the top; コピー: the
  // friends' site's link, the token in its fragment; ⋯ has no 内容を変更
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  const card = level(a).locator('[data-share-kind="trails"]');
  await expect(card.locator('[data-share-kind-label]')).toHaveText('トレイル');
  await expect(card.locator('[data-share-what]')).toHaveText(TRAILS_WHAT);
  await expect(card.locator('[data-share-views]')).toHaveText('まだ閲覧されていません');
  await expect(level(a).locator('[data-share-today]')).toHaveText('今日の閲覧 0 / 5000');
  await shots(a, 'owner-trails-made', browserName);
  await card.locator('[data-share-copy]')[how]();
  const { copied } = await sentAfter(a, { copied: 1 });
  expect(copied).toEqual([expect.stringMatching(/^https:\/\/umeway\.github\.io\/#[A-Za-z0-9_-]{22}$/)]);
  await card.locator('[data-share-more]')[how]();
  await expect(a.locator('dialog[open] [data-share-act-rename]')).toBeVisible();
  await expect(a.locator('dialog[open] [data-share-act-edit]')).toHaveCount(0);
  await a.locator('dialog[open] [data-share-act-copy]')[how]();
  await expect.poll(async () => (await sentOf(a)).copied).toEqual([copied[0], copied[0]]);
  // 名前を変更: a form (✕ + 保存) that replaces the actions; a changed name asks before ✕ throws it away
  await card.locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-rename]')[how]();
  await expect(a.locator('dialog[open] [data-share-act-copy]')).toHaveCount(0); // the actions replaced by the form
  await a.locator('dialog[open] [data-share-rename]').fill('山の友だちへ');
  await a.locator('dialog[open] [data-nav-close]').last()[how]();
  await a.locator('dialog[open] [data-discard-keep]')[how]();
  await a.locator('dialog[open] [data-share-rename-save]')[how]();
  await expect(card.locator('[data-share-name]')).toHaveText('山の友だちへ');

  // a friend's read as the viewer sends it: every trail, lake-22 with both photos as {n, w, h}; B's list (below) shows the visit
  const v = await visitor(browser, rec, touch);
  const friend = await friendRead(v.page, copied[0]);
  expect(friend).toMatchObject({ ok: true, kind: 'trails' });
  const trails = (friend.data as { trails: { key: string; pics: unknown[] }[] }).trails;
  expect(trails.find((x) => x.key === 'lake-22')?.pics).toEqual([{ n: 0, w: 1600, h: 1200 }, { n: 1, w: 1600, h: 1200 }]);
  expect(trails.map((x) => x.key)).toContain('ono-yama');
  await v.context.close();

  // the menu's 共有 tile: the same list as a page of its own (not over another), every kind's shares (B sees A's)
  const s = await member(browser, rec, 'B', touch, 'shares');
  await expect(level(s)).toHaveAttribute('data-level', 'list');
  await expect(level(s)).not.toHaveAttribute('data-over', 'true');
  await expect(level(s).locator('[data-share-kind="trails"] [data-share-name]')).toHaveText('山の友だちへ');
  await expect(level(s).locator('[data-share-kind="trails"] [data-share-views]')).toHaveAttribute('data-share-views', '1');
  // (the friends' day counts reads: the friend's one)
  await expect(level(s).locator('[data-share-today]')).toHaveText('今日の閲覧 1 / 5000');
  await shots(s, 'owner-from-menu', browserName);
});

/** A 共有 banner where every sheet's sits (ui/Toast.svelte, docs/design.md "Banner"): the snackbar at the foot, 8 px over
 *  the floor (its sheet's `.level-acts, [data-toast-floor]`; 共有 has none: over the home indicator's area), never on the
 *  title bar or the lead at the top. `name`: its picture (SHOTS=<dir>). */
async function atFoot(page: Page, text: string, name: string) {
  const b = page.locator('.banner');
  await expect(b).toContainText(text);
  if (process.env.SHOTS) {
    await b.evaluate((el) => Promise.all(el.getAnimations().map((x) => x.finished.catch(() => {}))));
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  }
  await expect(b).toHaveClass(/\bsnack\b/);
  const at = () => b.evaluate((el) => {
    let floor = innerHeight;
    for (const f of (el.closest('dialog') ?? document).querySelectorAll('.level-acts, [data-toast-floor]')) {
      const r = f.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top > 0) floor = Math.min(floor, r.top);
    }
    const r = el.getBoundingClientRect(), lead = document.querySelector('dialog[open] [data-shares] .lead')?.getBoundingClientRect();
    return { gap: Math.round(floor - r.bottom), clear: !lead || r.top >= lead.bottom };
  });
  await expect.poll(async () => { const p = await at(); return p.clear && p.gap >= 8 && p.gap <= 48; }, { timeout: 2000 }).toBe(true);
}

// (one phone a test: three paired phones in one ran past the 30 s a test has under load)
test("共有's banners at the foot, as every sheet's, from りょこう's disc: コピー and 無効にする (取り消す)", async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const a = await member(browser, newRecord(), 'A', touch);
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await level(a).locator('[data-share-new]')[how]();
  await level(a).locator('[data-share-make]')[how]();
  await row(a).locator('[data-share-copy]')[how]();
  await atFoot(a, 'コピーしました', `toast-trips-copy-${browserName}`);
  await row(a).locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-off]')[how]();
  await atFoot(a, '共有を無効にしました', `toast-trips-off-${browserName}`);
});

test("共有's banners at the foot from トレイル's disc (作成, コピー) and the menu's 共有 tile (⋯ コピー)", async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const h = await member(browser, rec, 'A', touch, 'hiking');
  await h.locator('dialog[open] [data-hiking] [data-trail-share]')[how]();
  await level(h).locator('[data-share-new]')[how]();
  await level(h).locator('[data-share-make]')[how]();
  await level(h).locator('[data-share-kind="trails"] [data-share-copy]')[how]();
  await atFoot(h, 'コピーしました', `toast-trails-copy-${browserName}`);
  await h.context().close();

  const s = await member(browser, rec, 'B', touch, 'shares');
  await expect(level(s)).toHaveAttribute('data-level', 'list');
  await level(s).locator('[data-share-kind="trails"] [data-share-more]')[how]();
  await s.locator('dialog[open] [data-share-act-copy]')[how]();
  await atFoot(s, 'コピーしました', `toast-menu-copy-${browserName}`);
});
