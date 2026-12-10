// お金's pairing codes (docs/finance.md "The record": keys per person): a member mints a short code on a paired device, a new device redeems
// it for that member's key. The table (fin_pair: a keyed hash of each code, whose it is, when it expires) is one of
// finance.ts FIN_TABLES; FinCore hands `paircode` / `pairredeem` here. Counts only in the log.
// Free of the Workers runtime (test/finance.test.ts).
import type { PersonId } from '../../app/src/lib/contract/api.ts';
import { type Reply, type StoreBase } from './storeBase.ts';
import { sha256Hex } from './finDigest.ts';
import { fail, type Rec } from './sql.ts';
import { WindowCounter } from './limit.ts';

/** A pairing code lives this long (ms), and a member holds this many live at most. */
export const PAIR_TTL_MS = 5 * 60_000;
const PAIR_LIVE_MAX = 3;
/** Code-shaped redeems a minute, everyone's together (a redeem has no key to count by; each address's are capped first
 *  in the Worker, storeRoute.ts PAIR_IP_PER_MINUTE): 40 bits of code past this rate is never guessed (≤ 150 tries in a
 *  code's 5 minutes). */
export const PAIR_TRIES_PER_MINUTE = 30;
/** A redeem's body at most (bytes; `{action, code}` is ~45): every one this small is counted by its address in the
 *  Worker, key or none (storeRoute.ts), so a larger one is refused here before the shared count above. */
export const PAIR_BODY_MAX = 512;
/** The code's letters (no 0 O 1 I: read aloud or typed from another screen), 32 so a byte's low five bits pick one evenly. */
const PAIR_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_LEN = 8;

/** A code as typed: upper case, its separators gone. */
const codeNorm = (v: string): string => v.toUpperCase().replace(/[^0-9A-Z]/g, '');

export class FinPair {
  /** The redeems of the current minute (in memory: an eviction only forgives a minute). */
  private tries = new WindowCounter(60_000);
  /** When a wrong code was last logged. */
  private codeSaid = -Infinity;

  constructor(private readonly b: StoreBase) {}

  /** A code's hash as kept: keyed with the members' keys, so a copy of the table (never dumped) can't be searched. */
  private pairHash(code: string): string {
    const k = this.b.io.keys;
    return sha256Hex(`pair|${k.KEY_A}|${k.KEY_B}|${codeNorm(code)}`);
  }

  /** `paircode` (a member: never the guest, store.ts route): a new code for `who`, PAIR_TTL_MS, once; the expired let go. */
  mint(who: PersonId): Reply {
    const now = this.b.io.now();
    const r = this.b.io.tx((): Reply => {
      this.b.io.sql.exec('DELETE FROM fin_pair WHERE exp <= ?', now);
      const live = Number(this.b.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM fin_pair WHERE who = ?', who).toArray()[0]?.n ?? 0);
      if (live >= PAIR_LIVE_MAX) return fail('busy', 'too many codes');
      const bytes = crypto.getRandomValues(new Uint8Array(PAIR_LEN));
      const raw = Array.from(bytes, (x) => PAIR_ABC[x & 31]).join('');
      const exp = now + PAIR_TTL_MS;
      this.b.io.sql.exec('INSERT OR REPLACE INTO fin_pair (h, who, exp) VALUES (?, ?, ?)', this.pairHash(raw), who, exp);
      return { ok: true, code: `${raw.slice(0, 4)}-${raw.slice(4)}`, exp };
    });
    this.b.io.log?.('fin.pair', { op: 'mint', ok: r.ok, ...(r.ok ? {} : { why: 'many' }) });
    return r;
  }

  /** `pairredeem {code}` (no key: a new device's): the code's member and key, the code gone. A code-shaped try counts
   *  towards PAIR_TRIES_PER_MINUTE in all (each address's few are shed before, in the Worker: storeRoute.ts
   *  pairLimiter); the minute's first refusal past it is logged, the rest not. A body with a key (redeeming needs none)
   *  or past PAIR_BODY_MAX `bytes` is refused uncounted: no key-holder spends the members' shared count. */
  redeem(body: Rec, bytes: number): Reply {
    if (body.key !== undefined || bytes > PAIR_BODY_MAX) return fail('bad_request');
    if (typeof body.code !== 'string' || body.code.length > 32 || codeNorm(body.code).length !== PAIR_LEN) return fail('bad_request');
    const tries = this.tries.hit('', this.b.io.now());
    if (tries > PAIR_TRIES_PER_MINUTE) {
      if (tries === PAIR_TRIES_PER_MINUTE + 1) this.b.io.log?.('fin.pair', { op: 'redeem', ok: false, why: 'busy' });
      return fail('busy');
    }
    const h = this.pairHash(body.code), now = this.b.io.now();
    const who = this.b.io.tx(() => this.b.io.sql.exec<{ who: string; exp: number }>('DELETE FROM fin_pair WHERE h = ? RETURNING who, exp', h).toArray()
      .find((r) => Number(r.exp) > now)?.who);
    const key = who === 'A' ? this.b.io.keys.KEY_A : who === 'B' ? this.b.io.keys.KEY_B : undefined;
    // (a wrong code logged once a minute, as `busy` is: a stranger's tries cost the log a row a minute, never one each)
    if (key) this.b.io.log?.('fin.pair', { op: 'redeem', ok: true });
    else if (now - this.codeSaid >= 60_000) {
      this.codeSaid = now;
      this.b.io.log?.('fin.pair', { op: 'redeem', ok: false, why: 'code' });
    }
    return key ? { ok: true, me: who as PersonId, key } : fail('forbidden', 'code');
  }
}
