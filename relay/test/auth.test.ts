import { describe, expect, it } from 'vitest';
import { bearerOf, corsOf, corsRoute, keyedRoute, keyOwner, originAllowed, preflight, tokenOk } from '../src/auth.ts';
import { sameKey } from '../../app/src/lib/contract/ticket.ts';
import { Bucket } from '../src/bucket.ts';

const A = 'a1'.repeat(16);
const B = 'b2'.repeat(16);

describe('keys', () => {
  it('names the owner of a key, case-insensitively, and nobody else', () => {
    expect(keyOwner(A, { KEY_A: A, KEY_B: B })).toBe('A');
    expect(keyOwner(B.toUpperCase(), { KEY_A: A, KEY_B: ` ${B}\n` })).toBe('B');
    expect(keyOwner('c3'.repeat(16), { KEY_A: A, KEY_B: B })).toBeNull();
    expect(keyOwner(A.slice(0, 31), { KEY_A: A, KEY_B: B })).toBeNull();
  });

  it('lets nobody in while the secrets are unset or empty', () => {
    expect(keyOwner(A, {})).toBeNull();
    expect(keyOwner('', { KEY_A: '', KEY_B: '  ' })).toBeNull();
  });

  it('compares whole strings', () => {
    expect(sameKey('abcd', 'abcd')).toBe(true);
    expect(sameKey('abcd', 'abce')).toBe(false);
    expect(sameKey('abc', 'abcd')).toBe(false);
  });
});

describe('origins', () => {
  const allowed = 'https://huangwaylon.github.io, https://example.test';
  it('allows the listed origins and localhost only', () => {
    expect(originAllowed('https://huangwaylon.github.io', allowed)).toBe(true);
    expect(originAllowed('https://example.test', allowed)).toBe(true);
    expect(originAllowed('http://localhost:5173', allowed)).toBe(true);
    expect(originAllowed('http://127.0.0.1', allowed)).toBe(true);
    expect(originAllowed('https://huangwaylon.github.io.evil.test', allowed)).toBe(false);
    expect(originAllowed('http://huangwaylon.github.io', allowed)).toBe(false);
    expect(originAllowed('http://localhost.evil.test', allowed)).toBe(false);
    expect(originAllowed(null, allowed)).toBe(false);
    expect(originAllowed('null', allowed)).toBe(false);
  });
});

describe('rate limit', () => {
  it('passes a burst of 20, then 20 a second', () => {
    const b = new Bucket(20, 20, 0);
    let n = 0;
    for (let i = 0; i < 50; i++) if (b.take(0)) n++;
    expect(n).toBe(20);
    expect(b.take(10)).toBe(false); // 0.2 of a token
    expect(b.take(50)).toBe(true); // one token after 50 ms
    let later = 0;
    for (let i = 0; i < 100; i++) if (b.take(10_000)) later++;
    expect(later).toBe(20); // refills to the burst, no more
  });
});

describe('the HTTP helpers', () => {
  const T = 'f0'.repeat(20);
  it('preflight: 204 with the route\'s CORS, methods and headers, cached a day', () => {
    const r = preflight(corsOf('https://example.test', 'https://example.test')!, 'GET', 'Authorization');
    expect([r.status, ...['Access-Control-Allow-Origin', 'Vary', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers', 'Access-Control-Max-Age'].map((h) => r.headers.get(h))])
      .toEqual([204, 'https://example.test', 'Origin', 'GET', 'Authorization', '86400']);
  });

  it("corsRoute: another site 403, the preflight 204 with the route's headers, not POST 405, else CORS + no-store", () => {
    const O = 'https://example.test';
    const req = (method: string, origin: string | null = O) => new Request('https://r/x', { method, headers: origin ? { Origin: origin } : {} });
    const res = (method: string, origin?: string | null) => corsRoute(req(method, origin), O, 'Content-Type') as Response;
    expect([res('POST', 'https://evil.example').status, res('POST', 'https://evil.example').headers.get('Access-Control-Allow-Origin')]).toEqual([403, null]);
    const pre = res('OPTIONS');
    expect([pre.status, pre.headers.get('Access-Control-Allow-Methods'), pre.headers.get('Access-Control-Allow-Headers'), pre.headers.get('Cache-Control')]).toEqual([204, 'POST', 'Content-Type', 'no-store']);
    const get = res('GET');
    expect([get.status, get.headers.get('Allow'), get.headers.get('Access-Control-Allow-Origin'), get.headers.get('Cache-Control')]).toEqual([405, 'POST', O, 'no-store']);
    expect(corsRoute(req('POST'), O, 'Content-Type')).toEqual({ 'Access-Control-Allow-Origin': O, Vary: 'Origin', 'Cache-Control': 'no-store' });
    expect(corsRoute(req('POST', null), O, 'Content-Type')).toEqual({ 'Cache-Control': 'no-store' });
  });

  it('keyedRoute: corsRoute with its method and cache, then off (503), then the Bearer key (401), else the role and a JSON reply', async () => {
    const O = 'https://example.test', env = { allowed: O, roleOf: (k: string) => (k === 'good' ? ('A' as const) : null) };
    const req = (method: string, key?: string) => new Request('https://r/x', { method, headers: { Origin: O, ...(key ? { Authorization: `Bearer ${key}` } : {}) } });
    const o = { method: 'GET', allow: 'Authorization', cache: 'private, no-cache' } as const;
    const pre = keyedRoute(req('OPTIONS'), env, o) as Response;
    expect([pre.status, pre.headers.get('Access-Control-Allow-Methods'), pre.headers.get('Access-Control-Allow-Headers'), pre.headers.get('Cache-Control')]).toEqual([204, 'GET', 'Authorization', 'private, no-cache']);
    expect((keyedRoute(req('POST', 'good'), env, o) as Response).status).toBe(405);
    const off = keyedRoute(req('POST'), env, { off: true }) as Response;
    expect([off.status, await off.json()]).toEqual([503, { ok: false, error: 'off' }]);
    const no = keyedRoute(req('POST', 'bad'), env) as Response;
    expect([no.status, await no.json(), no.headers.get('Content-Type')]).toEqual([401, { ok: false, error: 'unauthorized' }, 'application/json']);
    const k = keyedRoute(req('GET', 'good'), env, o);
    if (k instanceof Response) throw new Error('refused');
    const r = k.json('{"ok":true}', 202);
    expect([k.role, r.status, await r.text(), r.headers.get('Cache-Control'), r.headers.get('Access-Control-Allow-Origin')]).toEqual(['A', 202, '{"ok":true}', 'private, no-cache', O]);
  });

  it('bearerOf: the token of a Bearer header, else empty', () => {
    const req = (h?: string) => new Request('https://r/x', h ? { headers: { Authorization: h } } : {});
    expect([req(`Bearer ${T} `), req(T), req('Basic x'), req()].map(bearerOf)).toEqual([T, '', '', '']);
  });

  it('tokenOk: the secret exactly (trimmed), never an unset or empty one', async () => {
    expect(await tokenOk(T, ` ${T}\n`)).toBe(true);
    expect(await tokenOk(T.slice(1), T)).toBe(false);
    expect(await tokenOk(`${T}0`, T)).toBe(false);
    expect(await tokenOk('', '')).toBe(false);
    expect(await tokenOk(T, undefined)).toBe(false);
    expect(await tokenOk(T, '  ')).toBe(false);
  });
});
