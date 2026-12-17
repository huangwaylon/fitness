// The banner's store (toast.svelte.ts) on Svelte's client runtime: a show() from inside an effect must not make that
// effect depend on the banner it sets (6ea052b56's wait-for-the-undo check read `current`, and an effect that showed a
// notice looped to effect_update_depth_exceeded: Kit's error page on a phone). vitest compiles .svelte.ts files for the
// server (no effects run), so the module is compiled for the client here, as hiking/map/feed.test.ts does.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compileModule } from 'svelte/compiler';
import { transformWithOxc } from 'vite';
import type { Toasts as ToastsT } from './toast.svelte.ts';

type Client = { effect_root(fn: () => void): () => void; user_effect(fn: () => void): void; flush(): void; state(v: unknown): unknown; get(s: unknown): unknown; set(s: unknown, v: unknown): void };
const runtime = pathToFileURL(createRequire(import.meta.url).resolve('svelte/internal/client')).href;
const dir = mkdtempSync(join(tmpdir(), 'toasts-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const src = readFileSync(new URL('./toast.svelte.ts', import.meta.url), 'utf8');
const js = (await transformWithOxc(src, 'toast.svelte.ts', { lang: 'ts' })).code;
// (the catalog's t a stand-in: the copied module can't resolve #lib from the temp dir)
writeFileSync(join(dir, 'i18n.mjs'), 'export const t = (k) => k;');
// (held.ts by its file: the test's own import of it the same module)
const heldUrl = new URL('../held.ts', import.meta.url).href;
writeFileSync(join(dir, 'toast.mjs'), compileModule(js, { generate: 'client', filename: 'toast.svelte.js' }).js.code.replaceAll("'svelte/internal/client'", JSON.stringify(runtime)).replace(/from ["']svelte["']/g, `from ${JSON.stringify(runtime)}`).replace(/from ["']#lib\/i18n\/index\.ts["']/, "from './i18n.mjs'").replace(/from ["']#lib\/held\.ts["']/, `from ${JSON.stringify(heldUrl)}`).replace(/from ["']#lib\/onReturn\.ts["']/, `from ${JSON.stringify(new URL('../onReturn.ts', import.meta.url).href)}`));
// (the page's events caught: the modules listen at their load)
const on: Record<string, (() => void)[]> = {};
vi.stubGlobal('addEventListener', (type: string, f: () => void) => (on[type] ??= []).push(f));
const pagehide = () => on.pagehide?.forEach((f) => f());
type Mod = Pick<typeof import('./toast.svelte.ts'), 'toasts' | 'clipName'> & { Toasts: typeof ToastsT };
const [{ Toasts, toasts, clipName }, { heldFor }, $] = (await Promise.all([
  import(/* @vite-ignore */ pathToFileURL(join(dir, 'toast.mjs')).href), import(/* @vite-ignore */ heldUrl), import(/* @vite-ignore */ runtime)
])) as [Mod, typeof import('../held.ts'), Client];

describe('a name on the one-line banner (clipName)', () => {
  it('kept whole up to its length; longer, cut to it with …, by character (an emoji one)', () => {
    expect([clipName('牛乳', 12), clipName('あいうえおかきくけこさし', 12), clipName('あいうえおかきくけこさしす', 12), clipName('🥛🥚🍞', 2)])
      .toEqual(['牛乳', 'あいうえおかきくけこさし', 'あいうえおかきくけこさ…', '🥛…']);
  });
});

describe('the banner from an effect', () => {
  it('a show() inside an effect runs it once, an undo showing or not (no loop on the banner it sets)', () => {
    const t = new Toasts();
    const tick = $.state(0);
    let runs = 0;
    const stop = $.effect_root(() => {
      $.user_effect(() => {
        $.get(tick);
        runs++;
        t.show(`notice ${runs}`);
      });
    });
    $.flush();
    expect([runs, t.current?.text]).toEqual([1, 'notice 1']);
    // an undo showing: the effect's notice waits for it, and the effect still runs once a change
    t.show('undo', 4000, { action: { label: '取り消す', run: () => {} } });
    $.set(tick, 1);
    $.flush();
    expect([runs, t.current?.text]).toEqual([2, 'undo']);
    stop();
  });
});

describe('お金’s plain banners (plainScope)', () => {
  it('plain while any of its screens shows (each its own count); a release twice counts once', () => {
    const t = new Toasts();
    expect(t.plain).toBe(false);
    const sheet = t.plainScope(), page = t.plainScope();
    expect(t.plain).toBe(true);
    sheet();
    sheet();
    expect(t.plain).toBe(true);
    page();
    expect(t.plain).toBe(false);
  });
});

describe('an undo held while it is focused (ToastHost: 取り消す focused or touched)', () => {
  it('paused, it never ends nor sends; resumed, it has 2 s at least; dismissed while held, its act is sent at once', () => {
    vi.useFakeTimers();
    const t = new Toasts();
    const hold = vi.fn((ms: number | null) => (ms === null ? 60_000 : ms));
    t.show('消しました', 4000, { action: { label: '取り消す', run: () => {} }, hold });
    vi.advanceTimersByTime(3900);
    t.pause();
    vi.advanceTimersByTime(30_000);
    expect([t.current?.text, t.current?.leaving]).toEqual(['消しました', undefined]);
    t.resume();
    expect(hold).toHaveBeenLastCalledWith(2000);
    vi.advanceTimersByTime(1900);
    expect(t.current?.leaving).toBeUndefined();
    t.pause();
    t.dismiss();
    expect([t.current, hold.mock.lastCall]).toEqual([null, [0]]);
    vi.useRealTimers();
  });
});

describe('取り消す taken (Toast.svelte: the action run, then the banner dismissed)', () => {
  const held = () => vi.fn((ms: number | null) => (ms === null ? 60_000 : ms));
  it('held by a hover or focus, its hold never called after: no send at the dismiss, no re-arm as the focus lets go', () => {
    vi.useFakeTimers();
    try {
      for (const leave of [false, true]) {
        const t = new Toasts();
        const hold = held(), undo = vi.fn();
        t.show('消しました', 4000, { action: { label: '取り消す', run: undo }, hold });
        t.pause();
        expect(hold.mock.calls).toEqual([[null]]);
        t.current!.action!.run();
        if (leave) t.resume(); // (in a sheet: the focus moved off 取り消す to its dialog before the dismiss)
        t.dismiss();
        vi.advanceTimersByTime(60_000);
        expect([undo.mock.calls.length, hold.mock.calls, t.current]).toEqual([1, [[null]], null]);
      }
    } finally {
      vi.useRealTimers();
    }
  });
  it('the next banner’s hold is its own again', () => {
    const t = new Toasts();
    const first = held(), next = held();
    t.show('消しました', 4000, { action: { label: '取り消す', run: () => {} }, hold: first });
    t.current!.action!.run();
    t.dismiss();
    t.show('もう一つ', 4000, { action: { label: '取り消す', run: () => {} }, hold: next });
    t.pause();
    t.dismiss();
    expect([first.mock.calls, next.mock.calls]).toEqual([[], [[null], [0]]]);
  });
  it('replaced by another undo: held, the first sent at once; not held, left to its own window (never sent early)', () => {
    const t = new Toasts();
    const a = held(), b = held();
    t.show('一つ目', 4000, { action: { label: '取り消す', run: () => {} }, hold: a });
    t.pause();
    t.show('二つ目', 4000, { action: { label: '取り消す', run: () => {} }, hold: b });
    expect(a.mock.calls).toEqual([[null], [0]]);
    t.show('三つ目', 4000, { action: { label: '取り消す', run: () => {} } });
    expect([b.mock.calls, t.current?.text]).toEqual([[], '三つ目']);
    t.dismiss();
  });
});

describe('the page hiding (held.ts: an act held in memory done then)', () => {
  it('its banner goes with its 取り消す; a queued act’s banner stays (the queue keeps its window)', () => {
    vi.useFakeTimers();
    try {
      const go = vi.fn(), queued = vi.fn((ms: number | null) => ms ?? 60_000);
      const shown = heldFor(4000, go);
      toasts.show('消しました', 4000, { action: { label: '取り消す', run: () => shown.undo() }, hold: shown.hold });
      pagehide();
      expect([go.mock.calls.length, toasts.current]).toEqual([1, null]);
      toasts.show('買いました', 4000, { action: { label: '取り消す', run: () => {} }, hold: queued });
      pagehide();
      expect([toasts.current?.text, queued.mock.calls]).toEqual(['買いました', []]);
      toasts.dismiss();
    } finally {
      vi.useRealTimers();
    }
  });
});
