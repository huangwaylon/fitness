// The history views' pager (history.svelte.ts): a page of groups at a time, もっと見る, a refusal kept with what was
// read, a reply landing after a reset dropped; finlogPage's request and its refusal's words.
import { describe, expect, it, vi } from 'vitest';
import type { FinEntry, FinLogRow } from '#lib/contract/finance.ts';
import { FEED_PAGE, type LogPage } from './history.ts';

const h = vi.hoisted(() => ({ posts: [] as unknown[], reply: { ok: true, rows: [] } as object }));
vi.mock('#lib/sync/transport.ts', () => ({ post: async (...a: unknown[]) => (h.posts.push(a), h.reply) }));
const { FeedPager, finlogPage } = await import('./history.svelte.ts');

const e = (i: number): FinEntry => ({ id: `e${i}`, k: 'x', d: '2026-11-03', amt: 100 + i, payer: 'A', ps: 5000, desc: 'x', cat: '' });
/** `n` single edits, newest first. */
const rows = (n: number, from = 1000): FinLogRow[] =>
  Array.from({ length: n }, (_, i) => [from - i, '2026-11-28T12:00:00.000Z', 'A', 'fin_e', `e${i}`, JSON.stringify(e(i)), JSON.stringify({ ...e(i), amt: 1 }), null] as FinLogRow);
/** finlog over `all`, 50 a page. */
const log = (all: FinLogRow[]) => async (after?: number): Promise<LogPage> => {
  const from = after === undefined ? 0 : all.findIndex((r) => r[0] < after);
  const page = all.slice(from, from + 50);
  return { rows: page, ...(from + 50 < all.length ? { next: page.at(-1)![0] } : {}) };
};

describe('FeedPager', () => {
  it('a page of groups, then もっと見る reads on; all read: no more', async () => {
    const p = new FeedPager(log(rows(70)));
    await p.fill();
    expect([p.groups.length, p.hasMore, p.busy]).toEqual([FEED_PAGE, true, false]);
    p.more();
    expect(p.busy).toBe(true);
    await vi.waitFor(() => expect(p.busy).toBe(false));
    expect([p.groups.length, p.hasMore]).toEqual([60, true]);
    p.more();
    await vi.waitFor(() => expect(p.groups.length).toBe(70));
    expect(p.hasMore).toBe(false);
  });
  it('a refusal: the error, what was read still shown', async () => {
    let n = 0;
    const p = new FeedPager(async (after) => (n++ ? { error: 'budget' } : log(rows(70))(after)));
    await p.fill();
    p.more();
    await vi.waitFor(() => expect(p.error).toBe('budget'));
    // (the first page's 50 rows, its last group held back while the next page may hold more of it)
    expect([p.groups.length, p.hasMore]).toEqual([49, true]);
  });
  it('a reply landing after a reset is dropped', async () => {
    let land!: (v: LogPage) => void;
    const p = new FeedPager(() => new Promise((ok) => (land = ok)));
    const old = p.fill();
    p.reset(log(rows(3, 50)));
    await p.fill();
    land({ rows: rows(40) });
    await old;
    expect(p.groups.map((g) => g.rows[0].seq)).toEqual([50, 49, 48]);
    expect(p.busy).toBe(false);
  });
});

describe('finlogPage', () => {
  it('asks newest first past `after` with the filter and key; a 429 reads budget', async () => {
    h.reply = { ok: true, rows: rows(1), next: 7 };
    expect(await finlogPage({ id: 'e1', type: 'fin_e' }, 9, 'k1')).toEqual({ rows: rows(1), next: 7 });
    expect(h.posts.at(-1)).toEqual(['finlog', { id: 'e1', type: 'fin_e', desc: true, limit: expect.any(Number), after: 9 }, { key: 'k1' }]);
    h.reply = { ok: false, error: 'unavailable', detail: 'HTTP 429' };
    expect(await finlogPage({})).toEqual({ error: 'budget' });
    expect(h.posts.at(-1)).toEqual(['finlog', { desc: true, limit: expect.any(Number) }, {}]);
  });
});
