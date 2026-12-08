// A `trails` share's trails (shareSource.ts) as the app's screens read them: read-only; a guide trail the bundle's, a
// registered hike its snapshot's figures and track; photos by the share's route; the build's card picture only for a
// guide trail with a credited photo; the cover chosen, else (none shipped) the first; the start as shared.
import { describe, expect, it } from 'vitest';
import type { SharedTrail } from '#lib/contract/share.ts';
import { shareTrailSource } from './shareSource.ts';

const url = (k: string, n: number, s: string) => `https://relay.test/share/p/T/${k}/${n}?s=${s}`;
const TRACK = { v: 1 as const, len: 2000, pts: [[138.7, 35.9, 900], [138.71, 35.91, 1100]] as [number, number, number][], wpts: [] };
const SHARED = [
  { key: 'lake-22', guide: 'lake-22', pics: [{ n: 0, w: 1600, h: 1200 }, { n: 1, w: 1200, h: 1600 }], cover: null },
  { key: 'utsukushigahara', guide: 'utsukushigahara', pics: [], cover: null, start: '7:30' },
  { key: 'u1', hike: { name: '高尾山', area: '東京都', km: 8.5, gainM: 500, time: '3:30', status: 'planned', date: '2026-12-20', track: TRACK }, pics: [{ n: 0, w: 800, h: 600 }], cover: null },
  { key: 'u2', hike: { name: '陣馬山', area: '', track: null }, pics: [{ n: 0, w: 800, h: 600 }, { n: 1, w: 800, h: 600 }], cover: 1 }
] as unknown as SharedTrail[];

describe('shareTrailSource', () => {
  const src = shareTrailSource(SHARED, url);
  it('is read-only and lists the guide’s trails from the bundle and the hikes as trails, in order', () => {
    expect(src.ro).toBe(true);
    expect(src.trails.map((t) => t.slug)).toEqual(['lake-22', 'utsukushigahara', 'u-u1', 'u-u2']);
    expect(src.trail('lake-22')?.name.ja).toBeTruthy();
    expect(src.trail('nope')).toBeNull();
    const u1 = src.trail('u-u1')!;
    expect([u1.name.ja, u1.lengthKm, u1.gainM, u1.user?.status, u1.user?.date, u1.user?.track]).toEqual(['高尾山', 8.5, 500, 'planned', '2026-12-20', true]);
    // (no status shared: 行きたい)
    expect(src.trail('u-u2')!.user?.status).toBe('want');
  });
  it('a hike’s own track from the snapshot; a guide trail’s is its static file', () => {
    expect(src.ownTrack(src.trail('u-u1')!)).toEqual(TRACK);
    expect(src.ownTrack(src.trail('u-u2')!)).toBeNull();
    expect(src.ownTrack(src.trail('lake-22')!)).toBeNull();
  });
  it('photos by the share’s route; the cover chosen, else the first where nothing ships; the build’s picture only with a credit', () => {
    expect(src.pics('lake-22')).toEqual([
      { id: 'lake-22/0', w: 1600, h: 1200, thumb: url('lake-22', 0, 'th'), full: url('lake-22', 0, 'full') },
      { id: 'lake-22/1', w: 1200, h: 1600, thumb: url('lake-22', 1, 'th'), full: url('lake-22', 1, 'full') }
    ]);
    expect(src.pics('nope')).toEqual([]);
    // (lake-22's picture is AllTrails': never shown off the app, so its first photo; utsukushigahara's is credited)
    expect(src.shipped(src.trail('lake-22')!)).toBe(false);
    expect(src.cover(src.trail('lake-22')!)?.id).toBe('lake-22/0');
    expect(src.shipped(src.trail('utsukushigahara')!)).toBe(true);
    expect(src.cover(src.trail('utsukushigahara')!)).toBeNull();
    expect(src.cover(src.trail('u-u1')!)?.id).toBe('u1/0');
    expect(src.cover(src.trail('u-u2')!)?.id).toBe('u2/1');
  });
  it('the start as shared, else none', () => {
    expect(src.start('utsukushigahara')).toBe('7:30');
    expect(src.start('lake-22')).toBeNull();
  });
});
