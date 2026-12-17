// THE read of the record's money (`snapshot {kinds}`, paged): the /money app's (standalone.svelte.ts: `fin`, polled
// `since`) and the desk's (desk/deskStore.svelte.ts: `fin`, then the member's own bank lines, `bank`). Each kind read
// to its end (a page may come back empty with a `next`: read on), the first reply's head (who, the time the next read
// is `since`, the record's epoch). The rows as the record sends them: fold.ts finRowsOf parses them, contract/finSlot.ts
// finSlot keys them.
import { SNAPSHOT_PAGE, type EventRow, type Who } from '#lib/contract/api.ts';
import type { SnapshotKind } from '#lib/contract/finSlot.ts';
import { post, type ApiError } from '#lib/sync/transport.ts';

export interface FinRead {
  me: Who;
  /** The record's time at the first reply: the next read's `since`. */
  now: string;
  /** The record's epoch (another: it was rebuilt, everything read again). */
  rev: string;
  rows: EventRow[];
}

type Reply = { me: Who; now: string; rev: string; rows?: { events?: EventRow[] }; next?: string };

/**
 * The rows of `kinds`, in that order, since `since` (null: all). `key` the key to read with (else the device's, the
 * transport's own); `page` the rows a page; `stop` asked after each page (a pairing changed meanwhile: null, nothing
 * read kept). A refusal comes back as the transport said it.
 */
export async function readFin(kinds: readonly SnapshotKind[], since: string | null, o: { key?: string; page?: number; stop?: () => boolean } = {}): Promise<FinRead | { error: ApiError } | null> {
  let head: Reply | null = null;
  const rows: EventRow[] = [];
  for (const kind of kinds) {
    let after: string | undefined;
    for (;;) {
      const r = await post<Reply>('snapshot', { kinds: kind, page: o.page ?? SNAPSHOT_PAGE, ...(since ? { since } : {}), ...(after ? { after } : {}) }, o.key ? { key: o.key } : {});
      if (o.stop?.()) return null;
      if (!r.ok) return { error: r.error };
      head ??= r;
      rows.push(...(r.rows?.events ?? []));
      if (!r.next) break;
      after = r.next;
    }
  }
  return head && { me: head.me, now: head.now, rev: head.rev, rows };
}
