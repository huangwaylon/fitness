import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyed, publicRead } from './keyed.ts';

const answer = (status: number) => vi.fn(async () => new Response(status === 304 || status === 204 ? null : '{}', { status }));
afterEach(() => vi.unstubAllGlobals());

describe('keyed: a members-only call', () => {
  it('no key or no endpoint: unpaired, nothing sent', async () => {
    const f = answer(200);
    vi.stubGlobal('fetch', f);
    expect(await keyed('https://relay/x', '')).toEqual({ ok: false, why: 'unpaired' });
    expect(await keyed('', 'k')).toEqual({ ok: false, why: 'unpaired' });
    expect(f).not.toHaveBeenCalled();
  });

  it('the key as a Bearer header beside the caller’s, the rest of init as given', async () => {
    const f = answer(200);
    vi.stubGlobal('fetch', f);
    const r = await keyed('https://relay/x', 'k1', { method: 'POST', headers: { 'If-None-Match': 'W/"1"' }, cache: 'no-store' });
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://relay/x');
    expect(init).toMatchObject({ method: 'POST', cache: 'no-store', headers: { 'If-None-Match': 'W/"1"', Authorization: 'Bearer k1' } });
  });

  it('2xx and 304 answer; 401, 403, 404 refused; any other status failed, with the reply', async () => {
    for (const [status, ok, why] of [[200, true], [204, true], [304, true], [401, false, 'refused'], [403, false, 'refused'], [404, false, 'refused'], [429, false, 'failed'], [500, false, 'failed'], [503, false, 'failed']] as const) {
      vi.stubGlobal('fetch', answer(status));
      const r = await keyed('https://relay/x', 'k');
      expect(r.ok).toBe(ok);
      expect(r.res?.status).toBe(status);
      if (!r.ok) expect(r.why).toBe(why);
    }
  });

  it('fetch threw: unreached (its message and how long it took); the timeout: timeout; the caller’s signal: aborted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Load failed'); }));
    expect(await keyed('https://relay/x', 'k')).toEqual({ ok: false, why: 'unreached', msg: 'Load failed', ms: expect.any(Number) });
    const hang = vi.fn((_: string, init: RequestInit) => new Promise<Response>((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason))));
    vi.stubGlobal('fetch', hang);
    expect(await keyed('https://relay/x', 'k', {}, 5)).toEqual({ ok: false, why: 'timeout', ms: expect.any(Number) });
    const ctl = new AbortController();
    const p = keyed('https://relay/x', 'k', { signal: ctl.signal }, 10_000);
    ctl.abort();
    expect(await p).toEqual({ ok: false, why: 'aborted', ms: expect.any(Number) });
  });

  it('a dead signal sends nothing: aborted', async () => {
    const f = answer(200);
    vi.stubGlobal('fetch', f);
    expect(await keyed('https://relay/x', 'k', { signal: AbortSignal.abort() })).toEqual({ ok: false, why: 'aborted' });
    expect(f).not.toHaveBeenCalled();
  });

  it('`json` sent with its Content-Type, `rid` an X-Request-Id returned, `read` the body either way (null when not JSON)', async () => {
    const f = vi.fn(async () => Response.json({ error: 'stale' }, { status: 409 }));
    vi.stubGlobal('fetch', f);
    const r = await keyed('https://relay/x', 'k', { method: 'POST', json: { a: 1 }, rid: true, read: true }, 1000);
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer k', 'X-Request-Id': expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(r).toMatchObject({ ok: false, why: 'failed', body: { error: 'stale' }, rid: init.headers['X-Request-Id'] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200 })));
    expect(await keyed('https://relay/x', 'k', { read: true })).toMatchObject({ ok: true, body: null });
  });

  it('`read`: a body stalled past the deadline is timeout (the deadline the whole answer\'s)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      const body = new ReadableStream({ start(ctl) { init?.signal?.addEventListener('abort', () => ctl.error(new DOMException('x', 'AbortError'))); } });
      return new Response(body, { status: 200 });
    }));
    expect(await keyed('https://relay/x', 'k', { read: true }, 20)).toMatchObject({ ok: false, why: 'timeout' });
  });

  it('publicRead: a public read, no key and no header of ours', async () => {
    const f = answer(200);
    vi.stubGlobal('fetch', f);
    expect((await publicRead('https://bot/status', { cache: 'no-cache' })).ok).toBe(true);
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(init).toEqual({ cache: 'no-cache' });
  });

  it('the answer timer stops at the headers: a slow body is not cut', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => ((signal = init.signal ?? undefined), new Response('{}'))));
    const r = await keyed('https://relay/x', 'k', {}, 5);
    await new Promise((ok) => setTimeout(ok, 20));
    expect(r.ok && signal?.aborted).toBe(false);
  });
});
