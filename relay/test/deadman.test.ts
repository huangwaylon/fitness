// The alerting's dead-man's switch (src/deadman.ts): /health/log unread for 3 h at 03:00 opens one issue, an open one is
// commented on, a fresh read closes the one it opened; no token or GitHub refusing says why.
import { describe, expect, it } from 'vitest';
import { deadmanCheck, DEADMAN_TITLE, HEALTH_ISSUE, HEALTH_READ, STALE_MS, type DeadmanDeps } from '../src/deadman.ts';

const NOW = Date.parse('2026-12-08T18:00:00.000Z'); // 03:00 Tokyo

function fake(o: { kv?: Record<string, number>; open?: { number: number; title: string; pull_request?: object }[]; fail?: number; token?: string | null } = {}) {
  const kv = new Map(Object.entries(o.kv ?? {}));
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const d: DeadmanDeps = {
    storage: {
      get: <T>(k: string) => Promise.resolve(kv.get(k) as T | undefined),
      put: <T>(k: string, v: T) => (kv.set(k, v as number), Promise.resolve()),
      delete: (k: string) => Promise.resolve(kv.delete(k))
    },
    now: NOW,
    token: () => Promise.resolve(o.token === undefined ? 'ghs_x' : o.token),
    fetch: (async (url: string, init: RequestInit) => {
      const u = new URL(url), m = init.method ?? 'GET';
      calls.push(`${m} ${u.pathname.replace('/repos/huangwaylon/fitness', '')}${u.search}`);
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer ghs_x');
      expect(init.signal).toBeInstanceOf(AbortSignal); // (every call a deadline: gh.ts, never the 03:00 alarm held)
      if (init.body) bodies.push(JSON.parse(String(init.body)));
      if (o.fail) return new Response('no', { status: o.fail });
      if (m === 'GET') return Response.json(o.open ?? []);
      if (m === 'POST' && u.pathname.endsWith('/issues')) return Response.json({ number: 77 }, { status: 201 });
      return Response.json({});
    }) as typeof fetch
  };
  return { d, kv, calls, bodies };
}

describe('deadmanCheck', () => {
  it('a read within 3 h: nothing asked of GitHub; none noted yet: now noted, no alert', async () => {
    const f = fake({ kv: { [HEALTH_READ]: NOW - STALE_MS + 60_000 } });
    expect(await deadmanCheck(f.d)).toBe('ok');
    expect(f.calls).toEqual([]);
    const g = fake();
    expect(await deadmanCheck(g.d)).toBe('first');
    expect(g.kv.get(HEALTH_READ)).toBe(NOW);
    expect(g.calls).toEqual([]);
  });

  it('unread for 3 h: one issue opened (alert label), the next night commented on, a fresh read closes it', async () => {
    const f = fake({ kv: { [HEALTH_READ]: NOW - 5 * 3_600_000 } });
    expect(await deadmanCheck(f.d)).toBe('opened');
    expect(f.calls).toEqual(['GET /issues?state=open&labels=alert&per_page=50', 'POST /issues']);
    expect(f.bodies[0]).toMatchObject({ title: DEADMAN_TITLE, labels: ['alert'] });
    expect(String((f.bodies[0] as { body: string }).body)).toContain('last read 5 h ago');
    expect(f.kv.get(HEALTH_ISSUE)).toBe(77);
    f.calls.length = 0;
    expect(await deadmanCheck(f.d)).toBe('commented');
    expect(f.calls).toEqual(['POST /issues/77/comments']);
    f.calls.length = 0;
    f.kv.set(HEALTH_READ, NOW - 60_000);
    expect(await deadmanCheck(f.d)).toBe('closed');
    expect(f.calls).toEqual(['PATCH /issues/77']);
    expect(f.kv.has(HEALTH_ISSUE)).toBe(false);
  });

  it('an open "Ops: alerting:" issue (not a pull request) is reused, never a second', async () => {
    const f = fake({ kv: { [HEALTH_READ]: NOW - 4 * 3_600_000 }, open: [{ number: 5, title: 'Ops: alerting: x', pull_request: {} }, { number: 3, title: 'Ops: relay: down' }, { number: 9, title: 'Ops: alerting: no health run in 3 h' }] });
    expect(await deadmanCheck(f.d)).toBe('commented');
    expect(f.calls).toEqual(['GET /issues?state=open&labels=alert&per_page=50', 'POST /issues/9/comments']);
  });

  it('no token, or GitHub refusing: says why, keeps no issue', async () => {
    const stale = { [HEALTH_READ]: NOW - 4 * 3_600_000 };
    expect(await deadmanCheck(fake({ kv: stale, token: null }).d)).toBe('no_token');
    const f = fake({ kv: stale, fail: 403 });
    expect(await deadmanCheck(f.d)).toBe('gh_403');
    expect(f.kv.has(HEALTH_ISSUE)).toBe(false);
  });
});
