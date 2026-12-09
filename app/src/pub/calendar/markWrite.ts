// The friends' mark write (docs/calendar.md "The viewer"): `POST <relay>/share/mark` with `{t, m, c}` as text/plain JSON
// (a simple request: no preflight), no credentials, no referrer, 15 s at most; `keepalive` as the page hides (sync's).
// Never throws: the reply as the board's CalIO reads it (contract/calendar.ts calMarkReplyOf; a 429 whatever its body,
// Cloudflare's own page too, is busy), or `offline` (no answer, or one that isn't ours).
import { CAL_MARK_PATH, calMarkReplyOf, type CalCell } from '#lib/contract/calendar.ts';
import type { CalIOResult } from '#lib/calendar/sync.svelte.ts';
import { relayUrl } from '#lib/sync/transport.ts';

const TIMEOUT_MS = 15_000;

export async function markWrite(token: string, m: string, cells: CalCell[], keepalive = false, fetcher: typeof fetch = (...a) => fetch(...a), url = relayUrl(CAL_MARK_PATH)): Promise<CalIOResult> {
  if (!url) return { ok: false, error: 'offline' };
  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ t: token, m, c: cells }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (res.status === 429) return { ok: false, error: 'busy' };
    const r = calMarkReplyOf(await res.json().catch(() => null));
    if (!r) return { ok: false, error: 'offline' };
    return r.ok ? r : { ok: false, error: r.error };
  } catch {
    return { ok: false, error: 'offline' };
  }
}
