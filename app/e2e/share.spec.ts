// 共有 (docs/sharing.md "The 共有 page", docs/travel.md "Sharing"): the trips list → the share disc → the 共有 sheet over it, on a
// phone paired with a record of its own (e2e/record.ts: the relay's real code, `POST /share` by its real gate). Made
// (新しい共有, 旅行 picked) with the default 1年, コピー and 共有… (navigator.share and the clipboard stubbed), then a FRESH phone with no key opens the
// link: the whole trips page (every trip, past and coming), a coming and a past trip opened with their 持ち物 and notes,
// a planted booking ref 🔒, the {p:} values never sent (the guest's item as anyone's), no key in any request, no service worker;
// the owner's list shows the visit; 無効にする → the visitor's page says the link can't be used; 期限を変更 brings it back.
// The guest's share disc as a member's (2026-11-24). Day and night shots at 393×659 (SHOTS=<dir>).
import { expect, test, type Browser, type BrowserContext, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { openTrips, tripsSheet } from './trips.ts';
import { newRecord } from './record.ts';
import { KEYS, RELAY } from './relay.ts';
import { fromMenu } from './hud.ts';
import { shot } from './shots.ts';

test.use({ viewport: { width: 393, height: 659 } });
type Rec = ReturnType<typeof newRecord>;
const VIEW = { width: 393, height: 659 };

/** WebKit taps (the phones' input), Chromium clicks. */
const howOf = (name: string) => (name.startsWith('webkit') ? 'tap' : 'click') as 'tap' | 'click';

/** A member's (or the guest's) phone on `rec`, the trips list open; navigator.share and the clipboard stubbed (what they were
 *  given in window.__shared / __copied). */
async function member(browser: Browser, rec: Rec, who: 'A' | 'B' | 'G', touch: boolean, to: 'trips' | 'hiking' | 'settings' = 'trips'): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEW, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', hasTouch: touch });
  await context.addInitScript(() => {
    localStorage.setItem('e2e.render', 'none');
    const w = window as unknown as { __shared: unknown[]; __copied: string[] };
    w.__shared = [];
    w.__copied = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => void w.__shared.push(d) });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void w.__copied.push(s) } });
  });
  await rec.pair(context, who);
  const page = await context.newPage();
  // (the trail photos' pictures: a 1×1 PNG, never the relay)
  await page.route(`${RELAY}/himg/**`, (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
  await page.goto('');
  await islandUp(page);
  if (to === 'trips') await openTrips(page);
  else await fromMenu(page, to, touch ? 'tap' : 'click');
  return page;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** A visitor's phone: never paired, no key; service workers allowed (none must be registered). */
async function visitor(browser: Browser, rec: Rec, touch: boolean): Promise<{ context: BrowserContext; page: Page; posted: string[] }> {
  const context = await browser.newContext({ viewport: VIEW, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', hasTouch: touch });
  await rec.visitor(context);
  const page = await context.newPage();
  const posted: string[] = [];
  page.on('request', (r) => posted.push(`${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}`));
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

test('a member makes a 1年 link to the trips page; a fresh phone with no key reads every trip with 持ち物 and notes (🔒)', async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  plant(rec);
  const a = await member(browser, rec, 'A', touch);
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await expect(level(a).locator('[data-share-new]')).toBeVisible();
  await shots(a, 'owner-empty', browserName);
  await level(a).locator('[data-share-new]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'new');
  await expect(level(a).locator('[data-share-kind-pick="trips"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(level(a).locator('[data-share-days="365"]')).toHaveAttribute('aria-pressed', 'true');
  await shots(a, 'owner-new', browserName);
  await level(a).locator('[data-share-label]').fill('両親へ');
  await level(a).locator('[data-share-make]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await expect(row(a).locator('[data-share-name]')).toHaveText('両親へ');
  await expect(row(a).locator('[data-share-kind-label]')).toHaveText('旅行');
  await expect(row(a)).toContainText('2027/11/4まで');
  await row(a).locator('[data-share-copy]')[how]();
  await row(a).locator('[data-share-send]')[how]();
  const { copied, shared } = await a.evaluate(() => {
    const w = window as unknown as { __shared: { url: string; title: string }[]; __copied: string[] };
    return { copied: w.__copied, shared: w.__shared };
  });
  expect(copied).toHaveLength(1);
  expect(copied[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+(\/[\w-]+)?\/s#[A-Za-z0-9_-]{22}$/);
  expect(shared).toEqual([{ url: copied[0], title: '旅行' }]);
  await shots(a, 'owner-made', browserName);

  // a fresh phone, no key: the whole trips page, read-only
  const v = await visitor(browser, rec, touch);
  const link = new URL(copied[0]);
  await v.page.goto(`${link.pathname}${link.hash}`);
  const list = v.page.locator('[data-share-trips]');
  await expect(list).toBeVisible();
  for (const id of ['okinawa', 'seattle', 'nz', 'zao']) await expect(list.locator(`[data-trip="${id}"]`)).toBeVisible();
  await expect(list.locator('[data-memories]')).toBeVisible();
  await shots(v.page, 'visitor-list', browserName);

  // a coming trip (NZ: opens on 準備): its notes' free value, its {p:} values 🔒; 持ち物 the seed and the guest's item
  await list.locator('[data-trip="nz"]')[how]();
  const nz = v.page.locator('[data-share-trip="nz"]');
  await nz.locator('[data-trip-tab="prep"]')[how]();
  await expect(nz.locator('[data-share-notes]')).toContainText('Taupō は天気次第');
  await expect(nz.locator('[data-locked]').first()).toBeVisible();
  await nz.locator('[data-trip-tab="pack"]')[how]();
  await expect(nz.locator('[data-share-pack="nz"]')).toContainText('パスポート');
  await expect(nz.locator('[data-share-pack="nz"]')).toContainText('GUESTITEM');
  await shots(v.page, 'visitor-pack', browserName);
  await nz.getByRole('button', { name: '戻る' })[how]();

  // a past trip (Okinawa): 持ち物 with the member's item, its booking ref 🔒; 準備's notes with the ref 🔒
  await list.locator('[data-trip="okinawa"]')[how]();
  const ok = v.page.locator('[data-share-trip="okinawa"]');
  await ok.locator('[data-trip-tab="pack"]')[how]();
  const item = ok.locator('[data-pack-item="_e2eitem1"]');
  await expect(item).toContainText('お土産リスト');
  await expect(item.locator('[data-locked="redacted"]')).toBeVisible();
  await ok.locator('[data-trip-tab="prep"]')[how]();
  const notes = ok.locator('[data-share-notes]');
  await expect(notes).toContainText('集合 那覇空港 9:00');
  await expect(notes).toContainText('レンタカー 予約');
  await expect(notes.locator('[data-locked="redacted"]')).toHaveCount(1);
  await shots(v.page, 'visitor-notes', browserName);
  const html = await v.page.content();
  for (const x of SECRETS) expect(html).not.toContain(x);
  // what came over the wire: none of it either
  expect(rec.shareReads.length).toBeGreaterThan(0);
  expect(await v.page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0)).toBe(0);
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
  const copied = await a.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  const v = await visitor(browser, rec, touch);
  const link = new URL(copied[0]);
  await v.page.goto(`${link.pathname}${link.hash}`);
  await expect(v.page.locator('[data-share-trips]')).toBeVisible();

  // the owner's list (read again at the next opening): one view
  await level(a).getByRole('button', { name: '閉じる' })[how]();
  await expect(level(a)).toHaveCount(0);
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  await expect(row(a).locator('[data-share-views]')).toHaveText(/閲覧 1回（約1人）/);
  await row(a).locator('[data-share-open]')[how]();
  await expect(row(a).locator('[data-share-visit]')).toHaveCount(1);
  await expect(row(a).locator('[data-share-visit]')).toContainText('JP');
  await shots(a, 'owner-visits', browserName);

  // 無効にする: at once, 取り消す on the banner; the visitor's page says it can't be used
  await row(a).locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-off]')[how]();
  await expect(a.getByRole('button', { name: '取り消す' })).toBeVisible();
  await expect(level(a).locator('[data-share-state="live"]')).toHaveCount(0);
  await v.page.reload();
  await expect(v.page.locator('[data-share-gone="off"]')).toBeVisible();
  await shots(v.page, 'visitor-off', browserName);

  // 期限を変更 on the ended link: live again, the visitor reads the trips page
  await level(a).locator('[data-share-ended]')[how]();
  await shots(a, 'owner-ended', browserName);
  await level(a).locator('[data-share-state="off"] [data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-renew]')[how]();
  await a.locator('dialog[open] [data-share-renew-30]')[how]();
  await expect(level(a).locator('[data-share-state="live"]')).toHaveCount(1);
  await expect(row(a)).toContainText('2026/12/4まで');
  await v.page.reload();
  await expect(v.page.locator('[data-share-trips]')).toBeVisible();
  await v.context.close();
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

test("トレイル's share disc and 設定's row open 共有; a new トレイル share: trails picked, each with every photo on it (anyone's); 内容を変更 picks again, the link kept", async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const at = rec.now();
  // (lake-22's photos: B's and the guest's; A shares them)
  (['B', 'G'] as const).forEach((who, i) => expect(rec.event(who, 'hike_pic', { id: `pe2epic00${i}`, at: at - 1000 + i, slug: 'lake-22', img: `${i}`.repeat(32), th: `${i + 2}`.repeat(32), w: 1600, h: 1200 })).toMatchObject({ ok: true }));
  const a = await member(browser, rec, 'A', touch, 'hiking');
  await a.locator('dialog[open] [data-hiking] [data-trail-share]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await level(a).locator('[data-share-new]')[how]();
  // the opener's kind first; nothing picked: 作成 says so; a row each with its photos' count
  await expect(level(a).locator('[data-share-kind-pick="trails"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(level(a).locator('[data-share-need]')).toBeVisible();
  const trail = level(a).locator('[data-share-trail="lake-22"]');
  await expect(trail).toHaveAttribute('data-picked', 'false');
  await expect(trail.locator('[data-share-trail-pics]')).toContainText('写真 2枚');
  await expect(level(a).locator('[data-share-trail="ono-yama"] [data-share-trail-pics]')).toContainText('写真 0枚');
  await trail.getByRole('checkbox')[how]();
  await expect(trail).toHaveAttribute('data-picked', 'true');
  await expect(level(a).locator('[data-share-what]')).toHaveText('トレイル1本と、その写真');
  await shots(a, 'owner-trails-new', browserName);
  await level(a).locator('[data-share-label]').fill('友だちへ');
  const made = a.waitForRequest((r) => r.method() === 'POST' && (r.postData() ?? '').includes('"share_make"'));
  await level(a).locator('[data-share-make]')[how]();
  const body = JSON.parse((await made).postData() ?? '{}') as Record<string, unknown>;
  expect(body).toMatchObject({ kind: 'trails', ref: 'all', days: 365, label: '友だちへ', items: [{ slug: 'lake-22' }] });
  // made: its card on the list (what it shows, its visits like a trips share's: none yet); 今日の閲覧 at the top;
  // コピー: the friends' site's link, the token in its fragment
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  const card = level(a).locator('[data-share-kind="trails"]');
  await expect(card.locator('[data-share-what]')).toHaveText('トレイル1本と、その写真');
  await expect(card.locator('[data-share-views]')).toHaveText('まだ閲覧されていません');
  await expect(level(a).locator('[data-share-today]')).toHaveText('今日の閲覧 0 / 5000');
  await shots(a, 'owner-trails-made', browserName);
  await card.locator('[data-share-copy]')[how]();
  const copied = await a.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual([expect.stringMatching(/^https:\/\/umeway\.github\.io\/trails\/#[A-Za-z0-9_-]{22}$/)]);

  // ⋯ 内容を変更: the trails picked again (lake-22 ticked), ono-yama added, 保存 (share_set {items}); the link unchanged
  await card.locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-edit]')[how]();
  await expect(level(a)).toHaveAttribute('data-level', 'edit');
  await expect(level(a).locator('[data-share-label]')).toHaveCount(0);
  await expect(level(a).locator('[data-share-trail="lake-22"]')).toHaveAttribute('data-picked', 'true');
  await level(a).locator('[data-share-trail="ono-yama"]').getByRole('checkbox')[how]();
  await shots(a, 'owner-trails-edit', browserName);
  const set = a.waitForRequest((r) => r.method() === 'POST' && (r.postData() ?? '').includes('"share_set"'));
  await level(a).locator('[data-share-make]')[how]();
  const setBody = JSON.parse((await set).postData() ?? '{}') as Record<string, unknown>;
  expect(Object.keys(setBody).filter((k) => !['key', 'action', 'rid', 'sid'].includes(k)).sort()).toEqual(['id', 'items']);
  expect(setBody.items).toEqual([{ slug: 'lake-22' }, { slug: 'ono-yama' }]);
  await expect(level(a)).toHaveAttribute('data-level', 'list');
  await expect(card.locator('[data-share-what]')).toHaveText('トレイル2本と、その写真');
  await expect(card.locator('[data-share-name]')).toHaveText('友だちへ');
  await card.locator('[data-share-more]')[how]();
  await a.locator('dialog[open] [data-share-act-copy]')[how]();
  await expect.poll(() => a.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([copied[0], copied[0]]);

  // the app's /s asks for its own kinds (k: trip, trips): a trails token there is gone, no snapshot, not a visit
  const v = await visitor(browser, rec, touch);
  const token = copied[0].split('#')[1];
  const reply = v.page.waitForResponse((r) => r.url() === `${RELAY}/share` && r.request().method() === 'POST');
  await v.page.goto(`s#${token}`);
  expect(await (await reply).json()).toEqual({ ok: false, error: 'gone', why: 'off' });
  await expect(v.page.locator('[data-share-gone="off"]')).toBeVisible();
  // a friend's read as the viewer sends it ({t}): the trails live, photos as {n, w, h}; B's list (below) shows the
  // visit
  const friend = await v.page.evaluate(async ([url, t]) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ t }) })).json(), [`${RELAY}/share`, token]);
  expect(friend).toMatchObject({ ok: true, kind: 'trails', data: { trails: [{ key: 'lake-22', guide: 'lake-22', pics: [{ n: 0, w: 1600, h: 1200 }, { n: 1, w: 1600, h: 1200 }] }, { key: 'ono-yama', pics: [] }] } });
  await v.context.close();

  // 設定's row: the same sheet over 設定, every kind's shares (B sees A's)
  const s = await member(browser, rec, 'B', touch, 'settings');
  await s.locator('dialog[open] [data-settings-shares]')[how]();
  await expect(level(s)).toHaveAttribute('data-level', 'list');
  await expect(level(s).locator('[data-share-kind="trails"] [data-share-name]')).toHaveText('友だちへ');
  await expect(level(s).locator('[data-share-kind="trails"] [data-share-views]')).toHaveAttribute('data-share-views', '1');
  // (the friends' day counts reads, /s's gone one too: 2; the visit is the friend's alone)
  await expect(level(s).locator('[data-share-today]')).toHaveText('今日の閲覧 2 / 5000');
  await shots(s, 'owner-from-settings', browserName);
});

test('an old single-trip link (v1 `trip`) is labelled by its trip, never as the whole trips page; 内容を変更 is a トレイル share\'s alone', async ({ browser, browserName }) => {
  const how = howOf(browserName), touch = how === 'tap';
  const rec = newRecord();
  const exp = new Date(rec.now() + 30 * 86_400_000).toISOString();
  const TRIP = { id: '0123456789abcdef', token: 'A'.repeat(22), kind: 'trip', ref: 'okinawa', label: '', by: 'A', at: new Date(rec.now() - 86_400_000).toISOString(), exp, off: null, views: 0, uniq: 0, first: null, last: null };
  rec.tamper((body, reply) => (body.action === 'share_list' && Array.isArray(reply.rows) ? { ...reply, rows: [...reply.rows, TRIP] } : reply));
  const a = await member(browser, rec, 'A', touch);
  await tripsSheet(a).locator('[data-share-disc]')[how]();
  const card = level(a).locator('[data-share-kind="trip"]');
  await expect(card.locator('[data-share-kind-label]')).toHaveText('旅行 · 沖縄');
  await expect(card.locator('[data-share-what]')).toContainText('沖縄の旅行ページ');
  await expect(card.locator('[data-share-what]')).not.toContainText('全体');
  await card.locator('[data-share-more]')[how]();
  await expect(a.locator('dialog[open] [data-share-act-copy]')).toBeVisible();
  await expect(a.locator('dialog[open] [data-share-act-edit]')).toHaveCount(0);
  await shots(a, 'owner-trip-v1', browserName);
});
