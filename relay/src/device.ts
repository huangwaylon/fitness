// The paired devices (docs/finance.md "Paired devices"): a device that redeemed a pairing code holds a device token, not
// its member's key. The token is stateless and signed, so the Worker's key gate checks it without the record:
//   `d1` · `a`|`b` (whose) · 24 hex (the device id, random) · 64 hex (HMAC-SHA256 under that member's key, lower case,
//   of `island-device.<A|B>.<id>`)
// all lower-case hex (91 characters), so it passes every check of a key's shape (the gate's scan, the app's storage and
// its paste field) and an old /money build stores it as it stored the key. Only the members' keys sign one, so the
// guest can never make one; rotating a member's key ends all of theirs.
// The record keeps one row per live device (`fin_dev`: id, whose, a label, made, last seen as a Tokyo date) and answers
// a token only while its row is there: revoking deletes the row, and the record (every `/api` request reaches the one
// object) refuses the token from its next request. Each device's row is read once per object life (kept in memory),
// its `seen` written at most once a day. A token opens the record's `/api` only (the /money app's whole need): the room,
// /log, /stt and the other routes take the members' keys alone (auth.ts keyOwner).
import type { PersonId } from '../../app/src/lib/contract/api.ts';
import { localDateAt } from '../../app/src/lib/contract/tokyo.ts';
import { sameKey } from '../../app/src/lib/contract/ticket.ts';
import { hmacHex } from './sha256.ts';
import { fail, type Rec, type Reply, type StoreBase } from './storeBase.ts';
import type { Keys } from './auth.ts';

export const DEV_TABLES = [
  // (`seen`: the Tokyo date of its last request; `made`: ms)
  'CREATE TABLE IF NOT EXISTS fin_dev (id TEXT PRIMARY KEY, who TEXT NOT NULL, label TEXT NOT NULL, made INTEGER NOT NULL, seen TEXT NOT NULL) WITHOUT ROWID'
];
/** A member's live devices at most (a redeem past it: `busy`). */
export const DEV_MAX = 10;
const LABEL_MAX = 40;

const TOKEN_RE = /^d1([ab])([0-9a-f]{24})([0-9a-f]{64})$/;
const keyOf = (who: PersonId, keys: Keys): string => (who === 'A' ? keys.KEY_A : keys.KEY_B)?.trim().toLowerCase() ?? '';
const macOf = (key: string, who: PersonId, id: string): string => hmacHex(key, `island-device.${who}.${id}`);

/** A new device token for `who`'s device `id` (24 hex), or null when that member has no key set. */
export function deviceToken(keys: Keys, who: PersonId, id: string): string | null {
  const key = keyOf(who, keys);
  return key && /^[0-9a-f]{24}$/.test(id) ? `d1${who.toLowerCase()}${id}${macOf(key, who, id)}` : null;
}

/** Whose device token this is and its id, its signature checked (constant time), or null. Stateless: says nothing of
 *  whether it was revoked (the record's DevCore.owner does). */
export function deviceOf(token: string, keys: Keys): { who: PersonId; id: string } | null {
  const m = TOKEN_RE.exec(token.toLowerCase());
  if (!m) return null;
  const who: PersonId = m[1] === 'a' ? 'A' : 'B';
  const key = keyOf(who, keys);
  return key && sameKey(macOf(key, who, m[2]), m[3]) ? { who, id: m[2] } : null;
}

/** A label as kept: one line, ≤ LABEL_MAX characters (the default when none). */
function labelOf(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  return [...s].slice(0, LABEL_MAX).join('') || 'device';
}

type DevRow = { who: string; label: string; made: number; seen: string };

export class DevCore {
  /** Each device's row as read this object life (null: none, revoked). */
  private known = new Map<string, { who: string; seen: string } | null>();

  constructor(private readonly b: StoreBase) {}

  private today(): string {
    return localDateAt(this.b.io.now());
  }

  /** A device token's member while its device is paired (its `seen` moved to today, a write a day), or null. */
  owner(key: unknown): PersonId | null {
    const d = typeof key === 'string' ? deviceOf(key, this.b.io.keys) : null;
    if (!d) return null;
    let r = this.known.get(d.id);
    if (r === undefined) {
      r = this.b.io.sql.exec<{ who: string; seen: string }>('SELECT who, seen FROM fin_dev WHERE id = ?', d.id).toArray()[0] ?? null;
      this.known.set(d.id, r ? { who: r.who, seen: r.seen } : null);
    }
    if (!r || r.who !== d.who) return null;
    const day = this.today();
    if (r.seen !== day) {
      this.b.io.sql.exec('UPDATE fin_dev SET seen = ? WHERE id = ?', day, d.id);
      r.seen = day;
    }
    return d.who;
  }

  /** The device id of a token (signature checked; revoked or not), or null. */
  idOf(key: unknown): string | null {
    return typeof key === 'string' ? (deviceOf(key, this.b.io.keys)?.id ?? null) : null;
  }

  /** A new device of `who` (a pairing code redeemed): its row and its token; `busy` past DEV_MAX. In the caller's
   *  transaction. */
  add(who: PersonId, label: unknown): { id: string; key: string } | null {
    const n = Number(this.b.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM fin_dev WHERE who = ?', who).toArray()[0]?.n ?? 0);
    if (n >= DEV_MAX) return null;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
    const key = deviceToken(this.b.io.keys, who, id);
    if (!key) return null;
    const day = this.today();
    this.b.io.sql.exec('INSERT INTO fin_dev (id, who, label, made, seen) VALUES (?, ?, ?, ?, ?)', id, who, labelOf(label), this.b.io.now(), day);
    this.known.set(id, { who, seen: day });
    return { id, key };
  }

  /** `devices` (a member's): every paired device, newest first, `self` the asking device's id (a token's). */
  list(key: unknown): Reply {
    const rows = this.b.io.sql.exec<DevRow & { id: string }>('SELECT id, who, label, made, seen FROM fin_dev ORDER BY made DESC').toArray();
    const self = this.idOf(key);
    return { ok: true, devices: rows.map((r) => ({ id: r.id, who: r.who, label: r.label, made: Number(r.made), seen: r.seen })), ...(self ? { self } : {}) };
  }

  /** `devrevoke {id?}` (a member's, any paired device; no `id`: the asking device itself): its row gone, its token
   *  refused from the next request. `forbidden` `unknown` for an id not paired. */
  revoke(key: unknown, body: Rec): Reply {
    const id = body.id === undefined ? this.idOf(key) : body.id;
    if (typeof id !== 'string' || !/^[0-9a-f]{24}$/.test(id)) return fail('bad_request');
    const gone = this.b.io.sql.exec<{ who: string }>('DELETE FROM fin_dev WHERE id = ? RETURNING who', id).toArray().length > 0;
    this.known.set(id, null);
    this.b.io.log?.('fin.dev', { op: 'revoke', ok: gone, self: id === this.idOf(key) });
    return gone ? { ok: true } : fail('forbidden', 'unknown');
  }
}
