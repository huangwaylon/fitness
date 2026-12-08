import { afterEach, describe, expect, it, vi } from 'vitest';
import { TRAILS } from '#lib/hiking/trails.ts';
import { guideTrail, hikeTrail, trailsShare, viewTrails } from './share.ts';

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';
const TRACK = { v: 1, len: 2000, pts: [[139.1, 35.6, 100], [139.11, 35.61, 300], [139.12, 35.6, 120]], wpts: [] };
const guide = TRAILS.find((t) => t.plan && t.walked) ?? TRAILS.find((t) => t.plan)!;
const wiki = TRAILS.find((t) => t.photo)!;
const allTrails = TRAILS.find((t) => !t.photo)!;
const pics = (k: number) => Array.from({ length: k }, (_, n) => ({ n, w: 1600, h: 1200 }));
const SNAP = {
  trails: [
    { key: wiki.slug, guide: wiki.slug, pics: pics(3), cover: 2 },
    { key: allTrails.slug, guide: allTrails.slug, pics: [], cover: null },
    { key: 'u1', hike: { name: 'Our walk', area: 'Okutama', km: 9.5, gainM: 600, downM: 580, time: '4:10', status: 'done', track: TRACK }, pics: pics(1), cover: null }
  ]
};

afterEach(() => vi.unstubAllGlobals());

describe('the viewer’s share', () => {
  it("shows a guide trail's public fields only: no plan, no YAMAP record, no private token", () => {
    const t = guideTrail(guide.slug)!;
    for (const k of ['plan', 'walked', 'user', 'photo']) expect(t).not.toHaveProperty(k);
    expect(JSON.stringify(t)).not.toContain('{p:');
    expect(t.summary).toEqual(guide.summary);
    expect(guideTrail(guide.slug, [{ ...guide, summary: { ja: 'x {p:k}', en: 'y' } }])!.summary).toEqual({ ja: '', en: '' });
    expect(guideTrail('nope')).toBeNull();
  });

  it('maps the snapshot: the cover by its photo, a Wikimedia photo with its credit (never AllTrails’), a hike’s own', () => {
    const [w, a, u] = viewTrails(SNAP);
    expect(w).toMatchObject({ key: wiki.slug, cover: 2, via: 'yamap', hasTrack: true, guidePhoto: { by: wiki.photo!.by, licence: wiki.photo!.licence } });
    expect(a.guidePhoto).toBeUndefined();
    expect(a).toMatchObject({ via: 'alltrails', photos: [] });
    expect(a.cover).toBeUndefined();
    expect(u).toMatchObject({ key: 'u1', own: { downM: 580 }, hasTrack: true, trail: { name: { ja: 'Our walk' }, lengthKm: 9.5, time: '4 h 10 min', tiles: 'jp' } });
    expect(viewTrails({ trails: [{ key: 'nope', guide: 'nope', pics: [], cover: null }] })).toEqual([]);
    expect(hikeTrail('u2', { name: 'N', area: '', status: 'want', track: null })).toMatchObject({ slug: 'u2', route: 'out', lengthKm: 0 });
  });

  it('a trails share: its trails, photo routes by the token, tracks (the snapshot\'s, the build\'s)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(TRACK)));
    const s = trailsShare(TOKEN, SNAP);
    expect(s.trails.map((t) => t.key)).toEqual([wiki.slug, allTrails.slug, 'u1']);
    expect(s.photo(s.trails[0], 1, 'full')).toMatch(new RegExp(`/share/p/${TOKEN}/${wiki.slug}/1\\?s=full$`));
    expect(await s.track(s.trails[2])).toEqual(TRACK);
    expect((await s.track(s.trails[0]))?.v).toBe(1);
  });
});
