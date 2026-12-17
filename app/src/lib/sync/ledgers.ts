// The stored ledgers' parts the relay sends (docs/backend.md#the-ledger: contract/ledger.ts Ledgers; `hp` holds the
// かいがら), merged as they come in: a snapshot's, a page's, an op's ack. Pure.
import type { LedgerPart, Ledgers } from '#lib/contract/ledger.ts';
import type { Who } from '#lib/types.ts';

/** Each person's each ledger part (docs/backend.md#the-ledger) of the higher `seq` of `a` and `b` (`b`'s on a tie): a reply
 *  that started before an ack (a page of a fetch, a poll) never takes a part back. `a` itself when `b` changes nothing. */
export function newestLedgers(a: Ledgers | undefined, b: Ledgers | undefined): Ledgers | undefined {
  if (!a || !b) return b ?? a;
  let out: Ledgers | null = null;
  for (const who of Object.keys(b) as Who[]) {
    for (const part of Object.keys(b[who] ?? {}) as LedgerPart[]) {
      const x = b[who]![part]!, was = (out ?? a)[who]?.[part];
      if (was && (x.seq < was.seq || (x.seq === was.seq && x.at === was.at))) continue;
      out ??= { ...a };
      out[who] = { ...out[who], [part]: x };
    }
  }
  return out ?? a;
}

/** The latest change among `l`'s parts (an ISO instant), or null. */
export function ledgersAt(l: Ledgers | undefined): string | null {
  let at: string | null = null;
  for (const parts of Object.values(l ?? {})) for (const p of Object.values(parts ?? {})) if (p && (at === null || p.at > at)) at = p.at;
  return at;
}
