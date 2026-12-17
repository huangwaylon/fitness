// The live backend says so when the phone can't keep data, once per kind and session.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE, configureStorage, type KV } from '#lib/sync/storage.ts';
import { configureTransport } from '#lib/sync/transport.ts';
import { IDBFactory } from 'fake-indexeddb';
import { cacheWritten, configureCache, type SnapshotCache } from '#lib/sync/cache.ts';
import { ackedEvents, enqueue, flush, queued } from '#lib/sync/queue.ts';
import { buildWeekView } from '#lib/model/week.ts';
import { ACKED_MAX_UNSEEN_MS, composeModel, pendingAcked } from './view.ts';
import { setKey } from '#lib/sync/pairing.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';
import { LiveBackend, finRefused } from './live.ts';
import { asRecord } from '#lib/sync/fake-record.fixture.ts';
import type { EventRow } from '#lib/contract/api.ts';
import type { Host } from './backend.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

class Mem implements KV {
  m = new Map<string, string>();
  full = false;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (this.full) throw new DOMException('quota', 'QuotaExceededError');
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
}

const host = (): Host => ({ status: 'loading', syncing: false, offline: false, lastSync: null, current: false, changed() {} });

// LiveBackend schedules retries and re-reads (setTimeout): fake them, so none fires into a later test.
const TIMERS = ['setTimeout', 'clearTimeout'] as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...TIMERS] });
  vi.stubGlobal('location', { hash: '', search: '' });
  vi.stubGlobal('addEventListener', () => {});
  configureCache({ indexedDB: null });
  configureTransport({ url: 'https://script.example/exec', fetch: (async () => new Response('{"ok":false,"error":"busy"}')) as typeof fetch });
  toasts.dismiss();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('LiveBackend storage problems', () => {
  it('a full localStorage: the tap still counts (in memory) and a banner says so, once', async () => {
    const kv = new Mem();
    configureStorage({ local: kv });
    setKey('ab'.repeat(32), 'A');
    const h = host();
    const b = new LiveBackend(h);
    await b.refresh({});
    expect(h.offline || h.status === 'error').toBe(true); // the fake server is busy
    kv.full = true;
    expect(b.send('harvest', { week: '2026-10-26' }, {}).ok).toBe(true);
    expect(queued()).toHaveLength(1);
    expect(toasts.current?.text).toBe(t('state.storageFull'));
    toasts.dismiss();
    b.send('harvest', { week: '2026-10-26' }, {});
    expect(toasts.current).toBeNull();
  });
});

describe('LiveBackend refused events', () => {
  const refusing = () => configureTransport({
    url: 'https://script.example/exec',
    fetch: (async (_u: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { action: string };
      return new Response(JSON.stringify(asRecord((b) => (b.action === 'event' ? { ok: false, error: 'bad_request' }
        : { ok: true, me: 'A', now: new Date().toISOString(), rev: 'r1', rows: { metrics: [], events: [] } }))(body)));
    }) as typeof fetch
  });
  it('a refused event leaves the queue and says so', async () => {
    configureStorage({ local: new Mem() });
    setKey('ab'.repeat(32), 'A');
    refusing();
    const b = new LiveBackend(host());
    b.send('harvest', { week: '2026-10-26' }, {});
    await b.refresh({});
    expect(queued()).toHaveLength(0);
    expect(toasts.current?.text).toBe(t('state.saveFailed'));
  });
  it('refused お金 ops alone, while お金 shows, say お金’s word, read in its language (finRefused); closed, with another op, or お金 not loaded: the island’s, in the island’s', async () => {
    configureStorage({ local: new Mem() });
    setKey('ab'.repeat(32), 'A');
    refusing();
    const entry = { id: 'e1', k: 'x', d: '2026-11-28', amt: 1200, payer: 'A', ps: 5000, desc: 'lunch', cat: 'Dining' };
    const b = new LiveBackend(host());
    const said = () => ({ text: toasts.current?.text, lang: toasts.current?.lang, code: toasts.current?.code });
    const island = { text: t('state.saveFailed'), lang: 'ja', code: 'save-failed' };
    b.send('fin_e', entry, {});
    await b.refresh({});
    expect(said()).toEqual(island);
    finRefused.say = () => ({ text: 'Could not save that.', lang: 'en' });
    try {
      b.send('fin_e', { ...entry, id: 'e2' }, {});
      await b.refresh({});
      expect(queued()).toHaveLength(0);
      expect(said()).toEqual({ text: 'Could not save that.', lang: 'en', code: 'save-failed' });
      b.send('fin_e', { ...entry, id: 'e3' }, {});
      b.send('harvest', { week: '2026-10-26' }, {});
      await b.refresh({});
      expect(queued()).toHaveLength(0);
      expect(said()).toEqual(island);
      // お金 closed by the time the refusal came (its hook says nothing then): the island’s banner, the island’s words
      finRefused.say = () => null;
      b.send('fin_e', { ...entry, id: 'e4' }, {});
      await b.refresh({});
      expect(said()).toEqual(island);
    } finally {
      finRefused.say = null;
    }
  });
});

describe('LiveBackend sync recovery', () => {
  it('a malformed reply stops the spinner, and the next refresh fetches again', async () => {
    configureStorage({ local: new Mem() });
    setKey('ab'.repeat(32), 'A');
    let body: unknown = { ok: true, me: 'A', now: '2026-11-02T05:00:00.000Z' }; // no rows
    let calls = 0;
    configureTransport({ url: 'https://script.example/exec', fetch: (async () => (calls++, new Response(JSON.stringify(body)))) as typeof fetch });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const h = host();
    const b = new LiveBackend(h);
    await b.refresh({});
    expect(h.syncing).toBe(false);
    expect(h.status).toBe('error');
    body = { ok: true, me: 'A', now: '2026-11-02T05:00:00.000Z', rev: 'r1', rows: { metrics: [], events: [] } };
    await b.refresh({});
    expect(calls).toBe(2);
    expect(h.syncing).toBe(false);
    expect(h.status).toBe('ready');
    warn.mockRestore();
  });
});

describe('LiveBackend after a long time offline', () => {
  it('a sync (or the online event) sends what backed off for minutes at once, not after the rest of its wait', async () => {
    configureStorage({ local: new Mem() });
    setKey('ab'.repeat(32), 'A');
    let online = false;
    const sent: string[] = [];
    configureTransport({
      url: 'https://script.example/exec',
      fetch: (async (_u: unknown, init?: RequestInit) => {
        if (!online) throw new TypeError('Load failed');
        const body = JSON.parse(String(init?.body)) as { action: string; id?: string };
        const reply = asRecord((b) => (b.action === 'event' ? { ok: true } : { ok: true, me: 'A', now: new Date().toISOString(), rev: 'r1', rows: { metrics: [], events: [] } }), (b) => sent.push(String(b.id)));
        return new Response(JSON.stringify(reply(body)));
      }) as typeof fetch
    });
    const ev = enqueue('harvest', { week: '2026-10-26' });
    for (let i = 0; i < 9; i++) {
      await flush(() => queued()[0].nextAt); // each retry fails offline: the backoff grows to minutes
    }
    expect(queued()[0].nextAt - Date.now()).toBeGreaterThan(60_000);
    online = true;
    const h = host();
    await new LiveBackend(h).refresh({});
    expect(sent).toEqual([ev.id]);
    expect(queued()).toEqual([]);
    expect(h.offline).toBe(false);
  });
});

describe('LiveBackend cold open after an ack (no flash of the old state)', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z'); // Wed 21:00 JST
  const GOAL = { key: 'moveGoal', value: 450 };
  type Row = [string, string, string, string, string];
  let idb: IDBFactory;
  let serverEvents: Row[];
  let snapshots: number;
  let hang: boolean;
  let hung: (() => void)[];
  /** Let the requests that were left hanging answer now. */
  const release = () => hung.splice(0).forEach((f) => f());

  const reply = () => ({ ok: true, me: 'A', now: new Date(NOW).toISOString(), rev: 'r1', rows: { metrics: [], events: serverEvents } });
  const goal = (b: LiveBackend) => {
    const m = composeModel(b.cache()!, b.events(), NOW);
    return buildWeekView(m.state, m.me, m.now).people.A.moveGoal;
  };
  /** A new page load: same localStorage and IndexedDB, nothing in memory; resolves once it painted from the cache. */
  const coldOpen = async () => {
    await cacheWritten();
    configureCache({ indexedDB: idb });
    let painted!: () => void;
    const ready = new Promise<void>((ok) => (painted = ok));
    const h: Host = { ...host(), changed: () => painted() };
    const b = new LiveBackend(h);
    void b.refresh({});
    await ready;
    return { b, h };
  };

  beforeEach(async () => {
    configureStorage({ local: new Mem() });
    idb = new IDBFactory();
    configureCache({ indexedDB: idb });
    serverEvents = [];
    snapshots = 0;
    hang = false;
    hung = [];
    vi.useFakeTimers({ toFake: ['Date', ...TIMERS] });
    vi.setSystemTime(NOW);
    configureTransport({
      url: 'https://script.example/exec',
      fetch: (async (_u: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string; id?: string; type?: string; data?: unknown };
        if (body.action === 'events') {
          // acked with no row (as a duplicate is): the re-read brings the server's
          return new Response(JSON.stringify(asRecord((b) => (serverEvents.push(['2026-11-18T12:00:05.000Z', 'A', String(b.id), b.type as EventRow[3], JSON.stringify(b.data)]), { ok: true }))(body)));
        }
        snapshots++;
        if (hang) return new Promise<Response>((ok) => hung.push(() => ok(new Response(JSON.stringify(reply())))));
        return new Response(JSON.stringify(reply()));
      }) as typeof fetch
    });
    setKey('ab'.repeat(32), 'A');
    const b = new LiveBackend(host());
    await b.refresh({}); // the cache, before the tap
  });

  afterEach(() => {
    release();
    vi.useRealTimers();
  });

  it('an event acked just before closing shows on the next open with no fetch, and a later snapshot takes over', async () => {
    const ev = enqueue('pref', GOAL, NOW);
    expect((await flush(() => NOW)).acked.map((e) => e.id)).toEqual([ev.id]);
    expect(queued()).toEqual([]);
    expect(ackedEvents().map((e) => e.id)).toEqual([ev.id]);

    hang = true; // the network never answers: the paint must not need it
    const before = snapshots;
    const { b } = await coldOpen();
    expect(snapshots - before).toBeLessThanOrEqual(1); // the background refresh may start, but nothing waited for it
    expect(goal(b)).toBe(450);
    expect(queued()).toEqual([]);

    // the next snapshot brings the server row: the provisional copy goes, and the server row counts
    hang = false;
    release();
    const { b: c } = await coldOpen();
    await c.refresh({});
    expect(goal(c)).toBe(450);
    expect(c.events()).toEqual([]);
    expect(ackedEvents()).toEqual([]);
  });

  it('an unacked event survives a reload too (still queued)', async () => {
    hang = true;
    configureTransport({ url: 'https://script.example/exec', fetch: (async () => new Response('{"ok":false,"error":"busy"}')) as typeof fetch });
    const ev = enqueue('pref', GOAL, NOW);
    await flush(() => NOW);
    const { b } = await coldOpen();
    expect(queued().map((e) => e.id)).toEqual([ev.id]);
    expect(b.events().map((e) => e.id)).toEqual([ev.id]);
    expect(goal(b)).toBe(450);
  });

  it('an acked event a much later fetch still lacks (deleted in the sheet) stops showing', () => {
    const cache: SnapshotCache = { v: 1, me: 'A', rows: { metrics: [], events: [] }, since: null, skewMs: 0, fetchedAt: NOW };
    const ev = { id: 'x', ackedAt: NOW - 1000 };
    expect(pendingAcked({ ...cache }, [ev])).toEqual([ev]);
    expect(pendingAcked({ ...cache, fetchedAt: NOW - 1000 + ACKED_MAX_UNSEEN_MS }, [ev])).toEqual([]);
  });
});

describe('LiveBackend against the relay’s record', () => {
  it('an event the record stored is in the cache at once as its row: no re-read after the ack', async () => {
    configureStorage({ local: new Mem() });
    setKey('ab'.repeat(32), 'A');
    const calls: string[] = [];
    configureTransport({
      url: 'https://relay.example/api',
      fetch: (async (_u: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string; events?: { id: string }[] };
        calls.push(body.action);
        return new Response(JSON.stringify(body.action === 'events'
          ? { ok: true, results: body.events!.map((e) => ({ id: e.id, ok: true, at: '2026-11-02T01:00:00.000Z' })) }
          : { ok: true, me: 'A', now: '2026-11-02T00:59:00.000Z', rev: 'e1', rows: { metrics: [], events: [] } }));
      }) as typeof fetch
    });
    const b = new LiveBackend(host());
    await b.refresh({});
    b.send('pref', { key: 'moveGoal', value: 450 }, {});
    await vi.waitFor(() => expect(b.cache()?.rows.events).toHaveLength(1));
    expect(b.cache()!.rows.events[0]).toEqual(['2026-11-02T01:00:00.000Z', 'A', expect.any(String), 'pref', '{"key":"moveGoal","value":450}']);
    expect(b.cache()!.since).toBe(null); // unmoved: the next poll still brings what others wrote meanwhile
    expect(b.events()).toEqual([]); // the acked copy gives way to the row
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(['snapshot', 'events']);
  });
});

describe('LiveBackend held sends', () => {
  it('replace: the held event’s data in one recompute and one queue write, its undo and hold still its own; false once sent', () => {
    const kv = new Mem();
    configureStorage({ local: kv });
    setKey('ab'.repeat(32), 'A');
    let changes = 0, writes = 0;
    const set = kv.setItem.bind(kv);
    kv.setItem = (k, v) => (k === LIVE.queue && writes++, set(k, v));
    const b = new LiveBackend({ ...host(), changed: () => void changes++ });
    const r = b.send('farm', { d: '2026-11-04', ops: [1] }, { holdMs: 2000 });
    [changes, writes] = [0, 0];
    expect(r.replace!({ d: '2026-11-04', ops: [1, 2] }, 2000)).toBe(true);
    expect([changes, writes]).toEqual([1, 1]); // an undo and a send again: 2 and 2
    expect(queued().map((e) => e.data)).toEqual([{ d: '2026-11-04', ops: [1, 2] }]);
    expect(r.hold!(null)).toBe(120_000);
    expect(r.undo!()).toBe(true);
    expect(queued()).toEqual([]);
    expect(r.replace!({ d: '2026-11-04', ops: [3] }, 2000)).toBe(false);
  });
});
