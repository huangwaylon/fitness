import { describe, expect, it } from 'vitest';
import { TRAILS } from './trails.ts';
import { hikeTrail } from './user.ts';
import { frameAt, frameBox, pinsOf } from './overview.ts';
import type { HikeView } from '#lib/contract/hike.ts';
import type { TrackFile } from '#lib/contract/hikeTrack.ts';

// invented hikes only
const view = (id: string): HikeView => ({ id, at: 1, who: 'A', name: '練習の山', area: '', status: 'want', src: 'manual' });
const trk = (lon: number, lat: number): TrackFile => ({ v: 1, len: 2000, pts: [[lon, lat, 500], [lon, lat + 0.01, 600]], wpts: [] });
const inBox = (b: ReturnType<typeof frameBox>, lon: number, lat: number) => lon >= b[0][0] && lon <= b[1][0] && lat >= b[0][1] && lat <= b[1][1];

describe('pinsOf', () => {
  it('every guide trail, and a registered hike only with its track', () => {
    const withTrk = hikeTrail(view('h1'), trk(138.5, 35.5)), without = hikeTrail(view('h2'), null);
    const pins = pinsOf([...TRAILS, withTrk, without], '2026-11-04');
    expect(pins.map((p) => p.slug)).toEqual([...TRAILS.map((t) => t.slug), 'u-h1']);
    expect(pins.at(-1)).toMatchObject({ lon: 138.5, status: 'want' });
    // (the list's sections: Ōno planned on Nov 4, Akagi walked, Lake 22 a want)
    const by = Object.fromEntries(pins.map((p) => [p.slug, p.status]));
    expect([by['ono-yama'], by['akagi-kurobi'], by['lake-22']]).toEqual(['planned', 'walked', 'want']);
  });
});

describe('frameBox', () => {
  const pins = pinsOf(TRAILS, '2026-11-04');
  it('日本: Tokyo and the six Japan trails, none of Washington', () => {
    const b = frameBox('jp', pins);
    expect(inBox(b, 139.767, 35.681)).toBe(true);
    for (const t of TRAILS) expect(inBox(b, t.center.lon, t.center.lat)).toBe(t.tiles === 'jp');
    // (Honshu's middle: no wider than ~3° of longitude)
    expect(b[1][0] - b[0][0]).toBeLessThan(3);
  });
  it('アメリカ: Seattle and the eight Washington trails', () => {
    const b = frameBox('us', pins);
    expect(inBox(b, -122.335, 47.608)).toBe(true);
    for (const t of TRAILS) expect(inBox(b, t.center.lon, t.center.lat)).toBe(t.tiles === 'us');
  });
  it('a registered hike in its area widens it; one elsewhere (New Zealand) never', () => {
    expect(inBox(frameBox('jp', [...pins, { lon: 141.3, lat: 43.06 }]), 141.3, 43.06)).toBe(true);
    const nz = frameBox('us', [...pins, { lon: 168.7, lat: -45.0 }]);
    expect(nz).toEqual(frameBox('us', pins));
  });
  it('no pins: the anchor alone, a margin round it', () => {
    expect(frameBox('jp', [])).toEqual([[139.467, 35.381], [140.067, 35.981]].map(([x, y]) => [expect.closeTo(x, 6), expect.closeTo(y, 6)]));
  });
});

describe('frameAt', () => {
  it('the framing the centre is in, else none', () => {
    expect(frameAt(139, 36)).toBe('jp');
    expect(frameAt(-121.5, 47.5)).toBe('us');
    expect(frameAt(180, 0)).toBeNull();
  });
});
