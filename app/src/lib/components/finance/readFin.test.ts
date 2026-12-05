// The one read of the record's money (readFin.ts): each kind paged to its end in order (an empty page with a `next`
// read on), the first reply's head, a refusal as the transport said it, a stop after a page.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';

const h = vi.hoisted(() => ({ replies: [] as object[], posts: [] as Record<string, unknown>[] }));
vi.mock('#lib/sync/transport.ts', () => ({
  post: async (action: string, body: Record<string, unknown> = {}, o: { key?: string } = {}) => (h.posts.push({ action, ...body, key: o.key }), h.replies.shift() ?? { ok: false, error: 'offline' })
}));
const { readFin } = await import('./readFin.ts');

const row = (id: string, type = 'fin_e'): EventRow => ['2026-11-03T00:00:00Z', 'A', id, type as EventRow[3], '{}'];
const page = (now: string, events: EventRow[], next?: string) => ({ ok: true, me: 'A', now, rev: 'r1', rows: { events }, ...(next ? { next } : {}) });

beforeEach(() => ((h.replies = []), (h.posts = [])));

describe('readFin', () => {
  it('reads each kind to its end, in order, the first reply’s head', async () => {
    h.replies = [page('t1', [row('a')], 'p1'), page('t2', [], 'p2'), page('t3', [row('b')]), page('t4', [row('A:x', 'fin_b')])];
    const r = await readFin(['fin', 'bank'], '2026-11-01T00:00:00Z', { key: 'K', page: 50 });
    expect(r).toEqual({ me: 'A', now: 't1', rev: 'r1', rows: [row('a'), row('b'), row('A:x', 'fin_b')] });
    expect(h.posts.map((p) => [p.kinds, p.after ?? null, p.since, p.page, p.key])).toEqual([
      ['fin', null, '2026-11-01T00:00:00Z', 50, 'K'], ['fin', 'p1', '2026-11-01T00:00:00Z', 50, 'K'], ['fin', 'p2', '2026-11-01T00:00:00Z', 50, 'K'], ['bank', null, '2026-11-01T00:00:00Z', 50, 'K']
    ]);
  });
  it('a refusal as said; stopped after a page, nothing', async () => {
    expect(await readFin(['fin'], null)).toEqual({ error: 'offline' });
    expect(h.posts[0]).not.toHaveProperty('since');
    h.replies = [page('t1', [row('a')], 'p1'), page('t2', [row('b')])];
    let n = 0;
    expect(await readFin(['fin'], null, { stop: () => ++n > 1 })).toBeNull();
    expect(n).toBe(2);
  });
});
