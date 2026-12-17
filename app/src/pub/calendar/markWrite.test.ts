// The friends' mark write (src/pub/calendar/markWrite.ts): `{t, m, c}` as text/plain, no credentials, no referrer,
// keepalive when asked; the replies read through contract/calendar.ts (gone's why dropped: the page reads the link
// again for its card); a 429 or an answer not ours (403, 500, an error page) is busy; no answer is offline.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalCell } from '#lib/contract/calendar.ts';
import { markWrite } from './markWrite.ts';

const T = 'abcdefghijklmnopqrstuv';
const URL = 'https://relay.test/share/mark';
const C: CalCell[] = [['2027-01-02', 'o'], ['2027-01-03', '']];
const answer = (body: unknown, status = 200) => vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));
/** markWrite with `f` the page's fetch. */
const mark = (f: typeof fetch, keepalive = false, url = URL) => (vi.stubGlobal('fetch', f), markWrite(T, 'aaaaaaaa', C, keepalive, url));
const DATA = { id: '0123456789abcdef', title: '新年会', months: ['2027-01'], members: [{ id: 'aaaaaaaa', name: 'さくら' }], marks: { aaaaaaaa: { '2027-01': '-o' } }, upd: 'u' };

afterEach(() => vi.unstubAllGlobals());

describe('markWrite', () => {
  it('posts {t, m, c} as text/plain, no credentials, no referrer; the calendar back', async () => {
    const f = answer({ ok: true, data: DATA });
    const r = await mark(f);
    expect(r.ok && r.data.marks.aaaaaaaa['2027-01']).toBe('-o' + '-'.repeat(29));
    const [u, init] = f.mock.calls[0];
    expect(u).toBe(URL);
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Content-Type']).toMatch(/^text\/plain/);
    expect([init?.credentials, init?.referrerPolicy, init?.keepalive]).toEqual(['omit', 'no-referrer', false]);
    expect(JSON.parse(String(init?.body))).toEqual({ t: T, m: 'aaaaaaaa', c: C });
    await mark(f, true);
    expect(f.mock.calls[1][1]?.keepalive).toBe(true);
  });
  it('gone, busy (the reply or a 429), stale, bad', async () => {
    expect(await mark(answer({ ok: false, error: 'gone', why: 'expired' }))).toEqual({ ok: false, error: 'gone' });
    expect(await mark(answer({ ok: false, error: 'busy' }, 503))).toEqual({ ok: false, error: 'busy' });
    expect(await mark(answer('<html>', 429))).toEqual({ ok: false, error: 'busy' });
    expect(await mark(answer({ ok: false, error: 'stale' }))).toEqual({ ok: false, error: 'stale' });
    expect(await mark(answer({ ok: false, error: 'bad' }, 400))).toEqual({ ok: false, error: 'bad' });
  });
  it('an answer not ours is busy (kept, retried once), never offline', async () => {
    const busy = { ok: false, error: 'busy' };
    expect(await mark(vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502 })))).toEqual(busy);
    expect(await mark(vi.fn(async () => new Response('Forbidden', { status: 403 })))).toEqual(busy);
    expect(await mark(answer({ ok: false, error: 'internal' }, 500))).toEqual(busy);
  });
  it('offline: a network failure, no relay', async () => {
    const off = { ok: false, error: 'offline' };
    expect(await mark(vi.fn(async () => { throw new TypeError('Failed to fetch'); }))).toEqual(off);
    expect(await mark(answer({}), false, '')).toEqual(off);
  });
});
