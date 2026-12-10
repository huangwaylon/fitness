// The broken-photo fallback (photoFallback.ts) on a fake <img>: the icon on a failure, the look back on a load, and a
// second photo failing on the same element (its src changed in place after the icon) gets the icon too (R9c UI-L1).
import { describe, expect, it } from 'vitest';
import { photoFallback } from './photoFallback.ts';

class Img extends EventTarget {
  style: Record<string, string> & { cssText: string } = { cssText: 'width: 10px' };
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>([['width', '4'], ['height', '3']]);
  complete = false;
  naturalWidth = 0;
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  get src() { return this.attrs.get('src') ?? ''; }
  set src(v: string) { this.attrs.set('src', v); }
  get currentSrc() { return this.src; }
}

describe('photoFallback', () => {
  it('a failure shows the icon; a new photo loading gives its look back; a second failure the icon again', () => {
    const img = new Img();
    img.src = 'https://x/a.webp';
    const off = photoFallback(img as unknown as HTMLImageElement);
    img.dispatchEvent(new Event('error'));
    expect([img.src.startsWith('data:image/svg+xml'), 'missing' in img.dataset]).toEqual([true, true]);
    img.dispatchEvent(new Event('load')); // (the icon itself loading: no change)
    expect('missing' in img.dataset).toBe(true);
    // the src changed in place (a cell by index), and that one fails too
    img.src = 'https://x/b.webp';
    img.dispatchEvent(new Event('error'));
    expect(img.src.startsWith('data:image/svg+xml')).toBe(true);
    // then one that loads: its own look back
    img.src = 'https://x/c.webp';
    img.dispatchEvent(new Event('load'));
    expect([img.style.cssText, 'missing' in img.dataset]).toEqual(['width: 10px', false]);
    off();
  });
});
