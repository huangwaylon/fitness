// contract/hex.ts: bytes as lower-case hex, random hex ids, the hex guards.
import { describe, expect, it } from 'vitest';
import { b64, b64url, hex, isHex, randomHex } from './hex.ts';

describe('hex', () => {
  it('two lower-case digits a byte, in order', () => {
    expect(hex(new Uint8Array([0, 1, 15, 16, 171, 255]))).toBe('00010f10abff');
    expect(hex(new Uint8Array(0))).toBe('');
  });
  it('randomHex: n bytes from rand (crypto by default), 2n digits', () => {
    expect(randomHex(4, (b) => b.fill(0xa5))).toBe('a5a5a5a5');
    let asked = 0;
    expect(randomHex(32, (b) => ((asked = b.length), b.fill(1)))).toBe('01'.repeat(32));
    expect(asked).toBe(32);
    const a = randomHex(8), b = randomHex(8);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });
  it('isHex(n): exactly 2n lower-case hex digits', () => {
    const id = isHex(4);
    expect(id('0000000a')).toBe(true);
    expect(id(randomHex(4))).toBe(true);
    for (const bad of ['0000000A', '000000a', '000000000', '0000000g', ' 0000000a', 42, null, undefined]) expect(id(bad)).toBe(false);
    expect(isHex(8)('ab'.repeat(8))).toBe(true);
    expect(isHex(8)('ab'.repeat(4))).toBe(false);
  });
});

// S-11: one chunked base64 for the relay's uploads, the LINE signature, share tokens and the GitHub App's JWT: the
// same text as the spread each had (and as Node's), past a spread's stack limit too.
describe('b64 and b64url', () => {
  const spread = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  it('the spread’s text for small inputs (every length to 64, every byte); Node’s for 340 KB; url-safe, unpadded', () => {
    for (let n = 0; n <= 64; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
      expect(b64(b)).toBe(spread(b));
      expect(b64url(b)).toBe(spread(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    }
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(b64(all)).toBe(Buffer.from(all).toString('base64'));
    const big = Uint8Array.from({ length: 340_000 }, (_, i) => (i * 7919) & 255);
    expect(b64(big)).toBe(Buffer.from(big).toString('base64'));
    expect(b64url(big)).toBe(Buffer.from(big).toString('base64url'));
  });
});
