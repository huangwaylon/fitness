// The desk's store (deskStore.svelte.ts) against a fake relay: the load's outcomes (members, the guest, no key, the
// record away), the snapshot's pages, a batch sent (taken, offline: 未送信 kept and shown, refused: put back), 再送
// with the same ids, ⌘Z over the record as read since, a row's finlog, one read at a time and none within BACK_GAP_MS
// of the last on the window's return (focus and visibilitychange both fire), and a pairing never replacing another
// person's key on this browser unasked, このセッションだけ leaving nothing in localStorage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinEntry } from '#lib/contract/finance.ts';
import { LIVE, type KV } from '#lib/sync/storage.ts';
import type { Batch } from './batches.ts';

type Reply = Record<string, unknown>;
type Call = { action: string; body: Record<string, unknown>; key: string };
const h = vi.hoisted(() => ({
  snapshots: 0,
  pending: null as null | (() => void),
  redeem: { ok: true, me: 'B', key: 'KB' } as object,
  /** Every post the store made. */
  calls: [] as { action: string; body: Record<string, unknown>; key: string }[],
  /** A test's own relay (else: whoami by key, an empty snapshot held till `pending`). */
  relay: null as null | ((c: { action: string; body: Record<string, unknown>; key: string }) => Record<string, unknown> | undefined)
}));
vi.mock('#lib/sync/transport.ts', () => {
  const post = async (action: string, body: Record<string, unknown>, o: { key: string }) => {
    const call = { action, body, key: o.key };
    h.calls.push(call);
    const own = h.relay?.(call);
    if (own) return own;
    if (action === 'pairredeem') return h.redeem;
    if (action === 'whoami') return { ok: true, me: o.key === 'KB' ? 'B' : o.key === 'KG' ? 'G' : 'A' };
    // (the member's bank lines: none, at once; `snapshots` counts the reads, one `fin` each)
    if (body.kinds === 'bank') return { ok: true, now: '2026-11-29T00:00:00.000Z', rows: { events: [] } };
    h.snapshots++;
    if (h.pending === null) await new Promise<void>((ok) => (h.pending = ok));
    return { ok: true, now: '2026-11-29T00:00:00.000Z', rows: { events: [] } };
  };
  return { relayUrl: () => 'https://relay.test/api', post, whoami: (key: string) => post('whoami', {}, { key }) };
});

vi.mock('../moneyCache.ts', () => ({ dropMoney: async () => {} }));
vi.mock('#lib/sync/cache.ts', () => ({ clearCache: async () => {} }));

const kv = (init: Record<string, string> = {}): KV & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
async function store(local: KV, session: KV) {
  vi.resetModules();
  (await import('#lib/sync/storage.ts')).configureStorage({ local, session });
  await import('#lib/i18n/money.ts');
  const { DeskStore } = await import('./deskStore.svelte.ts');
  return new DeskStore();
}
const ready = () => (h.pending = () => {});
const reset = () => ((h.snapshots = 0), (h.pending = null), (h.calls = []), (h.relay = null), (h.redeem = { ok: true, me: 'B', key: 'KB' }));
const signedIn = () => store(kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"' }), kv());

const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: 'x', cat: 'Dining', ...over });
/** A snapshot row as the record sends it: [id, at, who, type, data]. */
const row = (d: FinEntry | Reply, type = 'fin_e') => ['ev', '2026-11-01T00:00:00Z', 'A', type, JSON.stringify(d)];
const snap = (events: unknown[], next?: string): Reply => ({ ok: true, now: '2026-11-29T00:00:00.000Z', rows: { events }, ...(next ? { next } : {}) });
const edit = (before: FinEntry, after: FinEntry, id = 'dke1'): Batch => ({ id, label: '編集', ops: [{ type: 'fin_e', before: before as never, after: after as never }] });
/** The record: a snapshot of `rows`, and `events` answered by `events` (default: all taken). */
function relay(rows: () => unknown[], events: (c: Call) => Reply = (c) => ({ ok: true, results: (c.body.events as unknown[]).map(() => ({ ok: true })) })) {
  h.relay = (c) => (c.action === 'snapshot' ? snap(c.body.kinds === 'bank' ? [] : rows()) : c.action === 'events' ? events(c) : undefined);
}

describe('お金の管理 (desk): the load', () => {
  beforeEach(reset);

  it('no key: the pairing, nothing asked of the relay', async () => {
    const s = await store(kv(), kv());
    await s.load();
    expect(s.status).toBe('nokey');
    expect(h.calls).toEqual([]);
  });
  it('the guest: told so, the money never asked for', async () => {
    const s = await store(kv({ [LIVE.key]: 'KG' }), kv());
    await s.load();
    expect([s.status, s.me]).toEqual(['guest', 'G']);
    expect(h.calls.map((c) => c.action)).toEqual(['whoami']);
  });
  it('a key the record no longer knows: the pairing; the record away at the first load: the error screen', async () => {
    h.relay = () => ({ ok: false, error: 'unauthorized' });
    const a = await signedIn();
    await a.load();
    expect(a.status).toBe('nokey');
    h.relay = () => ({ ok: false, error: 'offline' });
    const b = await signedIn();
    await b.load();
    expect([b.status, b.error]).toEqual(['error', 'offline']);
  });
  it('a member refused the money (forbidden) is told メンバー専用 only when not A or B', async () => {
    h.relay = (c) => (c.action === 'whoami' ? { ok: true, me: 'A' } : { ok: false, error: 'forbidden' });
    const s = await signedIn();
    await s.load();
    expect(s.status).toBe('error');
    expect(s.error).toBe('forbidden');
  });
  it('reads every page (an empty one with a `next` too), each row once, a row not JSON skipped', async () => {
    const pages: Record<string, Reply> = {
      '': snap([row(e('a')), ['x', 'at', 'A', 'fin_e', '{not json'], row({ id: 'cfg', cats: ['Rent'], split: { A: 6000, B: 5000 }, notes: [] }, 'fin_c')], 'p1'),
      p1: snap([], 'p2'),
      p2: snap([row(e('b')), row(e('a', { amt: 2500 }))])
    };
    h.relay = (c) => (c.action === 'snapshot' && c.body.kinds === 'fin' ? pages[String(c.body.after ?? '')] : undefined);
    const s = await signedIn();
    await s.load();
    // (then the member's own bank lines, `kinds: 'bank'`)
    expect(h.calls.filter((c) => c.action === 'snapshot').map((c) => [c.body.after, c.body.kinds])).toEqual([[undefined, 'fin'], ['p1', 'fin'], ['p2', 'fin'], [undefined, 'bank']]);
    expect(s.status).toBe('ready');
    expect(s.ledger.entries.map((x) => [x.id, x.amt]).sort()).toEqual([['a', 2500], ['b', 1000]]);
    expect(s.ledger.config.cats).toEqual(['Rent']);
    // the next read asks only since the last
    await s.refresh();
    expect(h.calls.at(-1)?.body.since).toBe('2026-11-29T00:00:00.000Z');
  });
});

describe('お金の管理 (desk): a read since', () => {
  beforeEach(reset);

  it('nothing new: the rows kept as they are (the ledger not rebuilt), the cursor moved on', async () => {
    let now = '2026-11-29T00:00:00.000Z', events: unknown[] = [row(e('a'))];
    h.relay = (c) => (c.action === 'snapshot' ? { ok: true, now, rows: { events } } : undefined);
    const s = await signedIn();
    await s.load();
    const before = s.slots;
    ((now = '2026-11-29T01:00:00.000Z'), (events = []));
    await s.refresh();
    expect(s.slots).toBe(before);
    await s.refresh();
    expect(h.calls.at(-1)?.body.since).toBe('2026-11-29T01:00:00.000Z');
    events = [row(e('b'))];
    await s.refresh();
    expect(s.slots).not.toBe(before);
    expect(s.ledger.entries.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });

  it('another epoch (the record rebuilt): everything read again, a row gone from it gone here', async () => {
    let rev = 'r1', events: unknown[] = [row(e('a')), row(e('b'))];
    h.relay = (c) => (c.action === 'snapshot' ? { ok: true, now: '2026-11-29T00:00:00.000Z', rev, rows: { events: c.body.since && rev === 'r2' ? [] : events } } : undefined);
    const s = await signedIn();
    await s.load();
    ((rev = 'r2'), (events = [row(e('a'))]));
    await s.refresh();
    const reads = h.calls.filter((c) => c.action === 'snapshot');
    expect(reads.at(-1)!.body).not.toHaveProperty('since');
    expect(s.ledger.entries.map((x) => x.id)).toEqual(['a']);
  });
});

describe('お金の管理 (desk): a batch sent', () => {
  beforeEach(reset);

  it('taken: shown, on the ⌘Z stack, nothing unsent; the events one group under the batch id, texts cleaned', async () => {
    const held = [e('a')];
    relay(() => held.map((x) => row(x)));
    const s = await signedIn();
    await s.load();
    expect(await s.send(edit(e('a'), e('a', { desc: '夕飯  2人' })))).toEqual({ ok: true });
    const sent = h.calls.find((c) => c.action === 'events')!;
    // (with the entry it was made over: the record refuses it stale if that moved)
    expect(sent.body.events).toEqual([{ id: 'dke1-0', type: 'fin_e', data: e('a', { desc: '夕飯 2人' }), group: 'dke1', base: e('a') }]);
    expect(s.current('fin_e', 'a')?.desc).toBe('夕飯 2人');
    expect(s.unsent).toEqual([]);
    expect(s.undoStack.map((b) => b.id)).toEqual(['dke1']);
    // nothing to send is no request
    expect(await s.send({ id: 'none', label: 'x', ops: [] })).toEqual({ ok: true });
    expect(h.calls.filter((c) => c.action === 'events')).toHaveLength(1);
  });

  it('offline: 未送信 kept and shown over every read since; 再送 sends the same ids, then nothing is unsent', async () => {
    const held = [e('a')];
    let down = true;
    relay(() => held.map((x) => row(x)), (c) => (down ? { ok: false, error: 'offline' } : { ok: true, results: (c.body.events as unknown[]).map(() => ({ ok: true })) }));
    const s = await signedIn();
    await s.load();
    const r = await s.send(edit(e('a'), e('a', { amt: 4321 })));
    expect(r).toEqual({ ok: false, refused: false, error: 'offline' });
    expect(s.away).toBe(true); // (the badge: オフライン, never ライブ beside 未送信)
    expect(s.unsent.map((b) => b.id)).toEqual(['dke1']);
    expect(s.undoStack.map((b) => b.id)).toEqual(['dke1']); // (undoable: what the desk shows)
    await s.refresh(true);
    expect(s.current('fin_e', 'a')?.amt).toBe(4321);
    // still down: 再送 says so, keeps it
    expect(await s.resend()).toBe(false);
    expect(s.unsent).toHaveLength(1);
    expect(s.away).toBe(true);
    down = false;
    expect(await s.resend()).toBe(true);
    expect(s.unsent).toEqual([]);
    expect(s.away).toBe(false);
    const posts = h.calls.filter((c) => c.action === 'events').map((c) => (c.body.events as { id: string }[]).map((x) => x.id));
    expect(posts).toEqual([['dke1-0'], ['dke1-0'], ['dke1-0']]);
  });

  it('refused (all or none): the record’s row shown again, not on the ⌘Z stack; the refused event’s reason, not the group’s', async () => {
    const held = [e('a'), e('b')];
    relay(() => held.map((x) => row(x)), () => ({ ok: true, results: [{ ok: false, error: 'bad_request', detail: 'group' }, { ok: false, error: 'bad_request', detail: 'amt' }] }));
    const s = await signedIn();
    await s.load();
    const b: Batch = { id: 'dkb1', label: 'x', ops: [edit(e('a'), e('a', { cat: 'Rent' })).ops[0], edit(e('b'), e('b', { cat: 'Rent' })).ops[0]] };
    expect(await s.send(b)).toEqual({ ok: false, refused: true, error: 'amt' });
    expect([s.current('fin_e', 'a')?.cat, s.current('fin_e', 'b')?.cat]).toEqual(['Dining', 'Dining']);
    expect(s.unsent).toEqual([]);
    expect(s.undoStack).toEqual([]);
  });

  it('a batch made over one not yet taken goes after it, in order (its base is that one\'s change): the first still away, the second kept unsent, never posted alone; back, all taken', async () => {
    let held = e('a'), down = true;
    relay(() => [row(held)], (c) => down ? { ok: false, error: 'offline' } : {
      ok: true,
      // (the record's base check, contract/finance.ts finBaseStale: an edit over anything but the slot as it is, refused)
      results: (c.body.events as { data: FinEntry; base: FinEntry }[]).map((x) => JSON.stringify(x.base) === JSON.stringify(held) ? ((held = x.data), { ok: true }) : { ok: false, error: 'bad_request', detail: 'stale' })
    });
    const s = await signedIn();
    await s.load();
    const posts = () => h.calls.filter((c) => c.action === 'events').map((c) => (c.body.events as { id: string }[]).map((x) => x.id));
    await s.send(edit(e('a'), e('a', { amt: 2 }), 'dk1'));
    expect(await s.send(edit(e('a', { amt: 2 }), e('a', { amt: 3 }), 'dk2'))).toMatchObject({ ok: false, refused: false });
    expect([posts(), s.unsent.map((b) => b.id), s.current('fin_e', 'a')?.amt]).toEqual([[['dk1-0'], ['dk1-0']], ['dk1', 'dk2'], 3]);
    down = false;
    expect(await s.send(edit(e('a', { amt: 3 }), e('a', { amt: 4 }), 'dk3'))).toEqual({ ok: true });
    expect([posts().slice(2), s.unsent, held.amt, s.status]).toEqual([[['dk1-0'], ['dk2-0'], ['dk3-0']], [], 4, 'ready']);
  });

  it('the record busy (unavailable) is unsent, not refused', async () => {
    relay(() => [row(e('a'))], () => ({ ok: true, results: [{ ok: false, error: 'unavailable' }] }));
    const s = await signedIn();
    await s.load();
    expect(await s.send(edit(e('a'), e('a', { amt: 2 })))).toMatchObject({ ok: false, refused: false });
    expect(s.unsent).toHaveLength(1);
    expect(s.current('fin_e', 'a')?.amt).toBe(2);
  });

  it('bank lines (kinds bank): kept apart from the ledger, by key; the entries they link', async () => {
    const line = { id: 'A:sony:2026-11-01:-1000:0', acct: 'sony', d: '2026-11-01', yen: -1000, bal: 5000, memo: 'shop', x: 'a' };
    h.relay = (c) => (c.action === 'snapshot' ? snap(c.body.kinds === 'bank' ? [row(line as never, 'fin_b')] : [row(e('a'))]) : undefined);
    const s = await signedIn();
    await s.load();
    expect([s.ledger.bad, s.ledger.entries.length, [...s.bank.keys()], [...s.linked]]).toEqual([0, 1, ['A:sony:2026-11-01:-1000:0'], [['a', 'A:sony:2026-11-01:-1000:0']]]);
  });

  it('再送 refused: dropped and the record read again whole', async () => {
    let refuse = false;
    relay(() => [row(e('a'))], () => (refuse ? { ok: false, error: 'bad_request' } : { ok: false, error: 'offline' }));
    const s = await signedIn();
    await s.load();
    await s.send(edit(e('a'), e('a', { amt: 7 })));
    refuse = true;
    const reads = h.calls.filter((c) => c.action === 'snapshot').length;
    expect(await s.resend()).toBe(true);
    expect(s.unsent).toEqual([]);
    expect(h.calls.filter((c) => c.action === 'snapshot').length).toBe(reads + 2);
    expect(s.current('fin_e', 'a')?.amt).toBe(1000);
  });
});

describe('お金の管理 (desk): ⌘Z', () => {
  beforeEach(reset);

  it('puts back its own change; a row another device changed since (read in) left alone and counted', async () => {
    const held = new Map([['a', e('a')], ['b', e('b')]]);
    relay(() => [...held.values()].map((x) => row(x)));
    const s = await signedIn();
    await s.load();
    const b: Batch = { id: 'dkb1', label: 'カテゴリー変更（2件）', ops: [...held.values()].map((x) => ({ type: 'fin_e' as const, before: x as never, after: { ...x, cat: 'Rent' } as never })) };
    await s.send(b);
    for (const x of held.values()) held.set(x.id, { ...x, cat: 'Rent' });
    held.set('b', { ...e('b'), cat: 'Rent', desc: 'うめが直した' });
    await s.refresh();
    const u = await s.undo();
    expect(u).toEqual({ label: 'カテゴリー変更（2件）', skipped: 1, ok: true });
    expect(s.current('fin_e', 'a')?.cat).toBe('Dining');
    expect(s.current('fin_e', 'b')).toMatchObject({ cat: 'Rent', desc: 'うめが直した' });
    const last = h.calls.filter((c) => c.action === 'events').at(-1)!.body.events as { data: FinEntry; group: string }[];
    expect(last.map((x) => x.data.id)).toEqual(['a']);
    expect(last[0].group).toMatch(/^dku/);
    // the undo isn't undoable itself; nothing left: null
    expect(await s.undo()).toBeNull();
  });

  it('keeps the last 50 changes', async () => {
    relay(() => [row(e('a'))]);
    const s = await signedIn();
    await s.load();
    for (let i = 0; i < 52; i++) await s.send(edit(e('a', { amt: 1000 + i }), e('a', { amt: 1001 + i }), `b${i}`));
    expect(s.undoStack.length).toBe(50);
    expect(s.undoStack[0].id).toBe('b2');
  });

  it('a batch the record never took (offline): dropped from 未送信, its slots back as they were, nothing sent; 再送 sends nothing of it', async () => {
    let down = true;
    relay(() => [row(e('a'))], (c) => (down ? { ok: false, error: 'offline' } : { ok: true, results: (c.body.events as unknown[]).map(() => ({ ok: true })) }));
    const s = await signedIn();
    await s.load();
    await s.send({ id: 'dkb9', label: 'x', ops: [edit(e('a'), e('a', { amt: 2 })).ops[0], { type: 'fin_e', before: null, after: e('n') as never }] });
    expect([s.unsent.length, s.current('fin_e', 'a')?.amt, s.current('fin_e', 'n')?.id]).toEqual([1, 2, 'n']);
    const posts = () => h.calls.filter((c) => c.action === 'events').length;
    const before = posts();
    expect(await s.undo()).toEqual({ label: 'x', skipped: 0, ok: true });
    expect([s.unsent, s.undoStack, s.current('fin_e', 'a')?.amt, s.current('fin_e', 'n'), s.ledger.entries.map((x) => x.id)]).toEqual([[], [], 1000, null, ['a']]);
    down = false;
    expect(await s.resend()).toBe(true);
    expect(posts()).toBe(before);
  });
});

describe('お金の管理 (desk): 履歴 and 忘れる', () => {
  beforeEach(reset);

  it('a row’s finlog: the feed with its id and type, もっと見る past the reply’s next', async () => {
    const rows = [[2, '2026-11-02T00:00:00Z', 'B', 'fin_e', 'a', '{"id":"a","amt":1}', '{"id":"a","amt":2}']];
    h.relay = (c) => (c.action === 'finlog' ? { ok: true, rows, next: 2 } : c.action === 'snapshot' ? snap([]) : undefined);
    const s = await signedIn();
    await s.load();
    expect(await s.feed({ id: 'a', type: 'fin_e' })).toEqual({ rows, next: 2 });
    expect(h.calls.at(-1)).toMatchObject({ action: 'finlog', body: { id: 'a', type: 'fin_e', desc: true }, key: 'KA' });
    await s.feed({ id: 'a', type: 'fin_e' }, 2);
    expect(h.calls.at(-1)!.body).toMatchObject({ id: 'a', after: 2, desc: true });
  });

  it('変更履歴: every row newest first, a full page, the record’s filters; a refusal said as the record said it (budget)', async () => {
    const rows = [[3, '2026-11-02T00:00:00Z', 'B', 'fin_e', 'a', '{"id":"a","amt":1}', '{"id":"a","amt":2}', 'dkb1']];
    h.relay = (c) => (c.action === 'finlog' ? { ok: true, rows, next: 3 } : c.action === 'snapshot' ? snap([]) : undefined);
    const s = await signedIn();
    await s.load();
    expect(await s.feed({ who: 'B', type: 'fin_e' })).toEqual({ rows, next: 3 });
    expect(h.calls.at(-1)).toMatchObject({ action: 'finlog', body: { who: 'B', type: 'fin_e', desc: true, limit: 100 }, key: 'KA' });
    expect(h.calls.at(-1)!.body).not.toHaveProperty('id');
    await s.feed({}, 3);
    expect(h.calls.at(-1)!.body).toEqual({ desc: true, limit: 100, after: 3 });
    h.relay = () => ({ ok: false, error: 'unavailable', detail: 'HTTP 429' });
    expect(await s.feed({})).toEqual({ error: 'budget' });
    h.relay = () => ({ ok: false, error: 'offline' });
    expect(await s.feed({})).toEqual({ error: 'offline' });
  });

  it('このセッションだけ copies the key to the tab, the island’s left signed in; 忘れる lets /money go, as the phone’s この端末を外す', async () => {
    relay(() => [row(e('a'))], () => ({ ok: false, error: 'offline' }));
    const local = kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"' }), session = kv();
    const s = await store(local, session);
    await s.load();
    await s.send(edit(e('a'), e('a', { amt: 3 })));
    await s.setSessionOnly(true);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.moneyOff), session.m.get('island.money.sessionKey'), s.sessionOnly, s.key()]).toEqual(['KA', '1', 'KA', true, 'KA']);
    await s.setSessionOnly(false);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.moneyOff), session.m.size, s.sessionOnly, s.key()]).toEqual(['KA', undefined, 0, false, 'KA']);
    await s.setSessionOnly(true);
    await s.forget();
    expect([s.status, s.me, s.key(), s.sessionOnly, s.ledger.entries.length, s.unsent.length, s.undoStack.length]).toEqual(['nokey', null, null, false, 0, 0, 0]);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.moneyOff), session.m.size]).toEqual(['KA', '"A"', '1', 0]);
    // and the next page here (either view) asks for a code
    expect((await store(local, kv())).key()).toBeNull();
  });
});

describe('お金の管理 (desk): reads on the window’s return', () => {
  beforeEach(reset);

  it('one read at a time; none within 30 s of the last', async () => {
    ready();
    const s = await signedIn();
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
  beforeEach(() => (reset(), ready()));
  afterEach(() => vi.unstubAllGlobals());

  it("another person's key is kept unless they confirm; refused, nothing kept (`kept`, as the phone view)", async () => {
    const local = kv({ [LIVE.key]: 'KG', [LIVE.me]: '"G"', [LIVE.queue]: '[]' }), session = kv();
    const s = await store(local, session);
    const ask = vi.fn(() => false);
    expect(await s.pair('abcd-efgh', false, ask)).toBe('kept');
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0]).toEqual([expect.stringContaining('ゲストのキー')]);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue), session.m.size]).toEqual(['KG', '"G"', '[]', 0]);
    expect(s.sessionOnly).toBe(false);
  });

  it('このセッションだけ over another person’s island key: theirs untouched; unticked, asked first (refused: still the tab’s)', async () => {
    const local = kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"', [LIVE.queue]: '[{"id":"x"}]' }), session = kv();
    const s = await store(local, session);
    const ask = vi.fn((_m: string) => false);
    expect(await s.pair('abcd-efgh', true, ask)).toBe('ok');
    expect([ask.mock.calls.length, local.m.get(LIVE.key), local.m.get(LIVE.moneyOff), s.key(), s.me, s.sessionOnly]).toEqual([0, 'KA', '1', 'KB', 'B', true]);
    await s.setSessionOnly(false, ask);
    expect([ask.mock.calls[0][0], local.m.get(LIVE.key), s.key(), s.sessionOnly]).toEqual([expect.stringContaining('ウェイのキー'), 'KA', 'KB', true]);
    await s.setSessionOnly(false, () => true);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue), local.m.get(LIVE.moneyOff), session.m.size, s.sessionOnly]).toEqual(['KB', '"B"', undefined, undefined, 0, false]);
  });

  it("confirmed: replaced, the other person's unsent island events dropped", async () => {
    const local = kv({ [LIVE.key]: 'KA', [LIVE.me]: '"A"', [LIVE.queue]: '[{"id":"x"}]', [LIVE.outbox]: '[1]' }), session = kv();
    const s = await store(local, session);
    expect(await s.pair('abcd-efgh', false, () => true)).toBe('ok');
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue), local.m.get(LIVE.outbox)]).toEqual(['KB', '"B"', undefined, undefined]);
    expect(s.sessionOnly).toBe(false);
  });

  it('the same person’s key (or none kept) asks nothing, and keeps their unsent island events', async () => {
    const local = kv({ [LIVE.key]: 'KB-old', [LIVE.me]: '"B"', [LIVE.queue]: '[{"id":"x"}]' });
    const ask = vi.fn(() => false);
    const s = await store(local, kv());
    await s.pair('abcd-efgh', false, ask);
    expect(ask).not.toHaveBeenCalled();
    expect([local.m.get(LIVE.key), local.m.get(LIVE.queue)]).toEqual(['KB', '[{"id":"x"}]']);
  });

  it('このセッションだけ: nothing in localStorage, not even who it is', async () => {
    const local = kv(), session = kv();
    const s = await store(local, session);
    await s.pair('abcd-efgh', true, () => true);
    expect(local.m.size).toBe(0);
    expect(s.key()).toBe('KB');
    expect(s.me).toBe('B');
    expect(s.status).toBe('ready');
  });

  it('over a working guest key (メンバー専用): a member’s code asks before replacing it, named ゲスト though the island never stored who', async () => {
    const local = kv({ [LIVE.key]: 'KG', [LIVE.queue]: '[{"id":"g"}]' }), session = kv();
    const s = await store(local, session);
    await s.load();
    expect([s.status, s.me]).toEqual(['guest', 'G']);
    const ask = vi.fn(() => true);
    expect(await s.pair('abcd-efgh', false, ask)).toBe('ok');
    expect(ask.mock.calls[0]).toEqual([expect.stringContaining('ゲストのキー')]);
    expect([local.m.get(LIVE.key), local.m.get(LIVE.me), local.m.get(LIVE.queue)]).toEqual(['KB', '"B"', undefined]);
    expect([s.status, s.me, s.key()]).toEqual(['ready', 'B', 'KB']);
  });

  it('the code sent trimmed and upper-cased, keyless; refused it is wrong, the network down offline; nothing kept', async () => {
    h.redeem = { ok: false, error: 'forbidden' };
    const local = kv(), session = kv();
    const s = await store(local, session);
    expect(await s.pair('  abcd-efgh ', false)).toBe('wrong');
    expect(h.calls.filter((c) => c.action === 'pairredeem')).toEqual([{ action: 'pairredeem', body: { code: 'ABCD-EFGH' }, key: null }]);
    h.redeem = { ok: false, error: 'offline' };
    expect(await s.pair('abcd-efgh', false)).toBe('offline');
    expect([local.m.size, session.m.size, s.key()]).toEqual([0, 0, null]);
  });
});
