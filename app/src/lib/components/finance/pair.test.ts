// A pairing code's redeem (pair.ts) through the real transport over a fake fetch: the body keyless (the relay refuses
// a redeem carrying a key), the code trimmed and upper-cased, and each answer as both pages say it; この端末を外す's
// count of what's still 保存中 (its confirmation says it), and its drop of the money's ops alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, LIVE, type KV } from '#lib/sync/storage.ts';
import { configureTransport } from '#lib/sync/transport.ts';
import { enqueue, queued } from '#lib/sync/queue.ts';
import { letGo, redeemCode, unsentMoney } from './pair.ts';

const kv = (): KV => {
  const m = new Map<string, string>([[LIVE.key, 'ab'.repeat(32)]]);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
let bodies: Record<string, unknown>[] = [];
/** The relay's answer: JSON, a non-JSON page, an HTTP status, or unreachable (null). */
const relay = (answer: object | string | number | null) =>
  configureTransport({
    url: 'https://relay.test/api',
    fetch: (async (_u: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      if (answer === null) throw new TypeError('Load failed');
      if (typeof answer === 'number') return new Response('', { status: answer });
      return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer));
    }) as typeof fetch
  });

beforeEach(() => {
  bodies = [];
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  configureStorage({ local: kv() });
});
afterEach(() => vi.unstubAllGlobals());

describe('redeemCode', () => {
  it('sends the code trimmed and upper-cased with no key (this device’s own kept aside); a member’s key back', async () => {
    relay({ ok: true, me: 'B', key: 'b'.repeat(64) });
    expect(await redeemCode('  abcd-efgh ')).toEqual({ ok: true, me: 'B', key: 'b'.repeat(64) });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ action: 'pairredeem', code: 'ABCD-EFGH' });
    expect(bodies[0]).not.toHaveProperty('key');
  });
  it('refused (forbidden, bad_request): wrong; busy, a 5xx, a page not JSON or an answer without a member’s key: wait; unreachable: offline', async () => {
    const said = [];
    for (const a of [{ ok: false, error: 'forbidden' }, { ok: false, error: 'bad_request' }, { ok: false, error: 'busy' }, 503, '<html>', { ok: true, me: 'G', key: 'k' }, null]) {
      relay(a);
      said.push(await redeemCode('ABCD-EFGH'));
    }
    expect(said.map((r) => (r.ok ? 'ok' : r.error))).toEqual(['wrong', 'wrong', 'wait', 'wait', 'wait', 'wait', 'offline']);
  });
});

describe('この端末を外す', () => {
  it('counts the money’s ops still queued, never the island’s; letting go drops those alone', async () => {
    enqueue('fin_e', { id: 'e1' });
    enqueue('harvest', { id: 'h1' });
    enqueue('fin_t', { id: 't1' });
    expect(unsentMoney()).toBe(2);
    await letGo();
    expect(unsentMoney()).toBe(0);
    expect(queued().map((e) => e.type)).toEqual(['harvest']);
  });
});
