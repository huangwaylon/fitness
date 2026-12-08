// The viewer's read of a share (docs/sharing.md "The viewer"): `POST <relay>/share` with the token as text/plain JSON
// (a simple request: no preflight; the token never in a URL) and `k` the kinds the viewer shows (another kind's link
// answers gone, uncounted, no snapshot). No key: the viewer is another origin, never paired. Never throws: the reply
// (contract/share.ts readReplyOf) or `offline`.
import { readReplyOf, type ShareKind, type ShareReadReply } from '#lib/contract/share.ts';
import { relayUrl } from '#lib/sync/transport.ts';

const TIMEOUT_MS = 15_000;

export type ShareRead = ShareReadReply | { ok: false; error: 'offline' };

export async function shareRead(token: string, k?: ShareKind[], fetcher: typeof fetch = (...a) => fetch(...a), url = relayUrl('/share')): Promise<ShareRead> {
  if (!url) return { ok: false, error: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ t: token, ...(k ? { k } : {}) }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctrl.signal
    });
    // (a 429 whatever its body: Cloudflare's own rate-limit page, before the relay, is busy too, not offline)
    if (res.status === 429) return { ok: false, error: 'busy' };
    const r = readReplyOf(await res.json().catch(() => null));
    // (an answer that isn't ours: an error page on the way, a relay down) the page offers もう一度, as offline
    return r ?? { ok: false, error: 'offline' };
  } catch {
    return { ok: false, error: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}
