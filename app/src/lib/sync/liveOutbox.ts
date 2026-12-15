// The live socket's outbox (docs/backend.md#live-sync): the kept intents not yet acked, by their sequence number, kept
// across a reload or a kill (≤ OUTBOX_MAX, a person key's own) and shared by the app's tabs (each merges the other's
// entries before it writes); and where the hello's `since` is kept. The socket's sending, resends and acks are live.ts's.
import { LIVE, localKV, readJson, remove, writeJson } from './storage.ts';
import { fnv1a } from '../random.ts';
import { dayStart, parseClient, tokyoDayNum, type Intent, type LiveV } from '../contract/live-protocol.ts';

/** Kept intents waiting for their ack at most: past it, the oldest layout op goes first (an editor's big save must
 *  never push out a catch; the record carries the layout), else the oldest (the sheet's day row still has them). */
export const OUTBOX_MAX = 120;

/** A numbered intent as sent (the outbox's). */
export type Sent = { v: LiveV; c?: number } & Intent;
/** A numbered intent as sent, or null for anything else. */
function sentOf(m: unknown): Sent | null {
  const p = parseClient(JSON.stringify(m ?? 0));
  return p && p.kind !== 'hello' && p.kind !== 'ping' && p.kind !== 'got' ? p : null;
}
/** A person key's tag (never the key itself in storage twice): its FNV-1a hash. */
const keyTag = (key: string): string => fnv1a(key.toLowerCase()).toString(36);

/** A kept intent as the outbox store keeps it: its number, the message as sent, its Tokyo day of making, and how often
 *  its ack went overdue on a socket that was alive (`n`, absent: never). */
export interface KeptOut {
  c: number;
  m: Sent;
  d: number;
  n?: number;
}

/** Where the outbox is kept: `get(key)` what was waiting for this person key (another key's is dropped), `set` it all
 *  again after each change; `watch(fn)`: `fn` when another tab of the app wrote it (its `storage` event). Two tabs share
 *  the one copy: each merges the other's entries in before it writes (docs/backend.md#live-sync "Two tabs"). */
export interface OutboxStore {
  get(key: string | null): KeptOut[];
  /** False when nothing was written (storage full or blocked, no key): the stored copy is as it was. */
  set(key: string | null, es: readonly KeptOut[]): boolean;
  watch?(fn: () => void): () => void;
}

/** Where `since` is kept: `get()` the last heard today (or today's start: the whole day), `set(t)` after each one. */
export interface SinceStore {
  get(now: number): number;
  set(t: number): void;
}

/** `since` in localStorage (`island.liveSince` = `{day, t}`), a new Tokyo day starting from its midnight. */
export const storedSince: SinceStore = {
  get(now) {
    const d = tokyoDayNum(now), s = readJson<{ day?: unknown; t?: unknown }>(localKV(), LIVE.since);
    return s && s.day === d && typeof s.t === 'number' && Number.isFinite(s.t) ? s.t : dayStart(d);
  },
  set(t) {
    writeJson(localKV(), LIVE.since, { day: tokyoDayNum(t), t });
  }
};

/** The outbox in localStorage (`island.liveOutbox` = `{k, es}`: whose key, by a hash, and its entries). */
export const storedOutbox: OutboxStore = {
  get(key) {
    const o = readJson<{ k?: unknown; es?: unknown }>(localKV(), LIVE.outbox);
    if (!o || !key || o.k !== keyTag(key) || !Array.isArray(o.es)) return [];
    // (each message as the relay would read it, parseClient: storage is another tab's, an older build's, or garbled)
    return (o.es as Partial<Record<keyof KeptOut, unknown>>[]).flatMap((e) => {
      const m = typeof e?.c === 'number' && typeof e.d === 'number' && sentOf(e.m);
      return m ? [{ ...e, m } as KeptOut] : [];
    });
  },
  set(key, es) {
    if (!es.length) return remove(localKV(), LIVE.outbox), true;
    return !!key && writeJson(localKV(), LIVE.outbox, { k: keyTag(key), es });
  },
  watch(fn) {
    if (typeof window === 'undefined') return () => {};
    const on = (e: StorageEvent) => void (e.key === LIVE.outbox && fn());
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }
};

/** A kept intent waiting for its ack (the outbox's): `at` when it last went (0: not yet), `due` when its ack is
 *  overdue, `n` how often it went again on this socket. */
export interface Out {
  m: Sent;
  /** The Tokyo day it was made on (the relay's clock): another day's is that day's, gone. */
  d: number;
  at: number;
  due: number;
  n: number;
  /** How often its ack went overdue on a socket that was alive, across sockets and reloads (kept: KeptOut `n`). */
  tries: number;
  /** Turned away by the socket's buffer while connected: never on the wire, waiting for it to drain (put, drain). */
  off: boolean;
  /** The room said `busy` for it: its next resend is no try. */
  busy: boolean;
}

/** The kept intents whose ack is overdue at `now` (live.ts acks), in outbox order: nothing heard since one went
 *  (`heardAt`), the socket is asked (a probe: only no answer gives it up; a slow link's late ack or a frozen tab isn't a
 *  dead socket), it looked at again after the verdict; else (alive, and the room said nothing: over its limit, or it
 *  couldn't read it) each goes again (`again`), `burst` at most (`capped`: the rest later), each such miss a try:
 *  `triesMax` and it's given up (`gone`, told in its place among the resends: a listener's own send then goes where it
 *  went before the split, review X9-01). One the room turned away (`busy`) is no try. Changes the entries' due, tries
 *  and busy; the caller sends and tells, in this order. */
export function overdue(outbox: ReadonlyMap<number, Out>, now: number, heardAt: number, o: { ackMs: number; burst: number; triesMax: number }): { acts: ({ again: Out } | { gone: [number, Out] })[]; ask: boolean; capped: boolean } {
  const acts: ({ again: Out } | { gone: [number, Out] })[] = [];
  let ask = false, capped = false, n = 0;
  for (const [c, x] of outbox) {
    if (!x.at || x.due > now) continue;
    if (heardAt < x.at) {
      ask = true;
      x.due = now + o.ackMs + 100;
      continue;
    }
    if (n >= o.burst) {
      capped = true;
      break;
    }
    if (x.busy) x.busy = false;
    else if (++x.tries >= o.triesMax) {
      acts.push({ gone: [c, x] });
      continue;
    }
    n++;
    acts.push({ again: x });
  }
  return { acts, ask, capped };
}

/** A new outbox entry for `m`, made on Tokyo day `d`, not yet sent (`tries`: its overdue acks so far, a kept one's). */
export const newOut = (m: Sent, d: number, tries = 0): Out => ({ m, d, at: 0, due: Infinity, n: 0, tries, off: false, busy: false });
const kept = (e: KeptOut): Out => newOut(e.m, e.d, typeof e.n === 'number' ? e.n : 0);

/** The outbox: `items` the kept intents by number, in order (what a reload or a kill left unsent goes after the first
 *  welcome, as a reconnect's would). `fresh(outs)`: entries another tab added (to send if the socket is up);
 *  `rekeyed()`: paired again as someone else (the socket that said hello on the last key goes). */
export class Outbox {
  readonly items = new Map<number, Out>();
  #store: OutboxStore;
  #keyOf: () => string | null;
  #key: string | null;
  #fresh: (outs: Out[]) => void;
  #rekeyed: () => void;
  #seq: number;
  /** Two tabs, one stored outbox: the numbers it held as this tab last read or wrote it, and those this tab took out
   *  since (acked, dropped) that another tab's copy may still hold. */
  #stored: Set<number>;
  #gone = new Set<number>();
  #saving = false;

  constructor(store: OutboxStore, key: () => string | null, on: { fresh(outs: Out[]): void; rekeyed(): void }) {
    this.#store = store;
    this.#keyOf = key;
    this.#key = key();
    this.#fresh = on.fresh;
    this.#rekeyed = on.rekeyed;
    this.#load();
    this.#seq = Math.max(0, ...this.items.keys());
    this.#stored = new Set(this.items.keys());
  }

  #load(): void {
    for (const e of this.#store.get(this.#key).slice(-OUTBOX_MAX)) this.items.set(e.c, kept(e));
  }

  /** A new sequence number: the clock's, never one used. */
  nextSeq(): number {
    return (this.#seq = Math.max(Date.now(), this.#seq + 1));
  }

  /** Out (acked, dropped, replaced): another tab's copy of it is never taken back in. */
  forget(c: number): void {
    this.items.delete(c);
    this.#gone.add(c);
    if (this.#gone.size > 4 * OUTBOX_MAX) this.#gone.delete(this.#gone.values().next().value!);
  }

  /** The stored outbox as another tab left it, merged into mine: what it took out (acked on its socket) goes here too,
   *  what it added comes in (sent on my socket if it's up; the room acks a repeat of one without relaying it twice). */
  #adopt(es: readonly KeptOut[]): void {
    const there = new Set(es.map((e) => e.c));
    for (const c of [...this.items.keys()]) if (this.#stored.has(c) && !there.has(c)) this.items.delete(c);
    const fresh: Out[] = [];
    for (const e of es) {
      if (this.items.has(e.c) || this.#gone.has(e.c)) continue;
      const k = kept(e);
      this.items.set(e.c, k);
      fresh.push(k);
      if (e.c > this.#seq) this.#seq = e.c;
    }
    this.#stored = there;
    this.#fresh(fresh);
  }

  /** Paired again as someone else (the pairing page: the same page, this one socket, which the backend's reset stops
   *  and starts again): the outbox is that person's, never the last one's sent or kept under the new key. */
  rekey(): void {
    const key = this.#keyOf();
    if (key === this.#key) return;
    this.#key = key;
    this.items.clear();
    this.#gone.clear();
    this.#load();
    this.#stored = new Set(this.items.keys());
    this.#seq = Math.max(this.#seq, ...this.items.keys());
    this.#rekeyed();
  }

  /** Another tab's write of the stored outbox heard (its `storage` event); returns the stop. */
  watch(): (() => void) | undefined {
    return this.#store.watch?.(() => (this.rekey(), this.#adopt(this.#store.get(this.#key))));
  }

  /** Written once per burst of changes (another tab's entries since merged in first, never written over). */
  save(): void {
    if (this.#saving) return;
    this.#saving = true;
    queueMicrotask(() => {
      this.#saving = false;
      this.rekey();
      const key = this.#key;
      this.#adopt(this.#store.get(key));
      // (a write refused: the stored copy is still #adopt's, so the next one never takes ours for another tab's sends)
      if (this.#store.set(key, [...this.items].map(([c, e]) => ({ c, m: e.m, d: e.d, ...(e.tries ? { n: e.tries } : {}) })))) this.#stored = new Set(this.items.keys());
    });
  }
}
