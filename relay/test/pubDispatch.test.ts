// The friends' site's publish dispatch (src/pubDispatch.ts): a change checks 2 minutes on, repeats folded in; a
// dispatch only when the versions moved (or 公開する asked, at most once a minute); a failure never retried by itself;
// a static share's end checked at its time; kept across instances; no token, no call and no write.
import { beforeEach, describe, expect, it } from 'vitest';
import { PUB_DELAY_MS, PUB_DISPATCH_URL, PubPlan, type PubIO } from '../src/pubDispatch.ts';

const T0 = Date.parse('2026-12-08T03:00:00.000Z');
let now: number, kv: Map<string, unknown>, calls: { url: string; init: RequestInit }[], status: number, logs: unknown[], writes: number, v: string;
const plan = (token: string | undefined = 'github_pat_x') => {
  const io: PubIO = {
    token,
    kv: { get: <T>(k: string) => kv.get(k) as T | undefined, put: (k, val) => (writes++, kv.set(k, structuredClone(val))) },
    now: () => now,
    fetch: async (url, init) => (calls.push({ url, init }), new Response(null, { status })),
    log: (d) => logs.push(d)
  };
  return new PubPlan(io);
};
const versions = async () => v;
const never = () => false;
beforeEach(() => {
  now = T0;
  kv = new Map();
  calls = [];
  status = 204;
  logs = [];
  writes = 0;
  v = 'a.1';
});

describe('PubPlan', () => {
  it('a change checks 2 minutes on; repeats fold into it (one write); the dispatch as GitHub takes it', async () => {
    const p = plan();
    expect(p.soon()).toBe(true);
    now += 30_000;
    expect(p.soon()).toBe(false);
    expect(writes).toBe(1);
    expect(p.at(() => null)).toBe(T0 + PUB_DELAY_MS);
    await p.run(never, versions);
    expect(calls).toHaveLength(0);
    now = T0 + PUB_DELAY_MS;
    await p.run(never, versions);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(PUB_DISPATCH_URL);
    expect(calls[0].init).toMatchObject({ method: 'POST', body: '{"ref":"main"}' });
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer github_pat_x');
    expect(logs).toEqual([{ ok: true, st: 204, why: 'change' }]);
    expect(p.at(() => null)).toBeNull();
  });

  it('unchanged versions dispatch nothing; moved ones do', async () => {
    const p = plan();
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    expect(calls).toHaveLength(1);
    v = 'a.2';
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    expect(calls).toHaveLength(2);
  });

  it('a failed dispatch is not retried by itself; the next change dispatches again', async () => {
    const p = plan();
    status = 401;
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    expect(calls).toHaveLength(1);
    expect(logs).toEqual([{ ok: false, st: 401, why: 'change' }]);
    status = 204;
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    expect(calls).toHaveLength(2);
  });

  it('no answer from GitHub: status 0, logged', async () => {
    const p = new PubPlan({ token: 't', kv: { get: () => undefined, put: () => {} }, now: () => now, fetch: async () => Promise.reject(new TypeError('x')), log: (d) => logs.push(d) });
    expect(p.now()).toBe('ok');
    await p.run(never, versions);
    expect(logs).toEqual([{ ok: false, st: 0, why: 'now' }]);
  });

  it('a static share’s end: the alarm at it (the earlier of it and a check), a check then', async () => {
    const p = plan(), end = T0 + 3_600_000;
    expect(p.at(() => end)).toBe(end);
    p.soon();
    expect(p.at(() => end)).toBe(T0 + PUB_DELAY_MS);
    now = T0 + PUB_DELAY_MS;
    await p.run(never, versions);
    v = 'none';
    await p.run(() => now >= end, versions);
    expect(calls).toHaveLength(1);
    now = end;
    await p.run(() => now >= end, versions);
    expect(calls).toHaveLength(2);
  });

  it('versions unreadable (the read budget spent): no dispatch', async () => {
    const p = plan();
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, async () => null);
    expect(calls).toHaveLength(0);
  });

  it('公開する: a dispatch at the next run whatever the versions; busy within a minute of the last check', async () => {
    const p = plan();
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, versions);
    expect(p.now()).toBe('busy');
    now += 61_000;
    expect(p.now()).toBe('ok');
    expect(p.now()).toBe('busy');
    expect(p.at(() => null)).toBe(now);
    await p.run(never, versions);
    expect(calls).toHaveLength(2);
    expect(logs.at(-1)).toEqual({ ok: true, st: 204, why: 'now' });
    now += 59_000;
    expect(p.now()).toBe('busy');
    now += 1_000;
    expect(p.now()).toBe('ok');
  });

  it('a change while a check runs asks for its own', async () => {
    const p = plan();
    p.soon();
    now += PUB_DELAY_MS;
    await p.run(never, async () => (expect(p.soon()).toBe(true), v));
    expect(p.at(() => null)).toBe(now + PUB_DELAY_MS);
    expect(plan().at(() => null)).toBe(now + PUB_DELAY_MS);
  });

  it('kept across instances (the object evicted between the change and its alarm)', async () => {
    plan().soon();
    now += PUB_DELAY_MS;
    await plan().run(never, versions);
    expect(calls).toHaveLength(1);
  });

  it('no token: no call, no write, told once', async () => {
    const p = plan('');
    expect(p.soon()).toBe(false);
    expect(p.now()).toBe('off');
    expect(p.at(() => T0)).toBeNull();
    now += PUB_DELAY_MS;
    await p.run(() => true, versions);
    expect([calls.length, writes]).toEqual([0, 0]);
    expect(logs).toEqual([{ ok: false, why: 'notoken' }]);
  });
});
