// The friends' viewer, a `calendar` share (docs/calendar.md "The viewer", src/pub/calendar): the board on a stranger's
// phone. The first visit's 名前を選んで入力, the picker (30 names: search, its own scroll), the name kept with no token
// in storage and the opening rules; the tap cycle and its live announcement, three quick taps one `{t,m,c}`; the
// results (◎, the ○ count, ✕2, never a name in the grid); the day detail; まとめて入力 and 取り消す; offline → online,
// busy, stale, bad, gone; English; the poll stopping when idle; the layout at 320/375/393 (the whole month above the
// fold at 375×667, targets ≥ 44, text ≥ 13). The relay is mocked (a calendar of its own the writes apply to; any other
// host fails the test), the clock fixed on Tue 2027-01-05.
import { expect, test as base, type Page } from '@playwright/test';
import { withCells, type CalData } from '../src/lib/contract/calendar.ts';

const RELAY = 'https://island-fund-relay.island-fund-relay.workers.dev';
const TOKEN = 'Cal_def-GHIjklMNOpqrST';
const EXP = '2027-03-15T03:00:00.000Z';
const NOW = new Date('2027-01-05T12:00:00+09:00');
const NAMES = ['さくら', 'たろう', 'はなこ', 'ゆうき', 'あおい', 'そうた', 'ひなた', 'りく', 'めい', 'かいと', 'ゆい', 'はると', 'みお', 'れん', 'こはる',
  'ゆうと', 'あかり', 'そら', 'つむぎ', 'いつき', 'Sakura', 'Tom', 'Emma', 'Liam', 'Mia', 'Noah', 'Ava', 'Leo', 'Zoe', 'Kai'];
const id = (i: number) => (i + 1).toString(16).padStart(8, '0');
const calendar = (n: number, marks: CalData['marks'] = {}): CalData => ({
  id: '0123456789abcdef', title: '新年会', months: ['2027-01', '2027-02'], members: NAMES.slice(0, n).map((name, i) => ({ id: id(i), name })), marks, upd: 'u1'
});
type Answer = 'ok' | 'abort' | { status: number; body: unknown };
type Relay = { cal: CalData; read: Answer; mark: Answer; next: Answer[]; reads: number; marks: { t: string; m: string; c: [string, string][] }[] };
const reply = (body: unknown, status = 200) => ({ status, body });

/** The relay: `/share` reads `cal`, `/share/mark` applies the cells to it (or answers `next`'s first, else `mark`). */
const test = base.extend<{ relay: Relay }>({
  relay: async ({ context, page }, use) => {
    const off: string[] = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    const st: Relay = { cal: calendar(3), read: 'ok', mark: 'ok', next: [], reads: 0, marks: [] };
    const answer = async (r: import('@playwright/test').Route, a: Answer, ok: () => unknown) => {
      if (a === 'abort') return r.abort('internetdisconnected');
      const [status, body] = a === 'ok' ? [200, ok()] : [a.status, a.body];
      await r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: body });
    };
    await context.route(`${RELAY}/share`, async (r) => {
      st.reads++;
      await answer(r, st.read, () => ({ ok: true, kind: 'calendar', ref: st.cal.id, exp: EXP, data: { cal: st.cal } }));
    });
    await context.route(`${RELAY}/share/mark`, async (r) => {
      const b = JSON.parse(r.request().postData() ?? '{}') as Relay['marks'][number];
      st.marks.push(b);
      await answer(r, st.next.shift() ?? st.mark, () => {
        const row = withCells(st.cal.marks[b.m] ?? {}, st.cal.months, b.c as never);
        st.cal = { ...st.cal, marks: { ...st.cal.marks, [b.m]: row } };
        return { ok: true, data: st.cal };
      });
    });
    await page.clock.install({ time: NOW });
    await use(st);
    expect(off, 'requests off the preview').toEqual([]);
  }
});
test.use({ viewport: { width: 393, height: 852 } });

const open = (page: Page) => page.goto(`./#${TOKEN}`);
const board = (page: Page) => page.locator('[data-cal-board]');
const status = (page: Page) => page.locator('[data-cal-status]');
const day = (page: Page, d: string) => page.locator(`[data-day="${d}"]`);
async function pickName(page: Page, i: number) {
  await page.locator('[data-cal-pick], [data-cal-me]').tap();
  await page.locator(`[data-cal-name="${i < 0 ? '' : id(i)}"]`).tap();
}

test('first visit: 名前を選んで入力 over the results; a pick opens the input; the name kept (never the token); the opening rules', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-cal-pick]')).toHaveText('名前を選んで入力');
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  await expect(page).toHaveTitle('新年会 · 日程調整');
  await expect(page.locator('.navbar .ttl')).toHaveText('新年会');
  await expect(page.locator('.navbar [data-share-lang]')).toHaveCount(2);
  await pickName(page, 1);
  await expect(board(page)).toHaveAttribute('data-mode', 'input');
  await expect(page.locator('[data-cal-me] span')).toHaveText('たろう');
  const kept = await page.evaluate(() => Object.entries(localStorage));
  expect(kept).toEqual([[expect.stringMatching(/^cal:[0-9a-f]{8}$/), JSON.stringify({ me: id(1), pending: {} })]]);
  expect(JSON.stringify(kept)).not.toContain(TOKEN);
  // a remembered name without marks: its input
  await page.reload();
  await expect(page.locator('[data-cal-me] span')).toHaveText('たろう');
  await expect(board(page)).toHaveAttribute('data-mode', 'input');
  // …with marks: the results
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveAttribute('data-cal-status', 'saved');
  await page.reload();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
  // a remembered name no longer a member: 見るだけ
  relay.cal = { ...calendar(3), members: calendar(3).members.filter((m) => m.id !== id(1)) };
  await page.reload();
  await expect(page.locator('[data-cal-pick]')).toBeVisible();
  // 見るだけ: the button back, the results
  relay.cal = calendar(3);
  await page.reload();
  await pickName(page, 0);
  await pickName(page, -1);
  await expect(page.locator('[data-cal-pick]')).toBeVisible();
  await expect(board(page)).toHaveAttribute('data-mode', 'results');
});

test('the picker with 30 names: 見るだけ first, a search (NFKC, any case) past 8, the list its own scroll', async ({ page, relay }) => {
  relay.cal = calendar(30, { [id(3)]: { '2027-01': 'ooo' } });
  await open(page);
  await page.locator('[data-cal-pick]').tap();
  const names = page.locator('[data-cal-names]');
  await expect(names.locator('button').first()).toHaveText('見るだけ（入力しない）');
  await expect(names.locator('[data-cal-name]')).toHaveCount(31);
  await expect(names.locator(`[data-cal-name="${id(3)}"]`)).toContainText('入力 3日');
  expect(await names.locator('.list').evaluate((e) => e.scrollHeight > e.clientHeight + 100)).toBe(true);
  const search = names.locator('[data-cal-search]');
  expect(await search.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await search.fill('ＳＡＫ');
  await expect(names.locator('.list [data-cal-name]')).toHaveText(['Sakura']);
  await search.fill('さ');
  await expect(names.locator('.list [data-cal-name]')).toHaveText(['さくら']);
  await search.fill('ん');
  await expect(names.locator('.list [data-cal-name]')).toHaveText(['れん']);
  await names.locator('.list [data-cal-name]').tap();
  await expect(page.locator('[data-cal-me] span')).toHaveText('れん');
});

test('a tap cycles ○ → △ → ✕ → blank, said in the live region; three quick taps are one {t, m, c}', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  await expect(page.locator('[data-cal-legend]')).toHaveText('タップで ○ → △ → ✕ → 空欄');
  const cell = day(page, '2027-01-06'), said = page.locator('[data-cal-said]');
  await expect(cell).toHaveAttribute('aria-label', '1月6日（水）。自分：空欄。タップで変更');
  await cell.tap();
  await expect(cell.locator('[data-mine]')).toHaveAttribute('data-mine', 'o');
  await expect(said).toHaveText('1月6日（水） ○');
  await expect(status(page)).toHaveText('保存中…');
  await cell.tap();
  await cell.tap();
  await expect(said).toHaveText('1月6日（水） ✕');
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.marks).toEqual([{ t: TOKEN, m: id(0), c: [['2027-01-06', 'x']] }]);
  await expect(cell).toHaveAttribute('aria-label', '1月6日（水）。自分：✕。タップで変更');
  await cell.tap();
  await expect(cell.locator('[data-mine]')).toHaveText('–');
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.marks.at(-1)?.c).toEqual([['2027-01-06', '']]);
});

test('results: ◎ when everyone can, else the ○ count and ✕n, tinted; never a name in the grid; 候補日 from today', async ({ page, relay }) => {
  relay.cal = calendar(3, { [id(0)]: { '2027-01': 'ooooooooo' }, [id(1)]: { '2027-01': 'ooooooooo' }, [id(2)]: { '2027-01': 'oooooooox', '2027-02': 'a' } });
  await open(page);
  await expect(page.locator('[data-cal-legend]')).toHaveText('○ 参加できる · △ 未定 · ✕ 参加できない · 数字は○の人数');
  await expect(day(page, '2027-01-08').locator('[data-count]')).toHaveText('◎');
  await expect(day(page, '2027-01-08')).toHaveAttribute('data-tint', '3');
  await expect(day(page, '2027-01-09').locator('[data-count]')).toHaveText('2');
  await expect(day(page, '2027-01-09').locator('[data-x]')).toHaveText('✕1');
  await expect(day(page, '2027-01-09')).toHaveAttribute('data-tint', '1');
  await expect(day(page, '2027-01-10').locator('[data-count]')).toHaveCount(0);
  await expect(day(page, '2027-01-09')).toHaveAttribute('aria-label', '1月9日（土）。○2人、△0人、✕1人、未入力0人');
  await expect(day(page, '2027-01-11')).toHaveAttribute('aria-label', '1月11日（月）成人の日。○0人、△0人、✕0人、未入力3人');
  for (const n of NAMES.slice(0, 3)) await expect(page.locator('[data-cal-grid]')).not.toContainText(n);
  await expect(page.locator('[data-cal-holidays]')).toHaveText('祝日：1/1 元日 · 1/11 成人の日');
  // (the 1st–4th are past: 候補日 from the 5th; the 9th's ✕ puts it after the 5th–8th)
  await expect(page.locator('[data-cal-best-day] .d')).toHaveText(['1/5（火）', '1/6（水）', '1/7（木）', '1/8（金）', '1/9（土）']);
  await expect(page.locator('[data-cal-best-day] .n')).toHaveText(['○3 · △0 · ✕0', '○3 · △0 · ✕0', '○3 · △0 · ✕0', '○3 · △0 · ✕0', '○2 · △0 · ✕1']);
  await expect(page.locator('[data-cal-progress]')).toContainText('入力済み 3 / 3人');
  await page.locator('[data-month-next]').tap();
  await expect(page.locator('[data-month]')).toContainText('2027年2月');
  await expect(page.locator('[data-month-next]')).toHaveAttribute('aria-disabled', 'true');
});

test('the day detail: everyone as chips under ○ / △ / ✕ / 未入力, 前の日 / 次の日, my own mark set there', async ({ page, relay }) => {
  const marks: CalData['marks'] = {};
  for (let i = 0; i < 30; i++) if (i % 4) marks[id(i)] = { '2027-01': '----------' + 'oax'[i % 3] };
  relay.cal = calendar(30, marks);
  await open(page);
  await day(page, '2027-01-11').tap();
  const dd = page.locator('[data-cal-detail]');
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月11日（月）成人の日');
  await expect(dd.locator('.chips li')).toHaveCount(30);
  await expect(dd.locator('[data-cal-group="none"] li')).toHaveCount(8);
  await expect(dd.locator('.stats dd')).toHaveText(['7', '7', '8', '8']);
  await dd.locator('[data-cal-next]').tap();
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月12日（火）');
  await expect(dd.locator('[data-cal-group="none"] li')).toHaveCount(30);
  await dd.locator('[data-cal-prev]').tap();
  await dd.locator('[data-cal-prev]').tap();
  await expect(page.getByRole('dialog').locator('.ttl')).toHaveText('1月10日（日）');
  await expect(page.getByRole('dialog').locator('[data-nav-back]')).toHaveCount(0);
  await expect(dd.locator('[data-cal-set]')).toHaveCount(0);
  await page.getByRole('dialog').locator('[data-nav-close]').tap();
  await pickName(page, 0);
  await page.locator('[data-cal-mode="results"]').tap();
  await day(page, '2027-01-10').tap();
  await dd.locator('[data-cal-set="o"]').tap();
  await expect(dd.locator('[data-cal-group="o"] li.me')).toHaveText('さくら');
  await expect.poll(() => relay.marks.at(-1)?.c).toEqual([['2027-01-10', 'o']]);
});

test('まとめて入力: one batch, 取り消す takes it back', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  await page.locator('[data-cal-bulk]').tap();
  await page.locator('[data-action="weekdays-o"]').tap();
  await expect(day(page, '2027-01-04').locator('[data-mine]')).toHaveText('○');
  await expect(day(page, '2027-01-09').locator('[data-mine]')).toHaveText('–');
  await page.locator('[data-toast-act]').tap();
  await expect(day(page, '2027-01-04').locator('[data-mine]')).toHaveText('–');
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.cal.marks[id(0)]).toEqual({});
  await page.locator('[data-cal-bulk]').tap();
  await page.locator('[data-action="empty-o"]').tap();
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.marks.at(-1)?.c).toHaveLength(31);
});

test('offline: kept and said (未送信), sent at online; busy: again after 60 s', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  relay.mark = 'abort';
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveText('オフライン · 未送信 1日');
  relay.mark = 'ok';
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.cal.marks[id(0)]['2027-01'][5]).toBe('o');
  relay.mark = reply({ ok: false, error: 'busy' }, 503);
  await day(page, '2027-01-07').tap();
  await expect.poll(() => relay.marks.length).toBe(3);
  relay.mark = 'ok';
  await expect(status(page)).toHaveText('保存中…');
  await page.clock.runFor(60_000);
  await expect(status(page)).toHaveText('保存済み ✓');
  expect(relay.cal.marks[id(0)]['2027-01'][6]).toBe('o');
});

test('stale: read again once and sent again; bad: 送信できませんでした · もう一度; gone: the link’s card', async ({ page, relay }) => {
  await open(page);
  await pickName(page, 0);
  relay.next = [reply({ ok: false, error: 'stale' })];
  await day(page, '2027-01-06').tap();
  await expect(status(page)).toHaveText('保存済み ✓');
  expect([relay.reads, relay.marks.length]).toEqual([2, 2]);
  relay.next = [reply({ ok: false, error: 'bad' }, 400)];
  await day(page, '2027-01-07').tap();
  await expect(status(page)).toHaveText('送信できませんでした · もう一度');
  await expect(day(page, '2027-01-07').locator('[data-mine]')).toHaveText('–');
  await page.locator('[data-cal-retry]').tap();
  await expect(status(page)).toHaveText('');
  expect(relay.reads).toBe(3);
  relay.next = [reply({ ok: false, error: 'gone', why: 'off' })];
  relay.read = reply({ ok: false, error: 'gone', why: 'off' });
  await day(page, '2027-01-08').tap();
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
});

test('English: the switch, the legend, the days and the month', async ({ page, relay }) => {
  void relay;
  await open(page);
  await page.locator('[data-share-lang="en"]').tap();
  await expect(page.locator('[data-cal-pick]')).toHaveText('Pick your name to answer');
  await expect(page.locator('[data-cal-legend]')).toHaveText("○ Can go · △ Maybe · ✕ Can't · numbers count ○");
  await expect(page.locator('[data-month] h3')).toHaveText('January 2027');
  await expect(page.locator('.wk span')).toHaveText(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  await expect(page.locator('[data-cal-holidays]')).toHaveText("Holidays: 1/1 New Year's Day · 1/11 Coming of Age Day");
  await pickName(page, 0);
  await day(page, '2027-01-06').tap();
  await expect(page.locator('[data-cal-said]')).toHaveText('Wed, Jan 6 ○');
});

test('the poll: every 60 s while touched in the last 3 minutes, then it stops', async ({ page, relay }) => {
  await open(page);
  await expect(page.locator('[data-cal-pick]')).toBeVisible();
  await page.clock.pauseAt(new Date(NOW.getTime() + 10_000));
  for (let i = 0; i < 6; i++) await page.clock.runFor(60_000);
  await expect.poll(() => relay.reads).toBe(4);
  await page.clock.runFor(300_000);
  expect(relay.reads).toBe(4);
});

for (const [w, h] of [[320, 568], [375, 667], [393, 852]] as const) {
  test(`${w}×${h}: no sideways scroll, rows ${h > 700 ? 58 : 52}, targets ≥ 44 tall, text ≥ 13`, async ({ page, relay }) => {
    relay.cal = calendar(30, { [id(0)]: { '2027-01': 'oaxoaxoax' } });
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await pickName(page, 0);
    for (const mode of ['input', 'results']) {
      await page.locator(`[data-cal-mode="${mode}"]`).tap();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
      expect(Math.round((await day(page, '2027-01-06').boundingBox())!.height)).toBe(h > 700 ? 58 : 52);
      const small = await page.evaluate(() => [...document.querySelectorAll('main button, main input')].flatMap((e) => {
        const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after');
        const hit = a.position === 'absolute' ? r.height - parseFloat(a.top) - parseFloat(a.bottom) : r.height;
        return r.width && Math.max(r.height, hit) < 44 ? [`${e.outerHTML.slice(0, 80)} ${Math.round(r.height)}`] : [];
      }));
      expect(small).toEqual([]);
      const tiny = await page.evaluate(() => {
        const out: string[] = [], walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const el = n.parentElement!;
          if (!n.textContent!.trim() || el.closest('.sr-only') || !el.getClientRects().length) continue;
          if (parseFloat(getComputedStyle(el).fontSize) < 13) out.push(`${n.textContent} ${getComputedStyle(el).fontSize}`);
        }
        return out;
      });
      expect(tiny).toEqual([]);
    }
    if (w === 375) {
      // the whole month above the fold: Safari's visible height at 375×667 with its bars is 553
      const g = (await page.locator('[data-cal-grid]').boundingBox())!;
      expect(g.y + g.height).toBeLessThanOrEqual(553);
      // the name gets the row's room
      expect((await page.locator('[data-cal-me]').boundingBox())!.width).toBeGreaterThan(180);
    }
  });
}
