// Bytes as lower-case hex, and the random ids made of it (a share's, a calendar's and its members', the relay's day
// salt, a request's rid). Shared by the relay and the app. Pure.

/** Random bytes into `b`, `b` back (crypto.getRandomValues; the tests' own). */
export type Rand = (b: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
export const getRandom: Rand = (b) => crypto.getRandomValues(b);

/** Bytes as lower-case hex, two digits a byte. */
export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Base64 of bytes, in slices (one spread of a few hundred KB overflows the stack): the relay's uploads, a LINE
 *  signature, a share token. */
export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
/** Base64url of bytes, unpadded (a share token, a JWT's parts). */
export const b64url = (b: Uint8Array): string => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** `n` random bytes as hex (2n digits). */
export const randomHex = (n: number, rand: Rand = getRandom): string => hex(rand(new Uint8Array(n)));

/** A guard for `n` bytes' hex: exactly 2n lower-case hex digits. */
export function isHex(n: number): (v: unknown) => v is string {
  const re = new RegExp(`^[0-9a-f]{${2 * n}}$`);
  return (v): v is string => typeof v === 'string' && re.test(v);
}

/** A picture's id on the relay (`/img/<id>`: a custom food's, a trail's photo and its thumbnail): the first 128 bits
 *  of the SHA-256 of its bytes. */
export const isImgId = isHex(16);
