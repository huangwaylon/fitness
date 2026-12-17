// A photo made on the phone (photo.ts): a JPEG's metadata cut and the picture's id. The encoder's steps by each fit:
// food/photo.test.ts, components/hiking/photo.test.ts.
import { describe, expect, it } from 'vitest';
import { photoId, stripJpeg } from './photo.ts';

describe('a photo', () => {
  it('cuts a JPEG\'s APP1 (Exif, XMP) and APP13 (IPTC) segments, the rest kept (WebKit\'s canvas JPEG has an Exif one)', () => {
    const seg = (m: number, n: number) => [0xff, m, 0, n + 2, ...Array(n).fill(m & 0x7f)];
    const head = [0xff, 0xd8, ...seg(0xe0, 4), ...seg(0xe1, 6), ...seg(0xdb, 3), ...seg(0xed, 2), ...seg(0xc0, 5)];
    const scan = [0xff, 0xda, 0, 4, 1, 2, 0xff, 0xe1, 9, 9, 0xff, 0xd9]; // (bytes after the scan: data, never segments)
    expect(Array.from(stripJpeg(Uint8Array.from([...head, ...scan])))).toEqual([0xff, 0xd8, ...seg(0xe0, 4), ...seg(0xdb, 3), ...seg(0xc0, 5), ...scan]);
    const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46]);
    expect(stripJpeg(webp)).toBe(webp);
  });

  it('its id: the first 128 bits of its SHA-256, as hex', async () => {
    expect(await photoId(new Blob([new TextEncoder().encode('abc')]))).toBe('ba7816bf8f01cfea414140de5dae2223');
  });
});
