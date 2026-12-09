// The friends' mark write (docs/calendar.md "The viewer"): `POST <relay>/share/mark` with `{t, m, c}` (pub/shareRead.ts
// friendPost: text/plain, no credentials, no referrer, 15 s at most; `keepalive` as the page hides: sync's). Never
// throws: the reply as the board's CalIO reads it (contract/calendar.ts calMarkReplyOf), `offline` when nothing
// answered, `busy` for an answer that isn't ours (a 429 whatever its body, a 403, a 500, an error page on the way): the
// cells kept and retried once, never looping as offline.
import { CAL_MARK_PATH, calMarkReplyOf, type CalCell } from '#lib/contract/calendar.ts';
import type { CalIOResult } from '#lib/calendar/sync.svelte.ts';
import { relayUrl } from '#lib/sync/transport.ts';
import { friendPost } from '../shareRead.ts';

export async function markWrite(token: string, m: string, cells: CalCell[], keepalive = false, url = relayUrl(CAL_MARK_PATH)): Promise<CalIOResult> {
  const r = await friendPost(url, { t: token, m, c: cells }, keepalive);
  if (!('body' in r)) return r;
  const x = calMarkReplyOf(r.body);
  if (!x) return { ok: false, error: 'busy' };
  return x.ok ? x : { ok: false, error: x.error };
}
