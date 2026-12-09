// 共有's member side (api.ts): the actions' bodies (no key of a link's in a URL, online only), the link's URL
// (the token in the fragment), and share / copy: the system sheet, a cancel never a failure, else the clipboard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { clearEnded, copyUrl, delHeld, deleting, failText, kindName, listAll, makeShare, setShare, shareOrCopy, shareVisits, whatOf } from './api.ts';

vi.mock('#lib/sync/storage.ts', async (orig) => ({ ...(await orig<object>()), getKey: () => 'a'.repeat(64) }));

const URL_ = 'https://umeway.github.io/#AAAAAAAAAAAAAAAAAAAAAA';
const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

describe('the actions', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));
  it('post share_make / share_set / share_visits with the member’s key in the body', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true,"rows":[]}'))) as typeof fetch });
    await makeShare('trips', 365, '  両親へ ');
    await makeShare('trails', 7, '  ');
    await setShare('0123456789abcdef', { off: true });
    await shareVisits('0123456789abcdef');
    expect(bodies.map(({ rid: _r, sid: _s, ...b }) => b)).toEqual([
      { kind: 'trips', days: 365, label: '両親へ', key: 'a'.repeat(64), action: 'share_make' },
      { kind: 'trails', days: 7, key: 'a'.repeat(64), action: 'share_make' },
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
    expect(failText({ error: 'bad_request', detail: 'live' }, t, 'share.delFailed')).toBe('share.delFailed');
  });
  it('削除 held: nothing sent till its time (取り消す sends nothing; a hold moves it, at most a minute), then share_del; listed as deleting till it answers; share_clear', async () => {
    vi.useFakeTimers();
    try {
      const bodies: Record<string, unknown>[] = [];
      configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true}'))) as typeof fetch });
      const done = vi.fn();
      const undone = delHeld('0123456789abcdef', 4000, done);
      expect(deleting.has('0123456789abcdef')).toBe(true);
      expect(undone.undo()).toBe(true);
      expect(deleting.size).toBe(0);
      // (the banner dismissed after its 取り消す while touched: held with 0, nothing sent)
      expect(undone.hold(0)).toBe(0);
      const h = delHeld('0123456789abcdef', 4000, done);
      expect(h.hold(null)).toBe(60_000);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(h.hold(2000)).toBe(2000);
      await vi.advanceTimersByTimeAsync(1999);
      expect(bodies).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(done).toHaveBeenCalledWith({ ok: true }));
      expect(deleting.size).toBe(0);
      expect(h.undo()).toBe(false);
      await clearEnded();
      expect(bodies.map(({ rid: _r, sid: _s, key: _k, ...b }) => b)).toEqual([{ id: '0123456789abcdef', action: 'share_del' }, { action: 'share_clear' }]);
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

describe('a card’s words', () => {
  const t = (k: string) => k;
  it('a kind’s name and what it shows, a line a kind', () => {
    expect([kindName('trips', t), kindName('trails', t)]).toEqual(['share.kind.trips', 'share.kind.trails']);
    expect([whatOf('trips', t), whatOf('trails', t)]).toEqual(['share.what.trips', 'share.what.trails']);
  });
});
