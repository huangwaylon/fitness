import { describe, expect, it } from 'vitest';
import { RoomCore, type Meta } from '../../../../relay/src/room.ts';
import type { Who } from '#lib/types.ts';
import { dayStart, parseServer, tokyoDayNum, type Intent, type Relayed } from '../contract/live-protocol.ts';
import { apply, applyRow, canonical, emptyDay, hash, lying, lyingAt, rowOf, taken, takenIds, caught, type DayEvent, type WorldDay } from './world-day.ts';

const KEY_A = 'a1'.repeat(16);
const KEY_B = 'b2'.repeat(16);
const T0 = Date.UTC(2026, 10, 1, 3); // 2026-11-01 12:00 Tokyo
const DAY = tokyoDayNum(T0);

/** A socket of the simulated room: what the relay sends it lands in its phone's inbox. */
class Sock {
  meta: Meta | null = null;
  inbox: Relayed[] = [];
  closed = false;
  send(d: string) {
    const m = parseServer(d);
    if (m?.kind === 'replay') this.inbox.push(...m.es);
    else if (m && 'who' in m && m.kind !== 'presence' && m.kind !== 'changed') this.inbox.push(m as Relayed);
  }
  close() {
    this.closed = true;
  }
}

/** The real room (relay/src/room.ts) on a fake clock, two phones folding their own changes and the partner's. */
function island() {
  let clock = T0;
  const socks: Sock[] = [];
  const room = new RoomCore<Sock>({
    sockets: () => socks.filter((s) => !s.closed),
    meta: (s) => s.meta,
    setMeta: (s, m) => void (s.meta = m),
    keys: { KEY_A, KEY_B },
    now: () => clock,
    save: () => {},
    hold: () => {}
  });
  class Phone {
    day: WorldDay = emptyDay(DAY);
    mine: DayEvent[] = [];
    sock: Sock | null = null;
    lost: string[] = [];
    /** What I sent, numbered (a resend is the same), and what waits for the socket. */
    sent: { c: number; i: Intent }[] = [];
    waiting: { c: number; i: Intent }[] = [];
    seq = 0;
    constructor(public who: Who) {}
    open(since = dayStart(DAY)) {
      const s = new Sock();
      socks.push(s);
      room.open(s);
      room.message(s, JSON.stringify({ v: 3, kind: 'hello', key: this.who === 'A' ? KEY_A : KEY_B, since }));
      this.sock = s;
      this.drain();
      for (const w of this.waiting.splice(0)) this.send(w);
    }
    send(w: { c: number; i: Intent }) {
      if (!this.sock) return void this.waiting.push(w);
      room.message(this.sock, JSON.stringify({ v: 3, c: w.c, ...w.i }));
      this.sent.push(w);
    }
    /** The last `k` sent again, as after a reconnect that missed their acks. */
    resendLast(k: number) {
      for (const w of this.sent.slice(-k)) if (this.sock) room.message(this.sock, JSON.stringify({ v: 3, c: w.c, ...w.i }));
    }
    close() {
      if (!this.sock) return;
      this.sock.closed = true;
      room.close(this.sock);
      this.sock = null;
    }
    /** A change of mine: folded at once (my clock), then sent. */
    act(i: Intent): boolean {
      // a shake carries when it was shaken, its identity (store/world.svelte.ts share)
      if (i.kind === 'shake') i = { ...i, at: i.at ?? clock };
      const e = { ...i, who: this.who, t: clock } as DayEvent;
      const a = apply(this.day, e, this.who);
      if (!a.fresh) return false;
      this.mine.push(e);
      this.send({ c: ++this.seq, i });
      return true;
    }
    /** Fold what the relay sent me (in its order). */
    drain() {
      for (const m of this.sock?.inbox.splice(0) ?? []) {
        const { v: _v, ...e } = m;
        const a = apply(this.day, e as DayEvent, this.who);
        if (a.beat) this.lost.push(`${m.kind}:${(m as { id?: string }).id}`);
      }
    }
  }
  return { A: new Phone('A'), B: new Phone('B'), tick: (ms = 1) => (clock += ms) };
}

/** A day without its claims' and puts' times (two phones stamp their own changes slightly apart). */
const shape = (d: WorldDay) => ({
  claims: Object.fromEntries(Object.entries(d.claims).map(([k, c]) => [k, { who: c.who, what: c.what, how: c.how }])),
  puts: Object.keys(d.puts).sort(),
  shakes: d.shakes.map((s) => [s.tree, s.drop, s.who]),
  watered: d.watered,
  wishes: d.wishes,
  walks: Object.fromEntries(Object.entries(d.walks).map(([w, x]) => [w, x?.to]))
});

describe('the shared day: two phones on the relay', () => {
  it('fold the same island from interleaved changes', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    A.act({ kind: 'pick', id: 's1000', what: 'shell:conch', at: [150, 40] });
    tick();
    B.act({ kind: 'catch', what: 'sea-bass', id: 'sea:100', at: [120, -40], how: 'rod' });
    tick();
    B.act({ kind: 'shake', tree: 'oak-p1', drop: 'branch' });
    A.act({ kind: 'world', op: 'watered', id: '0-1' });
    tick();
    A.act({ kind: 'put', id: 'p1', what: 'present', at: [200, 300] });
    B.act({ kind: 'walk', to: [195, 900] });
    tick();
    A.act({ kind: 'walk', to: [100, 500] });
    A.act({ kind: 'world', op: 'wished', id: '2026-11-02' });
    // A has not heard B's yet, nor B A's: then the relay's messages arrive
    A.drain();
    B.drain();
    expect(shape(A.day)).toEqual(shape(B.day));
    expect(takenIds(A.day)).toEqual(new Set(['s1000']));
    expect(caught(B.day, 'sea:100')?.who).toBe('B');
    expect(lying(B.day).map((p) => p.id)).toEqual(['p1']);
    expect(Object.values(B.day.wishes['2026-11-02'] ?? {}).reduce((s, n) => s + (n ?? 0), 0)).toBe(1);
    expect(A.day.walks).toMatchObject({ A: { to: [100, 500] }, B: { to: [195, 900] } });
  });

  it('two people tapping the same bug: the relay’s first wins, the other phone sees it caught by them', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    // both tap it before either hears the other: B's reaches the relay first
    expect(B.act({ kind: 'catch', what: 'tarantula', id: 'bug:777', at: [60, 300], how: 'net' })).toBe(true);
    expect(A.act({ kind: 'catch', what: 'tarantula', id: 'bug:777', at: [60, 300], how: 'net' })).toBe(true);
    tick();
    A.drain();
    B.drain();
    expect(caught(A.day, 'bug:777')?.who).toBe('B');
    expect(caught(B.day, 'bug:777')?.who).toBe('B');
    expect(A.lost).toEqual(['catch:bug:777']);
    expect(B.lost).toEqual([]);
    // the same with a shell: A's first this time
    A.act({ kind: 'pick', id: 's2000', what: 'shell:cowrie' });
    B.act({ kind: 'pick', id: 's2000', what: 'shell:cowrie' });
    A.drain();
    B.drain();
    expect(taken(A.day, 's2000')?.who).toBe('A');
    expect(taken(B.day, 's2000')?.who).toBe('A');
    expect(B.lost).toEqual(['pick:s2000']);
    // once it's theirs, a tap of mine claims nothing
    expect(B.act({ kind: 'pick', id: 's2000', what: 'shell:cowrie' })).toBe(false);
  });

  it('a tree’s present shaken out on both phones at once: the relay keeps the first put, both phones have it as theirs', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    expect(B.act({ kind: 'put', id: 'tf:oak-m1', what: 'present', at: [312, 474] })).toBe(true);
    expect(A.act({ kind: 'put', id: 'tf:oak-m1', what: 'present', at: [312, 474] })).toBe(true);
    tick();
    A.drain();
    B.drain();
    expect(canonical(A.day)).toBe(canonical(B.day));
    expect(A.day.puts['tf:oak-m1'].who).toBe('B');
    // opened by A: gone on both (first wins, as any present)
    expect(A.act({ kind: 'pick', id: 'tf:oak-m1', what: 'present:item:rattan-armchair', at: [312, 474] })).toBe(true);
    expect(B.act({ kind: 'pick', id: 'tf:oak-m1', what: 'present:item:rattan-armchair', at: [312, 474] })).toBe(true);
    A.drain();
    B.drain();
    expect(lying(A.day)).toEqual([]);
    expect(lying(B.day)).toEqual([]);
    expect(taken(B.day, 'tf:oak-m1')?.who).toBe('A');
  });

  it('a phone that lost its own record (a new origin) gets my claims back in the replay: what I opened lies on no phone, and can’t be claimed again', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    expect(A.act({ kind: 'put', id: 'pa1', what: 'present', at: [160, 40] })).toBe(true);
    expect(A.act({ kind: 'pick', id: 'pa1', what: 'present:item:sword', at: [160, 40] })).toBe(true);
    expect(A.act({ kind: 'put', id: 'pa2', what: 'present', at: [280, 50] })).toBe(true);
    tick();
    A.close();
    // A's phone again, its storage gone: the day comes back from the relay (mine too, batched)
    const A2 = new (Object.getPrototypeOf(A).constructor)('A') as typeof A;
    A2.open(dayStart(DAY));
    expect(taken(A2.day, 'pa1')?.who).toBe('A');
    expect(lying(A2.day).map((p) => p.id)).toEqual(['pa2']);
    expect(A2.act({ kind: 'pick', id: 'pa1', what: 'present:item:sword' })).toBe(false);
    expect(A2.act({ kind: 'pick', id: 'pa2', what: 'present:item:typewriter' })).toBe(true);
    B.drain();
    expect(lying(B.day)).toEqual([]);
  });

  it('a scripted session of every kind (conflicts, a dropped socket and its resends, a late join in one replay): the same canonical day on every phone', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    const both = () => (A.drain(), B.drain());
    for (let i = 0; i < 40; i++) {
      tick(700);
      const p = i % 3 ? A : B, q = p === A ? B : A;
      const at = T0 + i * 700;
      switch (i % 8) {
        case 0: p.act({ kind: 'catch', what: 'sea-bass', id: `sea:${i}`, at: [120, -60], how: 'rod' }); break;
        case 1: p.act({ kind: 'pick', id: `s${i}`, what: 'find:shell:cowrie', at: [150, 40] }); break;
        case 2: p.act({ kind: 'put', id: `p${p.who.toLowerCase()}${i}`, what: 'present', at: [200, 400] }); break;
        case 3: p.act({ kind: 'shake', tree: `oak-${i}`, drop: 'branch', at }); break;
        case 4: p.act({ kind: 'world', op: 'watered', id: `fl:${i}:500` }); break;
        case 5: p.act({ kind: 'walk', to: [100 + i, 500], from: [132, 214], s: at, ms: 900 }); break;
        case 6: p.act({ kind: 'world', op: 'woke', id: 'gulliver' }); break;
        default: p.act({ kind: 'world', op: 'wished', id: '2026-11-02' });
      }
      // now and then both tap the same thing at once (the relay's first wins)
      if (i % 5 === 0) {
        p.act({ kind: 'pick', id: `both${i}`, what: 'weed' });
        q.act({ kind: 'pick', id: `both${i}`, what: 'weed' });
      }
      if (i % 2) both();
      // B's socket drops for a stretch: what it does meanwhile goes after it's back (a resend of one the relay has is
      // acked, not kept twice)
      if (i === 20) B.close();
      if (i === 26) {
        B.open(T0);
        B.resendLast(4);
      }
    }
    both();
    const C = new (Object.getPrototypeOf(B).constructor)('B') as typeof B;
    C.open(dayStart(DAY));
    const hashes = [A, B, C].map((p) => hash(canonical(p.day)));
    expect(new Set(hashes).size).toBe(1);
    expect(Object.keys(A.day.claims).length).toBeGreaterThan(10);
    expect(A.day.woke.gulliver).toBeDefined();
  });

  it('a phone opening later puts today’s island back together from the relay (and its own changes)', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    for (let i = 0; i < 30; i++) {
      tick(1000);
      const p = i % 2 ? A : B;
      p.act({ kind: 'pick', id: `w${i}`, what: 'weed' });
      if (i % 5 === 0) p.act({ kind: 'shake', tree: `oak-${i}`, drop: i % 10 ? 'branch' : 'nest' });
      if (i % 7 === 0) p.act({ kind: 'walk', to: [100 + i, 500] });
    }
    A.drain();
    B.drain();
    // B's phone reloads with nothing but its own kept changes; the relay replays the day (A's, and B's again: one each)
    const B2 = new (Object.getPrototypeOf(B).constructor)('B') as typeof B;
    for (const e of B.mine) apply(B2.day, e, 'B');
    B.close();
    B2.open();
    expect(shape(B2.day)).toEqual(shape(A.day));
    // and with the relay gone (both apps were closed, the relay had an outage): the sheet's two day rows
    const fresh = emptyDay(DAY);
    applyRow(fresh, rowOf(A.day, 'A'), 'A', T0 + 60_000, 'B');
    applyRow(fresh, rowOf(B.day, 'B'), 'B', T0 + 60_000, 'B');
    expect(takenIds(fresh)).toEqual(takenIds(A.day));
    expect(fresh.shakes.map((s) => [s.tree, s.drop, s.who])).toEqual(A.day.shakes.map((s) => [s.tree, s.drop, s.who]));
    expect(fresh.walks.A?.to).toEqual(A.day.walks.A?.to);
  });

  it('the relay refuses a second nest from a tree within the hour, so the phones agree on it', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    A.act({ kind: 'shake', tree: 'oak-k1', drop: 'nest' });
    tick(10 * 60_000);
    B.drain();
    B.act({ kind: 'shake', tree: 'cedar-k1', drop: 'nest' });
    A.drain();
    expect(A.day.shakes.map((s) => s.tree)).toEqual(['oak-k1', 'cedar-k1']);
    expect(shape(A.day)).toEqual(shape(B.day));
  });

  it('a phone opening later folds a row written before its writer lost a race, then the relay’s winner: the winner’s', () => {
    // A and B grab the same weed at once; the relay keeps B's. A's row went to the sheet before A heard it lost.
    const staleA = { taken: ['w1'], puts: [], shakes: [], watered: [], wishes: {} };
    for (const me of ['A', 'B'] as const) {
      const d = emptyDay(DAY);
      applyRow(d, staleA, 'A', T0 + 500, me);
      expect(apply(d, { kind: 'pick', id: 'w1', what: 'weed', who: 'B', t: T0 }, me).fresh).toBe(true);
      expect(taken(d, 'w1')?.who, me).toBe('B');
      // the replay again changes nothing
      expect(apply(d, { kind: 'pick', id: 'w1', what: 'weed', who: 'B', t: T0 }, me).fresh).toBe(false);
    }
  });

  it('a snowboy\'s large snowflake: each person\'s once a day (`sf:<who>:t`), again the next day', () => {
    const d = emptyDay(DAY), sf = (who: Who, t = T0) => apply(d, { kind: 'pick', id: `sf:${who}:t`, what: 'large-snowflake', who, t }, who).fresh;
    expect([sf('A'), sf('A', T0 + 60_000), sf('B'), sf('G')]).toEqual([true, false, true, true]);
    const next = emptyDay(DAY + 1);
    expect(apply(next, { kind: 'pick', id: 'sf:A:t', what: 'large-snowflake', who: 'A', t: T0 + 86_400_000 }, 'A').fresh).toBe(true);
  });

  it('a catch is on the day row too: a phone that never heard it (made offline) has it caught, by its catcher', () => {
    const d = emptyDay(DAY);
    apply(d, { kind: 'catch', what: 'koi', id: 'fresh:99', how: 'net', who: 'A', t: T0 }, 'A');
    apply(d, { kind: 'pick', id: 'w1', what: 'weed', who: 'A', t: T0 }, 'A');
    // (a claim too long for the row's ids stays off it)
    apply(d, { kind: 'catch', what: 'koi', id: 'x'.repeat(30), how: 'net', who: 'A', t: T0 }, 'A');
    const row = rowOf(d, 'A');
    expect(row.taken).toEqual(['fresh:99', 'w1'].map((id) => (id === 'w1' ? id : `catch:${id}`)));
    const b = emptyDay(DAY);
    applyRow(b, row, 'A', T0 + 60_000, 'B');
    expect(caught(b, 'fresh:99')?.who).toBe('A');
    expect(taken(b, 'w1')?.who).toBe('A');
    // A's own, heard from the relay at last, is the same claim (B's own try is world.share's to refuse: store/world.test)
    expect(apply(b, { kind: 'catch', what: 'koi', id: 'fresh:99', how: 'net', who: 'A', t: T0 }, 'B')).toEqual({ fresh: true, beat: null });
    expect(caught(b, 'fresh:99')).toMatchObject({ who: 'A', what: 'koi', how: 'net' });
  });

  it('a snowball\'s last roll wins on both phones (whoever rolled it), the day row backs it up', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    A.act({ kind: 'roll', id: 'sb1', at: [100, 500], s: 20, end: 'ok' });
    tick();
    B.act({ kind: 'roll', id: 'sb1', at: [130, 520], s: 30, end: 'stop' });
    B.act({ kind: 'roll', id: 'sb2', at: [300, 700], s: 10, end: 'broke' });
    A.drain();
    B.drain();
    expect(canonical(A.day)).toBe(canonical(B.day));
    expect(A.day.balls.sb1).toMatchObject({ at: [130, 520], s: 30, end: 'stop', who: 'B' });
    // my own roll heard back (the replay of a phone that lost its record) is no news
    expect(apply(A.day, { kind: 'roll', id: 'sb1', at: [130, 520], s: 30, end: 'stop', who: 'B', t: T0 + 50 }, 'A').fresh).toBe(false);
    // the row: each ball the person rolled last, a broken one as −1; folded back on a phone that has nothing
    const row = rowOf(B.day, 'B');
    expect(row.snow).toEqual([['sb1', 130, 520, 30, T0 + 1], ['sb2', 300, 700, -1, T0 + 1]]);
    expect(rowOf(A.day, 'A').snow).toBeUndefined();
    const fresh = emptyDay(DAY);
    applyRow(fresh, row, 'B', T0 + 9, 'A');
    expect(fresh.balls).toEqual({ sb1: { at: [130, 520], s: 30, end: 'ok', who: 'B', t: T0 + 1 }, sb2: { at: [300, 700], s: 0, end: 'broke', who: 'B', t: T0 + 1 } });
  });

  it('ignores another day’s changes, and repeats', () => {
    const d = emptyDay(DAY);
    expect(apply(d, { kind: 'pick', id: 'w1', what: 'weed', who: 'A', t: dayStart(DAY) - 1 }, 'B').fresh).toBe(false);
    const e: DayEvent = { kind: 'pick', id: 'w1', what: 'weed', who: 'A', t: T0 };
    expect(apply(d, e, 'B').fresh).toBe(true);
    expect(apply(d, e, 'B').fresh).toBe(false);
    expect(apply(d, { kind: 'walk', to: [1, 2], who: 'A', t: T0 }, 'B').fresh).toBe(true);
    expect(apply(d, { kind: 'walk', to: [3, 4], who: 'A', t: T0 - 5 }, 'B').fresh).toBe(false); // an older one
  });

  it('a sleeping visitor woken by either of us is up on both phones, once (by whoever woke him first)', () => {
    const { A, B, tick } = island();
    A.open();
    B.open();
    expect(A.act({ kind: 'world', op: 'woke', id: 'gulliver' })).toBe(true);
    tick();
    B.drain();
    expect(B.act({ kind: 'world', op: 'woke', id: 'gulliver' })).toBe(false);
    expect(A.day.woke).toEqual({ gulliver: 'A' });
    expect(B.day.woke).toEqual({ gulliver: 'A' });
  });
});

describe('what lay about at a moment (lyingAt: a slot’s keep-clear area, the same on both phones)', () => {
  it('only the puts made by then and not yet taken: a later put, or a pick heard late, changes nothing', () => {
    const d = emptyDay(DAY);
    apply(d, { kind: 'put', id: 'p1', what: 'present', at: [1, 2], who: 'A', t: T0 }, 'A');
    apply(d, { kind: 'put', id: 'p2', what: 'wood', at: [3, 4], who: 'B', t: T0 + 2000 }, 'A');
    apply(d, { kind: 'pick', id: 'p1', what: 'present', who: 'B', t: T0 + 3000 }, 'A');
    const at = (t: number) => lyingAt(d, t).map((p) => p.id);
    expect(at(T0 + 1000)).toEqual(['p1']); // p2 not yet down
    expect(at(T0 + 2500)).toEqual(['p1', 'p2']); // p1's pick not yet
    expect(at(T0 + 3000)).toEqual(['p2']);
    expect(lying(d).map((p) => p.id)).toEqual(['p2']);
  });
});
