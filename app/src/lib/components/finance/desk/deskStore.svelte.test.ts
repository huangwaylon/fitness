// The desk's store (deskStore.svelte.ts) against a fake relay: one read at a time and none within BACK_GAP_MS of the
// last on the window's return (focus and visibilitychange both fire), and a pairing never replacing another person's
// key on this browser unasked, このセッションだけ leaving nothing in localStorage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE, type KV } from '#lib/sync/storage.ts';

const h = vi.hoisted(() => ({ snapshots: 0, pending: null as null | (() => void), redeem: { ok: true, me: 'B', key: 'KB' } as object }));
vi.mock('#lib/sync/transport.ts', () => ({
  relayUrl: () => 'https://relay.test/api',
  post: async (action: string, _body: unknown, o: { key: string }) => {
    if (action === 'whoami') return { ok: true, me: o.key === 'KB' ? 'B' : 'A' };
    h.snapshots++;
    if (h.pending === null) await new Promise<void>((ok) => (h.pending = ok));
    return { ok: true, now: '2026-11-29T00:00:00.000Z', rows: { events: [] } };
  }
}));

const kv = (init: Record<string, string> = {}): KV & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
async function store(local: KV, session: KV) {
  vi.resetModules();
  (await import('#lib/sync/storage.ts')).configureStorage({ local, session });
  const { DeskStore } = await import('./deskStore.svelte.ts');
  return new DeskStore();
}
const ready = () => (h.pending = () => {});

describe('お金の管理 (desk): reads on the window’s return', () => {
  beforeEach(() => ((h.snapshots = 0), (h.pending = null)));

  it('one read at a time; none within 30 s of the last', async () => {
    ready();
    const s = await store(kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"' }), kv());
    await s.load();
    expect(h.snapshots).toBe(1);
    // focus and visibilitychange together, just after the load: nothing
    await Promise.all([s.refreshBack(), s.refreshBack()]);
    expect(h.snapshots).toBe(1);
    // 30 s on: one read for both
    h.pending = null;
    const later = Date.now() + 30_001;
    const a = s.refreshBack(later), b = s.refreshBack(later);
    expect(h.snapshots).toBe(1 + 1);
    h.pending!();
    await Promise.all([a, b]);
    expect(h.snapshots).toBe(2);
  });
});

describe('お金の管理 (desk): pairing on a browser with the island’s key', () => {
  beforeEach(() => ((h.snapshots = 0), ready(), (h.redeem = { ok: true, me: 'B', key: 'KB' })));
  afterEach(() => vi.unstubAllGlobals());
  const redeem = () => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(h.redeem)));

  it("another person's key is kept unless they confirm; refused, this key is this tab's alone", async () => {
    redeem();
    const local = kv({ [LIVE.key]: 'KG', [LIVE.me]: '"G"', [LIVE.queue]: '[]' }), session = kv();
    const s = await store(local, session);
    const ask = vi.fn(() => false);
    expect(await s.pair('abcd-efgh', false, ask)).toBeNull();
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0]).toEqual([expect.stringContaining('ゲスト')]);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue)]).toEqual(['KG', '"G"', '[]']);
    expect(s.key()).toBe('KB');
    expect(s.sessionOnly).toBe(true);
    expect(s.me).toBe('B');
  });

  it("confirmed: replaced, the other person's unsent island events dropped", async () => {
    redeem();
    const local = kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"', [LIVE.queue]: '[{"id":"x"}]' }), session = kv();
    const s = await store(local, session);
    expect(await s.pair('abcd-efgh', false, () => true)).toBeNull();
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue)]).toEqual(['KB', '"B"', undefined]);
    expect(s.sessionOnly).toBe(false);
  });

  it('the same person’s key (or none kept) asks nothing', async () => {
    redeem();
    const local = kv({ [LIVE.key]: 'KB-old', [LIVE.me]: '"B"' });
    const ask = vi.fn(() => false);
    const s = await store(local, kv());
    await s.pair('abcd-efgh', false, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(local.m.get(LIVE.key)).toBe('KB');
  });

  it('このセッションだけ: nothing in localStorage, not even who it is', async () => {
    redeem();
    const local = kv(), session = kv();
    const s = await store(local, session);
    await s.pair('abcd-efgh', true, () => true);
    expect(local.m.size).toBe(0);
    expect(s.key()).toBe('KB');
    expect(s.me).toBe('B');
    expect(s.status).toBe('ready');
  });
});
