// Bytes as text: SHA-256 as hex (WebCrypto's, async; the record's synchronous one is finDigest.ts sha256Hex) and base64.
import { hex } from '../../app/src/lib/contract/hex.ts';

/** The first `n` bytes (all 32 unless said) of the SHA-256 of `data` (a string: its UTF-8), as lower-case hex. */
export async function digestHex(data: string | Uint8Array, n = 32): Promise<string> {
  const b = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
  return hex(d.subarray(0, n));
}

/** Base64 of bytes, in slices (a spread of 340 KB would overflow the stack). */
export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Bytes of base64 (throws on a string that isn't). */
export const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
