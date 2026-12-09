// Sound in the built app (docs/design.md "Engine lifecycle", "Taps"), in Chrome with an instrumented
// media element and AudioContext.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { quiet, tapBox, tapOn, villager } from './island.ts';
import { fromMenu } from './hud.ts';

type Play = { music: boolean; gesture: boolean; ok: boolean };
type Probe = { plays: Play[]; decks: HTMLMediaElement[]; contexts: number; music: Set<string> };

/**
 * A strict, WebKit-like media policy on top of Chrome's: `play()` is refused (NotAllowedError) unless it is called
 * inside an activation (pointerup by touch, touchend, click, keydown) or the element already played inside one;
 * `perSrc`: already played inside one *with this source* (the strictest reading: a silent clip's unlock doesn't carry
 * over to the music file). `noClick`: clicks never reach the page, as on iOS when a tap lands on plain scenery.
 */
async function instrument(page: Page, o: { sound: Record<string, unknown>; noClick?: boolean; perSrc?: boolean }) {
  await page.addInitScript(({ sound, noClick, perSrc }) => {
    localStorage.setItem('island.sound', JSON.stringify(sound));
    const probe: Probe = { plays: [], decks: [], contexts: 0, music: new Set() };
    (window as unknown as { __probe: Probe }).__probe = probe;
    // blob URLs of music files (not the engine's silent WAV)
    const url = URL.createObjectURL;
    URL.createObjectURL = (b: Blob | MediaSource) => {
      const u = url(b);
      if (b instanceof Blob && b.type !== 'audio/wav') probe.music.add(u);
      return u;
    };
    // first, so the gesture listeners below never see a click either
    if (noClick) window.addEventListener('click', (e) => e.stopImmediatePropagation(), { capture: true });
    let gesture = false;
    const on = (e: Event) => {
      if (e.type === 'pointerup' && (e as PointerEvent).pointerType === 'mouse') return;
      gesture = true;
    };
    const off = () => queueMicrotask(() => (gesture = false));
    for (const g of ['pointerup', 'touchend', 'click', 'keydown']) {
      window.addEventListener(g, on, { capture: true });
      window.addEventListener(g, off);
    }
    const unlocked = new Set<string>();
    const ids = new WeakMap<HTMLMediaElement, number>();
    let n = 0;
    const keyOf = (el: HTMLMediaElement) => {
      if (!ids.has(el)) ids.set(el, ++n);
      return `${ids.get(el)}${perSrc ? el.src : ''}`;
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!probe.decks.includes(this)) probe.decks.push(this);
      const ok = gesture || unlocked.has(keyOf(this));
      probe.plays.push({ music: probe.music.has(this.src), gesture, ok });
      if (!ok) return Promise.reject(new DOMException('not allowed', 'NotAllowedError'));
      unlocked.add(keyOf(this));
      return play.call(this);
    };
    const AC = window.AudioContext;
    (window as unknown as { __RealAC: typeof AudioContext }).__RealAC = AC;
    window.AudioContext = class extends AC {
      constructor(o?: AudioContextOptions) {
        super(o);
        probe.contexts++;
      }
    };
  }, o);
}

const probe = (page: Page) => page.evaluate(() => {
  const p = (window as unknown as { __probe: Probe }).__probe;
  return { plays: p.plays, contexts: p.contexts, playing: p.decks.filter((d) => !d.paused && p.music.has(d.currentSrc)).length };
});

/** WebKit's audio output there (a context made now has a sample rate): a page still loading on a busy machine opens
 *  its contexts without one, for seconds (a WebKit or test-machine state, never an iPhone's; the app lets such a context
 *  go, engine.ts #ensure, and the next tap retries). Read with a context of the test's own (the page's real one, closed
 *  at once, never counted), so the tap after it is the app's first with an output. */
const outputReady = (page: Page) =>
  expect.poll(() => page.evaluate(() => {
    const c = new (window as unknown as { __RealAC: typeof AudioContext }).__RealAC();
    const ok = c.sampleRate > 0;
    void c.close();
    return ok;
  }), { message: 'WebKit\'s audio output', timeout: 25_000 }).toBe(true);

/** The hour's file in (the engine's blob of it): a fetch, as slow as the machine's load makes it (WebKit under load
 *  took past the 10 s a poll allows, 2026-12-09), waited for on its own so the checks after it wait on the engine alone. */
const hourIn = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { __probe: Probe }).__probe.music.size), { message: 'the hour in', timeout: 25_000 }).toBeGreaterThan(0);

/** Open sea, under the horizon: plain scenery, no control under the finger. */
const sea = (page: Page) =>
  page.locator('.if-scene .stage').evaluate((st) => {
    const r = st.getBoundingClientRect();
    return { x: r.left + r.width * 0.7, y: r.top + Number(st.closest<HTMLElement>('.if-scene')!.dataset.horizon) + 14 };
  });

test.describe('the first tap starts the music', () => {
  for (const [prefetched, perSrc] of [[true, false], [false, false], [true, true]] as const) {
    test(`a tap on plain scenery, no click (iOS), ${prefetched ? 'hour prefetched' : 'straight after launch'}${perSrc ? ', strict per-source policy' : ''}`, async ({ page }) => {
      await instrument(page, { sound: { music: true, sfx: false, volume: 0.8 }, noClick: true, perSrc });
      // straight after launch: the music files held till the tap (the launch's prefetch too), so the tap always finds
      // the hour not in, however long the wait for the output below
      let tapped = () => {};
      if (!prefetched) {
        const held = new Promise<void>((ok) => (tapped = ok));
        await page.route('**/audio/music/**', async (r) => (await held, r.continue()));
      }
      await page.goto(`?demo&date=${PINNED_DATE}`);
      await expect(page.locator('.if-scene .stage')).toBeVisible();
      // prefetched: the hour's file in (the engine's blob of it), not a time (1.8 s was short of it on the macOS runner)
      if (prefetched) await hourIn(page);
      await outputReady(page);
      expect((await probe(page)).contexts).toBe(0); // nothing before the tap
      const { x, y } = await sea(page);
      await page.touchscreen.tap(x, y);
      tapped();
      // (waits on state, not the proof: the gesture checks below say the hour started inside the tap, never refused.
      // Straight after launch its file is fetched from the tap on: in first (the engine's blob of it), then playing; a
      // wall-time cap on the two together ran out under load in WebKit, 2026-12-09)
      if (!prefetched) await hourIn(page);
      await expect.poll(async () => (await probe(page)).playing, { message: 'the hour playing' }).toBe(1);
      const p = await probe(page);
      if (process.env.DEBUG_SOUND) console.log(JSON.stringify(p.plays));
      expect(p.contexts).toBe(1);
      expect(p.plays.filter((x) => x.music).every((x) => x.ok)).toBe(true); // never refused
      // prefetched: the hour itself started inside the tap
      if (prefetched) expect(p.plays.some((x) => x.music && x.gesture && x.ok)).toBe(true);
    });
  }
});

test('strict per-source policy, tapped before the file is in: a refused start is retried by the next plain tap', async ({ page }) => {
  await instrument(page, { sound: { music: true, sfx: false, volume: 0.8 }, noClick: true, perSrc: true });
  // the music files held till the first tap is done (the launch's prefetch too): the hour comes in after it, every run
  let tapped!: () => void;
  const held = new Promise<void>((ok) => (tapped = ok));
  await page.route('**/audio/music/**', async (r) => (await held, r.continue()));
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await expect(page.locator('.if-scene .stage')).toBeVisible();
  await outputReady(page);
  const { x, y } = await sea(page);
  await page.touchscreen.tap(x, y);
  tapped();
  // the hour's start, once its file is in, refused (outside the tap): the next tap's to retry
  await hourIn(page);
  await expect.poll(async () => (await probe(page)).plays.some((p) => p.music && !p.ok), { message: 'the hour\'s start refused' }).toBe(true);
  expect((await probe(page)).playing).toBe(0);
  await page.touchscreen.tap(x, y);
  // (a wait on state, not the proof: the proof is that the start came inside that tap. A 1 s cap here went red under
  // CI's load, 2 in 48 h, as the first-tap tests' did, 2026-11-08)
  await expect.poll(async () => (await probe(page)).playing).toBe(1);
  const music = (await probe(page)).plays.filter((p) => p.music);
  const first = music.findIndex((p) => p.ok);
  expect(music.slice(0, first).every((p) => !p.ok && !p.gesture)).toBe(true);
  expect(music[first]).toEqual({ music: true, gesture: true, ok: true });
});

test('sound off: no AudioContext, no media element, however much is tapped', async ({ page }) => {
  await instrument(page, { sound: { music: false, sfx: false, volume: 0.8 } });
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await expect(page.locator('.if-scene .stage')).toBeVisible();
  const { x, y } = await sea(page);
  await page.touchscreen.tap(x, y);
  await fromMenu(page, 'settings', 'tap');
  await page.locator('[data-push=look]').click();
  await page.locator('[data-look-tab=villager]').click();
  await page.locator('.titlebar .back').click();
  await page.locator('.titlebar .close').click();
  await page.waitForTimeout(500);
  const p = await probe(page);
  expect(p.contexts).toBe(0);
  expect(p.plays).toEqual([]);
});

/**
 * The tap walk (design.md "Taps", the log): 効果音 on, every screen, each tap's cues read from the cue
 * function's test hook (`window.__cues`). Each step expects exactly its cue: one sound per tap, never two.
 * `WALK_LOG=path` writes the log as a markdown table.
 */
/** The island's own sounds (world cues and reactions), which may follow a tap that closes a sheet. */
const ISLAND = /^(fruit-land|coin-land|bells-arrive|tree-shake|emote-|announce|trouble|villager-tap|host-tap|jar-tap)/;

test('the tap walk: each tap plays its one cue', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('island.sound', JSON.stringify({ music: false, sfx: true, volume: 0.8 }));
    (window as unknown as { __cues: string[] }).__cues = [];
  });
  await page.goto(`?demo&date=${PINNED_DATE}`);
  const dlg = page.locator('dialog[open]');
  const log: [string, string, string][] = [];
  // (a walker's footsteps are the island's own, whenever they fall: never a tap's)
  const take = () => page.evaluate(() => (window as unknown as { __cues: string[] }).__cues.splice(0).filter((c) => !c.startsWith('footstep-')));
  async function step(screen: string, name: string, act: () => Promise<unknown>, want?: string[]) {
    await take();
    await act();
    // wait for the tap's own cue (no fixed sleep); a tap that should be silent gets a short settle
    if (want?.length) {
      await expect.poll(() => page.evaluate((n) => (window as unknown as { __cues: string[] }).__cues.filter((c) => !c.startsWith('footstep-')).slice(0, n), want.length), { timeout: 3000 }).toEqual(want);
    } else await page.waitForTimeout(260);
    // and for a sheet that is sliding in or out to settle, so the next tap lands where its button ends up
    await page.waitForFunction(() => document.getAnimations().every((a) => {
      const el = (a.effect as KeyframeEffect | null)?.target as Element | null;
      return !el?.closest('dialog') || a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity;
    }));
    const got = await take();
    log.push([screen, name, got.join(' + ') || '(silent)']);
    if (!want) return;
    // the tap's own cue, once; anything after it is the island answering (fruit landing, coins, an emote), never a
    // second UI sound
    expect(got.slice(0, want.length), `${screen} · ${name}`).toEqual(want);
    expect(got.slice(want.length).filter((c) => !ISLAND.test(c)), `${screen} · ${name}: extra`).toEqual([]);
  }
  const btn = (name: string | RegExp, scope = page.locator('body')) => scope.getByRole('button', { name, exact: typeof name === 'string' });

  // 島
  await expect(page.locator('[data-hud-menu]')).toBeVisible();
  await quiet(page); // the opening beats are over
  await step('島', 'tree canopy', () => tapOn(page, 'goal', 'A'), ['tree-shake']);
  await expect(page.locator('.detail')).toHaveCount(1);
  await step('島', 'the tree popup (a tap in it: it stays)', () => page.locator('.detail .plate').tap(), ['tick']);
  await expect(page.locator('.detail')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.detail')).toHaveCount(0);
  await page.waitForTimeout(800); // the camera back from making room for the popup
  // まえ again (a locator's tap may scroll the island's sticky stage), and the partner home from any outing
  await page.evaluate(() => (window as unknown as { __world: { go(z: number): void } }).__world.go(0));
  await expect.poll(async () => !!(await villager(page, 'partner')) && !(await villager(page, 'partner'))!.inside, { timeout: 15_000 }).toBe(true);
  await step('島', 'partner villager (→ the high-five)', () => tapBox(page, 'villager', 'partner', { clear: null }), ['villager-tap']);
  await expect(dlg).toHaveCount(0); // no card
  // in place: the hop's joyful sound comes with the tap (the step's log has it after the tap's own cue)
  expect(log.at(-1)?.[2]).toContain('emote-joy');
  await page.waitForTimeout(2000);

  // the island panel, ごほうび (the HUD menu's ベル row: the villagers glance up at it)
  const leaf = page.locator('[data-hud-menu]');
  await step('島', 'menu (unfold)', () => leaf.tap(), ['toggle-on']);
  await step('島', 'ベル (→ the panel)', () => page.locator('[data-hud-bells]').tap(), ['jar-tap', 'panel-open']);
  await step('ごほうび', 'ⓘ (a reward\'s examples)', () => dlg.locator('[data-info=snack]').tap(), ['tick']);
  await step('ごほうび', 'ⓘ again (folds them)', () => dlg.locator('[data-info=snack]').tap(), ['tick']);
  await step('ごほうび', 'a ledger day', () => dlg.locator('button.dbtn').first().tap(), ['page']);
  await step('ごほうび', 'back (‹) to the wallet', () => dlg.locator('.titlebar .back').tap(), ['back']);
  await step('ごほうび', 'かいもの きろく (unfold)', () => dlg.locator('[data-hist-toggle]').tap(), ['toggle-on']);
  await step('ごほうび', 'かいもの きろく (fold)', () => dlg.locator('[data-hist-toggle]').tap(), ['toggle-off']);
  await dlg.locator('.panel-body').evaluate((el) => el.scrollTo({ top: 0 }));
  const shop = dlg.locator('.shop');
  const cant = shop.locator('button.item[aria-disabled="true"]');
  if (await cant.count()) await step('ごほうび', 'a reward it can\'t afford', () => cant.first().tap({ force: true }), ['boop']);
  await step('ごほうび', 'a reward', () => shop.locator('button.item:not([aria-disabled="true"])').first().tap(), ['open']);
  await step('ごほうび', '買う！', () => btn('買う！', dlg).tap(), ['buy']);
  const undo = btn('取り消す');
  await step('ごほうび', 'とりけす', () => undo.tap(), ['undo']);
  await page.waitForTimeout(400);
  await step('ごほうび', 'a reward, then やめる', () => shop.locator('button.item:not([aria-disabled="true"])').first().tap(), ['open']);
  await step('ごほうび', 'やめる (buy confirm)', () => btn('キャンセル', dlg).tap(), ['back']);
  await expect(dlg).toHaveCount(1); // the panel stays

  await step('パネル', 'close (×)', () => dlg.locator('.titlebar .close').tap(), ['panel-close']);
  await expect(dlg).toHaveCount(0);
  await page.waitForTimeout(400);

  // the HUD menu (NH's leaf): せってい drops out of it, ずかん from its last row; each pill: the villagers glance up, then its sheet
  await step('島', 'menu (unfold)', () => leaf.tap(), ['toggle-on']);
  await step('島', 'menu (fold)', () => leaf.tap(), ['toggle-off']);
  await step('島', 'menu (unfold) again', () => leaf.tap(), ['toggle-on']);
  await step('島', 'せってい (→ the sheet) for ずかん', () => page.locator('[data-hud-settings]').tap(), ['jar-tap', 'panel-open']);
  await dlg.locator('[data-settings-zukan]').scrollIntoViewIfNeeded();
  await step('せってい', 'ずかん (→ its level)', () => dlg.locator('[data-settings-zukan]').tap(), ['page']);
  await step('ずかん', 'a kind', () => dlg.locator('[data-zukan="shell"]').tap(), ['page']);
  await step('ずかん', 'back (‹)', () => dlg.locator('.titlebar [data-nav-back]').tap(), ['back']);
  await step('ずかん', 'close (×)', () => dlg.locator('.titlebar [data-nav-close]').tap(), ['panel-close']);
  await expect(dlg).toHaveCount(0);
  await page.waitForTimeout(400);
  await step('島', 'menu (unfold)', () => leaf.tap(), ['toggle-on']);
  await step('島', 'せってい (→ the sheet)', () => page.locator('[data-hud-settings]').tap(), ['jar-tap', 'panel-open']);
  await step('すがた', 'かえる', () => dlg.locator('[data-push=look]').tap(), ['page']);
  await step('すがた', 'a category', () => dlg.locator('[data-look-sub=bottoms]').tap(), ['tick']);
  await step('すがた', 'むらびと tab', () => dlg.locator('[data-look-tab=villager]').tap(), ['tick']);
  await step('すがた', 'the tab already shown', () => dlg.locator('[data-look-tab=villager]').tap(), []);
  await step('むらびと', 'search field', () => dlg.getByRole('searchbox').tap(), []);
  await step('むらびと', 'pick a villager', () => dlg.locator('.rv[aria-checked="false"]').first().tap(), ['tick']);
  await step('すがた', 'もどす', () => dlg.locator('[data-look-revert]').tap(), ['back']);
  await step('すがた', 'back (‹)', () => dlg.locator('.titlebar .back').tap(), ['back']);
  await step('サウンド', '音量 slider (change)', () => dlg.locator('input[type=range]').fill('6'), ['tick']);
  await step('せってい', 'close (×)', () => dlg.locator('.titlebar .close').tap(), ['panel-close']);
  await expect(dlg).toHaveCount(0);
  await page.waitForTimeout(400);

  // the ベル row again: the panel at the wallet's top again (not where it closed)
  await step('島', 'menu (unfold) for ベル', () => leaf.tap(), ['toggle-on']);
  await step('島', 'ベル again (→ ごほうび)', () => page.locator('[data-hud-bells]').tap(), ['jar-tap', 'panel-open']);
  await expect(dlg.locator('[data-wallet]')).toBeVisible();
  await step('パネル', 'close (×)', () => dlg.locator('.titlebar .close').tap(), ['panel-close']);
  await expect(dlg).toHaveCount(0);
  await page.waitForTimeout(400);

  // けんこう (the HUD's dumbbell): the villagers glance up at it, then the popup
  await step('島', 'dumbbell (→ けんこう)', () => page.locator('.hud-health').tap(), ['jar-tap', 'panel-open']);
  const period = dlg.locator('select[data-pick=period]'), who = dlg.locator('select[data-pick=who]');
  await step('けんこう', '1年', () => period.selectOption('year'), ['tick']);
  await step('けんこう', '1年 again', () => period.selectOption('year'), []);
  await step('けんこう', '1か月', () => period.selectOption('month'), ['tick']);
  await step('けんこう', 'からだ', () => dlg.locator('[data-group=body]').tap(), ['tick']);
  await step('けんこう', 'からだ again', () => dlg.locator('[data-group=body]').tap(), []);
  await step('けんこう', 'かつどう', () => dlg.locator('[data-group=activity]').tap(), ['tick']);
  await step('けんこう', 'うめ', () => who.selectOption('B'), ['tick']);
  await step('けんこう', 'うめ again', () => who.selectOption('B'), []);
  await step('けんこう', '‹', () => dlg.locator('[data-nav=back]').tap(), ['tick']);
  await step('けんこう', 'きょう', () => dlg.locator('[data-nav=today]').tap(), ['tick']);
  await step('けんこう', 'きょう again (aria-disabled)', () => dlg.locator('[data-nav=today]').tap({ force: true }), ['boop']);
  await step('けんこう', '› at today (aria-disabled)', () => dlg.locator('[data-nav=on]').tap({ force: true }), ['boop']);
  await step('けんこう', 'back to ウェイ', () => who.selectOption('A'), ['tick']);
  // a goal, at its card's upper right
  await step('けんこう', 'the Move goal', () => dlg.locator('button[data-goal=move-goal]').tap(), ['page']);
  await step('けんこう', 'Move goal field', () => dlg.getByRole('textbox').tap(), []);
  await step('けんこう', '＋ (Move goal)', () => dlg.locator('[data-goal-step="1"]').tap(), ['tick']);
  await step('けんこう', 'やめる (Move goal)', () => btn('キャンセル', dlg).tap(), ['back']);
  await step('けんこう', 'the steps goal', () => dlg.locator('button[data-goal=steps-goal]').tap(), ['page']);
  await step('けんこう', 'the steps goal again (closes it)', () => dlg.locator('button[data-goal=steps-goal]').tap(), ['back']);
  await step('けんこう', 'close (×)', () => dlg.locator('.titlebar .close').tap(), ['panel-close']);
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.if-scene')).toBeVisible();

  if (process.env.WALK_LOG) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(process.env.WALK_LOG, ['| Screen | Tap | Cue(s) |', '|---|---|---|', ...log.map((r) => `| ${r.join(' | ')} |`)].join('\n') + '\n');
  }
});
