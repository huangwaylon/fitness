// 共有's member side (api.ts): the actions' bodies (no key of a link's in a URL, online only), the link's URL
// (the token in the fragment), and share / copy: the system sheet, a cancel never a failure, else the clipboard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { copyUrl, kindLabel, linkOf, listAll, listShares, makeShare, setShare, shareOrCopy, shareUrl, shareVisits, whatOf } from './api.ts';
import type { ShareRow } from '#lib/contract/share.ts';

vi.mock('#lib/sync/storage.ts', async (orig) => ({ ...(await orig<object>()), getKey: () => 'a'.repeat(64) }));

const URL_ = 'https://island-fund.pages.dev/s#AAAAAAAAAAAAAAAAAAAAAA';
const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

describe('the actions', () => {
  afterEach(() => configureTransport({ fetch: (...a) => fetch(...a) }));
  it('post share_list / share_make / share_set / share_visits with the member’s key in the body', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true,"rows":[]}'))) as typeof fetch });
    await listShares('trip', 'nz');
    await makeShare('trip', 'nz', 365, '  両親へ ');
    await makeShare('trip', 'nz', 7, '  ');
    await setShare('0123456789abcdef', { off: true });
    await shareVisits('0123456789abcdef');
    expect(bodies.map(({ rid: _r, sid: _s, ...b }) => b)).toEqual([
      { kind: 'trip', ref: 'nz', key: 'a'.repeat(64), action: 'share_list' },
      { kind: 'trip', ref: 'nz', days: 365, label: '両親へ', key: 'a'.repeat(64), action: 'share_make' },
      { kind: 'trip', ref: 'nz', days: 7, key: 'a'.repeat(64), action: 'share_make' },
      { id: '0123456789abcdef', off: true, key: 'a'.repeat(64), action: 'share_set' },
      { id: '0123456789abcdef', key: 'a'.repeat(64), action: 'share_visits' }
    ]);
  });
  it('the URL: the page and the token in its fragment', () => {
    expect(shareUrl('https://island-fund.pages.dev/s', 'A'.repeat(22))).toBe(URL_);
  });
  it('a live kind’s link: the app’s /s with the token', () => {
    const row = { id: '0123456789abcdef', token: 'A'.repeat(22), kind: 'trips', ref: 'all' } as ShareRow;
    expect(linkOf(row, 'https://island-fund.pages.dev/s')).toBe(URL_);
  });
  it('a static kind’s link: the published site’s, the secret in its fragment (never the token)', () => {
    const row = { kind: 'trails', token: 'A'.repeat(22), secret: 'S'.repeat(43) } as ShareRow;
    expect(linkOf(row, 'https://island-fund.pages.dev/s')).toBe(`https://umeway.github.io/trails/#${'S'.repeat(43)}`);
  });
  it('a static kind’s items go with share_make, a live kind’s never', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true}'))) as typeof fetch });
    const items = [{ slug: 'lake-22', pics: ['pabc1234'] }];
    await makeShare('trails', 'all', 30, '', items);
    await makeShare('trips', 'all', 30, '', items);
    expect(bodies.map((b) => b.items)).toEqual([items, undefined]);
  });
  it('the 共有 page’s list: every share of every kind, one share_list with no kind or ref', async () => {
    const bodies: Record<string, unknown>[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response('{"ok":true,"rows":[]}'))) as typeof fetch });
    expect(await listAll()).toEqual({ ok: true, rows: [] });
    expect(bodies.map(({ rid: _r, sid: _s, key: _k, ...b }) => b)).toEqual([{ action: 'share_list' }]);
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
  const t = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;
  it('a v1 `trip` link by its trip (旅行 · 沖縄), never as the whole trips page; a trails share by its trails', () => {
    expect(kindLabel({ kind: 'trip', ref: 'okinawa' }, t, 'ja')).toBe('share.kind.trips · 沖縄');
    expect(kindLabel({ kind: 'trip', ref: 'seattle' }, t, 'ja')).toBe('share.kind.trips · Seattle');
    expect(kindLabel({ kind: 'trips', ref: 'all' }, t, 'ja')).toBe('share.kind.trips');
    expect(whatOf({ kind: 'trip', ref: 'nz' }, t, 'en')).toBe('share.what.trip{"trip":"New Zealand"}');
    expect(whatOf({ kind: 'trips', ref: 'all' }, t, 'ja')).toBe('share.what.trips');
    // (an unknown trip: the kind alone)
    expect(kindLabel({ kind: 'trip', ref: 'mars' }, t, 'ja')).toBe('share.kind.trips');
    expect(whatOf({ kind: 'trails', items: [{ slug: 'ono-yama' }, { slug: 'lake-22', pics: [] }] }, t, 'ja')).toBe('share.what.trails{"n":2}');
  });
});
