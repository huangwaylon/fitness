// 共有's member side (api.ts): the actions' bodies (no key of a link's in a URL, online only), the link's URL
// (the token in the fragment), and share / copy: the system sheet, a cancel never a failure, else the clipboard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { clearEnded, copyLink, copyUrl, delHeld, deleting, failText, kindName, listAll, makeShare, sendLink, setShare, shareOrCopy, shareVisits, whatOf } from './api.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';

vi.mock('#lib/sync/storage.ts', async (orig) => ({ ...(await orig<object>()), getKey: () => 'a'.repeat(64) }));

const URL_ = 'https://umeway.github.io/#AAAAAAAAAAAAAAAAAAAAAA';
const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

describe('the actions', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));
  it('post share_make / share_set / share_visits with the member’s key in the body', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true,"rows":[]}'))) as typeof fetch });
    await makeShare({ kind: 'trips', days: 365, label: '  両親へ ' });
    await makeShare({ kind: 'trails', days: 7, label: '  ' });
    await makeShare({ kind: 'calendar', ref: '00112233aabbccdd', days: 90 });
    await setShare('0123456789abcdef', { off: true });
    await shareVisits('0123456789abcdef');
    expect(bodies.map(({ rid: _r, sid: _s, ...b }) => b)).toEqual([
      { kind: 'trips', days: 365, label: '両親へ', key: 'a'.repeat(64), action: 'share_make' },
      { kind: 'trails', days: 7, key: 'a'.repeat(64), action: 'share_make' },
      { kind: 'calendar', ref: '00112233aabbccdd', days: 90, key: 'a'.repeat(64), action: 'share_make' },
      { id: '0123456789abcdef', off: true, key: 'a'.repeat(64), action: 'share_set' },
      { id: '0123456789abcdef', key: 'a'.repeat(64), action: 'share_visits' }
    ]);
  });
  it('the 共有 page’s list: every share of every kind, one share_list with no kind or ref', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true,"rows":[]}'))) as typeof fetch });
    expect(await listAll()).toEqual({ ok: true, rows: [] });
    expect(bodies.map(({ rid: _r, sid: _s, key: _k, ...b }) => b)).toEqual([{ action: 'share_list' }]);
  });
  it('a refusal in words: the cap, offline, else もう一度', () => {
    const t = (k: string) => k;
    expect(failText({ error: 'bad', detail: 'cap' }, t)).toBe('share.cap');
    expect(failText({ error: 'offline' }, t)).toBe('share.offline');
    expect(failText({ error: 'server' }, t)).toBe('share.saveFailed');
    expect(failText({ error: 'bad_request', detail: 'live' }, t, { other: 'share.delFailed' })).toBe('share.delFailed');
    // (another sheet's words: a calendar's link)
    const cal = { cap: 'cal.linkCap', offline: 'cal.offline', other: 'cal.saveFailed' };
    expect([{ error: 'bad_request', detail: 'cap' }, { error: 'offline' }, { error: 'busy' }].map((e) => failText(e, t, cal))).toEqual(['cal.linkCap', 'cal.offline', 'cal.saveFailed']);
  });
  it('削除 held: nothing sent till its time (取り消す sends nothing; a hold moves it, at most a minute), then share_del; listed as deleting till it answers; share_clear', async () => {
    vi.useFakeTimers();
    try {
      const bodies: Record<string, unknown>[] = [];
      configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true}'))) as typeof fetch });
      const done = vi.fn();
      const undone = delHeld('0123456789abcdef', done);
      expect(deleting.has('0123456789abcdef')).toBe(true);
      expect(undone.undo()).toBe(true);
      expect(deleting.size).toBe(0);
      const h = delHeld('0123456789abcdef', done);
      expect(h.hold(null)).toBe(60_000);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(h.hold(2000)).toBe(2000);
      await vi.advanceTimersByTimeAsync(1999);
      expect(bodies).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(done).toHaveBeenCalledWith({ ok: true }));
      expect(deleting.size).toBe(0);
      expect(h.undo()).toBe(false);
      await clearEnded(['0123456789abcdef']);
      expect(bodies.map(({ rid: _r, sid: _s, key: _k, ...b }) => b)).toEqual([{ id: '0123456789abcdef', action: 'share_del' }, { ids: ['0123456789abcdef'], action: 'share_clear' }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('share or copy', () => {
  it('the system share sheet with the URL and the title', async () => {
    const share = vi.fn(async () => {}), writeText = vi.fn(async () => {});
    expect(await shareOrCopy(URL_, '沖縄', { share, clipboard: { writeText } as never })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ url: URL_, title: '沖縄' });
    expect(writeText).not.toHaveBeenCalled();
  });
  it('a cancel (WebKit’s AbortError) is nothing: no copy, no failure', async () => {
    const writeText = vi.fn(async () => {});
    expect(await shareOrCopy(URL_, 'x', { share: async () => { throw abort(); }, clipboard: { writeText } as never })).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });
  it('no share sheet, or one refused (not a cancel): the clipboard; neither: failed', async () => {
    const writeText = vi.fn(async () => {});
    expect(await shareOrCopy(URL_, 'x', { clipboard: { writeText } as never })).toBe('copied');
    expect(await shareOrCopy(URL_, 'x', { share: async () => { throw new Error('NotAllowedError'); }, clipboard: { writeText } as never })).toBe('copied');
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(await shareOrCopy(URL_, 'x', {})).toBe('failed');
    expect(await copyUrl(URL_, { clipboard: { writeText: async () => { throw new Error('denied'); } } as never })).toBe(false);
  });
});

describe('sendLink / copyLink: the outcome on a low banner, in the caller’s words', () => {
  const t = (k: string) => k, CAL = { copied: 'cal.copied', failed: 'cal.copyFailed' };
  afterEach(() => (vi.unstubAllGlobals(), toasts.dismiss()));
  it('copied (no share sheet), failed, a share and a cancel say nothing', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } });
    await sendLink(URL_, 'x', t, CAL);
    expect(toasts.current).toMatchObject({ text: 'cal.copied', low: true });
    vi.stubGlobal('navigator', {});
    await sendLink(URL_, 'x', t);
    expect(toasts.current).toMatchObject({ text: 'share.copyFailed', low: true });
    toasts.dismiss();
    vi.stubGlobal('navigator', { share: async () => {} });
    await sendLink(URL_, 'x', t);
    expect(toasts.current).toBeNull();
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    await copyLink(URL_, t, CAL);
    expect(toasts.current).toMatchObject({ text: 'cal.copyFailed', low: true });
  });
});

describe('a card’s words', () => {
  const t = (k: string) => k;
  it('a kind’s name and what it shows, a line a kind', () => {
    expect([kindName('trips', t), kindName('trails', t)]).toEqual(['share.kind.trips', 'share.kind.trails']);
    expect([whatOf('trips', t), whatOf('trails', t)]).toEqual(['share.what.trips', 'share.what.trails']);
  });
});
