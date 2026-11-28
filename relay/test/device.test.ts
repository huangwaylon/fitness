// The paired devices (src/device.ts; docs/finance.md "Paired devices"): a redeemed pairing code hands out a signed
// device token, never the member's key; the Worker's gate checks its signature, the record whether it is still paired.
import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { apiRoute, type StoreRoom } from '../src/storeRoute.ts';
import { apiWithMeta } from '../src/reqMeta.ts';
import { DEV_MAX, deviceOf, deviceToken } from '../src/device.ts';
import { hmacHex } from '../src/sha256.ts';
import { memSql } from './sqlite.ts';

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const KEY_C = 'c'.repeat(64);
const KEYS = { KEY_A, KEY_B, KEY_C };
const T0 = Date.parse('2026-11-28T03:00:00.000Z');
const DAY = 86_400_000;

let now: number;
let keys: { KEY_A: string; KEY_B: string; KEY_C: string };
let store: StoreCore;
let db: ReturnType<typeof memSql>;
let logged: [string, Record<string, unknown>][];
beforeEach(() => {
  now = T0;
  keys = { ...KEYS };
  logged = [];
  db = memSql();
  store = new StoreCore({ sql: db.sql, tx: db.tx, keys, now: () => now, notify: () => {}, log: (e, d) => logged.push([e, d]) });
});
const call = (key: string | undefined, action: string, extra: object = {}) => store.handle({ ...(key ? { key } : {}), action, ...extra }, 100) as Record<string, any>;
/** A device of `who` paired by a code (the redeem's reply). */
const pair = (who: 'A' | 'B', label = 'iPhone · お金') => call(undefined, 'pairredeem', { code: call(who === 'A' ? KEY_A : KEY_B, 'paircode').code, label });
const flip = (s: string, i: number) => s.slice(0, i) + (s[i] === '0' ? '1' : '0') + s.slice(i + 1);
const rows = () => db.sql.exec<{ id: string; who: string; label: string; seen: string }>('SELECT id, who, label, seen FROM fin_dev').toArray();

describe('the token', () => {
  it('HMAC-SHA256 as node’s (and WebCrypto’s)', () => {
    for (const [k, m] of [['k', ''], [KEY_A, 'island-device.A.0123'], ['x'.repeat(100), 'ペア']]) expect(hmacHex(k, m)).toBe(createHmac('sha256', k).update(m).digest('hex'));
  });

  it('verifies; any change to who, id or MAC, or another key’s MAC, fails', () => {
    const id = '0123456789abcdef01234567';
    const t = deviceToken(KEYS, 'A', id)!;
    expect(t).toMatch(/^d1a[0-9a-f]{88}$/);
    expect(deviceOf(t, KEYS)).toEqual({ who: 'A', id });
    expect(deviceOf(t.toUpperCase(), KEYS)).toEqual({ who: 'A', id });
    for (const i of [3, 20, 30, 90]) expect(deviceOf(flip(t, i), KEYS), String(i)).toBeNull();
    expect(deviceOf(`d1b${t.slice(3)}`, KEYS)).toBeNull();
    expect(deviceOf(`d1c${t.slice(3)}`, KEYS)).toBeNull();
    // signed under another key (the guest's, B's): not A's
    expect(deviceOf(`d1a${id}${hmacHex(KEY_C, `island-device.A.${id}`)}`, KEYS)).toBeNull();
    expect(deviceOf(`d1a${id}${hmacHex(KEY_B, `island-device.A.${id}`)}`, KEYS)).toBeNull();
    // no key set: none verifies, none is made
    expect(deviceOf(t, { KEY_B })).toBeNull();
    expect(deviceToken({ KEY_B }, 'A', id)).toBeNull();
  });
});

describe('the record', () => {
  it('a redeem hands out a device token (never the key) that is its member’s, exactly', () => {
    const r = pair('A');
    expect(r).toMatchObject({ ok: true, me: 'A', dev: expect.stringMatching(/^[0-9a-f]{24}$/) });
    expect(JSON.stringify(r)).not.toContain(KEY_A);
    expect(call(r.key, 'whoami')).toMatchObject({ ok: true, me: 'A' });
    expect(call(r.key, 'snapshot', { kinds: 'fin' })).toMatchObject({ ok: true, me: 'A' });
    expect(call(r.key, 'event', { id: 'd1', type: 'fin_e', data: { id: 'e1', k: 'x', d: '2026-11-28', amt: 100, payer: 'A', ps: 5000, desc: '', cat: 'Dining' } })).toMatchObject({ ok: true });
    expect(db.sql.exec<{ person: string }>("SELECT person FROM events WHERE id = 'd1'").toArray()[0].person).toBe('A');
    expect(rows()).toEqual([{ id: r.dev, who: 'A', label: 'iPhone · お金', seen: '2026-11-28' }]);
  });

  it('tampered, the other member’s, or never paired: unauthorized', () => {
    const r = pair('B');
    expect(call(flip(r.key, 50), 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
    expect(call(`d1a${r.key.slice(3)}`, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
    // well signed, but no row (never paired)
    expect(call(deviceToken(KEYS, 'A', '0'.repeat(24))!, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
  });

  it('revoked: refused from the next request; by the other member, or by itself (no id)', () => {
    const a1 = pair('A'), a2 = pair('A'), b1 = pair('B');
    expect(call(a1.key, 'whoami')).toMatchObject({ ok: true });
    expect(call(KEY_B, 'devrevoke', { id: a1.dev })).toEqual({ ok: true });
    expect(call(a1.key, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
    expect(call(a2.key, 'whoami')).toMatchObject({ ok: true, me: 'A' });
    expect(call(b1.key, 'devrevoke')).toEqual({ ok: true });
    expect(call(b1.key, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
    expect(call(KEY_A, 'devrevoke', { id: a1.dev })).toEqual({ ok: false, error: 'forbidden', detail: 'unknown' });
    expect(call(KEY_A, 'devrevoke', { id: 'x' })).toEqual({ ok: false, error: 'bad_request' });
    // (a fresh object, its memory gone: the row decides)
    const again = new StoreCore({ sql: db.sql, tx: db.tx, keys, now: () => now, notify: () => {} });
    expect(again.handle({ key: a1.key, action: 'whoami' }, 100)).toEqual({ ok: false, error: 'unauthorized' });
    expect(again.handle({ key: a2.key, action: 'whoami' }, 100)).toMatchObject({ ok: true });
    expect(logged.filter(([e]) => e === 'fin.dev').map(([, d]) => d)).toEqual([{ op: 'revoke', ok: true, self: false }, { op: 'revoke', ok: true, self: true }, { op: 'revoke', ok: false, self: false }]);
  });

  it('the guest can’t mint, list or revoke; a guest-shaped token is nobody’s', () => {
    const a1 = pair('A');
    expect(call(KEY_C, 'paircode')).toMatchObject({ ok: false, error: 'forbidden' });
    expect(call(KEY_C, 'devices')).toMatchObject({ ok: false, error: 'forbidden' });
    expect(call(KEY_C, 'devrevoke', { id: a1.dev })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(call(`d1c${a1.dev}${hmacHex(KEY_C, `island-device.G.${a1.dev}`)}`, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
    expect(call(a1.key, 'whoami')).toMatchObject({ ok: true });
  });

  it('the list: label, made, last seen (a Tokyo date, written once a day), `self` the asking device', () => {
    const a1 = pair('A', ' My\nPhone\u0000 '.padEnd(80, 'x'));
    now += 60_000;
    const b1 = pair('B', '');
    const list = call(a1.key, 'devices');
    expect(list.self).toBe(a1.dev);
    expect(list.devices.map((d: { who: string }) => d.who)).toEqual(['B', 'A']);
    expect(list.devices[1]).toEqual({ id: a1.dev, who: 'A', label: 'My Phone ' + 'x'.repeat(31), made: T0, seen: '2026-11-28' });
    expect(list.devices[0].label).toBe('device');
    expect(call(KEY_A, 'devices').self).toBeUndefined();
    // seen: written the next day on its first request
    now = T0 + DAY;
    call(b1.key, 'whoami');
    expect(rows().filter((r) => r.seen === '2026-11-29').map((r) => r.id)).toEqual([b1.dev]);
  });

  it('a member has DEV_MAX at most (the code kept); a key rotated ends its devices', () => {
    for (let i = 0; i < DEV_MAX; i++) expect(pair('A')).toMatchObject({ ok: true });
    const code = call(KEY_A, 'paircode').code;
    expect(call(undefined, 'pairredeem', { code })).toEqual({ ok: false, error: 'busy', detail: 'devices' });
    expect(db.sql.exec('SELECT h FROM fin_pair').toArray()).toHaveLength(1);
    const b1 = pair('B');
    expect(call(b1.key, 'whoami')).toMatchObject({ ok: true });
    keys.KEY_B = 'd'.repeat(64);
    expect(call(b1.key, 'whoami')).toEqual({ ok: false, error: 'unauthorized' });
  });
});

describe('the Worker’s gate', () => {
  const req = (body: object) => new Request('https://relay.example/api', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain' } });
  let reached: number;
  const room: StoreRoom = { apiMeta: (text) => (reached++, apiWithMeta(store, text, (k) => store.whoOf(k))), adminSigned: () => ({ status: 404, body: '' }) };
  const send = async (body: object) => (await apiRoute(req(body), '', () => room, undefined, KEYS)).json() as Promise<Record<string, any>>;
  beforeEach(() => void (reached = 0));

  it('passes a signed token on (the record refuses it once revoked); a tampered one never reaches the record', async () => {
    const a1 = pair('A');
    expect(await send({ key: a1.key, action: 'whoami' })).toMatchObject({ ok: true, me: 'A' });
    expect(reached).toBe(1);
    expect(await send({ key: flip(a1.key, 60), action: 'whoami' })).toEqual({ ok: false, error: 'unauthorized' });
    expect(reached).toBe(1);
    call(KEY_A, 'devrevoke', { id: a1.dev });
    expect(await send({ key: a1.key, action: 'whoami' })).toEqual({ ok: false, error: 'unauthorized' });
  });

  it('the guest’s key asking for the devices or a revoke: refused before the record', async () => {
    expect(await send({ key: KEY_C, action: 'devices' })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await send({ key: KEY_C, action: 'devrevoke', id: '0'.repeat(24) })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(reached).toBe(0);
  });
});
