// `GET /pub` (docs/sharing.md "Publish"): what the publish workflow reads from the relay, its Bearer `PUB_KEY` (a
// Worker secret of its own, never a person's key): every static share that is live (not off, not expired), each with
// its secret, its content's version and its snapshot (contract/share.ts SHARE_KINDS: the kind's whitelist, a share
// over the kind's `max` left out: fail closed). `v: 1`; changes only additive. Shared by the relay (relay/src/share.ts
// pubRows) and the publish scripts (scripts/pub-*.ts), which also take a guide trail's public fields from the build
// (PUB_GUIDE_FIELDS). Pure.
import { isRec } from './guards.ts';
import { isShareId, isShareKind, isShareSecret, SHARE_KINDS, type ShareKind } from './share.ts';

/** @public (scripts/pub-*.ts) */
export const PUB_V = 1;

/** A static share as published: its id (the files' AAD: id ‖ path ‖ version), its kind, its secret (the keys' root:
 *  never printed, never logged), the version of its content (16 hex: the SHA-256 of its kind and snapshot; unchanged,
 *  nothing to publish) and its snapshot (contract/share.ts: `trails` → `{trails: SharedTrail[]}`, sharedTrailsOf).
 *  @public (scripts/pub-*.ts) */
export interface PubShare { id: string; kind: ShareKind; secret: string; version: string; snapshot: Record<string, unknown> }
/** `GET /pub`'s answer (200). Else 404 (no key, a wrong one, or no PUB_KEY set), 503 `{ok: false, error: 'budget' |
 *  'busy' | 'unavailable'}` (the day's read budget past its shed share, the account's day past the gate's share, the
 *  record failing). */
export interface PubReply { v: 1; shares: PubShare[] }

const VERSION = /^[0-9a-f]{16}$/;

/** A `/pub` answer as the publish reads it: null when it isn't one (a newer `v`, a bad shape); a share that isn't one
 *  (an unknown or live kind, a bad id, secret or version) left out. */
export function pubReplyOf(x: unknown): PubReply | null {
  if (!isRec(x) || x.v !== PUB_V || !Array.isArray(x.shares)) return null;
  const shares: PubShare[] = [];
  for (const s of x.shares as unknown[]) {
    if (!isRec(s) || !isShareId(s.id) || !isShareKind(s.kind) || SHARE_KINDS[s.kind].delivery !== 'static') continue;
    if (!isShareSecret(s.secret) || typeof s.version !== 'string' || !VERSION.test(s.version) || !isRec(s.snapshot)) continue;
    shares.push({ id: s.id, kind: s.kind, secret: s.secret, version: s.version, snapshot: s.snapshot });
  }
  return { v: PUB_V, shares };
}

/** A guide trail's fields the publish may take from the build (lib/hiking/types.ts Trail): its write-up and figures.
 *  Never `plan` (its `{p:}` values: the link, the party, who planned it; and its date), never `walked` (its date). The
 *  shipped photos are AllTrails users' and never published; `photo` (a Wikimedia Commons one's credit) only with it. */
export const PUB_GUIDE_FIELDS = ['slug', 'name', 'area', 'lengthKm', 'gainM', 'diff', 'route', 'time', 'season', 'dogs', 'permit', 'center', 'summary', 'description', 'tips', 'tiles', 'photo'] as const;

/** A content's version: the first 8 bytes of SHA-256 over its kind and snapshot's JSON, as hex. */
export async function pubVersion(kind: ShareKind, snapshot: Record<string, unknown>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${kind}\n${JSON.stringify(snapshot)}`)));
  return Array.from(d.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}
