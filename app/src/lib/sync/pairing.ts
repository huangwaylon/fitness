// Pairing: the per-person key (from the `#key=…` link or typed in) and who it belongs to.
import type { Who } from '#lib/types.ts';
import { getStoredMe } from './storage.ts';
import { clearCache } from './cache.ts';
import { storeKey } from './storeKey.ts';

/** Store the key for `me`. A different person than before drops that person's cache, unsent queue, log and outbox. */
export function setKey(key: string, me: Who): void {
  if (getStoredMe() !== me) void clearCache();
  storeKey(key, me);
}

/** A person's key as typed or kept: 32–128 lowercase hex. */
export const isKey = (s: string): boolean => /^[0-9a-f]{32,128}$/.test(s);

/** The key from `#key=…` (first open from a shared link), or null. */
export function keyFromHash(hash: string): string | null {
  const m = /(?:^#|&)key=([0-9a-fA-F]{32,128})(?:&|$)/.exec(hash);
  return m ? m[1].toLowerCase() : null;
}
