// The friends' mark write (docs/calendar.md "The viewer"): `POST <relay>/share/mark` with `{t, m, c}` as text/plain JSON
// (a simple request: no preflight), no credentials, no referrer, 15 s at most; `keepalive` as the page hides (sync's).
// Never throws: the reply as the board's CalIO reads it (contract/calendar.ts calMarkReplyOf), `offline` when nothing
// answered, `busy` for an answer that isn't ours (a 429 whatever its body, a 403, a 500, an error page on the way): the
// cells kept and retried once, never looping as offline.
import { CAL_MARK_PATH, calMarkReplyOf, type CalCell } from '#lib/contract/calendar.ts';
import type { CalIOResult } from '#lib/calendar/sync.svelte.ts';
import { relayUrl } from '#lib/sync/transport.ts';

const TIMEOUT_MS = 15_000;

export async function markWrite(token: string, m: string, cells: CalCell[], keepalive = false, fetcher: typeof fetch = (...a) => fetch(...a), url = relayUrl(CAL_MARK_PATH)): Promise<CalIOResult> {
  if (!url) return { ok: false, error: 'offline' };
  let res: Response;
  try {
    res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ t: token, m, c: cells }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    return { ok: false, error: 'offline' };
  }
  const r = res.status === 429 ? null : calMarkReplyOf(await res.json().catch(() => null));
  if (!r) return { ok: false, error: 'busy' };
  return r.ok ? r : { ok: false, error: r.error };
}
