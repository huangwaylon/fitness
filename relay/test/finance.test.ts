// The shared money on the relay (src/finance.ts, docs/finance.md): members only at two layers (the Worker's gate before
// the record parses a byte, the record's own rule), soft delete by `del` (never pruned), the append-only fin_log in the
// op's transaction, the money's own snapshot, pairing codes, the nightly check, the admin's import, the history read.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepMetrics, RATE_PER_MINUTE, SCHEMA_V, StoreCore } from '../src/store.ts';
import { apiRoute, finGate, pairLimiter, PAIR_IP_PER_MINUTE, type StoreRoom } from '../src/storeRoute.ts';
import { apiWithMeta, type ReqMeta } from '../src/reqMeta.ts';
import { roleOfKey } from '../src/auth.ts';
import { PAIR_TRIES_PER_MINUTE, PAIR_TTL_MS } from '../src/finPair.ts';
import { sha256Hex } from '../src/finDigest.ts';
import { FIN_AUDIENCE, type FinType } from '../../app/src/lib/contract/finSlot.ts';
import { EVENT_TYPES, FIN_BASE_KEY, FIN_STALE, type EventRow } from '../../app/src/lib/contract/api.ts';
import { finFold, type FinQueued } from '../../app/src/lib/finance/fold.ts';
import type { Notice } from '../../app/src/lib/contract/live-protocol.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_B, KEY_C, KEYS, storeOf } from './fixtures.ts';

const T0 = Date.parse('2026-11-28T03:00:00.000Z');
const DAY = 86_400_000;
const FIN = EVENT_TYPES.filter((t) => t.startsWith('fin_'));

const entry = (id: string, o: object = {}) => ({ id, k: 'x', d: '2026-11-28', amt: 1000, payer: 'A', ps: 5000, desc: 'lunch', cat: 'Dining', ...o });
const tpl = { id: 'rent', desc: 'rent', cat: 'Rent', payer: 'B', amt: 90000, ps: 5000, months: [], day: 27, from: '2026-01', to: null };
const cfg = { id: 'cfg', cats: ['Dining', 'Rent'], split: { A: 8000, B: 5000 }, notes: [] };
/** A bank line of A's (contract/finBank.ts: owner only), keyed by its facts (contract/bankKey.ts) unless `o` names an id. */
const line = (o: Record<string, unknown> = {}) => {
  const f = { acct: 'sony', d: '2026-11-28', yen: -1000, ...o };
  return { id: `A:sony:${String(f.d)}:${String(f.yen)}:0`, bal: 99_000, memo: 'OK STORE', ...f };
};
const putRow = (id: string, type: string, data: object, person = 'A') =>
  db.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', id, new Date(now).toISOString(), person, type, JSON.stringify(data), `${type}|${String((data as { id: string }).id)}`);
/** A member's import rules (contract/finRules.ts: owner only; made-up shops). */
const rules = (o: Record<string, unknown> = {}) => ({ id: 'A:rules', rules: [{ id: 'r1', match: ['FRESHMART', 'フレッシュマート'], set: { share: 8000 }, cat: 'Dining' }, { id: 'r2', match: ['WEBSHOP'], set: { v: 'p' } }, { id: 'r3', match: [], dir: 'in', set: { v: 'p' } }], ...o });
/** A second version of the rules (an edit). */
const rules2 = (o: Record<string, unknown> = {}) => rules({ rules: [{ id: 'r1', match: ['FRESHMART'], set: { share: 5000 } }], ...o });
const sample: Record<string, object> = { fin_e: entry('s1'), fin_t: tpl, fin_c: cfg, fin_b: line(), fin_r: rules() };

let now: number;
let store: StoreCore;
let notices: [Notice, boolean | undefined, string | undefined][];
let db: ReturnType<typeof memSql>;
let logged: [string, Record<string, unknown>][];
beforeEach(() => {
  now = T0;
  notices = [];
  logged = [];
  db = memSql();
  store = storeOf(db, () => now, { notify: (n, g, to) => notices.push([n, g, to]), log: (e, d) => logged.push([e, d]) });
});
const call = (key: string | undefined, action: string, extra: object = {}) => store.handle({ ...(key ? { key } : {}), action, ...extra }, 100) as Record<string, any>;
const a = (action: string, extra: object = {}) => call(KEY_A, action, extra);
const b = (action: string, extra: object = {}) => call(KEY_B, action, extra);
const g = (action: string, extra: object = {}) => call(KEY_C, action, extra);
const ev = (id: string, type: string, data: object) => ({ id, type, data });
const finLog = () => db.sql.exec<{ who: string; type: string; id: string; before: string | null; after: string }>('SELECT who, type, id, before, after FROM fin_log ORDER BY seq').toArray();

describe('the gate (the Worker, before the record parses a byte)', () => {
  const req = (body: string) => new Request('https://relay.example/api', { method: 'POST', body, headers: { 'Content-Type': 'text/plain' } });
  let reached: string[];
  let metas: ReqMeta[];
  const room: StoreRoom = {
    apiMeta: (text) => (reached.push(text), apiWithMeta(store, text, (k) => roleOfKey(k, KEYS))),
    adminSigned: () => ({ status: 404, body: '' })
  };
  beforeEach(() => {
    reached = [];
    metas = [];
  });
  const send = async (body: object | string) => (await apiRoute(req(typeof body === 'string' ? body : JSON.stringify(body)), '', () => room, (m) => metas.push(m), KEYS)).json() as Promise<Record<string, any>>;

  it('refuses the guest’s key every fin_* op (each type of EVENT_TYPES), in a batch too, never reaching the record', async () => {
    expect(FIN.length).toBeGreaterThan(0);
    for (const t of FIN) {
      expect(await send({ key: KEY_C, action: 'event', id: `g-${t}`, type: t, data: sample[t] ?? {} }), t).toEqual({ ok: false, error: 'forbidden', detail: 'members only' });
      expect(await send({ key: KEY_C, action: 'events', events: [ev('ok1', 'find', { kind: 'fish', id: 'koi' }), ev(`g2-${t}`, t, sample[t] ?? {})] }), t).toMatchObject({ ok: false, error: 'forbidden' });
    }
    expect(reached).toEqual([]);
    expect(metas.at(-1)).toMatchObject({ action: 'events', st: 'forbidden', role: 'G', why: 'fin' });
    // (nothing of it in the record: the find of the refused batch neither)
    expect(a('snapshot').rows.events).toEqual([]);
  });

  it('every spelling: JSON escapes in the key or the value, spaces; the money’s snapshot, history and a pairing code', async () => {
    for (const body of [
      `{"key":"${KEY_C}","action":"event","id":"x1","\\u0074ype" : "\\u0066in_e","data":{}}`,
      `{"key":"${KEY_C}","action":"event","id":"x2","type":"fin\\u005Fc","data":{}}`,
      JSON.stringify({ key: KEY_C, action: 'snapshot', kinds: 'fin' }),
      JSON.stringify({ key: KEY_C, action: 'finlog' }),
      JSON.stringify({ key: KEY_C, action: 'paircode' })
    ]) expect(await send(body), body).toMatchObject({ ok: false, error: 'forbidden' });
    expect(reached).toEqual([]);
    expect(finGate('{"type":"food","t":"type fin_"}')).toBe(false);
  });

  it('lets the guest’s other bodies and a member’s money through', async () => {
    expect(await send({ key: KEY_C, action: 'event', id: 'gf', type: 'find', data: { kind: 'fish', id: 'koi' } })).toMatchObject({ ok: true });
    expect(await send({ key: KEY_A, action: 'event', id: 'af', type: 'fin_e', data: entry('e1') })).toMatchObject({ ok: true });
    expect(reached).toHaveLength(2);
  });
});

describe('the record: members only (the second layer, behind the gate)', () => {
  it('every fin_* type × every path (enumerated from EVENT_TYPES): the guest refused or shown nothing, a member served', () => {
    const forbidden = { ok: false, error: 'forbidden' };
    const edit: Record<string, object> = { fin_e: entry('s1', { amt: 1001 }), fin_t: { ...tpl, amt: 90001 }, fin_c: { ...cfg, notes: ['x'] }, fin_b: line({ memo: 'オーケー' }), fin_r: rules2() };
    a('event', ev('f0', 'find', { kind: 'fish', id: 'koi' }));
    now += 1000;
    const since = new Date(now - 1).toISOString();
    for (const t of FIN) {
      // a member's write of each, and its edit (an owner type's: its owner's): kept, logged, the room told `guest: false`
      const owner = FIN_AUDIENCE[t as FinType] === 'owner', edit2 = owner ? a : b;
      expect(a('event', ev(`m-${t}`, t, sample[t])), t).toEqual({ ok: true });
      expect(edit2('events', { events: [ev(`m2-${t}`, t, edit[t])] }).results, t).toMatchObject([{ ok: true }]);
      expect(notices.slice(-2).map(([, guest, to]) => [guest, to]), t).toEqual(owner ? [[false, 'A'], [false, 'A']] : [[false, undefined], [false, undefined]]);
      // the guest: a write alone, in a batch, in a group beside its own find (all or none), refused before the id is read
      expect(g('event', ev(`g-${t}`, t, sample[t])), t).toEqual(forbidden);
      expect(g('event', ev(`m-${t}`, t, sample[t])), t).toEqual(forbidden);
      expect(g('events', { events: [ev(`g2-${t}`, t, sample[t])] }).results, t).toEqual([{ id: `g2-${t}`, ...forbidden }]);
      const grp = g('events', { events: [{ ...ev(`g3-${t}`, 'find', { kind: 'fish', id: 'dab' }), group: `grp-${t}` }, { ...ev(`g4-${t}`, t, sample[t]), group: `grp-${t}` }] });
      expect(grp.results.map((r: Record<string, unknown>) => r.error), t).toEqual(['bad_request', 'forbidden']);
      expect(g('finlog', { type: t }), t).toEqual(forbidden);
      expect(g('finlog', { id: String((sample[t] as { id: string }).id) }), t).toEqual(forbidden);
    }
    for (const extra of [{}, { page: 2 }, { since }, { since, page: 1 }]) expect(g('snapshot', { kinds: 'fin', ...extra }), JSON.stringify(extra)).toEqual(forbidden);
    expect(g('paircode')).toEqual(forbidden);
    expect(call(KEY_C, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toEqual({ ok: false, error: 'bad_request' });
    // its snapshots, whole, paged at every size, a poll since a time, paged too: its own rows only
    const ids = (r: Record<string, any>) => r.rows.events.map((x: unknown[]) => x[2]);
    expect(ids(g('snapshot'))).toEqual(['f0']);
    for (const page of [1, 2, 7]) expect(ids(g('snapshot', { page })), String(page)).toEqual(['f0']);
    expect(ids(g('snapshot', { since }))).toEqual([]);
    expect(ids(g('snapshot', { since, page: 1 }))).toEqual([]);
    // a member's: every members' row by `fin`, its own bank lines by `bank`; nothing of the guest's in the record or its log
    const MEMBERS = FIN.filter((t) => FIN_AUDIENCE[t as FinType] === 'members');
    expect(a('snapshot', { kinds: 'fin' }).rows.events.map((x: unknown[]) => x[3]).sort()).toEqual([...MEMBERS].sort());
    expect(a('snapshot', { kinds: 'bank' }).rows.events.map((x: unknown[]) => x[3]).sort()).toEqual(['fin_b', 'fin_r']);
    expect(b('snapshot', { kinds: 'bank' }).rows.events).toEqual([]);
    expect(finLog().map((r) => r.who).sort()).toEqual([...FIN.map(() => 'A'), ...MEMBERS.map(() => 'B'), ...FIN.filter((t) => !MEMBERS.includes(t)).map(() => 'A')].sort());
    expect(JSON.stringify(a('snapshot').rows.events)).not.toMatch(/"G"/);
  });

  it('the guest never hears of a write of the money alone; a batch with anything else, as before', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    a('events', { events: [ev('a2', 'fin_e', entry('e2')), ev('a3', 'fin_c', cfg)] });
    a('events', { events: [ev('a4', 'fin_e', entry('e3')), ev('a5', 'find', { kind: 'fish', id: 'koi' })] });
    a('event', ev('a6', 'find', { kind: 'bug', id: 'ant' }));
    expect(notices.map(([, guest]) => guest)).toEqual([false, false, undefined, undefined]);
  });

  it('a refund: an expense\'s negative amount kept, in the balance symmetric (it cancels its expense to the yen)', () => {
    expect(a('event', ev('r0', 'fin_e', entry('x0', { amt: 4567, ps: 7000 })))).toEqual({ ok: true });
    expect(a('event', ev('r1', 'fin_e', entry('x1', { amt: -4567, ps: 7000 })))).toEqual({ ok: true });
    expect(store.fin.check()).toMatchObject({ n: 2, net: 0, drift: false });
    expect(a('event', ev('r2', 'fin_e', entry('x2', { k: 's', ps: 0, amt: -5 })))).toEqual({ ok: false, error: 'bad_request' });
  });

  it('an edit from a stale copy (LM-04): its `base` (the entry it was made over) not the slot now: refused `stale`, nothing kept; the slot\'s own, kept; none (an older app\'s), kept as before', () => {
    const e1 = entry('e1');
    expect(a('event', ev('s1', 'fin_e', e1)).ok).toBe(true);
    // A changes the amount
    expect(a('event', { ...ev('s2', 'fin_e', { ...e1, amt: 1500 }), base: e1 }).ok).toBe(true);
    // B's phone, offline from its copy of e1, fixes the memo: stale
    const logN = finLog().length;
    expect(b('event', { ...ev('s3', 'fin_e', { ...e1, desc: 'rent (Dec)' }), base: e1 })).toEqual({ ok: false, error: 'bad_request', detail: 'stale' });
    expect(finLog().length).toBe(logN);
    expect(JSON.parse(db.sql.exec<{ data: string }>("SELECT data FROM events WHERE slot = 'fin_e|e1'").toArray()[0].data).amt).toBe(1500);
    // from the entry as it is now: kept
    expect(b('event', { ...ev('s4', 'fin_e', { ...e1, amt: 1500, desc: 'rent (Dec)' }), base: { ...e1, amt: 1500 } }).ok).toBe(true);
    // an older app's edit, no base: kept, as before
    expect(b('event', ev('s5', 'fin_e', { ...e1, amt: 1700, desc: 'rent (Dec)' })).ok).toBe(true);
    // a recurring cost the same way; a batch too
    expect(a('event', ev('t1', 'fin_t', tpl)).ok).toBe(true);
    expect(a('events', { events: [{ ...ev('t2', 'fin_t', { ...tpl, amt: 95000 }), base: { ...tpl, amt: 1 } }] }).results[0]).toMatchObject({ ok: false, detail: 'stale' });
  });

  it('two quick edits of one entry, the second made before the first acks (LM-04): its base the first\'s data, from the phone\'s fold over its queue (lib/finance/fold.ts), so both kept, sent together or one by one', () => {
    for (const together of [true, false]) {
      const eid = `q${together ? 1 : 2}`;
      expect(a('event', ev(`${eid}-0`, 'fin_e', entry(eid))).ok).toBe(true);
      const rows = a('snapshot').rows.events as EventRow[];
      const queue: (FinQueued & { base: object })[] = [];
      // (an edit as source.ts saveEntry makes it: over the entry as the phone's ledger has it now, that entry its base)
      const edit = (o: object) => {
        const held = finFold(rows, queue).ledger.all.get(eid)!;
        queue.push({ id: `${eid}-${queue.length + 1}`, type: 'fin_e', data: { ...held, ...o }, base: held });
      };
      edit({ amt: 1500 });
      edit({ desc: 'lunch with B' });
      expect(queue[1].base).toMatchObject({ amt: 1500 });
      const wire = queue.map((q) => ({ id: q.id, type: q.type, data: q.data, [FIN_BASE_KEY]: q.base }));
      if (together) expect(a('events', { events: wire }).results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
      else for (const w of wire) expect(a('event', w)).toEqual({ ok: true });
      expect(JSON.parse(db.sql.exec<{ data: string }>('SELECT data FROM events WHERE slot = ?', `fin_e|${eid}`).toArray()[0].data)).toMatchObject({ amt: 1500, desc: 'lunch with B' });
    }
  });

  it('a base as the phone had it, its text untidy (the record cleans it: finClean) or its keys in another order: the same entry, kept', () => {
    const e1 = entry('u1', { desc: 'lunch with B' });
    expect(a('event', ev('u0', 'fin_e', e1)).ok).toBe(true);
    expect(b('event', { ...ev('u1', 'fin_e', { ...e1, amt: 1200 }), base: { ...e1, desc: '  lunch   with\nB ' } })).toEqual({ ok: true });
    const now = { ...e1, amt: 1200 };
    expect(b('event', { ...ev('u2', 'fin_e', { ...now, amt: 1300 }), base: Object.fromEntries(Object.entries(now).reverse()) })).toEqual({ ok: true });
    // (the old amount, untidy or not: stale)
    expect(b('event', { ...ev('u3', 'fin_e', { ...now, amt: 1400 }), base: { ...now, desc: ' lunch with B' } })).toMatchObject({ ok: false, detail: FIN_STALE });
  });

  it('an entry\'s kind never changes (an expense stays one, a settlement too)', () => {
    expect(a('event', ev('k1', 'fin_e', entry('e1')))).toEqual({ ok: true });
    expect(a('event', ev('k2', 'fin_e', entry('e1', { k: 's', ps: 0 })))).toEqual({ ok: false, error: 'bad_request', detail: 'kind fixed' });
    expect(a('event', ev('k3', 'fin_e', entry('e1', { del: T0 })))).toEqual({ ok: true });
  });

  it('an old phone\'s fin_x (the retired left-out mark) is answered bad_request: its queue drops it, the rest of the batch goes on', () => {
    const r = a('events', { events: [ev('x1', 'fin_x', { id: 'k', d: '2026-11-28', amt: 700 }), ev('x2', 'fin_e', entry('e1'))] });
    expect(r.results.map((x: Record<string, unknown>) => [x.ok, x.error])).toEqual([[false, 'bad_request'], [true, undefined]]);
  });

  it('cleans the texts as the phone keeps them (one line each) and refuses what the contract doesn’t take', () => {
    expect(a('event', ev('a1', 'fin_e', entry('e1', { desc: '  two\nlines  ' })))).toMatchObject({ ok: true });
    expect(JSON.parse(a('snapshot').rows.events[0][4]).desc).not.toMatch(/\n/);
    expect(a('event', ev('a2', 'fin_e', entry('e2', { amt: 0 })))).toEqual({ ok: false, error: 'bad_request' });
    expect(a('event', ev('a3', 'fin_e', entry('e3', { k: 's', ps: 5000 })))).toEqual({ ok: false, error: 'bad_request' });
    expect(a('event', ev('a4', 'fin_c', { ...cfg, id: 'two' }))).toEqual({ ok: false, error: 'bad_request' });
  });
});

describe('the config never holds import rules (retired with the bank lines)', () => {
  it('a config with rules is refused; one without kept', () => {
    expect(a('event', ev('r1', 'fin_c', { ...cfg, rules: [] }))).toEqual({ ok: false, error: 'bad_request' });
    expect(a('event', ev('r2', 'fin_c', cfg))).toEqual({ ok: true });
  });
});

describe('categories come from Settings alone (contract/finCats.ts, store.ts finRefusal)', () => {
  const not = { ok: false, error: 'bad_request', detail: 'not a category' };
  it('before any config, any category; then a new row or a change to one Settings lacks is refused, an unchanged one kept', () => {
    expect(a('event', ev('c0', 'fin_e', entry('e0', { cat: 'Shopping' })))).toEqual({ ok: true });
    expect(a('event', ev('c1', 'fin_c', cfg))).toEqual({ ok: true });
    // a new row: Settings' categories or none
    expect(a('event', ev('c2', 'fin_e', entry('e1', { cat: 'Shopping' })))).toEqual(not);
    expect(a('event', ev('c3', 'fin_e', entry('e1', { cat: 'Dining' })))).toEqual({ ok: true });
    expect(a('event', ev('c4', 'fin_e', entry('e2', { cat: '' })))).toEqual({ ok: true });
    // a change to an unknown one refused; the row's own unchanged, kept with any other change (still editable)
    expect(a('event', ev('c5', 'fin_e', entry('e1', { cat: 'Transport' })))).toEqual(not);
    expect(a('event', ev('c6', 'fin_e', entry('e0', { cat: 'Shopping', amt: 1500, desc: 'shoes' })))).toEqual({ ok: true });
    expect(a('event', ev('c7', 'fin_e', entry('e0', { cat: 'Rent' })))).toEqual({ ok: true });
    expect(a('event', ev('c8', 'fin_e', entry('e0', { cat: 'Shopping' })))).toEqual(not);
    // a recurring cost, a personal bank line, a rule alike
    expect(a('event', ev('t1', 'fin_t', { ...tpl, cat: 'Gym' }))).toEqual(not);
    expect(a('event', ev('t2', 'fin_t', tpl))).toEqual({ ok: true });
    expect(a('event', ev('b1', 'fin_b', line({ v: 'p', cat: 'Gym' })))).toEqual(not);
    expect(a('event', ev('b2', 'fin_b', line({ v: 'p', cat: 'Dining' })))).toEqual({ ok: true });
    expect(a('event', ev('r1', 'fin_r', rules({ rules: [{ id: 'r1', match: ['GYMX'], set: { v: 'p' }, cat: 'Gym' }] })))).toEqual(not);
    expect(a('event', ev('r2', 'fin_r', rules()))).toEqual({ ok: true });
    // the other's row: not yours first
    expect(b('event', ev('b3', 'fin_b', line({ v: 'p', cat: 'Gym' })))).toEqual({ ok: false, error: 'forbidden', detail: 'not yours' });
  });

  it('Settings dropping a category keeps its rows editable; a group renaming it (the config first) moves them', () => {
    a('event', ev('c1', 'fin_c', { ...cfg, cats: ['Dining', 'Rent', 'Food'] }));
    a('event', ev('e1', 'fin_e', entry('e1', { cat: 'Food' })));
    a('event', ev('b1', 'fin_b', line({ v: 'p', cat: 'Food' })));
    a('event', ev('r1', 'fin_r', rules({ rules: [{ id: 'r1', match: ['FRESHMART'], set: { share: 8000 }, cat: 'Food' }] })));
    // the config renames Food to Groceries, then each row moves: one group, all or none
    const cfg2 = { ...cfg, cats: ['Dining', 'Rent', 'Groceries'] };
    const grp = (g: string, c: object) => [
      { ...ev(`${g}-c`, 'fin_c', c), group: g },
      { ...ev(`${g}-e`, 'fin_e', entry('e1', { cat: 'Groceries' })), group: g },
      { ...ev(`${g}-b`, 'fin_b', line({ v: 'p', cat: 'Groceries' })), group: g },
      { ...ev(`${g}-r`, 'fin_r', rules({ rules: [{ id: 'r1', match: ['FRESHMART'], set: { share: 8000 }, cat: 'Groceries' }] })), group: g }
    ];
    // (a config without Groceries: the moves name a category Settings lacks, and none of the group goes in)
    expect(a('events', { events: grp('g0', cfg) }).results.map((r: Record<string, unknown>) => r.detail)).toEqual(['group', 'not a category', 'group', 'group']);
    expect(a('events', { events: grp('g1', cfg2) }).results.map((r: Record<string, unknown>) => r.ok)).toEqual([true, true, true, true]);
    expect(store.fin.check()).toMatchObject({ drift: false, uncat: 0 });
    // a category dropped from Settings: its rows still edit, unchanged; the nightly check counts them (never a drift)
    a('event', ev('c3', 'fin_c', { ...cfg2, cats: ['Dining', 'Rent'] }));
    expect(a('event', ev('e2', 'fin_e', entry('e1', { cat: 'Groceries', amt: 1300 })))).toEqual({ ok: true });
    expect(store.fin.check()).toMatchObject({ drift: false, uncat: 1 });
    expect(logged.findLast(([e]) => e === 'fin.check')?.[1]).toMatchObject({ uncat: 1 });
  });
});

describe('a member\'s bank lines (fin_b: owner only, docs/finance.md "The record")', () => {
  it('the write rules: its owner alone, keyed by its facts, x a live entry of agreeing sign and payer', () => {
    // its owner's id prefix is the sender's
    expect(b('event', ev('b1', 'fin_b', line()))).toEqual({ ok: false, error: 'forbidden', detail: 'not yours' });
    expect(b('event', ev('b2', 'fin_b', line({ id: 'B:sony:2026-11-28:-1000:0' })))).toEqual({ ok: true });
    expect(a('event', ev('a1', 'fin_b', line()))).toEqual({ ok: true });
    // a key names its facts (a fact changed is another key: another line); a line never takes a key of another shape
    expect(a('event', ev('a2', 'fin_b', line({ id: 'A:sony:2026-11-28:-999:0' })))).toEqual({ ok: false, error: 'bad_request' });
    expect(a('event', ev('a2b', 'fin_b', line({ id: 'A:886313e1-3b8a-5372-9b90-0c9aee199e5d' })))).toEqual({ ok: false, error: 'bad_request' });
    expect(a('event', ev('a3', 'fin_b', line({ memo: 'オーケー 戸越店', bal: 98_000, gone: T0 })))).toEqual({ ok: true });
    // a link: a live entry, its sign and payer agreeing
    expect(a('event', ev('a4', 'fin_b', line({ x: 'nope' })))).toEqual({ ok: false, error: 'bad_request', detail: 'no such entry' });
    a('event', ev('e1', 'fin_e', entry('e1', { amt: 1000 })));
    a('event', ev('e2', 'fin_e', entry('e2', { payer: 'B' })));
    a('event', ev('e3', 'fin_e', entry('e3', { del: T0 })));
    expect(a('event', ev('a5', 'fin_b', line({ x: 'e2' })))).toEqual({ ok: false, error: 'bad_request', detail: 'link disagrees' });
    expect(a('event', ev('a6', 'fin_b', line({ x: 'e3' })))).toEqual({ ok: false, error: 'bad_request', detail: 'no such entry' });
    expect(a('event', ev('a7', 'fin_b', line({ x: 'e1' })))).toEqual({ ok: true });
    // money in: a refund (an expense < 0) of the owner's, a settlement the other paid
    a('event', ev('e4', 'fin_e', entry('e4', { amt: -300 })));
    a('event', ev('e5', 'fin_e', entry('e5', { k: 's', ps: 0, payer: 'B', amt: 5000, cat: '' })));
    expect(a('event', ev('a8', 'fin_b', line({ yen: 300, x: 'e4' })))).toEqual({ ok: true });
    expect(a('event', ev('a9', 'fin_b', line({ yen: 300, x: 'e5' })))).toEqual({ ok: true });
    // a group: the entry first, then the line naming it, all or none
    const grp = (id: string, o: object) => [{ ...ev(`${id}-e`, 'fin_e', entry(id, { amt: 700 })), group: id }, { ...ev(`${id}-b`, 'fin_b', line({ yen: -700, x: id, ...o })), group: id }];
    expect(a('events', { events: grp('run-1-0', {}) }).results.map((r: Record<string, unknown>) => r.ok)).toEqual([true, true]);
    expect(a('events', { events: grp('run-1-1', { x: 'e2' }) }).results.map((r: Record<string, unknown>) => r.detail)).toEqual(['group', 'link disagrees']);
    expect(a('snapshot', { kinds: 'fin' }).rows.events.map((r: unknown[]) => r[2])).not.toContain('run-1-1-e');
    expect(store.fin.check()).toMatchObject({ drift: false, bad: 0 });
  });

  it('an entry linked by one live line of an owner at most (each member one: a settlement both lines name); a line gone frees it', () => {
    a('event', ev('e1', 'fin_e', entry('e1')));
    expect(a('event', ev('l1', 'fin_b', line({ x: 'e1' })))).toEqual({ ok: true });
    expect(a('event', ev('l2', 'fin_b', line({ d: '2026-11-27', x: 'e1' })))).toEqual({ ok: false, error: 'bad_request', detail: 'entry linked' });
    // the same line again (its memo changed) is no second link
    expect(a('event', ev('l1b', 'fin_b', line({ x: 'e1', memo: 'OK STORE 戸越' })))).toEqual({ ok: true });
    // in one group: the first line made personal, then the other links the entry
    expect(a('events', { events: [{ ...ev('m-0', 'fin_b', line({ v: 'p' })), group: 'm' }, { ...ev('m-1', 'fin_b', line({ d: '2026-11-27', x: 'e1' })), group: 'm' }] }).results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    // a line gone isn't live: another may link its entry
    expect(a('event', ev('l3', 'fin_b', line({ d: '2026-11-27', x: 'e1', gone: T0 })))).toEqual({ ok: true });
    expect(a('event', ev('l4', 'fin_b', line({ d: '2026-11-26', x: 'e1' })))).toEqual({ ok: true });
    // a settlement A paid: A's debit and B's credit each link it
    a('event', ev('s1', 'fin_e', entry('s1', { k: 's', ps: 0, cat: '', amt: 5000 })));
    expect(a('event', ev('l5', 'fin_b', line({ yen: -5000, x: 's1' })))).toEqual({ ok: true });
    expect(b('event', ev('l6', 'fin_b', line({ id: 'B:sony:2026-11-28:5000:0', yen: 5000, x: 's1' })))).toEqual({ ok: true });
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0 } });
  });

  it('an entry\'s payer or sign never changes under a live link that agrees; its amount may (counted, never drift); a deletion may', () => {
    a('event', ev('e1', 'fin_e', entry('e1')));
    a('event', ev('l1', 'fin_b', line({ x: 'e1' })));
    for (const [i, o] of [{ payer: 'B' }, { amt: -1000 }].entries()) expect(a('event', ev(`x${i}`, 'fin_e', entry('e1', o))), JSON.stringify(o)).toEqual({ ok: false, error: 'bad_request', detail: 'link disagrees' });
    expect(a('event', ev('x2', 'fin_e', entry('e1', { amt: 1200, desc: 'lunch for two' })))).toEqual({ ok: true });
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0, amt: 1 } });
    expect(a('event', ev('x3', 'fin_e', entry('e1', { amt: 1200, del: T0 })))).toEqual({ ok: true });
    expect(a('event', ev('x3b', 'fin_e', entry('e1', { amt: 1200 })))).toEqual({ ok: true });
    // the line gone: the entry is free to change
    expect(a('event', ev('l2', 'fin_b', line({ x: 'e1', gone: T0 })))).toEqual({ ok: true });
    expect(a('event', ev('x4', 'fin_e', entry('e1', { payer: 'B' })))).toEqual({ ok: true });
  });

  it('never the other member\'s nor the guest\'s: snapshot (whole, paged, polled, either kind), history, notices; never in an island snapshot', () => {
    a('event', ev('f0', 'find', { kind: 'fish', id: 'koi' }));
    now += 1000;
    const since = new Date(now - 1).toISOString();
    expect(a('events', { events: [{ ...ev('g1', 'fin_b', line()), group: 'g1' }] }).results).toMatchObject([{ ok: true }]);
    expect(notices.at(-1)?.slice(1)).toEqual([false, 'A']);
    a('event', ev('e1', 'fin_e', entry('e1')));
    expect(notices.at(-1)?.slice(1)).toEqual([false, undefined]);
    const types = (r: Record<string, any>) => r.rows.events.map((x: unknown[]) => x[3]);
    for (const who of [a, b, g]) {
      // the island's snapshot: whole, paged at every size, polled: never a bank line, the owner's neither
      for (const extra of [{}, { page: 1 }, { page: 3 }, { since }, { since, page: 1 }]) expect(types(who('snapshot', extra)), JSON.stringify(extra)).not.toContain('fin_b');
    }
    for (const extra of [{}, { page: 1 }, { since }, { since, page: 1 }]) {
      expect(types(a('snapshot', { kinds: 'bank', ...extra })), JSON.stringify(extra)).toEqual(['fin_b']);
      expect(types(b('snapshot', { kinds: 'bank', ...extra })), JSON.stringify(extra)).toEqual([]);
      expect(types(b('snapshot', { kinds: 'fin', ...extra })), JSON.stringify(extra)).not.toContain('fin_b');
      expect(g('snapshot', { kinds: 'bank', ...extra })).toEqual({ ok: false, error: 'forbidden' });
    }
    // history: the feed, by type, by id, by group: the owner's own lines only
    const hist = (who: typeof a, q: object) => who('finlog', q).rows.map((r: unknown[]) => r[3]);
    for (const q of [{}, { type: 'fin_b' }, { id: line().id }, { g: 'g1' }, { desc: true }, { who: 'A' }]) {
      expect(hist(b, q), JSON.stringify(q)).not.toContain('fin_b');
      expect(g('finlog', q)).toEqual({ ok: false, error: 'forbidden' });
    }
    expect(hist(a, { type: 'fin_b' })).toEqual(['fin_b']);
    expect(hist(a, { id: line().id })).toEqual(['fin_b']);
  });

  it('finlog {run}: every group of a run (`run-<ts>-<i>`, the desk\'s bank import), never another run\'s; malformed refused', () => {
    a('event', ev('e0', 'fin_e', entry('e0', { amt: 700 })));
    const grp = (id: string, eid: string, key: string) => [{ ...ev(`${id}-0`, 'fin_e', entry(eid, { amt: 700 })), group: id }, { ...ev(`${id}-1`, 'fin_b', line({ id: key, yen: -700, x: eid })), group: id }];
    for (const [id, eid, key] of [['run-k1-0', 'n1', 'A:sony:2026-11-28:-700:1'], ['run-k1-1', 'n2', 'A:sony:2026-11-28:-700:2'], ['run-k10-0', 'n3', 'A:sony:2026-11-28:-700:3']]) expect(a('events', { events: grp(id, eid, key) }).results.every((r: { ok: boolean }) => r.ok)).toBe(true);
    expect(a('finlog', { run: 'run-k1' }).rows.map((r: unknown[]) => [r[4], r[7]])).toEqual([['n1', 'run-k1-0-0'], ['A:sony:2026-11-28:-700:1', 'run-k1-0-0'], ['n2', 'run-k1-1-0'], ['A:sony:2026-11-28:-700:2', 'run-k1-1-0']]);
    for (const bad of [{ run: 'k1' }, { run: 'run-' }, { run: 'run-a/b' }, { run: 'run-k1', g: 'x' }, { run: 'run-rebuild-' }, { run: 'run-src-k1' }, { run: 'run-other-k1' }]) expect(a('finlog', bad), JSON.stringify(bad)).toEqual({ ok: false, error: 'bad_request', detail: 'run' });
    // (B's history of A's run: the entries, never A's lines)
    expect(b('finlog', { run: 'run-k1' }).rows.map((r: unknown[]) => r[3])).toEqual(['fin_e', 'fin_e']);
  });

  it('the gate refuses the guest a `bank` snapshot before the record', () => {
    expect(finGate(JSON.stringify({ action: 'snapshot', kinds: 'bank' }))).toBe(true);
    expect(finGate('{"action":"snapshot","\\u006binds" : "bank"}')).toBe(true);
  });

  it('fincheck: an entry one owner links by two live lines, a link whose sign or payer disagrees: each a drift (a record of before the write rules), counts only', () => {
    a('event', ev('e1', 'fin_e', entry('e1')));
    a('event', ev('l1', 'fin_b', line({ x: 'e1' })));
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0, amt: 0 } });
    const second = line({ d: '2026-11-27', x: 'e1' });
    putRow('old-2', 'fin_b', second);
    db.sql.exec('INSERT INTO fin_log (at, who, type, id, before, after) VALUES (?, ?, ?, ?, ?, ?)', new Date(now).toISOString(), 'A', 'fin_b', second.id, null, JSON.stringify(second));
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 0, links: { multi: 1, disagree: 0 } });
    // (a line gone isn't live)
    a('event', ev('l3', 'fin_b', { ...second, gone: T0 }));
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0 } });
    // the entry made B's under the link (the record before the rule): its payer disagrees
    db.sql.exec('UPDATE events SET data = ? WHERE slot = ?', JSON.stringify(entry('e1', { payer: 'B' })), 'fin_e|e1');
    db.sql.exec('INSERT INTO fin_log (at, who, type, id, before, after) VALUES (?, ?, ?, ?, ?, ?)', new Date(now).toISOString(), 'A', 'fin_e', 'e1', null, JSON.stringify(entry('e1', { payer: 'B' })));
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 0, links: { multi: 0, disagree: 1 } });
    expect(logged.at(-1)).toEqual(['fin.check', expect.objectContaining({ drift: true, multi: 0, disagree: 1, amt: 0 })]);
    expect(Object.values(logged.at(-1)![1]).every((v) => typeof v !== 'object')).toBe(true);
  });
});

describe('a member\'s import rules (fin_r: owner only, one slot each)', () => {
  it('the write rules: its owner alone (`<P>:rules`), the contract\'s shape, a cap of its own; the guest refused', () => {
    expect(a('event', ev('r1', 'fin_r', rules()))).toEqual({ ok: true });
    expect(b('event', ev('r2', 'fin_r', rules2()))).toEqual({ ok: false, error: 'forbidden', detail: 'not yours' });
    expect(b('event', ev('r3', 'fin_r', rules({ id: 'B:rules' })))).toEqual({ ok: true });
    expect(g('event', ev('r4', 'fin_r', rules({ id: 'B:rules' })))).toEqual({ ok: false, error: 'forbidden' });
    for (const [i, d] of [rules({ id: 'A:other' }), rules({ credit: 'p' }), rules({ rules: [{ id: 'r1', match: [], set: { v: 'p' } }] }), rules({ rules: [{ match: ['A'], set: { v: 'p' } }] })].entries()) expect(a('event', ev(`rb${i}`, 'fin_r', d)), String(i)).toEqual({ ok: false, error: 'bad_request' });
    // (200 rules of 10 patterns of 40: over the 20,000 characters of any other row, under its own cap)
    const big = rules({ rules: Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, match: Array.from({ length: 10 }, (_, j) => `${String(i).padStart(3, '0')}${j}`.padEnd(40, 'x')), set: { share: 8000 }, cat: 'Dining' })) });
    expect(JSON.stringify(big).length).toBeGreaterThan(20_000);
    expect(a('event', ev('r5', 'fin_r', big))).toEqual({ ok: true });
    expect(db.sql.exec<{ data: string }>("SELECT data FROM events WHERE slot = 'fin_r|A:rules'").toArray().map((r) => JSON.parse(r.data).rules.length)).toEqual([200]);
    expect(finLog().map((r) => [r.who, r.type, r.id])).toEqual([['A', 'fin_r', 'A:rules'], ['B', 'fin_r', 'B:rules'], ['A', 'fin_r', 'A:rules']]);
  });

  it('never the other member\'s nor the guest\'s: snapshots (either kind, the island\'s), history, notices', () => {
    a('event', ev('r1', 'fin_r', rules()));
    expect(notices.at(-1)?.slice(1)).toEqual([false, 'A']);
    const types = (r: Record<string, any>) => r.rows.events.map((x: unknown[]) => x[3]);
    for (const who of [a, b, g]) for (const extra of [{}, { page: 1 }]) expect(types(who('snapshot', extra)), JSON.stringify(extra)).not.toContain('fin_r');
    expect(types(a('snapshot', { kinds: 'bank' }))).toEqual(['fin_r']);
    expect(types(b('snapshot', { kinds: 'bank' }))).toEqual([]);
    expect(types(b('snapshot', { kinds: 'fin' }))).not.toContain('fin_r');
    expect(g('snapshot', { kinds: 'bank' })).toEqual({ ok: false, error: 'forbidden' });
    const hist = (who: typeof a, q: object) => who('finlog', q).rows.map((r: unknown[]) => r[3]);
    for (const q of [{}, { type: 'fin_r' }, { id: 'A:rules' }, { who: 'A' }, { desc: true }]) {
      expect(hist(b, q), JSON.stringify(q)).not.toContain('fin_r');
      expect(g('finlog', q)).toEqual({ ok: false, error: 'forbidden' });
    }
    expect(hist(a, { type: 'fin_r' })).toEqual(['fin_r']);
    expect(hist(a, { id: 'A:rules' })).toEqual(['fin_r']);
    // (the nightly check: its slot and log as any money row's; one behind the log's back drifts)
    expect(store.fin.check()).toMatchObject({ drift: false, slots: 0 });
    db.sql.exec("UPDATE events SET data = ? WHERE slot = 'fin_r|A:rules'", JSON.stringify(rules2()));
    expect(store.fin.check()).toMatchObject({ drift: true, slots: 1 });
  });
});

describe('fin_log: append-only, in the op’s transaction', () => {
  it('a row per op kept: who, type, id, the slot’s data before and after; a duplicate or a refusal writes none', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    now += 1000;
    b('event', ev('b1', 'fin_e', entry('e1', { amt: 1500 })));
    b('event', ev('b1', 'fin_e', entry('e1', { amt: 1500 }))); // a retry: duplicate
    g('event', ev('g1', 'fin_e', entry('e1', { amt: 9 })));
    a('event', ev('a2', 'fin_c', cfg));
    const log = finLog();
    expect(log.map((r) => [r.who, r.type, r.id])).toEqual([['A', 'fin_e', 'e1'], ['B', 'fin_e', 'e1'], ['A', 'fin_c', 'cfg']]);
    expect(log[0].before).toBeNull();
    expect(JSON.parse(log[1].before!)).toEqual(entry('e1'));
    expect(JSON.parse(log[1].after)).toEqual(entry('e1', { amt: 1500 }));
    // (one slot, the latest kept)
    expect(a('snapshot').rows.events.filter((r: unknown[]) => r[3] === 'fin_e')).toHaveLength(1);
  });

  it('a write that throws rolls its log row back with it', () => {
    const put = (store as any).base.put.bind((store as any).base);
    (store as any).base.put = () => {
      throw new Error('disk');
    };
    expect(a('event', ev('a1', 'fin_e', entry('e1')))).toEqual({ ok: false, error: 'unavailable' });
    (store as any).base.put = put;
    expect(finLog()).toEqual([]);
  });

  it('is in the dump and the dump text, and a load of the dump into an empty record brings it back (idempotent)', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    a('event', ev('a2', 'fin_e', entry('e1', { del: T0 })));
    const dump = store.dumper.dump().rows;
    expect(dump.fin_log).toHaveLength(2);
    expect(JSON.parse([...store.dumper.dumpText()].join('')).rows.fin_log).toEqual(dump.fin_log);
    expect((store.dumper.dumpPage({ limit: 1 }) as any).rows.fin_log).toEqual(dump.fin_log);
    const db2 = memSql();
    const s2 = storeOf(db2, () => now);
    expect(s2.load({ rows: dump })).toMatchObject({ ok: true, fin_log: 2 });
    expect(s2.dumper.counts()).toMatchObject({ fin_log: 2 });
    expect(s2.load({ rows: dump })).toMatchObject({ ok: true, fin_log: 0 });
    expect(s2.dumper.dump().rows.fin_log).toEqual(dump.fin_log);
    expect(s2.fin.check()).toMatchObject({ drift: false, n: 0 });
  });

  it('adds one index on events, the bank lines\' links (partial: a fin_b row\'s alone), and the write rules use it', () => {
    const idx = db.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'events' AND name NOT LIKE 'sqlite_%' ORDER BY name").toArray().map((r) => r.name);
    expect(idx).toEqual(['events_at', 'events_fin_x', 'events_late', 'events_type_person']);
    a('event', ev('i0', 'find', { kind: 'fish', id: 'koi' }));
    a('event', ev('i1', 'fin_e', entry('e1')));
    a('event', ev('i2', 'fin_b', line({ x: 'e1' })));
    const n = (q: string) => Number(db.sql.exec<{ n: number }>(q).toArray()[0].n);
    expect(n("SELECT count(*) AS n FROM events INDEXED BY events_fin_x WHERE type = 'fin_b' AND json_extract(data, '$.x') = 'e1'")).toBe(1);
    const plan = db.sql.exec<{ detail: string }>("EXPLAIN QUERY PLAN SELECT slot, data FROM events WHERE type = 'fin_b' AND json_extract(data, '$.x') = ?", 'e1').toArray().map((r) => r.detail).join(' ');
    expect(plan).toMatch(/events_fin_x/);
  });
});

describe('soft delete: the payload’s `del`, never the record’s removal', () => {
  it('a deleted entry 61 days on: the nightly prune leaves it, an edit (restore) is taken, not a late op', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    a('event', ev('a2', 'fin_e', entry('e1', { del: T0 })));
    now = T0 + 61 * DAY;
    expect(store.tombPrune()).toMatchObject({ deleted: 0 });
    store.nightly(false, true, { fail: () => {}, done: () => {} });
    expect(a('snapshot').rows.events.filter((r: unknown[]) => r[3] === 'fin_e').map((r: unknown[]) => JSON.parse(r[4] as string))).toEqual([entry('e1', { del: T0 })]);
    // brought back: no `del`
    expect(a('event', ev('a3', 'fin_e', entry('e1')))).toEqual({ ok: true });
    expect(a('snapshot').rows.events.filter((r: unknown[]) => r[3] === 'fin_e').map((r: unknown[]) => r[2])).toEqual(['a3']);
    // (a cache from before 61 days still reads on: no removal was let go, so no new rev)
    expect(a('snapshot', { since: new Date(T0).toISOString() }).rev).toBe('e1');
  });
});

describe('the money’s own snapshot (`kinds: fin`, the /money app)', () => {
  it('only the fin_* rows, paged like the whole one, a poll since a time, never wallets or metrics', () => {
    a('ingest', { dates: 'Nov 27, 2026', steps: '5000' });
    for (let i = 0; i < 5; i++) {
      a('event', ev(`f${i}`, 'find', { kind: 'fish', id: `fish-${i}` }));
      a('event', ev(`e${i}`, 'fin_e', entry(`e${i}`)));
      now += 1000;
    }
    const whole = a('snapshot', { kinds: 'fin' });
    expect(whole).toMatchObject({ ok: true, me: 'A', rev: 'e1', rows: { metrics: [] } });
    expect(whole.wallets).toBeUndefined();
    expect(whole.ledgers).toBeUndefined();
    expect(whole.rows.events.map((r: unknown[]) => r[2])).toEqual(['e0', 'e1', 'e2', 'e3', 'e4']);
    // a full fetch's pages: FIN_FULL_PAGE_MIN rows at least (each reads every money row), so one page here
    expect(a('snapshot', { kinds: 'fin', page: 2 })).toMatchObject({ rows: { events: whole.rows.events } });
    expect(a('snapshot', { kinds: 'fin', page: 2 }).next).toBeUndefined();
    store.fin.fullPageMin = 1;
    const got: string[] = [];
    let after: string | undefined, pages = 0;
    do {
      const r = a('snapshot', { kinds: 'fin', page: 2, ...(after ? { after } : {}) });
      got.push(...r.rows.events.map((x: unknown[]) => x[2] as string));
      after = r.next;
      pages++;
    } while (after);
    expect(got).toEqual(['e0', 'e1', 'e2', 'e3', 'e4']);
    expect(pages).toBe(3);
    const since = whole.rows.events[2][0];
    expect(b('snapshot', { kinds: 'fin', since }).rows.events.map((r: unknown[]) => r[2])).toEqual(['e3', 'e4']);
    expect(b('snapshot', { kinds: 'fin', since, page: 1 }).rows.events.map((r: unknown[]) => r[2])).toEqual(['e3']);
    expect(a('snapshot', { kinds: 'all' })).toEqual({ ok: false, error: 'bad_request' });
  });
  it('its later pages are requests to the rate limit, never the whole snapshot’s page budget', () => {
    const after = `${new Date(now).toISOString()}|e|1`;
    const busy = Array.from({ length: RATE_PER_MINUTE + 1 }, () => a('snapshot', { kinds: 'fin', page: 1, after }).error);
    expect(busy.filter((e) => e === 'busy')).toHaveLength(1);
    expect(busy.at(-1)).toBe('busy');
  });
  it('a write in the same ms as a read\'s reply comes in the next poll since that reply\'s `now` (the money\'s and the island\'s)', () => {
    const ids = (r: Record<string, any>) => r.rows.events.map((x: unknown[]) => x[2]);
    a('event', ev('e0', 'fin_e', entry('e0')));
    a('event', ev('f0', 'find', { kind: 'fish', id: 'koi' }));
    now += 5;
    // B's poll, then A's write delivered within the same ms: its `at` may never be one B's cursor already covers
    const fin = b('snapshot', { kinds: 'fin' }), isl = b('snapshot');
    a('event', ev('e1', 'fin_e', entry('e1')));
    a('event', ev('f1', 'find', { kind: 'fish', id: 'dab' }));
    expect(ids(b('snapshot', { kinds: 'fin', since: fin.now }))).toEqual(['e1']);
    expect(ids(b('snapshot', { since: isl.now }))).toEqual(['e1', 'f1']);
  });
});

describe('pairing codes', () => {
  it('a member mints one (5 min, once, bound to them); redeemed without a key for that member’s key; kept only hashed', () => {
    const m = a('paircode');
    expect(m).toMatchObject({ ok: true, exp: T0 + PAIR_TTL_MS });
    expect(m.code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const rows = db.sql.exec<{ h: string; who: string }>('SELECT h, who FROM fin_pair').toArray();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(m.code.replace('-', ''));
    expect(call(undefined, 'pairredeem', { code: m.code.toLowerCase().replace('-', ' ') })).toEqual({ ok: true, me: 'A', key: KEY_A });
    expect(call(undefined, 'pairredeem', { code: m.code })).toEqual({ ok: false, error: 'forbidden', detail: 'code' });
    const mb = b('paircode');
    now += PAIR_TTL_MS;
    expect(call(undefined, 'pairredeem', { code: mb.code })).toEqual({ ok: false, error: 'forbidden', detail: 'code' });
    expect(logged.filter(([e]) => e === 'fin.pair').map(([, d]) => d)).toEqual([
      { op: 'mint', ok: true }, { op: 'redeem', ok: true }, { op: 'redeem', ok: false, why: 'code' }, { op: 'mint', ok: true }, { op: 'redeem', ok: false, why: 'code' }
    ]);
  });

  it('a few live a member; redeems rate-limited in all; junk refused', () => {
    for (let i = 0; i < 3; i++) expect(a('paircode')).toMatchObject({ ok: true });
    expect(a('paircode')).toMatchObject({ ok: false, error: 'busy' });
    expect(call(undefined, 'pairredeem', { code: 'x' })).toEqual({ ok: false, error: 'bad_request' });
    for (let i = 0; i < PAIR_TRIES_PER_MINUTE; i++) call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' });
    expect(call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toEqual({ ok: false, error: 'busy' });
    now += 60_000;
    expect(call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toMatchObject({ error: 'forbidden' });
  });

  it('the hash is SHA-256', () => {
    for (const s of ['', 'abc', 'x'.repeat(1000), 'ペア']) expect(sha256Hex(s)).toBe(createHash('sha256').update(s).digest('hex'));
  });
});

describe('the nightly check (fincheck)', () => {
  it('counts the live entries, the balance from the slots and from fin_log’s replay; a drift is an error and finDrift', () => {
    a('event', ev('a1', 'fin_e', entry('e1', { amt: 1000, ps: 5000 })));           // B owes A 500
    b('event', ev('b1', 'fin_e', entry('e2', { payer: 'B', amt: 300, ps: 0, k: 's' })));  // A owes B 300
    a('event', ev('a2', 'fin_e', entry('e3', { del: T0 })));
    expect(store.fin.check()).toMatchObject({ n: 2, logN: 2, net: 200, logNet: 200, drift: false, bad: 0 });
    expect(store.nightlyStatus().finDrift).toBe(0);
    // a slot changed behind the log's back
    db.sql.exec("UPDATE events SET data = ? WHERE id = 'a1'", JSON.stringify(entry('e1', { amt: 3000, ps: 5000 })));
    expect(store.fin.check()).toMatchObject({ net: 1200, logNet: 200, drift: true });
    expect(store.nightlyStatus().finDrift).toBe(1);
    expect(logged.filter(([e]) => e === 'fin.check').at(-1)?.[1]).toMatchObject({ n: 2, drift: true, logN: 2 });
    // (counts only: never an amount)
    expect(JSON.stringify(logged)).not.toMatch(/3000|1200|lunch|Dining/);
  });

  it('an entry that stops reading (slot and log alike: a contract tightened) is a drift and in the line (LM-05), never a quiet net', () => {
    a('event', ev('a1', 'fin_e', entry('e1', { amt: 1000, ps: 5000 })));
    const bad = JSON.stringify({ ...entry('e1'), amt: 'x' });
    db.sql.exec("UPDATE events SET data = ? WHERE id = 'a1'", bad);
    db.sql.exec("UPDATE fin_log SET after = ? WHERE id = 'e1'", bad);
    expect(store.fin.check(true)).toMatchObject({ bad: 1, drift: true });
    expect(store.nightlyStatus().finDrift).toBeGreaterThan(0);
    expect(logged.filter(([e]) => e === 'fin.check').at(-1)?.[1]).toMatchObject({ bad: 1, drift: true });
  });
});

describe('the history (finlog: the desktop’s)', () => {
  it('fin_log’s rows by seq, paged; one row’s history by id; newest first', () => {
    for (let i = 0; i < 3; i++) a('event', ev(`a${i}`, 'fin_e', entry('e1', { amt: 1000 + i })));
    b('event', ev('b1', 'fin_e', entry('e2')));
    const p1 = b('finlog', { limit: 2 });
    expect(p1.rows.map((r: unknown[]) => r[0])).toEqual([1, 2]);
    expect(p1.next).toBe(2);
    expect(b('finlog', { limit: 2, after: 2 })).toEqual({ ok: true, rows: expect.any(Array) });
    expect(a('finlog', { id: 'e1', desc: true }).rows.map((r: unknown[]) => [r[0], r[2], JSON.parse(r[6] as string).amt])).toEqual([[3, 'A', 1002], [2, 'A', 1001], [1, 'A', 1000]]);
    expect(a('finlog', { id: 'e1', desc: true, limit: 1, after: 3 }).rows.map((r: unknown[]) => r[0])).toEqual([2]);
    expect(a('finlog', { limit: 501 })).toEqual({ ok: false, error: 'bad_request', detail: 'limit' });
    expect(a('finlog', { type: 'food' })).toEqual({ ok: false, error: 'bad_request', detail: 'type' });
  });
});

describe('the security review’s findings (2026-11-28)', () => {
  const req = (body: string, ip?: string) => new Request('https://relay.example/api', { method: 'POST', body, headers: { 'Content-Type': 'text/plain', ...(ip ? { 'CF-Connecting-IP': ip } : {}) } });
  let reached: string[];
  let metas: ReqMeta[];
  const room: StoreRoom = {
    apiMeta: (text) => (reached.push(text), apiWithMeta(store, text, (k) => roleOfKey(k, KEYS))),
    adminSigned: () => ({ status: 404, body: '' })
  };
  beforeEach(() => {
    reached = [];
    metas = [];
  });

  it('pairredeem: a per-IP limit in the Worker before the record, its refusal logged once a minute', async () => {
    let t = T0;
    const pairIp = pairLimiter(() => t);
    const post = async (body: string, ip?: string) => (await apiRoute(req(body, ip), '', () => room, (m) => metas.push(m), KEYS, pairIp)).json() as Promise<Record<string, any>>;
    const send = (body: object, ip?: string) => post(JSON.stringify(body), ip);
    for (let i = 0; i < PAIR_IP_PER_MINUTE; i++) expect(await send({ action: 'pairredeem', code: 'ZZZZ-ZZZZ' }, '198.51.100.1')).toMatchObject({ error: 'forbidden' });
    expect(reached).toHaveLength(PAIR_IP_PER_MINUTE);
    for (let i = 0; i < 20; i++) expect(await send({ action: 'pairredeem', code: 'ZZZZ-ZZZZ' }, '198.51.100.1')).toEqual({ ok: false, error: 'busy' });
    expect(reached).toHaveLength(PAIR_IP_PER_MINUTE);
    expect(metas.filter((m) => m.st === 'busy')).toEqual([expect.objectContaining({ action: 'pairredeem', st: 'busy' })]);
    // another device pairs as ever
    const m = a('paircode');
    expect(await send({ action: 'pairredeem', code: m.code }, '203.0.113.9')).toEqual({ ok: true, me: 'A', key: KEY_A });
    // no header (tests, wrangler dev): one bucket; an escaped action counts too
    for (let i = 0; i < PAIR_IP_PER_MINUTE; i++) await send({ action: 'pairredeem', code: 'ZZZZ-ZZZZ' });
    const n = reached.length;
    expect(await post('{"action":"pair\\u0072edeem","code":"ZZZZ-ZZZZ"}')).toEqual({ ok: false, error: 'busy' });
    expect(reached).toHaveLength(n);
    // a member's calls are never counted; the next minute is forgiven
    expect(await send({ key: KEY_A, action: 'whoami' }, '198.51.100.1')).toMatchObject({ ok: true });
    t += 60_000;
    expect(await send({ action: 'pairredeem', code: 'ZZZZ-ZZZZ' }, '198.51.100.1')).toMatchObject({ error: 'forbidden' });
  });

  it('pairredeem: a body bearing a key is counted by its address too, and the record refuses it uncounted', async () => {
    const pairIp = pairLimiter(() => T0);
    const send = async (body: object, ip: string) => (await apiRoute(req(JSON.stringify(body), ip), '', () => room, (m) => metas.push(m), KEYS, pairIp)).json() as Promise<Record<string, any>>;
    // the guest's key (top level or nested) from one address: the address's count, then busy, never the record's ceiling
    for (let i = 0; i < PAIR_TRIES_PER_MINUTE + 5; i++) {
      const r = await send(i % 2 ? { key: KEY_C, action: 'pairredeem', code: 'ZZZZ-ZZZZ' } : { action: 'pairredeem', code: 'ZZZZ-ZZZZ', x: { key: KEY_C } }, '198.51.100.7');
      expect(r.error).toBe(i < PAIR_IP_PER_MINUTE ? (i % 2 ? 'bad_request' : 'forbidden') : 'busy');
    }
    expect(reached).toHaveLength(PAIR_IP_PER_MINUTE);
    // the record: a key-bearing redeem or an outsized one is refused before the ceiling counts it
    for (let i = 0; i < 50; i++) expect(call(KEY_C, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toEqual({ ok: false, error: 'bad_request' });
    for (let i = 0; i < 50; i++) expect(store.handle({ action: 'pairredeem', code: 'ZZZZ-ZZZZ', pad: 'x'.repeat(600) }, 700)).toEqual({ ok: false, error: 'bad_request' });
    expect(logged.filter(([e, d]) => e === 'fin.pair' && d.why === 'busy')).toHaveLength(0);
    // a member pairs as ever
    expect(await send({ action: 'pairredeem', code: a('paircode').code }, '203.0.113.9')).toEqual({ ok: true, me: 'A', key: KEY_A });
  });

  it('pairredeem: an IPv6 network is one address (its /64, as every limit: gate.ts ipNet), so a rotating one never fills the shared ceiling', async () => {
    const pairIp = pairLimiter(() => T0);
    const send = async (ip: string, code = 'ZZZZ-ZZZZ') => (await apiRoute(req(JSON.stringify({ action: 'pairredeem', code }), ip), '', () => room, (m) => metas.push(m), KEYS, pairIp)).json() as Promise<Record<string, any>>;
    // one subscriber's /64, a new address each try: PAIR_IP_PER_MINUTE reach the record, the rest busy here
    for (let i = 0; i < PAIR_TRIES_PER_MINUTE + 5; i++) expect((await send(`2001:db8:1:2::${(i + 1).toString(16)}`)).error).toBe(i < PAIR_IP_PER_MINUTE ? 'forbidden' : 'busy');
    expect(reached).toHaveLength(PAIR_IP_PER_MINUTE);
    // a member's redeem from another network: the shared ceiling has room
    expect(await send('198.51.100.20', a('paircode').code)).toEqual({ ok: true, me: 'A', key: KEY_A });
  });

  it('the guest’s unpaged poll: nothing of a member’s money or body row shows in it (no wallets, no ledger part)', () => {
    const since = new Date(T0).toISOString();
    now += 1000;
    a('event', ev('m1', 'fin_e', entry('m1')));
    a('ingest', { dates: 'Nov 28, 2026', weight: '68.4' });
    const gs = g('snapshot', { since });
    expect(gs.rows).toEqual({ metrics: [], events: [] });
    expect(gs.wallets).toBeUndefined();
    expect(gs.ledgers).toEqual({});
    // (no reply carries `wallets` since 2026-12-11: the ledgers' `hp` holds the かいがら)
    expect(a('snapshot', { since }).wallets).toBeUndefined();
  });

  it('pairredeem: the record’s global ceiling counts only code-shaped tries and logs its refusal once a minute', () => {
    for (let i = 0; i < 50; i++) expect(call(undefined, 'pairredeem', { code: 'x' })).toEqual({ ok: false, error: 'bad_request' });
    for (let i = 0; i < PAIR_TRIES_PER_MINUTE; i++) expect(call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toMatchObject({ error: 'forbidden' });
    for (let i = 0; i < 20; i++) expect(call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' })).toEqual({ ok: false, error: 'busy' });
    expect(logged.filter(([e, d]) => e === 'fin.pair' && d.why === 'busy')).toHaveLength(1);
    now += 60_000;
    for (let i = 0; i <= PAIR_TRIES_PER_MINUTE; i++) call(undefined, 'pairredeem', { code: 'ZZZZ-ZZZZ' });
    expect(logged.filter(([e, d]) => e === 'fin.pair' && d.why === 'busy')).toHaveLength(2);
  });

  it('the guest learns nothing of a money id: forbidden before the duplicate check', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    expect(g('event', ev('a1', 'fin_e', entry('e1')))).toEqual({ ok: false, error: 'forbidden' });
    expect(g('events', { events: [ev('a1', 'fin_e', entry('e1'))] }).results).toEqual([{ id: 'a1', ok: false, error: 'forbidden' }]);
  });

  it('guest paging: `next` is the last row sent, never a hidden row’s; a page of hidden rows neither stalls nor skips', () => {
    const find = (id: string) => (a('event', ev(id, 'find', { kind: 'fish', id: `fish-${id}` })), (now += 1000));
    const fin = (id: string) => (a('event', ev(id, 'fin_e', entry(id))), (now += 1000));
    find('f1');
    for (let i = 0; i < 5; i++) fin(`e${i}`);
    find('f2');
    find('f3');
    for (let i = 5; i < 9; i++) fin(`e${i}`);
    const finAts = new Set(a('snapshot', { kinds: 'fin' }).rows.events.map((r: unknown[]) => r[0]));
    for (const size of [1, 2, 3, 5, 20]) {
      const got: string[] = [];
      let after: string | undefined, pages = 0;
      do {
        const r = g('snapshot', { page: size, ...(after ? { after } : {}) });
        const evs = r.rows.events as unknown[][];
        got.push(...evs.map((x) => x[2] as string));
        after = r.next;
        if (after) {
          expect(finAts.has(after.split('|')[0])).toBe(false);
          expect(after.split('|')[0]).toBe(evs.at(-1)?.[0]);
        }
        expect(++pages).toBeLessThan(10);
      } while (after);
      expect(got, `page ${size}`).toEqual(['f1', 'f2', 'f3']);
    }
    // (a member's pages as before)
    expect(a('snapshot', { page: 2 }).rows.events.map((r: unknown[]) => r[2])).toEqual(['f1', 'e0']);
  });

  it('the gate: an escaped `key` member (its name or its value) is a key, so the guest’s money is refused in the Worker', async () => {
    const send = async (body: string) => (await apiRoute(req(body), '', () => room, (m) => metas.push(m), KEYS)).json() as Promise<Record<string, any>>;
    for (const body of [
      `{"k\\u0065y":"${KEY_C}","action":"snapshot","kinds":"fin"}`,
      `{"\\u006B\\u0065\\u0079":"${KEY_C}","action":"finlog"}`,
      `{"key":"\\u0063${KEY_C.slice(1)}","action":"paircode"}`
    ]) expect(await send(body), body).toEqual({ ok: false, error: 'forbidden', detail: 'members only' });
    expect(reached).toEqual([]);
    // a stranger's escaped key is refused as a plain one is; a member's goes on
    expect(await send(`{"k\\u0065y":"${'d'.repeat(64)}","action":"whoami"}`)).toEqual({ ok: false, error: 'unauthorized' });
    expect(await send(`{"k\\u0065y":"${KEY_A}","action":"whoami"}`)).toMatchObject({ ok: true, me: 'A' });
  });
});

describe('pairing: the edges', () => {
  const redeem = (code: string) => call(undefined, 'pairredeem', { code });
  afterEach(() => vi.restoreAllMocks());

  it('the code: 8 of 32 letters (no 0 O 1 I), each byte’s low five bits, so every letter is as likely', () => {
    const seen = new Map<string, number>();
    for (let base = 0; base < 256; base += 8) {
      vi.spyOn(crypto, 'getRandomValues').mockImplementationOnce(<T extends ArrayBufferView | null>(arr: T): T => ((arr as unknown as Uint8Array).set([0, 1, 2, 3, 4, 5, 6, 7].map((i) => base + i)), arr));
      const m = a('paircode');
      expect(m.ok, String(base)).toBe(true);
      for (const ch of m.code.replace('-', '')) seen.set(ch, (seen.get(ch) ?? 0) + 1);
      expect(redeem(m.code)).toMatchObject({ ok: true }); // (frees the member's slot)
      now += 60_000; // (a minute's tries each)
    }
    expect([...seen.keys()].sort().join('')).toBe('23456789ABCDEFGHJKLMNPQRSTUVWXYZ');
    expect(new Set(seen.values())).toEqual(new Set([8]));
  });

  it('expires at exactly its 5 minutes; a slot freed by a redeem or an expiry; another member’s code their own key', () => {
    const m1 = a('paircode');
    now += PAIR_TTL_MS - 1;
    expect(redeem(m1.code)).toMatchObject({ ok: true, me: 'A' });
    const codes = [a('paircode'), a('paircode'), a('paircode')];
    expect(a('paircode')).toMatchObject({ ok: false, error: 'busy', detail: 'too many codes' });
    // a member's cap is theirs alone
    const mb = b('paircode');
    expect(redeem(mb.code.replace('-', '').toLowerCase())).toEqual({ ok: true, me: 'B', key: KEY_B });
    expect(redeem(codes[0].code)).toMatchObject({ ok: true, me: 'A' });
    expect(a('paircode')).toMatchObject({ ok: true });
    now += PAIR_TTL_MS;
    expect(redeem(codes[1].code)).toEqual({ ok: false, error: 'forbidden', detail: 'code' });
    for (let i = 0; i < 3; i++) expect(a('paircode')).toMatchObject({ ok: true });
  });

  it('kept only as SHA-256 keyed with both members’ keys: new keys void every code; a wrong code leaves the others', () => {
    const m = a('paircode');
    const raw = m.code.replace('-', '');
    const h = db.sql.exec<{ h: string }>('SELECT h FROM fin_pair').toArray()[0].h;
    expect(h).toBe(sha256Hex(`pair|${KEY_A}|${KEY_B}|${raw}`));
    expect(h).not.toBe(sha256Hex(raw));
    expect(redeem('2345-6789')).toEqual({ ok: false, error: 'forbidden', detail: 'code' });
    const rotated = storeOf(db, () => now, { keys: { ...KEYS, KEY_B: 'e'.repeat(64) } });
    expect(rotated.handle({ action: 'pairredeem', code: m.code }, 100)).toEqual({ ok: false, error: 'forbidden', detail: 'code' });
    // (a redeem deletes by the hash: the rotated record's miss took nothing; the code still pairs here)
    expect(redeem(m.code)).toEqual({ ok: true, me: 'A', key: KEY_A });
  });

  it('refuses before counting: no code, a non-string, past 32 characters, not 8 letters once separators go', () => {
    for (const code of [undefined, 12345678, '', 'ABCD-EFG', 'ABCD-EFGHJ', 'ABCD-EFGH'.padEnd(33, ' '), '????????']) expect(call(undefined, 'pairredeem', { code }), String(code)).toEqual({ ok: false, error: 'bad_request' });
    for (let i = 0; i < PAIR_TRIES_PER_MINUTE; i++) expect(redeem(`ZZZZ ZZZ${i % 2 ? 'Y' : 'X'}`)).toMatchObject({ error: 'forbidden' });
  });
});

describe('the history (finlog): what it refuses, its default page', () => {
  it('a page of 100 by default with `next`; nothing past the last; each malformed field refused', () => {
    for (let i = 0; i < 101; i++) a('event', ev(`a${i}`, 'fin_e', entry('e1', { amt: 1000 + i })));
    const p = a('finlog');
    expect([p.rows.length, p.next]).toEqual([100, 100]);
    expect(a('finlog', { after: 100 }).rows.map((r: unknown[]) => r[0])).toEqual([101]);
    expect(a('finlog', { after: 101 })).toEqual({ ok: true, rows: [] });
    expect(a('finlog', { id: 'none' })).toEqual({ ok: true, rows: [] });
    expect(a('finlog', { type: 'fin_t' })).toEqual({ ok: true, rows: [] });
    for (const body of [{ id: '' }, { id: 'x'.repeat(65) }, { id: 7 }, { type: 'fin_y' }, { after: -1 }, { after: 1.5 }, { after: '3' }, { desc: 1 }, { limit: 0 }, { limit: 1.5 }, { limit: '10' }])
      expect(a('finlog', body), JSON.stringify(body)).toMatchObject({ ok: false, error: 'bad_request' });
  });
});

describe('fin_log: what each op leaves', () => {
  it('a delete and a restore, a template’s and the config’s edits: the slot’s data before and after, the sender', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    b('event', ev('b1', 'fin_e', entry('e1', { del: T0 })));
    a('event', ev('a2', 'fin_e', entry('e1')));
    b('event', ev('b2', 'fin_t', tpl));
    a('event', ev('a3', 'fin_t', { ...tpl, to: '2026-10' }));
    a('event', ev('a4', 'fin_c', cfg));
    b('event', ev('b3', 'fin_c', { ...cfg, split: { A: 5000, B: 5000 } }));
    expect(finLog().map((r) => [r.who, r.type, r.before && JSON.parse(r.before), JSON.parse(r.after)])).toEqual([
      ['A', 'fin_e', null, entry('e1')], ['B', 'fin_e', entry('e1'), entry('e1', { del: T0 })], ['A', 'fin_e', entry('e1', { del: T0 }), entry('e1')],
      ['B', 'fin_t', null, tpl], ['A', 'fin_t', tpl, { ...tpl, to: '2026-10' }],
      ['A', 'fin_c', null, cfg], ['B', 'fin_c', cfg, { ...cfg, split: { A: 5000, B: 5000 } }]
    ]);
  });

  it('a group (the desk’s batch) is all or none: one bad op, no row kept or logged; a good one, each op logged', () => {
    a('event', ev('a0', 'fin_e', entry('e1')));
    const bad = a('events', { events: [{ ...ev('k1', 'fin_e', entry('e1', { amt: 2000 })), group: 'dkb1' }, { ...ev('k2', 'fin_e', entry('e2', { amt: 0 })), group: 'dkb1' }] });
    expect(bad.results.map((r: Record<string, unknown>) => r.error)).toEqual(['bad_request', 'bad_request']);
    expect(finLog()).toHaveLength(1);
    const ok = a('events', { events: [{ ...ev('k3', 'fin_e', entry('e1', { amt: 2000 })), group: 'dkb2' }, { ...ev('k4', 'fin_e', entry('e2')), group: 'dkb2' }] });
    expect(ok.results.every((r: Record<string, unknown>) => r.ok)).toBe(true);
    expect(finLog().map((r) => [r.id, r.before && JSON.parse(r.before).amt])).toEqual([['e1', null], ['e1', 1000], ['e2', null]]);
    expect(store.fin.check()).toMatchObject({ drift: false, n: 2 });
  });

  it('a dump’s malformed log rows are skipped and counted on load', () => {
    const good = [1, '2026-11-28T03:00:00.000Z', 'A', 'fin_e', 'e1', null, JSON.stringify(entry('e1'))];
    const bad = [[1.5, ...good.slice(1)], [2, 5, ...good.slice(2)], [3, good[1], 'A', 'food', 'e1', null, '{}'], [4, good[1], 'A', 'fin_e', 'e1', 7, '{}'], [5, good[1], 'A', 'fin_e', 'e1', null, null], [6, 'yesterday', 'A', 'fin_e', 'e1', null, '{}'], [7, good[1], 'G', 'fin_e', 'e1', null, '{}'], [8, good[1], 'sync', 'fin_e', 'e1', null, '{}'], 'row', null];
    expect(store.fin.load([good, ...bad])).toEqual({ fin_log: 1, skipped: bad.length, clash: 0 });
  });
});

describe('the nightly check: each kind of drift', () => {
  it('a slot with no log row, a log row with no slot, a deletion behind the log’s back; unreadable rows counted', () => {
    a('event', ev('a1', 'fin_e', entry('e1')));
    a('event', ev('a2', 'fin_t', tpl));
    expect(store.fin.check()).toMatchObject({ n: 1, logN: 1, net: 500, logNet: 500, drift: false, bad: 0 });
    // a deleted entry put in behind the log: the count and the balance agree, the slots don't
    db.sql.exec("INSERT INTO events (id, at, person, type, data, slot, late) VALUES ('x1', '2026-11-28T03:00:01.000Z', 'A', 'fin_e', ?, 'fin_e|x1', NULL)", JSON.stringify(entry('x1', { del: T0 })));
    expect(store.fin.check()).toMatchObject({ n: 1, logN: 1, net: 500, logNet: 500, drift: true });
    db.sql.exec("DELETE FROM events WHERE id = 'x1'");
    expect(store.fin.check().drift).toBe(false);
    // a log row for an entry the slots never had
    store.fin.note('2026-11-28T03:00:02.000Z', 'A', 'fin_e', 'ghost', null, JSON.stringify(entry('ghost', { amt: 2 })));
    expect(store.fin.check()).toMatchObject({ logN: 2, logNet: 501, drift: true });
    db.sql.exec("DELETE FROM fin_log WHERE id = 'ghost'");
    // deleted behind the log's back: the count and the balance
    db.sql.exec("UPDATE events SET data = ? WHERE id = 'a1'", JSON.stringify(entry('e1', { del: T0 })));
    expect(store.fin.check()).toMatchObject({ n: 0, logN: 1, net: 0, logNet: 500, drift: true });
    db.sql.exec("UPDATE events SET data = '{not json' WHERE id = 'a1'");
    expect(store.fin.check()).toMatchObject({ bad: 1, drift: true });
    // (an entry slot that doesn't read counted once, its log row's `after` unreadable too)
    db.sql.exec("UPDATE fin_log SET after = '{not json' WHERE id = 'e1'");
    expect(store.fin.check()).toMatchObject({ bad: 1, drift: true });
  });
});

describe('no reset since the go-live (2026-12-07): the money is never made empty', () => {
  it('no member, guest or op deletes it; fin_log refuses a delete', () => {
    a('event', ev('r1', 'fin_e', entry('e1')));
    for (const who of [a, b, g]) for (const action of ['fin_reset', 'reset']) expect(who(action, { confirm: 'reset-the-money-pre-go-live' }).ok, action).toBe(false);
    expect(a('events', { events: [ev('x', 'fin_reset', { confirm: 'reset-the-money-pre-go-live' })] }).results[0].ok).toBe(false);
    expect('reset' in store.fin).toBe(false);
    expect(Number(db.sql.exec<{ n: number }>("SELECT count(*) AS n FROM events WHERE type = 'fin_e'").toArray()[0].n)).toBe(1);
    expect(() => keepMetrics(db.sql).exec('DELETE FROM fin_log')).toThrow(/never/);
  });
});

describe('a record at schema 16 (dump-shaped lines, memos without the Visa prefix)', () => {
  it('migrates (the links\' index over its lines), loads from its dump, checks clean; its lines read, change and hold their entries', () => {
    // the record at schema 16, its lines (written then by the rules of then)
    const old = memSql();
    const s0 = storeOf(old, () => now);
    const put = (id: string, type: string, data: Record<string, unknown>, who = 'A') => {
      const at = new Date((now += 1000)).toISOString(), json = JSON.stringify(data);
      old.sql.exec('INSERT INTO ids (id) VALUES (?)', id);
      old.sql.exec('INSERT INTO events (id, at, person, type, data, slot) VALUES (?, ?, ?, ?, ?, ?)', id, at, who, type, json, `${type}|${String(data.id)}`);
      old.sql.exec('INSERT INTO fin_log (at, who, type, id, before, after, g) VALUES (?, ?, ?, ?, ?, ?, ?)', at, who, type, String(data.id), null, json, 'run-rebuild-20261205_x-0');
    };
    put('v1', 'fin_e', entry('e1', { amt: 1200 }));
    put('v2', 'fin_e', entry('e2', { amt: 97_161, d: '2026-11-03' }));
    put('v3', 'fin_e', entry('s1', { k: 's', ps: 0, cat: '', amt: 5000, payer: 'B' }), 'B');
    const ids = ['A:sony:2026-11-28:-1200:1', 'A:sony:2026-11-03:-97161:0', 'A:sony:2026-11-12:5000:0', 'A:sony:2026-11-13:-800:0'], idOf = (n: number) => ids[n - 1];
    put('v4', 'fin_b', { id: idOf(1), acct: 'sony', d: '2026-11-28', yen: -1200, bal: 98_800, memo: 'OK STORE', x: 'e1' });
    put('v5', 'fin_b', { id: idOf(2), acct: 'sony', d: '2026-11-03', yen: -97_161, bal: 1639, memo: '口座振替 家賃', x: 'e2' });
    put('v6', 'fin_b', { id: idOf(3), acct: 'sony', d: '2026-11-12', yen: 5000, bal: 6639, memo: '振込 ウメダ', x: 's1' });
    put('v7', 'fin_b', { id: idOf(4), acct: 'sony', d: '2026-11-13', yen: -800, bal: 5839, memo: 'カフェ', v: 'p', cat: '外食' });
    old.sql.exec('DROP INDEX events_fin_x');
    old.sql.exec("UPDATE meta SET v = '16' WHERE k = 'schema_v'");
    expect(s0.schemaV()).toBe(16);
    // deployed: migration 17 builds the index over the lines there; the nightly check clean
    const s1 = storeOf(old, () => now);
    expect(s1.schemaV()).toBe(SCHEMA_V);
    expect(s1.fin.linksTo('e1').map((l) => l.line.id)).toEqual([idOf(1)]);
    expect(s1.fin.check()).toMatchObject({ n: 3, drift: false, digest: true, slots: 0, bad: 0, links: { multi: 0, disagree: 0, amt: 0 } });
    // its dump into an empty record (a restore): the same, clean
    const dump = s1.dumper.dumpPage({ all: true }) as { rows: Record<string, unknown> };
    store.load({ rows: dump.rows });
    expect(store.fin.check()).toMatchObject({ n: 3, drift: false, digest: true, slots: 0, links: { multi: 0, disagree: 0, amt: 0 } });
    // the desk on it: a line's memo and decision change; its entry held (no readable line links it again; its payer kept)
    const line1 = { id: idOf(1), acct: 'sony', d: '2026-11-28', yen: -1200, bal: 98_800, memo: 'Visaデビット 12 345678 OK STORE', x: 'e1' };
    expect(a('event', ev('d1', 'fin_b', line1))).toEqual({ ok: true });
    expect(a('event', ev('d2', 'fin_b', line({ yen: -1200, x: 'e1' })))).toEqual({ ok: false, error: 'bad_request', detail: 'entry linked' });
    expect(a('event', ev('d3', 'fin_e', entry('e1', { amt: 1200, payer: 'B' })))).toEqual({ ok: false, error: 'bad_request', detail: 'link disagrees' });
    expect(a('event', ev('d4', 'fin_b', { ...line1, gone: now }))).toEqual({ ok: true });
    expect(a('event', ev('d5', 'fin_b', line({ yen: -1200, x: 'e1' })))).toEqual({ ok: true });
    expect(store.fin.check()).toMatchObject({ drift: false, links: { multi: 0, disagree: 0 } });
    // B's settlement: A's credit line holds it, and B's phone still edits the entry's memo
    expect(b('event', ev('d6', 'fin_e', entry('s1', { k: 's', ps: 0, cat: '', amt: 5000, payer: 'B', desc: 'Nov' })))).toEqual({ ok: true });
  });
});
