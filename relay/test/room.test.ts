import { beforeEach, describe, expect, it } from 'vitest';
import { CLOSE, HB_PING, HB_PONG, MAX_BYTES, SERVER_BYTES, dayStart, parseServer, tokyoDayNum, type ServerMsg, type Wx } from '../../app/src/lib/contract/live-protocol.ts';
import { WORLD_X, WORLD_Z } from '../../app/src/lib/contract/layout.ts';
/** The 20 × 156 grid's last land row, its last column's middle (app/src/lib/layout/grid.ts tileMid(19, 154): the grid's
 *  last row is its ring of sea) and its last chunk row. */
const LAST_LAND: [number, number] = [495, 4545];
const LAST_CHUNK_ROW = 19;
import { HELLO_MS, MAX_PENDING, RING_MAX, RoomCore, SILENT_MS, type Held, type Meta, type RoomIO } from '../src/room.ts';

const KEY_A = 'a1'.repeat(16);
const KEY_B = 'b2'.repeat(16);
const KEY_C = 'c3'.repeat(16);

class FakeSock {
  /** What it heard, a `replay`'s changes each in its place (`raw`: as sent). */
  sent: ServerMsg[] = [];
  raw: ServerMsg[] = [];
  /** Each message's text as it went. */
  texts: string[] = [];
  closed: { code?: number; reason?: string } | null = null;
  meta: Meta | null = null;
  send(d: string) {
    if (this.closed) throw new Error('closed');
    this.texts.push(d);
    const m = JSON.parse(d) as ServerMsg;
    this.raw.push(m);
    if (m.kind === 'replay') this.sent.push(...(m.es as ServerMsg[]));
    else this.sent.push(m);
  }
  close(code?: number, reason?: string) {
    this.closed = { code, reason };
  }
  kinds() {
    return this.sent.map((m) => m.kind);
  }
}

let now = 1_000_000;
/** A decor op's own time (the sender's ms, as the record's parsers take it: contract/ops.ts isMs), apart from the room's
 *  test clock. */
const OP_AT = 1.79e12;
let socks: FakeSock[];
let saved: unknown[];
let held: Held = {};
let room: RoomCore<FakeSock>;

function io(): RoomIO<FakeSock> {
  return {
    sockets: () => socks.filter((s) => !s.closed),
    meta: (s) => s.meta,
    setMeta: (s, m) => void (s.meta = m),
    keys: { KEY_A, KEY_B, KEY_C },
    now: () => now,
    save: (r) => void saved.push(structuredClone(r)),
    hold: (h) => void (held = structuredClone(h))
  };
}

function join(key?: string, since?: number): FakeSock {
  const s = new FakeSock();
  socks.push(s);
  room.open(s);
  if (key) room.message(s, JSON.stringify({ v: 3, kind: 'hello', key, ...(since !== undefined ? { since } : {}) }));
  return s;
}

const say = (s: FakeSock, m: object) => room.message(s, JSON.stringify({ v: 3, ...m }));
const bye = (s: FakeSock) => {
  s.close();
  room.close(s);
};

beforeEach(() => {
  now = 1_000_000;
  socks = [];
  saved = [];
  held = {};
  room = new RoomCore(io());
});

describe('the island room', () => {
  it('welcomes a known key, says whether the partner is here and tells the partner', () => {
    const a = join(KEY_A);
    expect(a.sent).toEqual([{ v: 3, kind: 'welcome', me: 'A', peer: false, t: now, here: [], hb: true }]);
    const b = join(KEY_B);
    expect(b.sent[0]).toMatchObject({ kind: 'welcome', me: 'B', peer: true, here: ['A'] });
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'presence', who: 'B', on: true, t: now });
  });

  it('closes an unknown key, and anything before hello', () => {
    const x = join('d4'.repeat(16));
    expect(x.closed?.code).toBe(CLOSE.unauthorized);
    const y = join();
    say(y, { kind: 'act', act: 'tap' });
    expect(y.closed?.code).toBe(CLOSE.unauthorized);
    const z = join();
    room.message(z, 'not json');
    expect(z.closed?.code).toBe(CLOSE.unauthorized);
  });

  it('relays an intent to the other person only, stamped with who and the relay clock', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    now += 5;
    say(a, { kind: 'act', act: 'rock', who: 'B', t: 1 });
    expect(b.sent).toEqual([{ v: 3, kind: 'act', act: 'rock', who: 'A', t: now }]);
    expect(a.sent).toEqual([]);
  });

  it('drops a malformed intent from a known person without closing', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'act', act: 'explode' });
    say(a, { kind: 'emote', emote: 'glee' }); // (gone with v1)
    expect(b.sent).toEqual([]);
    expect(a.closed).toBeNull();
  });

  it('refuses a malformed numbered intent with its ack (ok: false), so the phone lets it go rather than resending it all day', () => {
    // 2026-11-05 client review: dropped silently, the phone resent it on every reconnect until midnight
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    say(a, { kind: 'act', act: 'explode', c: 7 });
    say(a, { kind: 'walk', to: 'no such node!!', c: 8 });
    expect(a.sent).toEqual([
      { v: 3, kind: 'ack', c: 7, t: expect.any(Number), ok: false },
      { v: 3, kind: 'ack', c: 8, t: expect.any(Number), ok: false }
    ]);
    expect(b.sent).toEqual([]);
    // a number that isn't one, or no number: nothing to ack
    say(a, { kind: 'act', act: 'explode', c: -1 });
    say(a, { kind: 'act', act: 'explode' });
    room.message(a, '{"kind":');
    expect(a.sent).toHaveLength(2);
    expect(a.closed).toBeNull();
  });

  it('closes an unknown version before or after the hello with a reason that says so', () => {
    const x = new FakeSock();
    socks.push(x);
    room.open(x);
    room.message(x, JSON.stringify({ v: 4, kind: 'hello', key: KEY_A }));
    expect(x.closed).toEqual({ code: CLOSE.version, reason: 'protocol version 4 unsupported (relay speaks 3)' });
    // v1 and v2 too (2026-11-05: every phone speaks v3)
    for (const v of [1, 2]) {
      const old = join();
      room.message(old, JSON.stringify({ v, kind: 'hello', key: KEY_B }));
      expect(old.closed?.code, `v${v}`).toBe(CLOSE.version);
    }
    const a = join(KEY_A);
    room.message(a, JSON.stringify({ v: 2, kind: 'act', act: 'tap' }));
    expect(a.closed?.code).toBe(CLOSE.version);
  });

  it('answers the heartbeat with its fixed answer, as the runtime’s auto-response does: any socket, never the bucket', () => {
    const raw: string[] = [];
    const x = join();
    x.send = (d: string) => void raw.push(d);
    room.message(x, HB_PING);
    expect(raw).toEqual([HB_PONG]);
    expect(x.closed).toBeNull(); // (before its hello too)
    const a = join(KEY_A), b = join(KEY_B);
    const got: string[] = [];
    a.send = (d: string) => void got.push(d);
    for (let i = 0; i < 30; i++) room.message(a, HB_PING);
    expect(got).toEqual(Array(30).fill(HB_PONG));
    b.sent = [];
    say(a, { kind: 'act', act: 'rock' }); // the bucket untouched by them
    expect(b.kinds()).toEqual(['act']);
    // a lookalike isn't it (the runtime matches exactly): a malformed intent, dropped
    got.length = 0;
    room.message(a, '{"kind":"hb","v":3}');
    expect(got).toEqual([]);
    expect(parseServer(HB_PONG)).toEqual({ v: 3, kind: 'hb', t: 0 });
  });

  it('answers a ping with the relay time, to the sender only', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'ping', c: 42 });
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'pong', c: 42, t: now });
    expect(b.sent).toEqual([]);
  });

  it('is a no-op when the partner is away (world events are still kept)', () => {
    const a = join(KEY_A);
    say(a, { kind: 'act', act: 'tap' });
    say(a, { kind: 'world', op: 'watered', id: 'fl3' });
    expect(a.kinds()).toEqual(['welcome']);
    expect(saved).toHaveLength(1);
  });

  it('rate-limits a connection to a burst of 20 and drops the rest', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    for (let i = 0; i < 40; i++) say(a, { kind: 'act', act: 'tap' });
    expect(b.sent).toHaveLength(19); // the hello spent one token
    now += 1000;
    for (let i = 0; i < 40; i++) say(a, { kind: 'act', act: 'tap' });
    expect(b.sent).toHaveLength(39);
    expect(a.closed).toBeNull();
  });

  it('a numbered intent over the limit hears `busy {c}` (never kept, relayed or acked); a ping and a got never wait', () => {
    // 2026-11-05 review: a numbered intent dropped by the bucket was silent: its phone waited for an ack until the next
    // reconnect. `busy` is its own kind, so a phone that doesn't know it ignores it and keeps the intent as before.
    const a = join(KEY_A, 0);
    const b = join(KEY_B, 0);
    for (let i = 0; i < 19; i++) say(a, { kind: 'act', act: 'tap' });
    a.sent = [];
    b.sent = [];
    say(a, { kind: 'world', op: 'watered', id: 'fl1', c: 5 });
    say(a, { kind: 'act', act: 'tap' }); // unnumbered: dropped, as before
    expect(a.sent).toEqual([{ v: 3, kind: 'busy', c: 5, t: now }]);
    expect(parseServer(JSON.stringify(a.raw.at(-1)))).toEqual({ v: 3, kind: 'busy', c: 5, t: now });
    expect(b.sent).toEqual([]);
    expect(saved).toEqual([]);
    say(a, { kind: 'ping', c: now - 3 });
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'pong', c: now - 3, t: now });
    // its resend once the bucket has room is taken
    now += 100;
    say(a, { kind: 'world', op: 'watered', id: 'fl1', c: 5 });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 5, ok: true });
  });

  it('replays the day’s world after `since` to a reconnecting phone, in order, mine too', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    say(a, { kind: 'world', op: 'watered', id: 'fl1' });
    const t1 = (b.sent.at(-1) as { t: number }).t;
    say(a, { kind: 'world', op: 'wished', id: '2026-11-01' }); // same ms: still a later t
    say(b, { kind: 'world', op: 'watered', id: 'fl2' });
    say(a, { kind: 'act', act: 'tap' }); // presence only: not kept
    bye(b);
    const b2 = join(KEY_B, t1);
    expect(b2.raw.map((m) => m.kind)).toEqual(['welcome', 'replay']);
    expect(b2.sent.slice(1)).toMatchObject([{ op: 'wished', who: 'A' }, { op: 'watered', id: 'fl2', who: 'B' }]);
    expect((b2.sent[1] as { t: number }).t).toBeGreaterThan(t1);
    const b3 = join(KEY_B); // no since: nothing replayed
    expect(b3.kinds()).toEqual(['welcome']);
  });

  it('keeps today’s last 400 world events (Tokyo’s day), across a restart', () => {
    const a = join(KEY_A);
    for (let i = 0; i < RING_MAX + 10; i++) {
      now += 100;
      say(a, { kind: 'world', op: 'watered', id: `w${i}` });
    }
    const ring = saved.at(-1) as { id: string; t: number }[];
    expect(ring).toHaveLength(RING_MAX);
    expect(ring[0].id).toBe('w10');
    // a hibernation wake rebuilds the room from storage
    room = new RoomCore(io(), { ring: saved.at(-1) as never });
    const b = join(KEY_B, 0);
    expect(b.sent.filter((m) => m.kind === 'world')).toHaveLength(RING_MAX);
    // Tokyo midnight: a new day's world starts empty (1970-01-01 15:00 UTC)
    now = 15 * 3600_000;
    const b2 = join(KEY_B, 0);
    expect(b2.sent.filter((m) => m.kind === 'world')).toHaveLength(0);
  });

  it('a second connection of the same person replaces the first, without a presence flicker, but the partner hears they are back (re)', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    const a2 = join(KEY_A);
    expect(a.closed?.code).toBe(CLOSE.replaced);
    room.close(a); // its close event arrives later
    // never off: only `re`, so B's page says where it is again to A's new page (2026-11-22)
    expect(b.sent).toEqual([{ v: 3, kind: 'presence', who: 'A', on: true, t: now, re: true }]);
    expect(a2.sent[0]).toMatchObject({ kind: 'welcome', me: 'A', peer: true });
    say(b, { kind: 'act', act: 'tap' });
    expect(a2.sent.at(-1)).toMatchObject({ kind: 'act', who: 'B' });
  });

  it('one device, one socket: a hello with `dev` replaces only that device, and the person\'s devices hear each other\'s decor ops', () => {
    now = OP_AT; // (a decor op's at is a real time: the room checks it against its own clock)
    const hi = (key: string, dev?: string) => {
      const s = join();
      room.message(s, JSON.stringify({ v: 3, kind: 'hello', key, ...(dev ? { dev } : {}) }));
      return s;
    };
    const b = join(KEY_B);
    const phone = hi(KEY_A, 'phone1');
    b.sent = [];
    const mac = hi(KEY_A, 'mac111');
    // the phone stays; the Mac hears it's there; the partner hears only that A said hello again (re: the Mac has
    // nothing of B's yet)
    expect(phone.closed).toBeNull();
    expect(mac.sent[0]).toMatchObject({ kind: 'welcome', me: 'A', peer: true, mine: true });
    expect(phone.sent.at(-1)).toMatchObject({ kind: 'presence', who: 'A', on: true });
    expect(b.sent).toEqual([{ v: 3, kind: 'presence', who: 'A', on: true, t: now, re: true }]);
    // the Mac's editor op reaches the phone (and the partner); a presence-only intent stays off my own devices
    say(mac, { kind: 'decor', sc: 'o', id: 'o1', at: OP_AT, k: 'bench', x: 3, z: 4, f: 0 });
    expect(phone.sent.at(-1)).toMatchObject({ kind: 'decor', who: 'A', id: 'o1' });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'decor', who: 'A', id: 'o1' });
    phone.sent = [];
    say(mac, { kind: 'act', act: 'tap' });
    expect(phone.sent).toEqual([]);
    // the phone back before its old socket closed: only that one replaced
    const phone2 = hi(KEY_A, 'phone1');
    expect(phone.closed?.code).toBe(CLOSE.replaced);
    room.close(phone);
    expect(mac.closed).toBeNull();
    expect(phone2.sent[0]).toMatchObject({ kind: 'welcome', mine: true });
    // the Mac leaves: the phone hears it's alone, the partner nothing (A is still here)
    b.sent = [];
    bye(mac);
    expect(phone2.sent.at(-1)).toMatchObject({ kind: 'presence', who: 'A', on: false });
    expect(b.sent).toEqual([]);
    bye(phone2);
    expect(b.sent.at(-1)).toMatchObject({ kind: 'presence', who: 'A', on: false });
  });

  it('a hello without `dev` (a phone before it) replaces only the sockets without one, and hears nothing of my own', () => {
    const mac = join();
    room.message(mac, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'mac111' }));
    const old = join(KEY_A);
    expect(mac.closed).toBeNull();
    expect(old.sent[0]).not.toHaveProperty('mine');
    say(mac, { kind: 'decor', sc: 'o', id: 'o1', at: now, k: 'bench', x: 3, z: 4, f: 0 });
    expect(old.kinds()).toEqual(['welcome']);
    const old2 = join(KEY_A);
    expect(old.closed?.code).toBe(CLOSE.replaced);
    expect(mac.closed).toBeNull();
    expect(old2.sent[0]).toMatchObject({ kind: 'welcome' });
  });

  it('a change\'s notice carries the writer\'s session (`sid`)', () => {
    const a = join(KEY_A);
    room.notify({ what: 'event', who: 'A', at: '2026-11-09T00:00:00.000Z', rev: 'e1', sid: 'abc123' });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'changed', who: 'A', sid: 'abc123' });
    expect(parseServer(JSON.stringify(a.raw.at(-1)))).toMatchObject({ kind: 'changed', sid: 'abc123' });
  });

  it('a calm change (only events the island doesn\'t draw) says so; an ingest never', () => {
    const a = join(KEY_A);
    room.notify({ what: 'event', who: 'B', at: '2026-11-09T00:00:00.000Z', rev: 'e1', calm: true });
    expect(parseServer(JSON.stringify(a.raw.at(-1)))).toMatchObject({ kind: 'changed', who: 'B', calm: true });
    room.notify({ what: 'event', who: 'B', at: '2026-11-09T00:00:01.000Z', rev: 'e1' });
    expect(parseServer(JSON.stringify(a.raw.at(-1)))).not.toHaveProperty('calm');
  });

  it('tells the partner when the last socket of a person closes', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    bye(b);
    expect(a.sent).toEqual([{ v: 3, kind: 'presence', who: 'B', on: false, t: now }]);
    room.close(b); // a repeated close says nothing more
    expect(a.sent).toHaveLength(1);
  });

  it('keeps when each person left, for the welcome: the partner gone, my own last socket; back, forgotten', () => {
    const gone: unknown[] = [];
    room = new RoomCore({ ...io(), saveGone: (g) => void gone.push(structuredClone(g)) });
    const a = join(KEY_A);
    expect(a.sent[0]).not.toHaveProperty('gone');
    const b = join(KEY_B);
    const left = now;
    bye(b);
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'presence', who: 'B', on: false, t: left });
    expect(gone.at(-1)).toEqual({ B: left });
    now += 60_000;
    bye(a);
    now += 60_000;
    // a phone opening later hears when B left; A's own phone, when its last socket did
    const a2 = join(KEY_A);
    expect(a2.sent[0]).toMatchObject({ kind: 'welcome', here: [], gone: { A: left + 60_000, B: left } });
    expect(gone.at(-1)).toEqual({ B: left });
    // the Durable Object woke again: the same
    room = new RoomCore(io(), { gone: gone.at(-1) as never });
    socks = [];
    const b2 = join(KEY_B);
    expect(b2.sent[0]).toMatchObject({ kind: 'welcome', gone: { B: left } });
    const a3 = join(KEY_A);
    expect(a3.sent[0]).toMatchObject({ kind: 'welcome', here: ['B'] });
    expect(a3.sent[0]).not.toHaveProperty('gone');
  });

  it('a slow phone (a 5 s round trip, a long task at boot) still gets in: its hello is waited for 12 s', () => {
    // 2026-11-05 client review: at 3 s, a 3.2 s RTT never connected (every hello closed 4003)
    const s = join();
    now += 5000;
    expect(room.sweep()).not.toBeNull();
    expect(s.closed).toBeNull();
    say(s, { kind: 'hello', key: KEY_A });
    expect(s.sent[0]).toMatchObject({ kind: 'welcome', me: 'A' });
  });

  it('closes sockets that never say hello within 12 s and says when to look again', () => {
    const quiet = join();
    now += 1000;
    const later = join();
    const a = join(KEY_A);
    expect(HELLO_MS).toBe(12_000);
    expect(room.sweep()).toBe(now - 1000 + HELLO_MS);
    now += HELLO_MS - 1000;
    expect(room.sweep()).toBe(now + 1000);
    expect(quiet.closed?.code).toBe(CLOSE.timeout);
    expect(later.closed).toBeNull();
    now += 1000;
    expect(room.sweep()).toBeNull();
    expect(later.closed?.code).toBe(CLOSE.timeout);
    expect(a.closed).toBeNull();
  });

  it('relays a saved nudge to the partner only', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    say(b, { kind: 'saved' });
    expect(a.sent).toEqual([{ v: 3, kind: 'saved', who: 'B', t: now }]);
    expect(b.kinds()).toEqual(['welcome']);
  });

  it('passes a sheet change to every connected person, the writer too, never to a socket before its hello', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    const quiet = join();
    a.sent = [];
    b.sent = [];
    const n = { what: 'ingest', who: 'A', at: '2026-11-01T01:02:03.456Z', rev: 'r1' } as const;
    expect(room.notify(n)).toBe(2);
    const m = { v: 3, kind: 'changed', ...n, t: now };
    expect(a.sent).toEqual([m]);
    expect(b.sent).toEqual([m]);
    expect(quiet.sent).toEqual([]);
    bye(a);
    bye(b);
    expect(room.notify(n)).toBe(0); // nobody there: a no-op
  });

  it('never tells the guest of a member’s からだ-only ingest: events’, activity ingests’ and a new epoch’s notices, and its welcome’s mark is theirs', () => {
    // 2026-11-05 client review: `changed {what: 'ingest', who, at}` told the guest when each Shortcut ran, and its
    // snapshot (no からだ rows) could never reach the ingest's mark
    const a = join(KEY_A), g = join(KEY_C);
    a.sent = [];
    g.sent = [];
    const ing = { what: 'ingest', who: 'B', at: '2026-11-01T01:02:03.456Z', rev: 'e1' } as const;
    const ev = { what: 'event', who: 'A', at: '2026-11-01T01:00:00.000Z', rev: 'e1' } as const;
    room.notify(ev);
    room.notify(ing);
    expect(a.kinds()).toEqual(['changed', 'changed']);
    expect(g.sent).toEqual([{ v: 3, kind: 'changed', ...ev, t: now }]);
    // an ingest that brought activity rows (the trees, today's ベル: the guest's too), the record says so
    room.notify({ ...ing, at: '2026-11-01T01:30:00.000Z' }, true);
    expect(g.sent.at(-1)).toMatchObject({ kind: 'changed', what: 'ingest', at: '2026-11-01T01:30:00.000Z' });
    // a new epoch (the admin's, sent as `ingest`) it hears
    room.notify({ ...ing, at: '2026-11-01T02:00:00.000Z', rev: 'e2' });
    expect(g.sent.at(-1)).toMatchObject({ kind: 'changed', rev: 'e2' });
    // the welcomes: a member's mark is the record's last change, the guest's the last it may hear of
    bye(g);
    room.notify({ ...ing, at: '2026-11-01T03:00:00.000Z', rev: 'e2' });
    expect(join(KEY_B).sent[0]).toMatchObject({ kind: 'welcome', rec: { at: '2026-11-01T03:00:00.000Z', rev: 'e2' } });
    expect(join(KEY_C).sent[0]).toMatchObject({ kind: 'welcome', rec: { at: '2026-11-01T02:00:00.000Z', rev: 'e2' } });
  });

  it('a welcome carries the record’s last change it heard of (kept across restarts), so a phone that has it needn’t fetch', () => {
    const marks: unknown[] = [];
    room = new RoomCore({ ...io(), saveRec: (r, g) => void marks.push([r, g]) });
    expect(join(KEY_A).sent[0]).not.toHaveProperty('rec');
    room.notify({ what: 'ingest', who: 'A', at: '2026-11-01T01:02:03.456Z', rev: 'e1' });
    room.notify({ what: 'event', who: 'B', at: '2026-11-01T01:00:00.000Z', rev: 'e1' }); // an older copy, late (the guest's first)
    // one write a notify, both marks in it
    expect(marks).toEqual([[{ at: '2026-11-01T01:02:03.456Z', rev: 'e1' }, null], [{ at: '2026-11-01T01:02:03.456Z', rev: 'e1' }, { at: '2026-11-01T01:00:00.000Z', rev: 'e1' }]]);
    expect(join(KEY_B).sent[0]).toEqual({ v: 3, kind: 'welcome', me: 'B', peer: true, t: now, rec: { at: '2026-11-01T01:02:03.456Z', rev: 'e1' }, here: ['A'], hb: true });
    room = new RoomCore(io(), { rec: { at: '2026-11-01T01:02:03.456Z', rev: 'e1' } });
    socks = [];
    expect(join(KEY_A).sent[0]).toMatchObject({ kind: 'welcome', rec: { at: '2026-11-01T01:02:03.456Z', rev: 'e1' } });
  });

  it('a ticketed socket (its key proved at the Worker) is never let go to make room, and its hello must be its person’s', () => {
    const t = new FakeSock();
    socks.push(t);
    room.open(t, 'A');
    for (let i = 0; i < 8; i++) {
      now += 10;
      room.makeRoom();
      join();
    }
    expect(t.closed).toBeNull();
    say(t, { kind: 'hello', key: KEY_A });
    expect(t.sent[0]).toMatchObject({ kind: 'welcome', me: 'A' });
    // another's key on a ticket's socket: refused
    const u = new FakeSock();
    socks.push(u);
    room.open(u, 'B');
    say(u, { kind: 'hello', key: KEY_A });
    expect(u.closed).toEqual({ code: CLOSE.unauthorized, reason: "not the ticket's" });
    // it still says hello in time like any
    const late = new FakeSock();
    socks.push(late);
    room.open(late, 'G');
    now += HELLO_MS;
    room.sweep();
    expect(late.closed?.code).toBe(CLOSE.timeout);
  });

  it('silent sockets never lock the phones out: at most 4 wait for their hello, the oldest let go for a new one', () => {
    // 2026-11-05 review: 8 sockets that never said hello filled the room (MAX 8 counted them) and both phones got 503
    const enter = (key?: string) => {
      room.makeRoom();
      return join(key);
    };
    const silent: FakeSock[] = [];
    for (let i = 0; i < 8; i++) {
      now += 10;
      silent.push(enter());
    }
    expect(silent.filter((s) => !s.closed)).toHaveLength(MAX_PENDING);
    expect(silent.slice(0, 4).every((s) => s.closed?.code === CLOSE.timeout)).toBe(true);
    // a hello on a socket already let go (it was closing) is no welcome
    silent[0].closed = null;
    say(silent[0], { kind: 'hello', key: KEY_A });
    expect(silent[0].sent).toEqual([]);
    silent[0].closed = { code: CLOSE.timeout };
    const a = enter(KEY_A), b = enter(KEY_B), g = enter(KEY_C);
    expect(a.sent[0]).toMatchObject({ kind: 'welcome', me: 'A' });
    expect(b.sent[0]).toMatchObject({ kind: 'welcome', me: 'B', peer: true });
    expect(g.sent[0]).toMatchObject({ kind: 'welcome', me: 'G' });
    // more silent ones push out only silent ones, never a welcomed socket
    for (let i = 0; i < 6; i++) enter();
    expect([a, b, g].every((s) => s.closed === null)).toBe(true);
    expect(socks.filter((s) => !s.closed && !s.meta?.who)).toHaveLength(MAX_PENDING);
  });

  it('a phrase (`say`) goes live to the partner, cleaned, at most one a second, and is never kept', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'say', text: '  が\nんば‮ろう\u0000！ ', extra: '<b>' });
    expect(b.sent).toEqual([{ v: 3, kind: 'say', text: 'が んばろう！', who: 'A', t: expect.any(Number) }]);
    now += 500;
    say(a, { kind: 'say', text: 'too soon' });
    say(a, { kind: 'say', text: 'x'.repeat(40) });
    expect(b.sent).toHaveLength(1);
    now += 600;
    say(a, { kind: 'say', text: 'x'.repeat(40) });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'say', text: 'x'.repeat(20) });
    say(a, { kind: 'say', text: ' \n ' }); // nothing left: dropped
    now += 1000;
    say(a, { kind: 'say', text: '​' });
    expect(b.sent).toHaveLength(2);
    // where it was said (a home's room), passed on for the phones to show it only in the same place
    now += 1000;
    say(a, { kind: 'say', text: 'おじゃまします', sc: 'u' });
    expect(b.sent.at(-1)).toEqual({ v: 3, kind: 'say', text: 'おじゃまします', sc: 'u', who: 'A', t: expect.any(Number) });
    now += 1000;
    say(a, { kind: 'say', text: 'どこ？', sc: 'island' }); // an unknown place: dropped
    expect(b.sent).toHaveLength(3);
    expect(saved).toEqual([]);
    expect(a.closed).toBeNull();
    // a phone opening later hears none of it
    expect(join(KEY_B, 0).kinds()).not.toContain('say');
  });

  it('a snowball (`snow`) goes live to the others, one a person each 700 ms, never at oneself, and is never kept', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'snow', to: 'B', s: 1000, extra: 1 });
    expect(b.sent).toEqual([{ v: 3, kind: 'snow', to: 'B', s: 1000, who: 'A', t: expect.any(Number) }]);
    now += 300;
    say(a, { kind: 'snow', to: 'vis', s: 1300 }); // too soon
    now += 500;
    say(a, { kind: 'snow', to: 'A', s: 1800 }); // at myself
    say(a, { kind: 'snow', to: 'kk', s: 1800 }); // nobody: refused
    say(a, { kind: 'snow', to: 'vis', s: 1800 });
    expect(b.sent.map((m) => (m as { to: string }).to)).toEqual(['B', 'vis']);
    expect(saved).toEqual([]);
    expect(a.closed).toBeNull();
    expect(join(KEY_B, 0).kinds()).not.toContain('snow');
  });

  it('relays walks only to points within the world plan', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    // the island's last land row (the long island's back, 2026-11-10)
    const last = LAST_LAND;
    say(a, { kind: 'walk', to: [-230, 2500] });
    say(a, { kind: 'walk', to: last });
    say(a, { kind: 'walk', to: 'bridgeStoneN' });
    say(a, { kind: 'walk', to: [WORLD_X[1] + 1, 0] });
    say(a, { kind: 'walk', to: [0, WORLD_Z[1] + 1] });
    say(a, { kind: 'walk', to: [0, -461] });
    say(a, { kind: 'walk', to: [1.5, 2] });
    expect(b.sent.map((m) => (m as { to: unknown }).to)).toEqual([[-230, 2500], last, 'bridgeStoneN']);
    expect(a.closed).toBeNull();
  });

  it('relays the layout\'s ops and drags at the grid\'s far end (its last row and chunk)', () => {
    now = OP_AT; // (a decor op's at is a real time: the room checks it against its own clock)
    const a = join(KEY_A);
    const b = join(KEY_B);
    b.sent = [];
    const [x, z] = LAST_LAND;
    say(a, { kind: 'decor', sc: 'o', id: 'o1', at: OP_AT, k: 'bench', x: 19, z: 155, f: 0 });
    say(a, { kind: 'decor', sc: 'c', id: `c2x${LAST_CHUNK_ROW}`, at: OP_AT, g: '4'.repeat(64) });
    say(a, { kind: 'drag', sc: 'o', id: 'o1', x, z, f: 0 });
    expect(b.sent.map((m) => m.kind)).toEqual(['decor', 'decor', 'drag']);
    expect(b.sent[1]).toMatchObject({ sc: 'c', id: 'c2x19' });
  });
});

describe('ghosts (a phone gone without closing its socket: relay review O2)', () => {
  /** When the runtime last answered each socket's heartbeat (the auto-response: the room never hears it). */
  let beats: Map<FakeSock, number>;
  beforeEach(() => {
    beats = new Map();
    room = new RoomCore({ ...io(), heardAt: (s) => beats.get(s) ?? null });
  });
  /** A phone whose hello says `beat` (it sends something whenever it has sent nothing for 20 s). */
  const beating = (key: string) => {
    const s = new FakeSock();
    socks.push(s);
    room.open(s);
    room.message(s, JSON.stringify({ v: 3, kind: 'hello', key, beat: true }));
    return s;
  };

  it('a beating phone silent SILENT_MS (45 s: two beats missed) is closed and gone; one that beats stays; nothing is sent to ask', () => {
    const a = beating(KEY_A), b = beating(KEY_B);
    expect(room.sweepSilent()).toBe(now + SILENT_MS);
    a.sent = [];
    b.sent = [];
    for (let i = 0; i < 3; i++) {
      now += 20_000;
      beats.set(a, now); // A's heartbeats, answered by the runtime
      room.sweepSilent();
    }
    expect(a.closed).toBeNull();
    expect(b.closed).toEqual({ code: CLOSE.timeout, reason: 'silent' });
    // no probe, only B gone, since its last beat (its hello, 60 s ago): the partner's grace runs from then, not from the
    // sweep
    expect(a.sent).toEqual([{ v: 3, kind: 'presence', who: 'B', on: false, t: now - 60_000 }]);
    expect(join(KEY_C).sent[0]).toMatchObject({ kind: 'welcome', here: ['A'] });
  });

  it('the sweep follows SILENT_MS: a ghost is out within 45 s and a few, not 60 + 30 (2026-11-22)', () => {
    expect(SILENT_MS).toBe(45_000);
    const a = beating(KEY_A), b = beating(KEY_B);
    // the next look: when the first may be a ghost
    expect(room.sweepSilent()).toBe(now + SILENT_MS);
    // B heard from 30 s in (a message): the look after the first lands on B's own 45 s, not 30 s further
    now += 30_000;
    say(b, { kind: 'act', act: 'tap' });
    beats.set(a, now);
    expect(room.sweepSilent()).toBe(now + SILENT_MS);
    now += 40_000;
    beats.set(a, now);
    // B's 45 s are 5 s off: looked at then (the alarm's floor), and gone at its last message
    expect(room.sweepSilent()).toBe(now + 5_000);
    now += 5_000;
    room.sweepSilent();
    expect(b.closed).toEqual({ code: CLOSE.timeout, reason: 'silent' });
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'presence', who: 'B', on: false, t: now - SILENT_MS });
  });

  it('a phone from before `beat`, only listening to the partner for 3 minutes (so never pinging), is never closed', () => {
    // the lead's check (2026-11-05): such a phone pings only when it heard nothing for 20 s
    const a = join(KEY_A), b = beating(KEY_B);
    for (let i = 0; i < 18; i++) {
      now += 10_000;
      say(b, { kind: 'act', act: 'rock' }); // B taps away; A only hears
      room.sweepSilent();
    }
    expect(a.closed).toBeNull();
    expect(a.kinds().filter((k) => k === 'welcome')).toHaveLength(1);
    expect(a.kinds().filter((k) => k === 'act')).toHaveLength(18);
    expect(b.closed).toBeNull();
  });

  it('a hello sweeps the ghosts first: the newcomer never hears a ghost is here', () => {
    const b = beating(KEY_B);
    now += SILENT_MS;
    const a = join(KEY_A);
    expect(b.closed?.reason).toBe('silent');
    expect(a.sent[0]).toMatchObject({ kind: 'welcome', peer: false, here: [] });
  });

  it('none beating: nothing to watch', () => {
    join(KEY_A);
    expect(room.sweepSilent()).toBeNull();
    const x = join();
    expect(room.sweepSilent()).toBeNull(); // (a socket before its hello is the hello sweep's)
    expect(x.closed).toBeNull();
  });
});

describe('the shared world (docs/backend.md#shared-world)', () => {
  // 2026-11-01 12:00 Tokyo
  beforeEach(() => {
    now = Date.UTC(2026, 10, 1, 3);
    room = new RoomCore(io());
  });

  it('the first claim of a critter or a thing wins; a later one of the same id goes nowhere and isn’t kept', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    say(a, { kind: 'catch', what: 'sea-bass', id: 'fish:4321', at: [120, -40], how: 'rod' });
    say(b, { kind: 'catch', what: 'sea-bass', id: 'fish:4321', at: [120, -40], how: 'rod' }); // lost the race
    expect(b.sent).toEqual([{ v: 3, kind: 'catch', what: 'sea-bass', id: 'fish:4321', at: [120, -40], how: 'rod', who: 'A', t: now }]);
    expect(a.sent).toEqual([]);
    say(b, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40] });
    say(a, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40] });
    expect(a.sent.map((m) => m.kind)).toEqual(['pick']);
    expect(b.sent).toHaveLength(1);
    // a put and a pick of the same id are different claims (a present lands, then it's opened)
    say(a, { kind: 'put', id: 'p1', what: 'present', at: [200, 300] });
    say(b, { kind: 'pick', id: 'p1', what: 'present:item:froggy-chair', at: [200, 300] });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'put', id: 'p1' });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'pick', id: 'p1' });
    expect((saved.at(-1) as unknown[]).length).toBe(4);
  });

  it('a goal tree’s fruit is its owner’s to pick up alone (pickMaySend); anything else anyone’s', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    say(b, { kind: 'pick', id: 'fr:A:apple', what: 'fruit:apple', at: [150, 40] }); // A's tree: refused
    expect(a.sent).toEqual([]);
    say(a, { kind: 'pick', id: 'fr:A:apple', what: 'fruit:apple', at: [150, 40] });
    expect(b.sent.map((m) => m.kind)).toEqual(['pick']);
    say(b, { kind: 'pick', id: 'fr:B:gold', what: 'fruit:gold', at: [150, 40] });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'pick', id: 'fr:B:gold', who: 'B' });
    // a snowboy's large snowflake (contract/snow.ts): the person's own claim alone
    a.sent = [];
    say(b, { kind: 'pick', id: 'sf:A:t', what: 'large-snowflake', at: [150, 40] });
    expect(a.sent).toEqual([]);
    say(b, { kind: 'pick', id: 'sf:B:t', what: 'large-snowflake', at: [150, 40] });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'pick', id: 'sf:B:t', who: 'B' });
  });

  it('keeps the world while the partner is away, and replays it to a phone that opens later', () => {
    const a = join(KEY_A);
    say(a, { kind: 'catch', what: 'tarantula', id: 'bug:77', at: [60, 300], how: 'net' });
    say(a, { kind: 'shake', tree: 'oak-p1', drop: 'branch' });
    say(a, { kind: 'walk', to: [100, 500] });
    say(a, { kind: 'walk', to: [195, 900] }); // replaces the last
    say(a, { kind: 'act', act: 'tap' }); // not the world's
    say(a, { kind: 'catch', what: 'koi' }); // no id: nothing to claim, not kept
    const b = join(KEY_B, 0);
    expect(b.kinds()).toEqual(['welcome', 'catch', 'shake', 'walk']);
    expect(b.sent.at(-1)).toMatchObject({ kind: 'walk', to: [195, 900], who: 'A' });
    bye(b);
    const tb = (b.sent.at(-1) as { t: number }).t;
    say(a, { kind: 'pick', id: 'w3', what: 'weed' });
    const b2 = join(KEY_B, tb); // since: only what came after
    expect(b2.kinds()).toEqual(['welcome', 'pick']);
  });

  it('relays and keeps a decoration\'s set and removal, replaying them to a phone that opens later', () => {
    const T = 1_793_000_000_000;
    const a = join(KEY_A);
    say(a, { kind: 'decor', id: 'dmh1abc2a', at: T, item: 'tanuki', x: 120, z: 480, f: 1, p: T });
    say(a, { kind: 'decor', id: 'dmh1abc2a', at: T + 5, item: 'tanuki', x: 144, z: 480, f: 1, p: T });
    say(a, { kind: 'decor', id: 'dmh1abc2b', at: T + 9, rm: true });
    const b = join(KEY_B, 0);
    expect(b.sent.filter((m) => m.kind === 'decor')).toEqual([
      expect.objectContaining({ id: 'dmh1abc2a', x: 120, who: 'A' }), expect.objectContaining({ id: 'dmh1abc2a', x: 144 }), expect.objectContaining({ id: 'dmh1abc2b', rm: true })
    ]);
  });

  it('a decor op stamped over a day ahead is refused (acked false), never relayed nor kept (health A6)', () => {
    const a = join(KEY_A), b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'decor', sc: 'r', id: 'reset', at: now + 2 * 86_400_000, c: 7 });
    say(a, { kind: 'decor', id: 'dmh1abc2a', at: now + 25 * 3_600_000, item: 'tanuki', x: 120, z: 480, f: 1, p: now, c: 8 });
    expect(a.sent.filter((m) => m.kind === 'ack')).toEqual([expect.objectContaining({ c: 7, ok: false }), expect.objectContaining({ c: 8, ok: false })]);
    expect(b.sent).toEqual([]);
    // within the day: as before
    say(a, { kind: 'decor', id: 'dmh1abc2a', at: now + 23 * 3_600_000, item: 'tanuki', x: 120, z: 480, f: 1, p: now, c: 9 });
    expect(b.kinds()).toEqual(['decor']);
    expect(join(KEY_B, 0).kinds().filter((k) => k === 'decor')).toHaveLength(1);
  });

  it('the tent: its decor ops are kept with their scope; a drag and a villager inside are relayed live, never kept', () => {
    const T = 1_793_000_000_000;
    const a = join(KEY_A), b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'drag', id: 'dmh1abc2a', x: -12, z: 30, f: 0 });
    say(a, { kind: 'drag', id: 'dmh1abc2a', x: -2, z: 28, f: 0, end: true });
    say(a, { kind: 'tent', in: true, to: [-7, 22] });
    say(a, { kind: 'decor', sc: 't', id: 'dmh1abc2a', at: T, item: 'f4041', x: 3, z: 5, f: 0, p: T });
    expect(b.kinds()).toEqual(['drag', 'drag', 'tent', 'decor']);
    expect(b.sent[1]).toEqual(expect.objectContaining({ kind: 'drag', x: -2, end: true, who: 'A' }));
    // a phone opening later hears the drop, not the drag; and where A is inside, while A is here (Pres)
    const b2 = join(KEY_B, 0);
    expect(b2.sent.filter((m) => m.kind !== 'welcome' && m.kind !== 'presence')).toEqual([expect.objectContaining({ kind: 'tent', who: 'A', to: [-7, 22] }), expect.objectContaining({ kind: 'decor', sc: 't', x: 3, z: 5 })]);
  });

  it('acks an intent with its `c` (the room\'s time; refused: ok false), a resend is the same intent, a stale walk is refused', () => {
    const a = join(KEY_A), b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    say(a, { kind: 'pick', id: 'sh1', what: 'find:shell:cowrie', c: 5 });
    expect(b.kinds()).toEqual(['pick']);
    const t = (b.sent[0] as { t: number }).t;
    expect(a.sent).toEqual([{ v: 3, kind: 'ack', c: 5, t, ok: true }]);
    expect(b.sent[0]).not.toHaveProperty('c');
    // the same again (a reconnect resent it): acked again, the partner hears it once
    now += 1000;
    say(a, { kind: 'pick', id: 'sh1', what: 'find:shell:cowrie', c: 5 });
    expect(a.sent.at(-1)).toEqual({ v: 3, kind: 'ack', c: 5, t, ok: true });
    expect(b.kinds()).toEqual(['pick']);
    // B's claim of it: refused
    say(b, { kind: 'pick', id: 'sh1', what: 'find:shell:cowrie', c: 9 });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'ack', c: 9, ok: false });
    // walks: a later one replaces the kept one; an older one resent after it is refused
    say(a, { kind: 'walk', to: [100, 300], c: 7 });
    say(a, { kind: 'walk', to: [120, 300], c: 6 });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 6, ok: false });
    expect(b.sent.filter((m) => m.kind === 'walk')).toHaveLength(1);
    // an act without c: no ack
    a.sent = [];
    say(a, { kind: 'act', act: 'rock' });
    expect(a.sent).toEqual([]);
  });

  it('a walk’s number is compared on its own socket only: another device of the same person (another clock) walks on', () => {
    const b = join(KEY_B);
    // A's iPad, its clock an hour fast: its walk numbered by it
    const pad = join(KEY_A);
    say(pad, { kind: 'walk', to: [100, 300], s: now, ms: 1000, c: now + 3600_000 });
    expect(pad.sent.at(-1)).toMatchObject({ kind: 'ack', ok: true });
    // A's phone, on the right clock: its hello replaces the iPad's socket, and its walk is taken
    now += 60_000;
    const phone = join(KEY_A);
    say(phone, { kind: 'walk', to: [120, 300], s: now, ms: 1000, c: now });
    expect(phone.sent.at(-1)).toMatchObject({ kind: 'ack', ok: true });
    expect(b.sent.filter((m) => m.kind === 'walk').map((m) => (m as unknown as { to: number[] }).to)).toEqual([[100, 300], [120, 300]]);
    // on one socket the order still holds: an older number after a newer one is a late resend
    say(phone, { kind: 'walk', to: [140, 300], s: now, ms: 1000, c: now - 5 });
    expect(phone.sent.at(-1)).toMatchObject({ kind: 'ack', ok: false });
    // and a walk from another socket that set off well before the kept one (an old resend after a reconnect) too
    now += 60_000;
    const again = join(KEY_A);
    say(again, { kind: 'walk', to: [160, 300], s: now - 120_000, ms: 1000, c: now + 7200_000 });
    expect(again.sent.at(-1)).toMatchObject({ kind: 'ack', ok: false });
    say(again, { kind: 'walk', to: [180, 300], s: now - 61_000 - 2000, ms: 1000, c: 5 });
    expect(again.sent.at(-1)).toMatchObject({ kind: 'ack', ok: true });
    // the kept walk goes out as it came: no socket id, no number
    const late = join(KEY_B, 0);
    const kept = late.sent.find((m) => m.kind === 'walk' && m.who === 'A');
    expect(kept).toMatchObject({ to: [180, 300] });
    expect(kept).not.toHaveProperty('sk');
    expect(kept).not.toHaveProperty('c');
  });

  it('a numbered layout op (an editor’s save) is acked, relayed once, never kept; over the rate limit it hears `busy`', () => {
    const a = join(KEY_A), b = join(KEY_B);
    a.sent = [];
    b.sent = [];
    const op = (i: number) => ({ kind: 'decor', sc: 'o', id: `palm${i}`, at: 1_793_000_000_000 + i, k: 'palm', x: 10, z: 10 + i, f: 0, c: 100 + i });
    for (let i = 0; i < 25; i++) say(a, op(i));
    // (the hello took one of the burst of 20)
    expect(b.sent.filter((m) => m.kind === 'decor')).toHaveLength(19);
    expect(a.sent.filter((m) => m.kind === 'ack').map((m) => (m as { c: number }).c)).toEqual(Array.from({ length: 19 }, (_, i) => 100 + i));
    expect(a.sent.filter((m) => m.kind === 'busy').map((m) => (m as { c: number }).c)).toEqual([119, 120, 121, 122, 123, 124]);
    // a second later the rest go again, and one already relayed (its ack lost) is acked again, not relayed twice
    now += 1000;
    for (let i = 18; i < 25; i++) say(a, op(i));
    expect(b.sent.filter((m) => m.kind === 'decor').map((m) => (m as unknown as { id: string }).id)).toEqual(Array.from({ length: 25 }, (_, i) => `palm${i}`));
    expect(a.sent.filter((m) => m.kind === 'ack')).toHaveLength(26);
    // never in the day's world
    expect(join(KEY_B, 0).sent.some((m) => m.kind === 'decor')).toBe(false);
  });

  it('relays to the partner before it keeps (a send after a storage write waits for it)', () => {
    const order: string[] = [];
    const base = io();
    room = new RoomCore({ ...base, save: (r) => void (order.push('saved'), saved.push(r)) });
    const a = join(KEY_A), b = join(KEY_B);
    const send = b.send.bind(b);
    b.send = (d: string) => void (order.push('sent'), send(d));
    say(a, { kind: 'catch', what: 'koi', id: 'fish:1', how: 'rod' });
    expect(order).toEqual(['sent', 'saved']);
  });

  it('a walk carries the very walk: where from, the way, when it set off and how long', () => {
    const a = join(KEY_A), b = join(KEY_B);
    say(a, { kind: 'walk', to: [195, 900], from: [132, 214], via: [[160, 400], [190, 700]], s: now - 30, ms: 2400, f: 'home' });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'walk', to: [195, 900], from: [132, 214], via: [[160, 400], [190, 700]], s: now - 30, ms: 2400, f: 'home', who: 'A' });
    const n = b.sent.length;
    say(a, { kind: 'walk', to: [195, 900], via: Array.from({ length: 13 }, () => [1, 1]) });
    say(a, { kind: 'walk', to: [195, 900], ms: 60_001 });
    expect(b.sent.length).toBe(n);
  });

  it('a hello gets the day in replay messages (mine too, in order, within REPLAY_BYTES each)', () => {
    const a = join(KEY_A);
    for (let i = 0; i < 300; i++) {
      say(a, { kind: 'pick', id: `p${i}`, what: 'find:shell:cowrie', at: [150, 40], c: i + 1 });
      now += 60;
    }
    const b = join(KEY_B);
    say(b, { kind: 'walk', to: [262, 300] });
    bye(b);
    const b2 = join(KEY_B, 0);
    const replays = b2.raw.filter((m) => m.kind === 'replay') as unknown as { es: { kind: string; who: string; c?: number }[] }[];
    expect(replays.length).toBeGreaterThan(1);
    const es = replays.flatMap((r) => r.es);
    expect(es).toHaveLength(301);
    expect(es.at(-1)).toMatchObject({ kind: 'walk', who: 'B' });
    expect(es.some((e) => e.c !== undefined)).toBe(false);
    for (const r of replays) expect(JSON.stringify(r).length).toBeLessThanOrEqual(16_000);
    expect(b2.raw[0].kind).toBe('welcome');
  });

  it('at most one nest per tree per hour', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    say(a, { kind: 'shake', tree: 'oak-k1', drop: 'nest' });
    now += 30 * 60_000;
    say(b, { kind: 'shake', tree: 'oak-k1', drop: 'nest' }); // half an hour on: refused
    say(b, { kind: 'shake', tree: 'cedar-k1', drop: 'nest' }); // another tree: fine
    now += 30 * 60_000;
    say(b, { kind: 'shake', tree: 'oak-k1', drop: 'nest' }); // the hour is up
    expect(a.sent.filter((m) => m.kind === 'shake').map((m) => (m as { tree: string }).tree)).toEqual(['cedar-k1', 'oak-k1']);
    // the rule survives a restart
    room = new RoomCore(io(), { ring: saved.at(-1) as never });
    const a2 = join(KEY_A);
    const b2 = join(KEY_B);
    a2.sent = [];
    now += 10 * 60_000;
    say(b2, { kind: 'shake', tree: 'oak-k1', drop: 'nest' });
    say(b2, { kind: 'shake', tree: 'oak-k1', drop: 'branch' });
    expect(a2.sent.map((m) => (m as { drop: string }).drop)).toEqual(['branch']);
  });

  it('a new Tokyo day forgets yesterday’s claims, and keeps each person’s last walk (stamped into today)', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    say(a, { kind: 'pick', id: 'f1', what: 'fossil:amber' });
    say(a, { kind: 'walk', to: [100, 500] });
    say(a, { kind: 'walk', to: [120, 520] });
    say(b, { kind: 'walk', to: [300, 700] });
    now = Date.UTC(2026, 10, 1, 15); // 2026-11-02 00:00 Tokyo
    b.sent = [];
    say(a, { kind: 'pick', id: 'f1', what: 'fossil:ammonite' }); // today's f1 is another dig spot
    expect(b.sent.map((m) => m.kind)).toEqual(['pick']);
    // a phone opening today (from Tokyo midnight) hears where each villager was left, however long ago (carried in as
    // the day's first changes)
    const b2 = join(KEY_B, now - 1);
    expect(b2.kinds()).toEqual(['welcome', 'walk', 'walk', 'pick']);
    const walks = b2.sent.filter((m) => m.kind === 'walk') as { who: string; to: unknown; t: number }[];
    expect(walks.map((m) => [m.who, m.to]).sort()).toEqual([['A', [120, 520]], ['B', [300, 700]]]);
    expect(walks.every((m) => m.t >= now)).toBe(true);
    // days later, after a restart, still there (and a walk of today's replaces it as ever)
    room = new RoomCore(io(), { ring: saved.at(-1) as never });
    now += 3 * 86_400_000;
    const a2 = join(KEY_A, now - 1);
    expect(a2.sent.filter((m) => m.kind === 'walk' && (m as { who: string }).who === 'B').map((m) => (m as { to: unknown }).to)).toEqual([[300, 700]]);
    say(a2, { kind: 'walk', to: [140, 540] });
    const b3 = join(KEY_B, now - 1);
    expect(b3.sent.filter((m) => m.kind === 'walk' && (m as { who: string }).who === 'A').map((m) => (m as { to: unknown }).to)).toEqual([[140, 540]]);
  });

  it('a snowball\'s roll: relayed, acked, the last of each ball kept for the day (anyone\'s), gone with the day', () => {
    const a = join(KEY_A);
    const b = join(KEY_B);
    const g = join(KEY_C);
    say(a, { kind: 'roll', id: 'sb1', at: [100, 500], s: 20, end: 'ok', c: 1 });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'roll', id: 'sb1', at: [100, 500], s: 20, end: 'ok', who: 'A' });
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 1, ok: true });
    now += 100;
    say(g, { kind: 'roll', id: 'sb2', at: [200, 600], s: 0, end: 'broke', c: 1 });
    now += 100;
    say(b, { kind: 'roll', id: 'sb1', at: [140, 520], s: 35, end: 'stop', c: 1 });
    // a resend of a kept one is acked again, not relayed twice
    const heard = b.sent.length;
    say(g, { kind: 'roll', id: 'sb2', at: [200, 600], s: 0, end: 'broke', c: 1 });
    expect(g.sent.at(-1)).toMatchObject({ kind: 'ack', c: 1, ok: true });
    expect(b.sent.length).toBe(heard);
    const rolls = (saved.at(-1) as { kind: string; id?: string; who: string }[]).filter((e) => e.kind === 'roll');
    expect(rolls.map((e) => [e.id, e.who])).toEqual([['sb2', 'G'], ['sb1', 'B']]);
    const a2 = join(KEY_A, 0);
    expect(a2.sent.filter((m) => m.kind === 'roll').map((m) => (m as { id: string; at: unknown }).at)).toEqual([[200, 600], [140, 520]]);
    // a new Tokyo day starts with no balls rolled (the walks carried in, never a roll)
    now = Date.UTC(2026, 10, 1, 15);
    const b2 = join(KEY_B, now - 1);
    expect(b2.kinds().filter((k) => k === 'roll')).toEqual([]);
  });

  it('a walk outlasts a busy day: past RING_MAX the oldest other change goes, never a walk', () => {
    const a = join(KEY_A);
    say(a, { kind: 'walk', to: [100, 500] });
    for (let i = 0; i < RING_MAX + 10; i++) {
      now += 100;
      say(a, { kind: 'world', op: 'watered', id: `w${i}` });
    }
    const ring = saved.at(-1) as { kind: string; id?: string }[];
    expect(ring).toHaveLength(RING_MAX);
    expect(ring[0].kind).toBe('walk');
    expect(ring[1].id).toBe('w11');
  });

  it('a claim outlives the ring: one pick, 400 more changes and a restart, and a second pick of it is refused', () => {
    // 2026-11-05 review: past RING_MAX the pick was trimmed, and claims were rebuilt from the ring alone after a wake
    let day: unknown = null;
    room = new RoomCore({ ...io(), saveDay: (d) => void (day = structuredClone(d)) });
    const a = join(KEY_A);
    say(a, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40], c: 1 });
    for (let i = 0; i < RING_MAX; i++) {
      now += 100;
      say(a, { kind: 'world', op: 'watered', id: `w${i}` });
    }
    say(a, { kind: 'shake', tree: 'oak-p1', drop: 'nest', c: 2 });
    for (let i = 0; i < RING_MAX; i++) {
      now += 100;
      say(a, { kind: 'world', op: 'wished', id: `x${i}` });
    }
    // the hibernation wake: the ring as saved, and the day's claims and nests
    socks = [];
    room = new RoomCore({ ...io(), saveDay: (d) => void (day = structuredClone(d)) }, { ring: saved.at(-1) as never, day: day as never });
    const b = join(KEY_B, 0);
    b.sent = [];
    say(b, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40], c: 9 });
    expect(b.sent).toEqual([{ v: 3, kind: 'ack', c: 9, t: expect.any(Number), ok: false }]);
    say(b, { kind: 'shake', tree: 'oak-p1', drop: 'nest', c: 10 });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'ack', c: 10, ok: false });
    // its sender's resend of the very pick (an ack lost with the socket) is still acked, never relayed again
    const a2 = join(KEY_A);
    b.sent = [];
    say(a2, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40], c: 1 });
    expect(a2.sent.at(-1)).toMatchObject({ kind: 'ack', c: 1, ok: true });
    expect(b.sent).toEqual([]);
    // the next Tokyo day forgets them
    now = Date.UTC(2026, 10, 1, 15, 1);
    say(b, { kind: 'pick', id: 's4560', what: 'shell:conch', at: [150, 40], c: 11 });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'ack', c: 11, ok: true });
  });

  it('past RING_MAX the oldest change that claims nothing goes first', () => {
    const a = join(KEY_A);
    say(a, { kind: 'catch', what: 'tarantula', id: 'bug:77', at: [60, 300], how: 'net' });
    for (let i = 0; i < RING_MAX; i++) {
      now += 100;
      say(a, { kind: 'world', op: 'watered', id: `w${i}` });
    }
    const ring = saved.at(-1) as { kind: string; id?: string }[];
    expect(ring).toHaveLength(RING_MAX);
    expect(ring[0]).toMatchObject({ kind: 'catch', id: 'bug:77' });
    expect(ring[1].id).toBe('w1');
  });

  it('a ring full of claims keeps the change just made: a reconnecting phone gets it', () => {
    // 2026-11-20 smoke: the test copy's day held 398 catches and picks and 2 walks; a watering was relayed live, then
    // trimmed as it was kept (the only change that claims nothing), so a phone back with `since` never got it
    const a = join(KEY_A);
    say(a, { kind: 'walk', to: [100, 500] });
    for (let i = 0; i < RING_MAX; i++) {
      now += 100;
      say(a, { kind: 'catch', what: 'tarantula', id: `bug:${i}`, at: [60, 300], how: 'net' });
    }
    now += 100;
    const t0 = now - 1;
    say(a, { kind: 'world', op: 'watered', id: 'smoke' });
    const ring = saved.at(-1) as { kind: string; id?: string }[];
    expect(ring).toHaveLength(RING_MAX);
    expect(ring.at(-1)).toMatchObject({ kind: 'world', id: 'smoke' });
    expect(ring.filter((e) => e.kind === 'walk')).toHaveLength(1);
    const b = join(KEY_B, t0);
    expect(b.sent.filter((m) => m.kind === 'world')).toMatchObject([{ op: 'watered', id: 'smoke', who: 'A' }]);
  });

  it('keeps each shared intent within the size budget (≤ 100 bytes sent, ≤ 140 relayed)', () => {
    const t = Date.UTC(2026, 10, 1, 3);
    for (const m of [
      { kind: 'catch', what: 'giant-trevally', id: 'fish:4294967295', at: [-230, 2500], how: 'flee' },
      { kind: 'pick', id: 's86399999', what: 'fossil:left-quetzal-wing', at: [-230, 2500] },
      { kind: 'put', id: 'bug:fh:86399999', what: 'bug:emperor-butterfly', at: [-230, 2500] },
      { kind: 'shake', tree: 'cedar-t4', drop: 'bagworm', at: 1_793_527_259_353 },
      { kind: 'act', act: 'cast', id: 'fish:4294967295', pt: [-230, 2500] }
    ]) {
      const out = JSON.stringify({ v: 3, ...m });
      expect(out.length, out).toBeLessThanOrEqual(100);
      expect(JSON.stringify({ v: 3, ...m, who: 'A', t }).length).toBeLessThanOrEqual(140);
    }
  });
});

describe('high-fives (the relay only, never the record)', () => {
  const fives = (s: FakeSock) => s.sent.filter((m) => m.kind === 'highfive');
  beforeEach(() => {
    now = Date.UTC(2026, 10, 1, 3);
    room = new RoomCore(io());
  });

  it('goes live to the partner (acked to the sender), and nothing is held or kept', () => {
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    a.sent = [];
    say(a, { kind: 'highfive', at: now - 20, c: 7 });
    expect(fives(b)).toEqual([{ v: 3, kind: 'highfive', at: now - 20, who: 'A', t: now }]);
    expect(a.sent).toEqual([{ v: 3, kind: 'ack', c: 7, t: now, ok: true }]);
    expect(held).toEqual({});
    expect(saved).toEqual([]);
  });

  it('with the partner away, the last one is held for them, handed over at each hello until their phone says got', () => {
    const a = join(KEY_A, 0);
    say(a, { kind: 'highfive', at: now - 5000, c: 1 });
    now += 60_000;
    say(a, { kind: 'highfive', at: now - 10, c: 2 }); // a newer one replaces it
    expect(held).toEqual({ 'A>B': { from: 'A', to: 'B', at: now - 10, t: now } });
    const at = now - 10;
    now += 3600_000;
    const b = join(KEY_B, 0);
    expect(b.kinds()).toEqual(['welcome', 'highfive']);
    expect(fives(b)).toEqual([{ v: 3, kind: 'highfive', at, who: 'A', t: at + 10, to: 'B' }]);
    bye(b);
    const b2 = join(KEY_B, 0); // never said got: again
    expect(fives(b2)).toHaveLength(1);
    say(b2, { kind: 'got', at: at - 1 }); // not this one
    expect(held['A>B']).toBeDefined();
    say(b2, { kind: 'got', at });
    expect(held).toEqual({});
    bye(b2);
    expect(fives(join(KEY_B, 0))).toEqual([]);
    expect(fives(a)).toEqual([]); // never back to its sender
  });

  it('survives a restart and is let go after a day', () => {
    const a = join(KEY_A, 0);
    say(a, { kind: 'highfive', at: now });
    expect(held['A>B']?.at).toBe(now);
    room = new RoomCore(io(), { held }); // the Durable Object woke again
    expect(fives(join(KEY_B, 0))).toHaveLength(1);
    socks = [];
    room = new RoomCore(io(), { held });
    now += 24 * 3600_000 + 1;
    expect(fives(join(KEY_B, 0))).toEqual([]);
    expect(held).toEqual({});
  });

  it('a resend of the same numbered high-five (its ack lost with the socket) is acked again, never delivered twice', () => {
    // 2026-11-05 review: a high-five is acked but not kept, so the resend check (the ring's) never knew it
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    say(a, { kind: 'highfive', at: now - 20, c: 7 });
    const t = now;
    bye(a);
    now += 2000;
    const a2 = join(KEY_A, 0);
    say(a2, { kind: 'highfive', at: t - 20, c: 7 });
    expect(fives(b)).toHaveLength(1);
    expect(a2.sent.at(-1)).toEqual({ v: 3, kind: 'ack', c: 7, t, ok: true });
    // another one with the same number but another tap (another phone of mine) is its own
    say(a2, { kind: 'highfive', at: now, c: 7 });
    expect(fives(b)).toHaveLength(2);
  });

  it('remembers what it acked across a restart (a wake), so the resend after it is still acked, not delivered twice', () => {
    // 2026-11-05 relay review R2: the memory was the object's, gone with a hibernation's wake
    let kept: unknown = null;
    room = new RoomCore({ ...io(), saveAcked: (x) => void (kept = structuredClone(x)) });
    const a = join(KEY_A, 0);
    join(KEY_B, 0);
    say(a, { kind: 'highfive', at: now - 20, c: 7 });
    const t = now;
    // the room wakes from hibernation: a new object with what it saved
    now += 2000;
    room = new RoomCore(io(), { acked: kept as never });
    socks = [];
    const b2 = join(KEY_B, 0), a2 = join(KEY_A, 0);
    say(a2, { kind: 'highfive', at: t - 20, c: 7 });
    expect(fives(b2)).toEqual([]);
    expect(a2.sent.at(-1)).toEqual({ v: 3, kind: 'ack', c: 7, t, ok: true });
  });

  it('refuses a bad time', () => {
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    b.sent = [];
    say(a, { kind: 'highfive', at: -1 });
    expect(fives(b)).toEqual([]);
  });
});

describe('the real weather (wx)', () => {
  const H = 3600_000;
  const at = 1_793_786_400_000; // 2026-11-04 10:00 UTC
  const wx: Wx = { h0: at / H, s: 'rrrooc', fx: [3], at: at - 60_000, src: 'om', rev: 4 };

  it('goes after the welcome, then to every phone when it changes', () => {
    now = at + 5 * 60_000;
    room = new RoomCore(io(), { wx });
    const a = join(KEY_A);
    expect(a.kinds().slice(0, 2)).toEqual(['welcome', 'wx']);
    expect(a.sent[1]).toEqual({ v: 3, kind: 'wx', ...wx, t: now });
    expect(parseServer(JSON.stringify(a.sent[1]))).toEqual({ v: 3, kind: 'wx', ...wx, t: now });
    const next: Wx = { ...wx, s: 'rrhhhh', rev: 5 };
    expect([room.setWx(next, false), a.kinds().filter((k) => k === 'wx').length]).toEqual([0, 1]); // kept, not sent
    const b = join(KEY_B);
    expect(room.setWx(next, true)).toBe(2);
    expect(a.sent.at(-1)).toMatchObject({ kind: 'wx', s: 'rrhhhh', rev: 5 });
    expect(b.sent.at(-1)).toMatchObject({ kind: 'wx', s: 'rrhhhh', rev: 5 });
    // a phone opening later gets the newest
    expect(join(KEY_A).sent[1]).toMatchObject({ kind: 'wx', rev: 5 });
  });

  it("says when it welcomed a hello (the ghosts' watch, the weather): an older phone's build too, never an unknown key", () => {
    let hellos = 0;
    room = new RoomCore({ ...io(), onHello: () => void hellos++ });
    const s = join();
    room.message(s, JSON.stringify({ v: 3, kind: 'hello', key: KEY_B, build: '2026-11-05.ef93d8b' }));
    expect(hellos).toBe(1);
    join('f'.repeat(32));
    expect(hellos).toBe(1);
    // the same phone back before its old socket closed: the old one replaced, welcomed again
    room.message(join(), JSON.stringify({ v: 3, kind: 'hello', key: KEY_B }));
    expect(hellos).toBe(2);
  });

  it('a timeline that no longer covers the hour, or 36 hours old, is never sent', () => {
    room = new RoomCore(io(), { wx });
    now = at + 6 * H; // past its six hours
    expect(join(KEY_A).kinds()).toEqual(['welcome']);
    expect(room.setWx(wx, true)).toBe(0);
    room = new RoomCore(io(), { wx: { ...wx, s: 'c'.repeat(36), at: at - 37 * H, h0: at / H - 37 } });
    now = at;
    expect(join(KEY_B).kinds()).toEqual(['welcome']);
  });
});

describe('the music stages (docs/sound-sync.md)', () => {
  const tunes = (s: FakeSock) => s.sent.filter((m) => m.kind === 'music');
  let kept: Record<string, Record<string, unknown>>;
  const mk = () => new RoomCore({ ...io(), saveMusic: (m) => void (kept = structuredClone(m) as never) }, { music: kept as never });
  beforeEach(() => {
    now = Date.UTC(2026, 10, 6, 3);
    kept = {};
    room = mk();
  });
  const start = (s: FakeSock, at: number, c: number, song = 'kk-chorale', ms = 180_000) => say(s, { kind: 'music', src: 'isl', at, song, ms, c });

  it('the newer record wins and goes to the others, acked; an older one is refused, its sender told what won', () => {
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    start(a, now - 100, 1);
    const won = { v: 3, kind: 'music', src: 'isl', at: now - 100, song: 'kk-chorale', ms: 180_000, who: 'A', t: now };
    expect(tunes(b)).toEqual([won]);
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 1, ok: true });
    expect(saved).toEqual([]); // never in the ring
    expect(kept).toEqual({ isl: won });
    b.sent = [];
    now += 10;
    say(b, { kind: 'music', src: 'isl', at: now - 1000, song: 'kk-bossa', ms: 180_000, c: 1 }); // older: lost the race
    expect(b.sent).toEqual([won, { v: 3, kind: 'ack', c: 1, t: now, ok: false }]);
    expect(tunes(a)).toEqual([]);
    // a tie on `at`: the later who
    say(b, { kind: 'music', src: 'isl', at: won.at, song: 'kk-bossa', ms: 180_000, c: 2 });
    expect(tunes(a)).toHaveLength(1);
    expect(kept.isl.who).toBe('B');
  });

  it('a stop beats an older start arriving as a resend; one already over is refused', () => {
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    say(b, { kind: 'music', src: 'isl', at: now, c: 1 }); // stop
    start(a, now - 500, 4); // the start before it, resent after a reconnect
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 4, ok: false });
    expect(tunes(b)).toEqual([]);
    expect(kept.isl.song).toBeUndefined();
    now += 1000;
    say(a, { kind: 'music', src: 'u', at: now - 2000, song: 'kk-bossa', ms: 1000, c: 5 }); // over before it arrived
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 5, ok: false });
    expect(kept.u).toBeUndefined();
  });

  it('clamps an `at` more than 5 s off the relay clock to the relay clock', () => {
    const a = join(KEY_A, 0), b = join(KEY_B, 0);
    start(a, now + 60_000, 1);
    expect(tunes(b)[0]).toMatchObject({ at: now, t: now });
    now += 10;
    start(a, now - 4000, 2); // within 5 s: kept as sent (older than the clamped one, so refused)
    expect(a.sent.at(-1)).toMatchObject({ kind: 'ack', c: 2, ok: false });
    start(a, now + 4000, 3);
    expect(tunes(b).at(-1)).toMatchObject({ at: now + 4000 });
  });

  it('the guest may send one', () => {
    const g = join(KEY_C, 0), a = join(KEY_A, 0);
    say(g, { kind: 'music', src: 't', at: now, song: 'kk-aircheck', ms: 90_000, pc: 'd123abc', c: 1 });
    expect(tunes(a)).toEqual([{ v: 3, kind: 'music', src: 't', at: now, song: 'kk-aircheck', ms: 90_000, pc: 'd123abc', who: 'G', t: now }]);
    expect(g.sent.at(-1)).toMatchObject({ kind: 'ack', ok: true });
  });

  it('hello replays the live records (mine too) and lets the expired go; they survive a restart', () => {
    const a = join(KEY_A, 0);
    start(a, now, 1, 'kk-chorale', 60_000);
    say(a, { kind: 'music', src: 'u', at: now, song: 'kk-bossa', ms: 600_000, pc: 'd123abc', c: 2 });
    now += 30_000;
    room = mk(); // the Durable Object woke again
    socks = [];
    const b = join(KEY_B, 0);
    expect(b.kinds()).toEqual(['welcome', 'music', 'music']);
    expect(tunes(b).map((m) => (m as { src: string }).src)).toEqual(['isl', 'u']);
    now += 31_000; // the island's song is over
    const a2 = join(KEY_A, 0);
    expect(tunes(a2).map((m) => (m as { src: string }).src)).toEqual(['u']);
    expect(Object.keys(kept)).toEqual(['u']);
  });
});

describe('英語すごろく’s games, kept apart from the day’s ring', () => {
  /** The sg rows as the room's storage holds them (saveSg / dropSg). */
  let rows: Map<string, unknown>;
  const sgIo = (): RoomIO<FakeSock> => ({ ...io(), saveSg: (k, e) => void rows.set(k, structuredClone(e)), dropSg: (ks) => ks.forEach((k) => rows.delete(k)) });
  beforeEach(() => {
    rows = new Map();
    room = new RoomCore(sgIo());
  });
  const G = 'abcdefghij';
  const start = { kind: 'sg', g: G, i: 0, a: 'start', s: 'A2B1', l: 's' };
  const acks = (s: FakeSock) => s.sent.filter((m) => m.kind === 'ack').map((m) => (m as { c: number; ok: boolean }).ok);
  const moves = (s: FakeSock) => s.sent.filter((m) => m.kind === 'sg').map((m) => { const x = m as { i: number; a: string; who: string }; return `${x.i}${x.a}${x.who}`; });

  it('takes a game’s moves in order, the first of each i only; a resend is acked again, not relayed twice', () => {
    const a = join(KEY_A), b = join(KEY_B);
    say(a, { ...start, c: 1 });
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 });
    say(b, { kind: 'sg', g: G, i: 1, a: 'roll', c: 1 }); // the race lost
    say(a, { kind: 'sg', g: G, i: 3, a: 'roll', c: 3 }); // past one the room hasn't
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 }); // a resend
    say(a, { kind: 'sg', g: 'zzzzzzzzzz', i: 1, a: 'roll', c: 4 }); // no start
    expect(acks(a)).toEqual([true, true, false, true, false]);
    expect(acks(b)).toEqual([false]);
    expect(moves(b)).toEqual(['0startA', '1rollA']);
    expect([...rows.keys()]).toEqual([`sg:${G}:0`, `sg:${G}:1`]);
    // never in the ring
    expect(saved).toEqual([]);
  });

  it('a mini-game’s plays from any seat race for the next i (the first of each kept, the loser refused, its resend at the next taken); none from someone not seated', () => {
    const a = join(KEY_A), b = join(KEY_B), g = join(KEY_C);
    say(a, { ...start, c: 1 });
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 });
    say(a, { kind: 'sg', g: G, i: 2, a: 'mg', b: 1, s: 'AB', c: 3 });
    say(b, { kind: 'sg', g: G, i: 3, a: 'mp', w: 'cat', c: 1 });
    say(a, { kind: 'sg', g: G, i: 3, a: 'mp', w: 'tea', c: 4 }); // the race lost
    say(a, { kind: 'sg', g: G, i: 4, a: 'mp', w: 'tea', c: 5 }); // sent again at the next slot
    say(g, { kind: 'sg', g: G, i: 5, a: 'mp', k: 3, c: 1 }); // not at this table
    say(g, { kind: 'sg', g: G, i: 5, a: 'end', c: 2 });
    say(b, { kind: 'sg', g: G, i: 5, a: 'mc', c: 2 });
    say(a, { kind: 'sg', g: G, i: 5, a: 'mc', c: 6 }); // the close raced: refused (the fold takes the first only anyway)
    say(a, { kind: 'sg', g: G, i: 6, a: 'mc', c: 7 }); // a later close: kept, a no-op in the fold
    expect([acks(a), acks(b), acks(g)]).toEqual([[true, true, true, false, true, false, true], [true, true], [false, false]]);
    expect(moves(b)).toEqual(['0startA', '1rollA', '2mgA', '4mpA', '6mcA']);
    expect(moves(join(KEY_A, 0)).slice(2)).toEqual(['2mgA', '3mpB', '4mpA', '5mcB', '6mcA']);
    expect(b.sent.find((m) => m.kind === 'sg' && (m as { i: number }).i === 2)).toMatchObject({ b: 1, s: 'AB' });
  });

  it('a move goes to the game’s other seats only (the guest’s phone, not at this table, hears none)', () => {
    const a = join(KEY_A), b = join(KEY_B), g = join(KEY_C);
    say(a, { ...start, c: 1 });
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 });
    say(b, { kind: 'sg', g: G, i: 2, a: 'end', c: 1 });
    expect([moves(b), moves(a), moves(g)]).toEqual([['0startA', '1rollA'], ['2endB'], []]);
    // seated: theirs too
    say(a, { kind: 'sg', g: 'kkkkkkkkkk', i: 0, a: 'start', s: 'A2G1', l: 's', c: 3 });
    expect([moves(g), moves(b).length]).toEqual([['0startA'], 2]);
    // a hello's replay too: the guest gets its own game's moves only, B the A–B game's only
    expect([moves(join(KEY_C, 0)), moves(join(KEY_B, 0))]).toEqual([['0startA'], ['0startA', '1rollA', '2endB']]);
  });

  it('an end races a move at its i: the end stands, the moves from it on count for nothing (and the earliest end wins)', () => {
    const a = join(KEY_A), b = join(KEY_B);
    say(a, { ...start, c: 1 });
    for (let i = 1; i <= 3; i++) say(a, { kind: 'sg', g: G, i, a: 'roll', c: 1 + i });
    say(b, { kind: 'sg', g: G, i: 2, a: 'end', c: 1 }); // B had heard two
    say(a, { kind: 'sg', g: G, i: 4, a: 'roll', c: 5 }); // after the end: refused
    say(a, { kind: 'sg', g: G, i: 4, a: 'end', c: 6 }); // a later end: refused
    say(b, { kind: 'sg', g: G, i: 5, a: 'end', c: 2 }); // past the moves: refused
    expect(acks(a)).toEqual([true, true, true, true, false, false]);
    expect(acks(b)).toEqual([true, false]);
    // a phone opening later hears the game up to its end, and the end
    const a2 = join(KEY_A, 0);
    expect(moves(a2)).toEqual(['0startA', '1rollA', '2endB']);
  });

  it('a 250-move game outlasts a busy day’s 400 world changes; a wake rebuilds it from its rows; it goes two days on', () => {
    const a = join(KEY_A);
    say(a, { ...start, c: 1 });
    for (let i = 1; i < 250; i++) {
      now += 100;
      say(a, { kind: 'sg', g: G, i, a: 'roll', c: 1 + i });
      if (i % 2) say(a, { kind: 'world', op: 'watered', id: `w${i}` });
    }
    for (let i = 0; i < RING_MAX; i++) {
      now += 60;
      say(a, { kind: 'world', op: 'watered', id: `x${i}` });
    }
    // folded every 32 moves: one row for the first 224, the last 26 their own
    expect(rows.size).toBe(1 + 26);
    room = new RoomCore(sgIo(), { ring: saved.at(-1) as never, sg: [...rows.values()].reverse() as never });
    const b = join(KEY_B, 0);
    expect(b.sent.filter((m) => m.kind === 'sg')).toHaveLength(250);
    expect(b.sent.filter((m) => m.kind === 'world')).toHaveLength(RING_MAX);
    // replayed after `since` only, in the room's order
    const b2 = join(KEY_B, (b.sent.find((m) => m.kind === 'sg' && (m as { i: number }).i === 200) as { t: number }).t);
    expect(moves(b2)[0]).toBe('201rollA');
    now += 2 * 86_400_000 + 1;
    say(a, { kind: 'world', op: 'watered', id: 'next' }); // (the day turns)
    expect(rows.size).toBe(0);
    expect(moves(join(KEY_B, 0))).toEqual([]);
  });

  it('a game across Tokyo midnight: a hello the next day (`since` its midnight) gets its game from the `n`th move it says, the end too', () => {
    const midnight = dayStart(tokyoDayNum(now) + 1);
    now = midnight - 10 * 60_000; // 23:50
    const a = join(KEY_A), b = join(KEY_B);
    say(a, { ...start, c: 1 });
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 });
    say(a, { kind: 'sg', g: G, i: 2, a: 'word', w: 'cat', c: 3 });
    bye(b); // B hidden, 3 moves heard
    for (let i = 3; i <= 4; i++) (now += 60_000), say(a, { kind: 'sg', g: G, i, a: 'roll', c: 1 + i });
    now = midnight + 5 * 60_000; // 00:05
    const hello = (sg?: object) => {
      const s = new FakeSock();
      socks.push(s);
      room.open(s);
      room.message(s, JSON.stringify({ v: 3, kind: 'hello', key: KEY_B, since: midnight, ...(sg ? { sg } : {}) }));
      return s;
    };
    // without `sg` (an older phone): the day's only, the pre-midnight moves never come
    expect(moves(hello())).toEqual([]);
    expect(moves(hello({ g: G, n: 3 }))).toEqual(['3rollA', '4rollA']);
    // the end comes whenever it was; another game still by `since`; a bad `sg` is left out, the hello kept
    say(a, { kind: 'sg', g: G, i: 5, a: 'end', c: 6 });
    expect(moves(hello({ g: G, n: 5 }))).toEqual(['5endA']);
    expect(moves(hello({ g: 'zzzzzzzzzz', n: 0 }))).toEqual(['5endA']);
    const bad = hello({ g: 'NO', n: -1 });
    expect(bad.sent[0]).toMatchObject({ kind: 'welcome', me: 'B' });
  });

  it('an ended game is one row: it survives a wake, a resend of its end is acked again, and it goes whole', () => {
    const a = join(KEY_A), b = join(KEY_B);
    say(a, { ...start, c: 1 });
    for (let i = 1; i <= 40; i++) (now += 100), say(a, { kind: 'sg', g: G, i, a: 'roll', c: 1 + i });
    expect([...rows.keys()].sort()).toEqual([`sg:${G}`, ...Array.from({ length: 41 - 32 }, (_, k) => `sg:${G}:${32 + k}`)].sort());
    say(b, { kind: 'sg', g: G, i: 41, a: 'end', c: 1 });
    expect([...rows.keys()]).toEqual([`sg:${G}`]);
    // a wake (the rows in no order): the game as it was
    room = new RoomCore(sgIo(), { sg: [...rows.values()] as never });
    const b2 = join(KEY_B, 0);
    expect(moves(b2)).toHaveLength(42);
    expect(moves(b2).at(-1)).toBe('41endB');
    say(b2, { kind: 'sg', g: G, i: 41, a: 'end', c: 1 });
    say(b2, { kind: 'sg', g: G, i: 42, a: 'roll', c: 2 });
    expect(acks(b2)).toEqual([true, false]);
    expect([...rows.keys()]).toEqual([`sg:${G}`]);
    // two days on: gone, its one row too
    now += 2 * 86_400_000 + 10_000;
    expect(moves(join(KEY_B, 0))).toEqual([]);
    expect(rows.size).toBe(0);
  });

  it('a wake mid-game: the fold and the rows after it, the next moves folded on from there', () => {
    const a = join(KEY_A);
    say(a, { ...start, c: 1 });
    for (let i = 1; i < 40; i++) (now += 100), say(a, { kind: 'sg', g: G, i, a: 'roll', c: 1 + i });
    room = new RoomCore(sgIo(), { sg: [...rows.values()].reverse() as never });
    const a2 = join(KEY_A, 0);
    for (let i = 40; i < 64; i++) (now += 100), say(a2, { kind: 'sg', g: G, i, a: 'roll', c: 100 + i });
    expect([...rows.keys()]).toEqual([`sg:${G}`]);
    expect((rows.get(`sg:${G}`) as { moves: unknown[] }).moves).toHaveLength(64);
  });

  it('a turn’s view (sgv) goes live to the game’s other seats only, at its next move only, never kept or acked', () => {
    const a = join(KEY_A), b = join(KEY_B), g = join(KEY_C);
    const views = (s: FakeSock) => s.sent.filter((m) => m.kind === 'sgv').map((m) => (m as { s: string }).s);
    say(a, { ...start, c: 1 });
    say(a, { kind: 'sg', g: G, i: 1, a: 'roll', c: 2 });
    say(a, { kind: 'sgv', g: G, i: 2, p: 'word', s: '012', x: ['I like it.'] });
    say(a, { kind: 'sgv', g: G, i: 1, p: 'word', s: 'old' }); // a move behind
    say(a, { kind: 'sgv', g: 'zzzzzzzzzz', i: 1, p: 'word', s: 'none' }); // no such game
    say(g, { kind: 'sgv', g: G, i: 2, p: 'word', s: 'notseated' }); // the guest isn't at this table
    expect(views(b)).toEqual(['012']);
    expect(b.sent.find((m) => m.kind === 'sgv')).toMatchObject({ who: 'A', g: G, i: 2, p: 'word', x: ['I like it.'] });
    expect([views(g), views(a)]).toEqual([[], []]);
    expect(acks(a)).toEqual([true, true]);
    expect([...rows.keys()]).toEqual([`sg:${G}:0`, `sg:${G}:1`]);
    // the guest seated: theirs too; a phone opening later hears the moves, no view
    const G3 = 'kkkkkkkkkk';
    say(a, { kind: 'sg', g: G3, i: 0, a: 'start', s: 'A2G1', l: 's', c: 3 });
    say(a, { kind: 'sgv', g: G3, i: 1, p: 'event', s: '1' });
    expect([views(g), views(b).length]).toEqual([['1'], 1]);
    expect(join(KEY_B, 0).sent.some((m) => m.kind === 'sgv')).toBe(false);
    // after the end: nowhere
    say(a, { kind: 'sg', g: G, i: 2, a: 'end', c: 4 });
    say(a, { kind: 'sgv', g: G, i: 2, p: 'word', s: 'late' });
    expect(views(b)).toEqual(['012']);
  });
});

describe('rejoins (2026-11-22: a page back while the room held its old socket never heard the others again)', () => {
  /** A hello with this device id (`dev`) and page (`b`, `pr`, `sv`). */
  const hi = (key: string, dev?: string, page: object = {}) => {
    const s = join();
    room.message(s, JSON.stringify({ v: 3, kind: 'hello', key, ...(dev ? { dev } : {}), ...page }));
    return s;
  };
  const seated = { kind: 'tent', in: true, to: [0, 10], seat: 'dmh1sofa01', n: 1, s: 5 };
  const cast = { kind: 'fish', ph: 'cast', pt: [120, -40], from: [118, -60], s: 7, id: 'fish:4321' };

  it('a late hello hears where the others are inside and their lines out (Pres), never its own; a line in or a leave lets them go', () => {
    const a = join(KEY_A), b = join(KEY_B);
    say(b, seated);
    say(b, cast);
    say(a, { kind: 'tent', in: true, to: [3, 4] });
    const g = join(KEY_C);
    // after the welcome: A's and B's places and B's line, as they were relayed
    expect(g.sent.filter((m) => m.kind === 'tent' || m.kind === 'fish')).toEqual([
      expect.objectContaining({ kind: 'tent', who: 'A', to: [3, 4] }),
      expect.objectContaining({ kind: 'tent', who: 'B', seat: 'dmh1sofa01', n: 1, s: 5 }),
      expect.objectContaining({ kind: 'fish', who: 'B', ph: 'cast', pt: [120, -40], id: 'fish:4321' })
    ]);
    // the last step stands in for the line (each carries where it is); reeled in, there's none
    say(b, { ...cast, ph: 'bite' });
    expect(join(KEY_C).sent.filter((m) => m.kind === 'fish')).toEqual([expect.objectContaining({ ph: 'bite', who: 'B' })]);
    say(b, { kind: 'fish', ph: 'reel' });
    expect(join(KEY_C).sent.filter((m) => m.kind === 'fish')).toEqual([]);
    // mine never back to me
    expect(join(KEY_B).sent.some((m) => (m.kind === 'tent' || m.kind === 'fish') && (m as { who: string }).who === 'B')).toBe(false);
    // B gone (its last socket): nothing of B's to a page that comes
    for (const s of socks.filter((x) => x.meta?.who === 'B')) bye(s);
    expect(join(KEY_C).sent.filter((m) => (m as { who?: string }).who === 'B' && m.kind !== 'presence')).toEqual([]);
  });

  it('a rejoin while the old socket is still in (a new tab id, a ghost): the partner hears `re` and the new page hears the partner at once', () => {
    const a = hi(KEY_A, 'phonetab1'), b = hi(KEY_B, 'phoneb001');
    say(b, seated);
    say(b, cast);
    b.sent = [];
    // A relaunched from the home screen: a new tab id, its old socket a ghost the room still holds
    const a2 = hi(KEY_A, 'phonetab2');
    expect(a.closed).toBeNull();
    expect(b.sent).toEqual([{ v: 3, kind: 'presence', who: 'A', on: true, t: now, re: true }]);
    expect(a2.sent[0]).toMatchObject({ kind: 'welcome', here: ['B'], mine: true });
    expect(a2.sent.filter((m) => m.kind === 'tent' || m.kind === 'fish')).toMatchObject([{ kind: 'tent', who: 'B', seat: 'dmh1sofa01' }, { kind: 'fish', who: 'B', ph: 'cast' }]);
    // the ghost goes: still nobody's gone for B (A's new page is in), and B's presence is kept
    bye(a);
    expect(b.sent.filter((m) => m.kind === 'presence' && (m as { on: boolean }).on === false)).toEqual([]);
    expect(join(KEY_C).sent.filter((m) => m.kind === 'tent')).toMatchObject([{ who: 'B' }]);
  });

  it('a first hello is no rejoin (no `re`)', () => {
    const b = join(KEY_B);
    b.sent = [];
    join(KEY_A);
    expect(b.sent).toEqual([{ v: 3, kind: 'presence', who: 'A', on: true, t: now }]);
  });

  it('what each page is (its hello\'s build, revision, seat tables) goes to the others (`ver`), and to a page that comes', () => {
    const page = { b: '2026-11-22.ab12cd3', pr: 2, sv: 'k3x9' };
    const b = join(KEY_B);
    b.sent = [];
    const a = hi(KEY_A, undefined, page);
    expect(b.sent).toEqual([{ v: 3, kind: 'presence', who: 'A', on: true, t: now }, { v: 3, kind: 'ver', who: 'A', t: now, ...page }]);
    expect(a.meta?.pv).toEqual(page);
    const g = join(KEY_C);
    expect(g.sent.filter((m) => m.kind === 'ver')).toEqual([{ v: 3, kind: 'ver', who: 'A', t: now, ...page }]);
    // a bad build is left out, the hello kept
    const x = hi(KEY_A, undefined, { b: 'bad build!', pr: -1, sv: 'TOOLONG-sv-value' });
    expect(x.sent[0]).toMatchObject({ kind: 'welcome' });
    expect(x.meta?.pv).toBeUndefined();
  });

  it('the presence kept outlives a hibernation (on its socket) and its socket does not: never a storage row', () => {
    const b = join(KEY_B);
    join(KEY_A);
    const before = saved.length;
    say(b, seated);
    expect(saved.length).toBe(before);
    expect(b.meta?.te).toMatchObject({ kind: 'tent', seat: 'dmh1sofa01', who: 'B' });
    // a hibernation: the attachments kept, the room made again
    room = new RoomCore(io());
    expect(join(KEY_C).sent.filter((m) => m.kind === 'tent')).toMatchObject([{ who: 'B', seat: 'dmh1sofa01' }]);
    bye(b);
    expect(join(KEY_C).sent.filter((m) => m.kind === 'tent')).toEqual([]);
  });

  it('one device\'s presence goes with it while the person\'s other device stays (R-03): the Mac open, the phone gone from inside and its line out', () => {
    const mac = join();
    room.message(mac, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'mac1' }));
    const phone = join();
    room.message(phone, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'phone1' }));
    say(phone, seated);
    say(phone, { kind: 'fish', ph: 'cast', at: [100, 900] });
    expect([phone.meta?.te?.kind, phone.meta?.fi?.kind]).toEqual(['tent', 'fish']);
    bye(phone);
    const g = join(KEY_C);
    expect(g.sent.filter((m) => m.kind === 'tent' || m.kind === 'fish')).toEqual([]);
  });

  it('a socket\'s attachment at its largest (a page, a tent and a line of SERVER_BYTES each) stays under the 2 KB cap', () => {
    const a = join();
    room.message(a, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'd'.repeat(32), beat: true, b: '2026-12-12.abcdef0', pr: 999, sv: 'abcdef1234' }));
    const big = (kind: string) => ({ v: 3, kind, who: 'A', t: 1_799_999_999_999, pad: 'x'.repeat(SERVER_BYTES - 60) });
    a.meta = { ...a.meta!, te: big('tent') as never, fi: big('fish') as never };
    expect(JSON.stringify(a.meta).length).toBeLessThan(2048);
  });
});

describe('the room\'s log (2026-11-22: what never reached webSocketClose, what it dropped, who said hello)', () => {
  let logged: { e: string; l: number; role?: string | null; d?: Record<string, unknown> }[];
  beforeEach(() => {
    logged = [];
    room = new RoomCore({ ...io(), log: (e) => void logged.push(e) });
  });

  it('room.shut: a replaced socket (with whose it was), a bad key, a socket silent before its hello', () => {
    const old = join(KEY_A);
    now += 3000;
    join(KEY_A);
    // (what the replaced one still delivers goes nowhere: never shut again as a socket without its hello, R9c RB-L2)
    room.message(old, JSON.stringify({ v: 3, kind: 'walk', to: [0, 0] }));
    join('d4'.repeat(16));
    const x = join();
    now += HELLO_MS;
    room.sweep();
    expect(x.closed?.code).toBe(CLOSE.timeout);
    expect(logged.filter((e) => e.e === 'room.shut')).toEqual([
      { e: 'room.shut', l: 1, role: 'A', d: { code: CLOSE.replaced, secs: 3, why: 'replaced' } },
      { e: 'room.shut', l: 2, role: null, d: { code: CLOSE.unauthorized, secs: 0, why: 'unauthorized' } },
      { e: 'room.shut', l: 1, role: null, d: { code: CLOSE.timeout, secs: HELLO_MS / 1000, why: 'nohello' } }
    ]);
  });

  it('room.drop: what it couldn\'t read or refused, once a socket a minute, the rest counted into the next', () => {
    const a = join(KEY_A);
    join(KEY_B);
    say(a, { kind: 'act', act: 'explode' });
    say(a, { kind: 'tent', in: true, sc: 'q' });
    say(a, { kind: 'decor', sc: 'h', id: 'home-B', at: now, m: 'house' }); // B's home's look: not A's
    expect(logged.filter((e) => e.e === 'room.drop')).toEqual([{ e: 'room.drop', l: 2, role: 'A', d: { kind: 'act', why: 'parse' } }]);
    now += 60_000;
    say(a, { kind: 'pick', id: 'fr:B:peach', what: 'peach' });
    expect(logged.filter((e) => e.e === 'room.drop').at(-1)).toEqual({ e: 'room.drop', l: 2, role: 'A', d: { kind: 'pick', why: 'pick', n: 2 } });
  });

  it('ws.hello: the page\'s build and the others\' here, whether it is a rejoin, its device (dv: the phone\'s ws.close has it)', () => {
    const hello = (key: string, b: string, dev: string) => {
      const s = join();
      room.message(s, JSON.stringify({ v: 3, kind: 'hello', key, dev, b, pr: 1 }));
      return s;
    };
    hello(KEY_B, '2026-11-21.aaaaaaa', 'devbbbb1');
    hello(KEY_A, '2026-11-22.bbbbbbb', 'devaaaa1');
    hello(KEY_A, '2026-11-22.bbbbbbb', 'devaaaa2');
    expect(logged.filter((e) => e.e === 'ws.hello')).toEqual([
      { e: 'ws.hello', l: 1, role: 'B', d: { b: '2026-11-21.aaaaaaa', pr: 1, dv: 'devbbbb1', socks: 1 } },
      { e: 'ws.hello', l: 1, role: 'A', d: { b: '2026-11-22.bbbbbbb', pr: 1, dv: 'devaaaa1', socks: 2, bB: '2026-11-21.aaaaaaa' } },
      { e: 'ws.hello', l: 1, role: 'A', d: { b: '2026-11-22.bbbbbbb', pr: 1, dv: 'devaaaa2', re: true, socks: 3, bB: '2026-11-21.aaaaaaa' } }
    ]);
  });
});

describe('tolerant parsing (2026-11-22): the relay strict, a page reading what it can of a newer one', () => {
  it('the room refuses what it can\'t check (a place it doesn\'t know, a point past its extent); a page reads them as well as it can', () => {
    const a = join(KEY_A), b = join(KEY_B);
    b.sent = [];
    say(a, { kind: 'tent', in: true, sc: 'q', to: [1, 2] });
    say(a, { kind: 'tent', in: true, to: [400, 2] });
    say(a, { kind: 'tent', in: true, sc: 'x' }); // (a page's own: never sent)
    expect(b.sent).toEqual([]);
    // what a newer relay might pass on: a page reads it inside somewhere, or at its extent's edge
    expect(parseServer(JSON.stringify({ v: 3, kind: 'tent', in: true, sc: 'q', to: [1, 2], who: 'A', t: 5 }))).toEqual({ v: 3, kind: 'tent', in: true, sc: 'x', who: 'A', t: 5 });
    expect(parseServer(JSON.stringify({ v: 3, kind: 'tent', in: true, to: [400, -900], who: 'A', t: 5 }))).toEqual({ v: 3, kind: 'tent', in: true, to: [50, -120], who: 'A', t: 5 });
  });
});

describe('a relayed intent fits the receiver (MAX_BYTES on the sender, the room adds `who` and `t`)', () => {
  it('a walk the sender may send at its largest is one the partner parses', () => {
    const a = join(KEY_A), b = join(KEY_B);
    // (the longest walk under MAX_BYTES: negative corners, a facing, a ball, a seq)
    const via: [number, number][] = [];
    const msg = () => ({ v: 3, kind: 'walk', to: [-229, -459], from: [-228, -458], via, s: 1_799_999_999_999, ms: 59_999, f: 'home', b: 'sb1', c: 99 });
    while (via.length < 10 && JSON.stringify({ ...msg(), via: [...via, [-227, -457]] }).length <= MAX_BYTES) via.push([-227, -457]);
    expect(JSON.stringify(msg()).length).toBeGreaterThan(MAX_BYTES - 16);
    b.texts.length = 0;
    room.message(a, JSON.stringify(msg()));
    const relayed = b.texts.find((t) => t.includes('"kind":"walk"'));
    expect(relayed, 'relayed').toBeDefined();
    expect(parseServer(relayed!), `${relayed!.length} chars`).not.toBeNull();
  });
});

describe('a late hello (room review R-02)', () => {
  it('from a socket older than one its device already has in: that one goes (4002), the newer stays', () => {
    const stalled = new FakeSock();
    socks.push(stalled);
    room.open(stalled);
    now += 3000;
    const fresh = join();
    room.message(fresh, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'phone1' }));
    expect(fresh.kinds()).toContain('welcome');
    now += 1000;
    room.message(stalled, JSON.stringify({ v: 3, kind: 'hello', key: KEY_A, dev: 'phone1' }));
    expect([stalled.closed?.code, fresh.closed]).toEqual([CLOSE.replaced, null]);
  });
});

describe('SERVER_BYTES (the receiver\'s limit) never below what the room relays', () => {
  it('holds MAX_BYTES and the envelope the room adds (`who`, `t` at its widest, the v), less the seq it drops', () => {
    const envelope = JSON.stringify({ who: 'G', t: 99_999_999_999_999 }).length + 2;
    expect(SERVER_BYTES).toBeGreaterThanOrEqual(MAX_BYTES + envelope);
  });
});

