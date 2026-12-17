// マイ食品's photo, made on the phone (photo.ts): the crop's square and the encoder's choice (lib/photo.ts encodeFit).
import { describe, expect, it } from 'vitest';
import { cropOf, PHOTO_FIT } from './photo.ts';
import { encodeFit, type Encoder } from '../photo.ts';

const blob = (type: string, n: number) => new Blob([new Uint8Array(n)], { type });

describe('a custom food\'s photo', () => {
  it('crops the short side\'s square, centred or slid along the long side', () => {
    expect(cropOf(4000, 3000)).toEqual({ sx: 500, sy: 0, s: 3000 });
    expect(cropOf(4000, 3000, 0)).toEqual({ sx: 0, sy: 0, s: 3000 });
    expect(cropOf(4000, 3000, 1)).toEqual({ sx: 1000, sy: 0, s: 3000 });
    expect(cropOf(3000, 4000, 0.25)).toEqual({ sx: 0, sy: 250, s: 3000 });
    expect(cropOf(500, 500, 0.9)).toEqual({ sx: 0, sy: 0, s: 500 });
    expect(cropOf(4000, 3000, 7)).toEqual({ sx: 1000, sy: 0, s: 3000 });
  });

  it('WebP where the browser encodes it; else JPEG 0.8, then 0.65 past 48 KB; nothing past 64 KB', async () => {
    const asked: string[] = [];
    const enc = (sizes: Record<string, Blob | null>): Encoder => async (type, q) => (asked.push(`${type} ${q}`), sizes[`${type} ${q}`] ?? null);
    const encodeWith = (e: Encoder) => encodeFit(e, PHOTO_FIT);
    expect((await encodeWith(enc({ 'image/webp 0.8': blob('image/webp', 30_000) })))?.type).toBe('image/webp');
    // (WebKit: webp asked, a PNG answered)
    asked.length = 0;
    expect((await encodeWith(enc({ 'image/webp 0.8': blob('image/png', 200_000), 'image/jpeg 0.8': blob('image/jpeg', 30_000) })))?.size).toBe(30_000);
    expect(asked).toEqual(['image/webp 0.8', 'image/jpeg 0.8']);
    asked.length = 0;
    expect((await encodeWith(enc({ 'image/jpeg 0.8': blob('image/jpeg', 52_000), 'image/jpeg 0.65': blob('image/jpeg', 40_000) })))?.size).toBe(40_000);
    expect(asked).toEqual(['image/webp 0.8', 'image/jpeg 0.8', 'image/jpeg 0.65']);
    expect(await encodeWith(enc({ 'image/jpeg 0.8': blob('image/jpeg', 70_000), 'image/jpeg 0.65': blob('image/jpeg', PHOTO_FIT.max + 1) }))).toBeNull();
    expect(await encodeWith(enc({}))).toBeNull();
  });
});
