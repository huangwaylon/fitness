// contract/hex.ts: bytes as lower-case hex, random hex ids, the hex guards.
import { describe, expect, it } from 'vitest';
import { hex, isHex, randomHex } from './hex.ts';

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
