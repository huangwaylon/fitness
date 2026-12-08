// 共有's member side (api.ts): the actions' bodies (no key of a link's in a URL, online only), the link's URL
// (the token in the fragment), and share / copy: the system sheet, a cancel never a failure, else the clipboard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureTransport } from '#lib/sync/transport.ts';
import { copyUrl, linkOf, listAll, listShares, makeShare, setShare, shareOrCopy, shareUrl, shareVisits } from './api.ts';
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
  it('every list in one, the newest first; a failed list fails it', async () => {
    const row = (id: string, at: string) => ({ id, at, kind: 'trips', ref: 'all' });
    const kinds: unknown[] = [];
    configureTransport({ url: 'https://relay/api', fetch: (async (_u: string, init: RequestInit) => {
      const { kind } = JSON.parse(String(init.body)) as { kind: string };
      kinds.push(kind);
      return new Response(JSON.stringify({ ok: true, rows: kind === 'trips' ? [row('a', '2026-12-01T00:00:00.000Z'), row('c', '2026-12-07T00:00:00.000Z')] : [row('b', '2026-12-05T00:00:00.000Z')] }));
    }) as typeof fetch });
    const r = await listAll();
    expect(kinds.sort()).toEqual(['trails', 'trips']);
    expect(r.ok && r.rows.map((x) => x.id)).toEqual(['c', 'b', 'a']);
    configureTransport({ url: 'https://relay/api', fetch: (async () => new Response('{"ok":false,"error":"bad_request"}', { status: 400 })) as typeof fetch });
    expect((await listAll()).ok).toBe(false);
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
