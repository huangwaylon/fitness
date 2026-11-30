// A one-time pairing code (`paircode` on a member's phone) redeemed for that member's key: the /money app's and the
// desk's one call, keyless, through the record's transport.
import { post } from '#lib/sync/transport.ts';
import type { PersonId } from '#lib/types.ts';

/** A redeem refused, as a page says it: `wrong` the code (wrong, used, expired, malformed), `wait` the relay busy or
 *  its reply unreadable, `offline` the relay unreachable. */
export type RedeemError = 'wrong' | 'wait' | 'offline';

export async function redeemCode(code: string): Promise<{ ok: true; me: PersonId; key: string } | { ok: false; error: RedeemError }> {
  const r = await post<{ me?: unknown; key?: unknown }>('pairredeem', { code: code.trim().toUpperCase() }, { key: null });
  if (!r.ok) return { ok: false, error: r.error === 'forbidden' || r.error === 'bad_request' ? 'wrong' : r.error === 'offline' ? 'offline' : 'wait' };
  return typeof r.key === 'string' && (r.me === 'A' || r.me === 'B') ? { ok: true, me: r.me, key: r.key } : { ok: false, error: 'wait' };
}
