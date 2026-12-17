// トレイル's photos made on the phone (components/hiking/photo.ts): the sizes (long edge at most, never scaled up, aspect
// kept) and the encoder's steps (WebP when it fits, else JPEG stepped down, nothing past the cap). A JPEG's Exif cut:
// lib/photo.test.ts stripJpeg; the uploads' bytes checked end to end: e2e/hiking-photos.spec.ts.
import { describe, expect, it } from 'vitest';
import { fitSize, FULL, THUMB } from './photo.ts';
import { encodeFit, withoutWebp } from '#lib/photo.ts';
import { HPIC_FULL_PX, HPIC_THUMB_PX } from '#lib/contract/hikePic.ts';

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
  it("without WebP (WebKit's canvas: a PNG for it), never asks for it: JPEG at once", async () => {
    const asked: string[] = [];
    const out = await encodeFit(withoutWebp(async (t, q) => (asked.push(`${t} ${q}`), blob(t, 400_000))), FULL);
    expect(out?.type).toBe('image/jpeg');
    expect(asked).toEqual(['image/jpeg 0.82']);
  });

  it('WebP when the browser makes it and it fits', async () => {
    const asked: string[] = [];
    const out = await encodeFit(async (t, q) => (asked.push(`${t} ${q}`), blob(t, 400_000)), FULL);
    expect([out?.type, asked]).toEqual(['image/webp', ['image/webp 0.82']]);
  });
  it('WebKit (PNG for WebP): JPEG, its quality down past the soft size, again past the cap, else nothing', async () => {
    const sizes: Record<string, number> = { '0.82': 700_000, '0.7': 950_000, '0.55': 800_000 };
    const asked: string[] = [];
    const enc = async (t: string, q: number) => (asked.push(`${t} ${q}`), t === 'image/webp' ? blob('image/png', 10) : blob(t, sizes[String(q)]));
    expect((await encodeFit(enc, FULL))?.size).toBe(800_000);
    expect(asked).toEqual(['image/webp 0.82', 'image/jpeg 0.82', 'image/jpeg 0.7', 'image/jpeg 0.55']);
    expect(await encodeFit(async (t) => blob(t === 'image/webp' ? 'image/png' : t, THUMB.max + 1), THUMB)).toBeNull();
  });
});
