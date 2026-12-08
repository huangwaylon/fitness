// トレイル's photos made on the phone (components/hiking/photo.ts): the sizes (long edge at most, never scaled up, aspect
// kept) and the encoder's steps (WebP when it fits, else JPEG stepped down, nothing past the cap), and that a JPEG
// leaves with no Exif / GPS segment (stripJpeg, the relay's own check: relay/src/img.ts).
import { describe, expect, it } from 'vitest';
import { encodeFit, fitSize, FULL_MAX, THUMB_MAX } from './photo.ts';
import { HPIC_FULL_PX, HPIC_THUMB_PX } from '#lib/contract/hikePic.ts';
import { stripJpeg } from '#lib/food/photo.ts';

const blob = (type: string, n: number) => new Blob([new Uint8Array(n)], { type });

describe('fitSize', () => {
  it('the long edge at most the bound, the aspect kept, never scaled up', () => {
    expect(fitSize(4032, 3024, HPIC_FULL_PX)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(3024, 4032, HPIC_THUMB_PX)).toEqual({ w: 480, h: 640 });
    expect(fitSize(1200, 800, HPIC_FULL_PX)).toEqual({ w: 1200, h: 800 });
    expect(fitSize(8000, 10, HPIC_FULL_PX)).toEqual({ w: 1600, h: 2 });
  });
});

describe('encodeFit', () => {
  it('WebP when the browser makes it and it fits', async () => {
    const asked: string[] = [];
    const out = await encodeFit(async (t, q) => (asked.push(`${t} ${q}`), blob(t, 400_000)), FULL_MAX, 520_000);
    expect([out?.type, asked]).toEqual(['image/webp', ['image/webp 0.82']]);
  });
  it('WebKit (PNG for WebP): JPEG, its quality down past the soft size, again past the cap, else nothing', async () => {
    const sizes: Record<string, number> = { '0.82': 700_000, '0.7': 950_000, '0.55': 800_000 };
    const asked: string[] = [];
    const enc = async (t: string, q: number) => (asked.push(`${t} ${q}`), t === 'image/webp' ? blob('image/png', 10) : blob(t, sizes[String(q)]));
    expect((await encodeFit(enc, FULL_MAX, 520_000))?.size).toBe(800_000);
    expect(asked).toEqual(['image/webp 0.82', 'image/jpeg 0.82', 'image/jpeg 0.7', 'image/jpeg 0.55']);
    expect(await encodeFit(async (t) => blob(t === 'image/webp' ? 'image/png' : t, THUMB_MAX + 1), THUMB_MAX, 90_000)).toBeNull();
  });
  it('a JPEG leaves without its Exif (APP1) segment: no location ever goes up', () => {
    const app1 = [0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x47, 0x50];
    const jpeg = Uint8Array.from([0xff, 0xd8, ...app1, 0xff, 0xdb, 0x00, 0x04, 1, 2, 0xff, 0xda, 0x00, 0x02, 9, 9, 0xff, 0xd9]);
    const out = stripJpeg(jpeg);
    expect([...out]).toEqual([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 1, 2, 0xff, 0xda, 0x00, 0x02, 9, 9, 0xff, 0xd9]);
  });
});
