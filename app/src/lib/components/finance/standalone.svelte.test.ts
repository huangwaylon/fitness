// お金's own app's store (standalone.svelte.ts) against a fake relay and a fake copy: an empty poll stores only its
// cursor (the rows, the ledger and the IndexedDB copy left alone), and この端末を外す drops the money alone: in a browser
// tab (the island's storage too) the island's key, queue and outbox stay; in the home-screen app (its own) the key goes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';

const h = vi.hoisted(() => ({
  replies: [] as object[],
  writes: [] as string[],
  cleared: 0
}));
vi.mock('#lib/sync/transport.ts', () => ({
  post: async () => h.replies.shift() ?? { ok: false, error: 'offline' },
  relayUrl: () => 'https://relay.test/api',
  whoami: async () => ({ ok: true, me: 'A' })
}));
vi.mock('./moneyCache.ts', () => ({
  readMoney: async () => null,
  writeMoney: async () => void h.writes.push('rows'),
  writeCursor: async () => void h.writes.push('cursor'),
  dropMoney: async () => void h.writes.push('drop')
}));
vi.mock('#lib/sync/cache.ts', () => ({ clearCache: async () => void h.cleared++ }));

const kv = (init: Record<string, string> = {}): KV & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const ent = (id: string) => JSON.stringify({ id, k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '食費' });
const row = (at: string, type: string, data: string): EventRow => [at, 'A', `ev-${at}`, type as EventRow[3], data];
const reply = (now: string, events: EventRow[], rev = 'r1') => ({ ok: true, me: 'A', now, rev, rows: { events } });

async function fresh(local: KV, standalone = false) {
  vi.resetModules();
  (await import('#lib/sync/storage.ts')).configureStorage({ local });
  vi.stubGlobal('navigator', { onLine: true, ...(standalone ? { standalone: true } : {}) });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
  vi.stubGlobal('location', { search: '' });
  const { standaloneMoney } = await import('./standalone.svelte.ts');
  return standaloneMoney;
}
const settle = () => new Promise((ok) => setTimeout(ok, 0));

describe('お金 (/money): reads', () => {
  beforeEach(() => ((h.replies = []), (h.writes = []), (h.cleared = 0)));
  afterEach(() => vi.unstubAllGlobals());

  it('an empty poll stores the cursor alone: the rows, the ledger and the copy as they were', async () => {
    h.replies.push(reply('2026-11-29T00:00:00.000Z', [row('2026-11-28T00:00:00.000Z', 'fin_e', ent('a'))]));
    const m = await fresh(kv({ [LIVE.key]: 'k'.repeat(32), [LIVE.me]: '"A"' }));
    await m.start();
    await settle();
    expect(h.writes).toEqual(['rows']);
    const ledger = m.ledger;
    expect([...ledger.all.keys()]).toEqual(['a']);
    h.replies.push(reply('2026-11-29T00:01:00.000Z', []));
    await m.refresh();
    expect(h.writes).toEqual(['rows', 'cursor']);
    expect(m.ledger).toBe(ledger);
    // a poll with a row: the copy written again
    h.replies.push(reply('2026-11-29T00:02:00.000Z', [row('2026-11-29T00:01:30.000Z', 'fin_e', ent('b'))]));
    await m.refresh();
    expect(h.writes).toEqual(['rows', 'cursor', 'rows']);
    expect([...m.ledger.all.keys()].sort()).toEqual(['a', 'b']);
  });
});

describe('お金 (/money): この端末を外す', () => {
  beforeEach(() => ((h.replies = []), (h.writes = []), (h.cleared = 0)));
  afterEach(() => vi.unstubAllGlobals());
  const island = { id: 'i1', type: 'tally', data: { date: '2026-11-29' }, queuedAt: 1, tries: 0, nextAt: 0 };
  const money = { id: 'f1', type: 'fin_e', data: { id: 'x' }, queuedAt: 1, tries: 0, nextAt: 0 };
  const stored = () => ({ [LIVE.key]: 'k'.repeat(32), [LIVE.me]: '"A"', [LIVE.queue]: JSON.stringify([island, money]), [LIVE.acked]: JSON.stringify([{ ...money, id: 'f0', ackedAt: 1 }]), [LIVE.outbox]: '{"k":"h","es":[]}' });

  it("in a browser tab (the island's storage): only the money goes; the island stays signed in, its events kept", async () => {
    const local = kv(stored());
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local);
    await m.start();
    await m.unpair();
    expect(m.state).toBe('pair');
    expect(local.m.get(LIVE.key)).toBe('k'.repeat(32));
    expect(local.m.get(LIVE.me)).toBe('"A"');
    expect(local.m.get(LIVE.outbox)).toBeDefined();
    expect(JSON.parse(local.m.get(LIVE.queue)!).map((e: { id: string }) => e.id)).toEqual(['i1']);
    expect(local.m.get(LIVE.acked)).toBeUndefined();
    expect(h.writes).toContain('drop');
    expect(h.cleared).toBe(0);
    // and it stays let go: opened again, it asks for a code
    const again = await fresh(local);
    await again.start();
    expect(again.state).toBe('pair');
  });

  it("in the home-screen app (its own storage): the key, the outbox and any island snapshot go too; never another event", async () => {
    const local = kv(stored());
    h.replies.push(reply('2026-11-29T00:00:00.000Z', []));
    const m = await fresh(local, true);
    await m.start();
    await m.unpair();
    expect(m.state).toBe('pair');
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.outbox), local.m.get(LIVE.moneyOff)]).toEqual([undefined, undefined, undefined, undefined]);
    expect(JSON.parse(local.m.get(LIVE.queue)!).map((e: { id: string }) => e.id)).toEqual(['i1']);
    expect(h.cleared).toBe(1);
  });
});
