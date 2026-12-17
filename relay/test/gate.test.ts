// The keyless public routes' gate (src/gate.ts): the account's day past 60 % of its Worker or DO requests (a reading
// of today only; none: open), a network's minute (an IPv6 /64 one network), the isolate's reading never awaited.
import { describe, expect, it } from 'vitest';
import { GATE_PER_MINUTE, gateOf, netCounter, overDay, usageNow } from '../src/gate.ts';
import { WindowCounter } from '../src/limit.ts';
import { newUsageCache } from '../src/cfUsage.ts';
import type { Usage, UsageKey } from '../../app/src/lib/contract/jobs.ts';

const NOW = Date.parse('2026-12-08T03:00:00.000Z');
const usage = (used: Partial<Record<UsageKey, number>>, day = '2026-12-08'): Usage => ({
  at: NOW, day, err: null,
  limits: (['doRead', 'doWrite', 'doReq', 'wReq'] as const).map((k) => ({ k, used: used[k] ?? 0, max: k === 'doRead' ? 5_000_000 : 100_000, by: [] }))
});

describe('the day', () => {
  it('refuses at 60 % of the Worker or the DO requests; rows read or written don’t count; no reading, another day: open', () => {
    expect(overDay(usage({ wReq: 59_999 }), NOW)).toBe(false);
    expect(overDay(usage({ wReq: 60_000 }), NOW)).toBe(true);
    expect(overDay(usage({ doReq: 60_000 }), NOW)).toBe(true);
    expect(overDay(usage({ doRead: 4_900_000, doWrite: 99_000 }), NOW)).toBe(false);
    expect(overDay(usage({ wReq: 90_000 }, '2026-12-07'), NOW)).toBe(false);
    expect(overDay(null, NOW)).toBe(false);
    expect(overDay({ at: NOW, day: null, limits: [], err: 'no_token' }, NOW)).toBe(false);
  });

  it('the isolate’s reading is used as it is; a stale one is read again in the background, once', async () => {
    const c = newUsageCache();
    let fetched = 0;
    const later: Promise<unknown>[] = [];
    const d = { now: () => NOW, token: 'tok', fetch: (async () => (fetched++, new Response(JSON.stringify({ data: { viewer: { accounts: [{ w: [{ sum: { requests: 70_000 }, dimensions: { scriptName: 'island-fund-relay' } }], d: [], r: [] }] } } })))) as typeof fetch };
    expect(usageNow(c, d, (p) => later.push(p))).toBeNull();
    expect(usageNow(c, d, (p) => later.push(p))).toBeNull();
    expect(later).toHaveLength(1);
    await Promise.all(later);
    expect(fetched).toBe(1);
    expect(overDay(usageNow(c, d, (p) => later.push(p)), NOW)).toBe(true);
    expect(later).toHaveLength(1);
  });
});

describe('the network’s minute', () => {
  it('a network’s requests past the limit refused, the next minute again; an IPv6 /64 is one network', () => {
    const g = gateOf({ share: netCounter(), img: netCounter(), mark: netCounter() }, () => null, () => t);
    let t = NOW;
    for (let i = 0; i < GATE_PER_MINUTE.share; i++) expect(g('share', i % 2 ? '2001:db8:1:2::1' : '2001:db8:1:2:ffff::9')).toBeNull();
    expect(g('share', '2001:db8:1:2:abcd::5')).toBe(429);
    expect(g('share', '203.0.113.7')).toBeNull();
    t = NOW + 60_000;
    expect(g('share', '2001:db8:1:2::1')).toBeNull();
  });

  it('WindowCounter: per key in its window, uncounted reads, a new window and too many keys start over', () => {
    const c = new WindowCounter(60_000, 2);
    expect([c.hit('a', NOW), c.hit('a', NOW), c.get('a', NOW), c.get('b', NOW)]).toEqual([1, 2, 2, 0]);
    expect([c.hit('b', NOW), c.hit('c', NOW), c.get('a', NOW)]).toEqual([1, 1, 0]);
    expect([c.get('c', NOW + 60_000), c.hit('c', NOW + 60_000)]).toEqual([0, 1]);
  });

  it('the gate: the day first (503), then the route’s own limit (429)', () => {
    let u: Usage | null = null;
    const g = gateOf({ share: netCounter(), img: netCounter(), mark: netCounter() }, () => u, () => NOW);
    const outs = Array.from({ length: GATE_PER_MINUTE.share + 1 }, () => g('share', '203.0.113.7'));
    expect(outs.slice(0, -1).every((x) => x === null)).toBe(true);
    expect(outs.at(-1)).toBe(429);
    expect(g('img', '203.0.113.7')).toBeNull();
    u = usage({ doReq: 61_000 });
    expect(g('img', '198.51.100.1')).toBe(503);
  });

  it('the calendars’ marks: 20 a network a minute, their own count (the reads’ and the pictures’ untouched)', () => {
    const g = gateOf({ share: netCounter(), img: netCounter(), mark: netCounter() }, () => null, () => NOW);
    expect(GATE_PER_MINUTE.mark).toBe(20);
    for (let i = 0; i < 20; i++) expect(g('mark', '203.0.113.7')).toBeNull();
    expect(g('mark', '203.0.113.7')).toBe(429);
    expect([g('share', '203.0.113.7'), g('img', '203.0.113.7'), g('mark', '198.51.100.1')]).toEqual([null, null, null]);
  });
});
