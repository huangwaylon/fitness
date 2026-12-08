// 共有リンク's contract (contract/share.ts): the token's shape and its randomness's source, the presets and the year's
// ceiling, the registry (a trip's refs, no reads, a whitelisted, capped snapshot), the device classes, the bot list,
// the states and the page's reading of `POST /share`'s replies; the static `trails` kind (its items, its whitelisted
// snapshot and its reader), the secret, and `GET /pub`'s contract (contract/pub.ts).
import { describe, expect, it, vi } from 'vitest';
import {
  devOf, isBotUa, isShareRef, isShareToken, newShareId, newShareToken, readReplyOf, SHARE_DEFAULT_DAYS, SHARE_KINDS, SHARE_PRESETS,
  SHARE_TRIP_REFS, shareEnded, shareExp, shareLabel, shareSnapshot, shareState, tokenFromHash, sharedPackList, sharedTrips, sharedTripsOf,
  SHARE_MAKE_KINDS, SHARE_PRIVATE_NOTE_KEYS, type ShareSource, SHARE_GUIDE_SLUGS, SHARE_STATIC_KINDS, SHARE_PICS_MAX, SHARE_TRAIL_PICS_MAX,
  SHARE_TRAILS_MAX, shareDelivery, shareItemsOf, shareTrailItemsOf, sharedTrails, sharedTrailsOf, newShareSecret, isShareSecret, secretFromHash
} from './share.ts';
import { PUB_GUIDE_FIELDS, pubReplyOf, pubVersion } from './pub.ts';
import { TRAIL_SLUGS } from '../hiking/slugs.ts';
import { PackBook, packRowOf } from './pack.ts';
import type { Who } from '../types.ts';

const NOW = Date.parse('2026-11-20T03:00:00.000Z');
/** A source's trail reads that find nothing. */
const NO_HIKES = { hike: () => null, track: () => null, pic: () => null, trailPics: () => [], cover: () => null };

describe('the token and the id', () => {
  it('16 bytes of crypto.getRandomValues as base64url: 22 characters of the URL-safe alphabet', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const t = newShareToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(isShareToken(t)).toBe(true);
      seen.add(t);
    }
    expect(seen.size).toBe(200);
    expect(spy).toHaveBeenCalled();
    expect((spy.mock.calls[0][0] as Uint8Array).length).toBe(16);
    spy.mockRestore();
  });
  it('the bytes are the token (no derivation): all ones is ____…, all zeros AAAA…', () => {
    expect(newShareToken((b) => b.fill(255))).toBe('_'.repeat(21) + 'w');
    expect(newShareToken((b) => b.fill(0))).toBe('A'.repeat(22));
    expect(newShareToken((b) => b.fill(0xfb))).toMatch(/-/);
  });
  it('the id is 8 random bytes as hex', () => {
    expect(newShareId()).toMatch(/^[0-9a-f]{16}$/);
    expect(newShareId((b) => b.fill(1))).toBe('01'.repeat(8));
  });
  it('a token is exactly 22 of the alphabet; the fragment carries one or nothing', () => {
    for (const bad of ['', 'a'.repeat(21), 'a'.repeat(23), `${'a'.repeat(21)}=`, `${'a'.repeat(21)}+`, 42, null]) expect(isShareToken(bad)).toBe(false);
    const t = newShareToken();
    expect(tokenFromHash(`#${t}`)).toBe(t);
    expect(tokenFromHash('#key=abc')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });
});

describe('the lifecycle', () => {
  it('presets 1週間 · 1か月 · 3か月 · 1年, a year the default and the most', () => {
    expect(SHARE_PRESETS).toEqual([7, 30, 90, 365]);
    expect(SHARE_DEFAULT_DAYS).toBe(365);
    expect(shareExp(NOW, 7)).toBe('2026-11-27T03:00:00.000Z');
    expect(shareExp(NOW, 365)).toBe('2027-11-20T03:00:00.000Z');
    expect(Math.max(...SHARE_PRESETS.map((d) => Date.parse(shareExp(NOW, d)) - NOW))).toBe(365 * 86_400_000);
  });
  it('states: off over expired over live; ended at the off or the expiry', () => {
    const exp = shareExp(NOW, 7);
    expect(shareState({ exp, off: null }, NOW)).toBe('live');
    expect(shareState({ exp, off: null }, Date.parse(exp))).toBe('expired');
    expect(shareState({ exp, off: '2026-11-21T00:00:00.000Z' }, NOW)).toBe('off');
    expect(shareEnded({ exp, off: null }, NOW)).toBeNull();
    expect(shareEnded({ exp, off: null }, Date.parse(exp) + 1)).toBe(exp);
    expect(shareEnded({ exp, off: 'x' }, NOW)).toBe('x');
  });
  it('a label: trimmed, no control characters, ≤ 40 characters (by code point)', () => {
    expect(shareLabel('  両親へ ')).toBe('両親へ');
    expect(shareLabel('a\u0000b‮c')).toBe('a b c');
    expect([...shareLabel('🌺'.repeat(50))].length).toBe(40);
    expect(shareLabel(3)).toBe('');
  });
});

describe('the registry', () => {
  it('a trip names one of the trips, reads nothing of the record, and its snapshot is empty', () => {
    expect(SHARE_KINDS.trip.refs).toBe(SHARE_TRIP_REFS);
    expect(SHARE_KINDS.trip.reads).toEqual([]);
    expect(shareSnapshot('trip')).toEqual({});
    expect(isShareRef('trip', 'okinawa')).toBe(true);
    expect(isShareRef('trip', 'hawaii')).toBe(false);
    expect(isShareRef('trip', 'toString')).toBe(false);
  });
  it('a snapshot keeps only its fields, and none past the size cap', () => {
    const def = SHARE_KINDS.trip as unknown as { fields: string[]; snapshot: () => Record<string, unknown> };
    const was = { fields: def.fields, snapshot: def.snapshot };
    try {
      Object.assign(def, { fields: ['title'], snapshot: () => ({ title: 'x', note: 'secret' }) });
      expect(shareSnapshot('trip')).toEqual({ title: 'x' });
      Object.assign(def, { snapshot: () => ({ title: "x".repeat(SHARE_KINDS.trip.max) }) });
      expect(shareSnapshot('trip')).toBeNull();
    } finally {
      Object.assign(def, was);
    }
  });
});

describe('the trips kind (the whole trips page)', () => {
  /** A record's packing rows: [type, who, data] each, by trip. */
  const T = 1.79e12;
  const bookOf = (rows: [string, Who, Record<string, unknown>][]) => {
    const b = new PackBook();
    for (const [type, who, d] of rows) {
      const r = packRowOf(type, d, who);
      if (!r) throw new Error(`bad row ${JSON.stringify(d)}`);
      b.put(r);
    }
    return b;
  };
  const NZ: [string, Who, Record<string, unknown>][] = [
    ['pack', 'A', { trip: 'nz', id: '_cat1abc', at: T + 1, kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart', by: 'A' }],
    ['pack', 'B', { trip: 'nz', id: '_itm1abc', at: T + 2, kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: 'SPF50' }, by: 'B' }],
    ['pack', 'A', { trip: 'nz', id: '_itm2abc', at: T + 3, kind: 'item', cat: '_cat1abc', ord: 1, name: { en: 'Print ticket 2051234567890' }, by: 'A' }],
    ['pack', 'A', { trip: 'nz', id: 'docs-passport', at: T + 4, rm: true }],
    // the guest's own item, and the guest's item a member renamed: shared as anyone's (2026-11-24)
    ['pack', 'G', { trip: 'nz', id: '_gst1abc', at: T + 5, kind: 'item', cat: '_cat1abc', ord: 2, name: { ja: 'ゲストの物' }, by: 'G' }],
    ['pack', 'A', { trip: 'nz', id: '_gst2abc', at: T + 6, kind: 'item', cat: '_cat1abc', ord: 3, name: { ja: 'ゲストの物2' }, by: 'G' }],
    ['pack_chk', 'A', { trip: 'nz', id: '_itm1abc', at: T + 7, v: 1 }],
    ['pack_chk', 'G', { trip: 'nz', id: '_itm1abc', at: T + 8, v: 1 }],
    ['pack_reset', 'B', { trip: 'nz', at: T + 9 }],
    ['trip_note', 'A', {
      trip: 'nz', at: T + 10, v: {
        flightRef: 'XK7Q2P', expediaRef: '7312345678901', traveller1: 'HUANG/WAYLON MR', traveller2: 'Ume Example',
        meet: '集合 8:00 オークランド空港', memo: 'Hotel 予約番号：4F7K9Z, call +64 9 123 4567', contactEmail: 'a@example.com', homeUrl: 'https://x.example',
        later: 'mail me at a.b@example.com', plain: 'Taupō は天気次第'
      }
    }]
  ];
  const src = (books: Partial<Record<string, PackBook>>, seen: string[] = []): ShareSource => ({
    ...NO_HIKES,
    pack: (trip) => {
      seen.push(trip);
      return books[trip] ?? new PackBook();
    }
  });

  it('names the whole page (ref all), reads only the packing rows and notes, keeps only `trips`; members make only it', () => {
    expect(SHARE_KINDS.trips.refs).toEqual(['all']);
    expect(SHARE_KINDS.trips.reads).toEqual(['pack', 'trip_note']);
    expect(SHARE_KINDS.trips.fields).toEqual(['trips']);
    expect(isShareRef('trips', 'all')).toBe(true);
    expect(isShareRef('trips', 'nz')).toBe(false);
    expect(SHARE_MAKE_KINDS).toEqual(['trips', 'trails']);
    const seen: string[] = [];
    expect(Object.keys(shareSnapshot('trips', src({}, seen))!)).toEqual(['trips']);
    expect(seen).toEqual([...SHARE_TRIP_REFS]);
  });
  it('a `trip` link reads nothing, with a source or without; `trips` without one is never built', () => {
    const seen: string[] = [];
    expect(shareSnapshot('trip', src({ nz: bookOf(NZ) }, seen))).toEqual({});
    expect(seen).toEqual([]);
    expect(() => shareSnapshot('trips')).toThrow();
  });
  it('packing: everyone’s ops field by field, names and notes redacted; ticks, resets, `by` and times never', () => {
    const out = sharedTrips(src({ nz: bookOf(NZ) }));
    expect(Object.keys(out)).toEqual(['nz']);
    expect(out.nz!.pack).toEqual([
      { id: '_cat1abc', kind: 'cat', ord: 9, name: { ja: '買うもの' }, icon: 'cart' },
      { id: '_itm1abc', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: '日焼け止め' }, note: { ja: 'SPF50' } },
      { id: '_itm2abc', kind: 'item', cat: '_cat1abc', ord: 1, name: { en: 'Print ticket 🔒' } },
      { id: 'docs-passport', rm: true },
      { id: '_gst1abc', kind: 'item', cat: '_cat1abc', ord: 2, name: { ja: 'ゲストの物' } },
      { id: '_gst2abc', kind: 'item', cat: '_cat1abc', ord: 3, name: { ja: 'ゲストの物2' } }
    ]);
    const json = JSON.stringify(out);
    for (const s of ['"by"', '"at"', 'ticks', '2051234567890', 'pack_chk', 'pack_reset']) expect(json).not.toContain(s);
  });
  it('notes: the guides’ private keys never, a private-sounding key never, the rest redacted (booking refs, phone, e-mail → 🔒), plain text kept', () => {
    expect(SHARE_PRIVATE_NOTE_KEYS.nz).toEqual(['flightRef', 'expediaRef', 'traveller1', 'traveller2']);
    const notes = sharedTrips(src({ nz: bookOf(NZ) })).nz!.notes;
    expect(notes).toEqual(['mail me at 🔒', '集合 8:00 オークランド空港', 'Hotel 予約番号:🔒, call 🔒', 'Taupō は天気次第']);
    const json = JSON.stringify(notes);
    for (const s of ['XK7Q2P', '7312345678901', 'HUANG', 'Ume Example', '4F7K9Z', '123 4567', 'example.com', 'x.example']) expect(json).not.toContain(s);
  });
  it('fails closed: a text still ID-like after the redaction is withheld, a note of only locks dropped', () => {
    const b = bookOf([['trip_note', 'A', { trip: 'zao', at: T + 1, v: { memo: 'XK7Q2P', other: 'ok' } }]]);
    expect(sharedTrips(src({ zao: b })).zao!.notes).toEqual(['ok']);
  });
  it('the page reads it back checked (junk dropped) and lays the ops over the bundle’s seed', () => {
    const data = JSON.parse(JSON.stringify({ trips: sharedTrips(src({ nz: bookOf(NZ) })) })) as Record<string, unknown>;
    (data.trips as Record<string, unknown>).hawaii = { pack: [], notes: ['x'] };
    ((data.trips as Record<string, { pack: unknown[] }>).nz.pack).push({ id: 'BAD ID', kind: 'cat' }, { id: '_x1abcde', kind: 'item', cat: '_cat1abc', ord: 0, name: { ja: 'x' }, by: 'G', at: T + 5 });
    const back = sharedTripsOf(data);
    expect(Object.keys(back)).toEqual(['nz']);
    expect(back.nz!.pack).toHaveLength(6);
    const seed = { cats: [{ id: 'docs', name: { ja: '書類' }, icon: 'file', items: [{ id: 'docs-passport', text: { ja: 'パスポート' } }, { id: 'docs-esim', text: { ja: 'eSIM' } }] }] };
    const list = sharedPackList('nz', seed, back.nz);
    expect(list.map((c) => [c.id, c.items.map((i) => i.id)])).toEqual([['docs', ['docs-esim']], ['_cat1abc', ['_itm1abc', '_itm2abc', '_gst1abc', '_gst2abc']]]);
    expect(list.flatMap((c) => c.items).every((i) => i.ticks.length === 0)).toBe(true);
    expect(sharedTripsOf(null)).toEqual({});
  });
});

describe('the visitor', () => {
  it('a device class from the User-Agent', () => {
    expect(devOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe('iphone');
    expect(devOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('ipad');
    expect(devOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120')).toBe('android');
    expect(devOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605')).toBe('mac');
    expect(devOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('windows');
    expect(devOf('curl/8')).toBe('other');
  });
  it('bots: the previewers and crawlers, and no User-Agent at all', () => {
    for (const ua of ['facebookexternalhit/1.1', 'Slackbot-LinkExpanding 1.0', 'Twitterbot/1.0', 'Discordbot/2.0', 'WhatsApp/2.23', 'TelegramBot (like TwitterBot)', 'LinkedInBot/1.0', 'Applebot/0.1', 'Mozilla/5.0 Line/13.0', 'Googlebot/2.1', 'bingpreview', '']) expect(isBotUa(ua)).toBe(true);
    expect(isBotUa('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});

describe('POST /share replies', () => {
  it('ok with a known kind and ref; gone off / expired; busy; anything else null', () => {
    expect(readReplyOf({ ok: true, kind: 'trip', ref: 'nz', exp: 'e', data: {} })).toEqual({ ok: true, kind: 'trip', ref: 'nz', exp: 'e', data: {} });
    expect(readReplyOf({ ok: true, kind: 'trip', ref: 'mars', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: true, kind: 'board', ref: 'nz', exp: 'e', data: {} })).toBeNull();
    expect(readReplyOf({ ok: false, error: 'gone', why: 'off' })).toEqual({ ok: false, error: 'gone', why: 'off' });
    expect(readReplyOf({ ok: false, error: 'gone', why: 'expired', exp: 'e' })).toEqual({ ok: false, error: 'gone', why: 'expired', exp: 'e' });
    expect(readReplyOf({ ok: false, error: 'busy' })).toEqual({ ok: false, error: 'busy' });
    expect(readReplyOf({ ok: false, error: 'gone', why: 'unknown' })).toBeNull();
    expect(readReplyOf('nope')).toBeNull();
  });
});

describe('the trails kind (static)', () => {
  const IMG = (c: string) => c.repeat(32);
  const TRACK = { v: 1 as const, len: 5000, pts: [[139.1, 35.6, 400], [139.2, 35.7, 900]] as [number, number, number][], wpts: [{ lon: 139.2, lat: 35.7, name: '大岳山' }] };
  const HIKE = { id: 'hmiqx0001ab', at: NOW, name: '御岳山', area: '奥多摩', status: 'done', date: '2026-11-01', src: 'yamap', ref: 'a12345', km: 9.5, gainM: 800, downM: 790, time: '5:30', diff: 'moderate' as const, notes: 'with ume, parked at 7:10' };
  const PICS: Record<string, { slug: string; img: string; w: number; h: number; [k: string]: unknown }> = {
    pa000001: { slug: 'u-hmiqx0001ab', img: IMG('a'), w: 1600, h: 1200, who: 'A', at: NOW },
    pa000002: { slug: 'u-hmiqx0001ab', img: IMG('b'), w: 1200, h: 1600 },
    pa000003: { slug: 'ono-yama', img: IMG('c'), w: 1600, h: 900 },
    pa000004: { slug: 'ono-yama', img: IMG('d'), w: 1600, h: 900 }
  };
  const src = (o: Partial<ShareSource> = {}): ShareSource => ({
    pack: () => new PackBook(),
    hike: (id) => (id === HIKE.id ? HIKE : null),
    track: (id) => (id === HIKE.id ? TRACK : null),
    pic: (id) => PICS[id] ?? null,
    trailPics: (slug) => Object.entries(PICS).filter(([, p]) => p.slug === slug).map(([id, p]) => ({ ...p, id })),
    cover: (slug) => (slug === 'ono-yama' ? 'pa000004' : null),
    ...o
  });

  it('static, its one ref, its reads, its field; trip and trips live; the guide slugs are the trails’', () => {
    expect(SHARE_KINDS.trails.delivery).toBe('static');
    expect([SHARE_KINDS.trip.delivery, SHARE_KINDS.trips.delivery]).toEqual(['live', 'live']);
    expect(SHARE_STATIC_KINDS).toEqual(['trails']);
    expect(shareDelivery('trails')).toBe('static');
    expect(isShareRef('trails', 'all')).toBe(true);
    expect(SHARE_KINDS.trails.reads).toEqual(['hike', 'hike_trk', 'hike_pic', 'hike_cover']);
    expect(SHARE_KINDS.trails.fields).toEqual(['trails']);
    expect([...SHARE_GUIDE_SLUGS]).toEqual([...TRAIL_SLUGS]);
    expect(shareItemsOf('trips', [])).toBeNull();
  });

  it('items: slugs once (a guide’s or u-<hike id>), photos once in the share, a cover among its picks, the caps; else refused whole', () => {
    const ok = [{ slug: 'ono-yama', pics: ['pa000003'], cover: 'pa000003' }, { slug: 'u-hmiqx0001ab', pics: [] }, { slug: 'lake-22' }];
    expect(shareTrailItemsOf(ok)).toEqual(ok);
    expect(shareItemsOf('trails', [])).toEqual([]);
    for (const bad of [
      null, {}, [{ slug: 'mars', pics: [] }], [{ slug: 'u-x', pics: [] }], [{ slug: 'ono-yama', cover: 'pa000003' }], [{ slug: 'ono-yama', pics: null }], [{ slug: 'ono-yama', pics: ['nope'] }],
      [{ slug: 'ono-yama', pics: [], cover: 'pa000003' }], [{ slug: 'ono-yama', pics: [], who: 'A' }],
      [{ slug: 'ono-yama', pics: [] }, { slug: 'ono-yama', pics: [] }],
      [{ slug: 'ono-yama', pics: ['pa000003'] }, { slug: 'lake-22', pics: ['pa000003'] }],
      [{ slug: 'ono-yama', pics: Array.from({ length: SHARE_TRAIL_PICS_MAX + 1 }, (_, i) => `p${String(i).padStart(7, '0')}`) }],
      Array.from({ length: SHARE_TRAILS_MAX + 1 }, (_, i) => ({ slug: `u-h${String(i).padStart(7, '0')}`, pics: [] })),
      Array.from({ length: 6 }, (_, t) => ({ slug: `u-h${String(t).padStart(7, '0')}`, pics: Array.from({ length: SHARE_TRAIL_PICS_MAX }, (_, i) => `p${t}${String(i).padStart(7, '0')}`) }))
    ]) expect(shareTrailItemsOf(bad), JSON.stringify(bad).slice(0, 80)).toBeNull();
    expect(SHARE_PICS_MAX).toBeLessThan(6 * SHARE_TRAIL_PICS_MAX);
  });

  it('the snapshot: a guide trail by its slug, a hike’s name, area, figures and track only; never notes, ref, who, dates, status, ids or times', () => {
    const snap = shareSnapshot('trails', src(), [{ slug: 'u-hmiqx0001ab', pics: ['pa000002', 'pa000001'] }, { slug: 'ono-yama', pics: ['pa000003', 'pa000004'] }])!;
    expect(snap).toEqual({
      trails: [
        { key: 'u1', hike: { name: '御岳山', area: '奥多摩', km: 9.5, gainM: 800, downM: 790, time: '5:30', diff: 'moderate', track: TRACK }, pics: [{ img: IMG('b'), w: 1200, h: 1600 }, { img: IMG('a'), w: 1600, h: 1200 }], cover: null },
        // (the trail's chosen cover, picked: kept)
        { key: 'ono-yama', guide: 'ono-yama', pics: [{ img: IMG('c'), w: 1600, h: 900 }, { img: IMG('d'), w: 1600, h: 900 }], cover: IMG('d') }
      ]
    });
    const json = JSON.stringify(snap);
    for (const never of ['ume', '2026-11-01', 'a12345', 'yamap', 'done', HIKE.id, 'pa00000', '"who"', '"at"', '7:10']) expect(json, never).not.toContain(never);
    expect(sharedTrailsOf(snap)).toEqual(snap.trails);
  });

  it('only what still stands: a removed hike, a photo gone or on another trail left out; the share’s cover first, the chosen one only if picked', () => {
    const s = src({ hike: () => null });
    expect(sharedTrails(s, [{ slug: 'u-hmiqx0001ab', pics: ['pa000001'] }, { slug: 'lake-22', pics: ['pa000003', 'pa999999'] }])).toEqual([{ key: 'lake-22', guide: 'lake-22', pics: [], cover: null }]);
    expect(sharedTrails(src(), [{ slug: 'ono-yama', pics: ['pa000003'] }])[0].cover).toBeNull();
    expect(sharedTrails(src(), [{ slug: 'ono-yama', pics: ['pa000003', 'pa000004'], cover: 'pa000003' }])[0].cover).toBe(IMG('c'));
    // (a track that isn't one: none)
    const t = sharedTrails(src({ track: () => ({ ...TRACK, pts: [[1, 2]] }) as unknown as typeof TRACK }), [{ slug: 'u-hmiqx0001ab', pics: [] }]);
    expect(t[0]).toMatchObject({ key: 'u1', hike: { track: null } });
  });

  it('a trail without `pics`: every photo standing on it, anyone’s, oldest first; the chosen cover among them; the caps by time', () => {
    expect(sharedTrails(src(), [{ slug: 'ono-yama' }, { slug: 'lake-22' }])).toEqual([
      { key: 'ono-yama', guide: 'ono-yama', pics: [{ img: IMG('c'), w: 1600, h: 900 }, { img: IMG('d'), w: 1600, h: 900 }], cover: IMG('d') },
      { key: 'lake-22', guide: 'lake-22', pics: [], cover: null }
    ]);
    // (a bad row from the source left out)
    expect(sharedTrails(src({ trailPics: () => [{ id: 'pa000009', slug: 'ono-yama', img: 'x', w: 1, h: 1 }] }), [{ slug: 'ono-yama' }])[0].pics).toEqual([]);
    // 61 on one trail: the first 60; six such trails: 300 in all, the sixth's none
    const many = (slug: string) => Array.from({ length: SHARE_TRAIL_PICS_MAX + 1 }, (_, i) => ({ id: `p${String(i).padStart(7, '0')}`, slug, img: IMG(String(i % 10)), w: 10, h: 10 }));
    const slugs = Array.from({ length: 6 }, (_, i) => `u-h${String(i).padStart(7, '0')}`);
    const t = sharedTrails(src({ hike: () => HIKE, track: () => null, trailPics: many }), slugs.map((slug) => ({ slug })));
    expect(t.map((x) => x.pics.length)).toEqual([60, 60, 60, 60, 60, 0]);
    expect(SHARE_PICS_MAX).toBe(300);
  });

  it('fails closed past its max; never built without a source', () => {
    const long = { ...TRACK, pts: Array.from({ length: 70_000 }, (_, i) => [139 + i / 1e5, 35, 100] as [number, number, number]) };
    const items = Array.from({ length: 30 }, (_, i) => ({ slug: i ? `u-h${String(i).padStart(7, '0')}` : 'u-hmiqx0001ab', pics: [] }));
    expect(shareSnapshot('trails', src({ hike: () => HIKE, track: () => long }), items)).toBeNull();
    expect(() => shareSnapshot('trails', undefined, [{ slug: 'ono-yama', pics: ['pa000003'] }])).toThrow();
  });

  it('the reader drops what isn’t a trail or a photo, and any other field', () => {
    expect(sharedTrailsOf({
      trails: [
        { key: 'ono-yama', guide: 'ono-yama', pics: [{ img: 'x', w: 1, h: 1 }, { img: IMG('e'), w: 10, h: 10, who: 'A' }], cover: IMG('f'), plan: {} },
        { key: 'u1', hike: { name: 'x', area: '', notes: 'secret', km: 'far' }, pics: [], cover: null },
        { key: 'lake-22', guide: 'ono-yama', pics: [] }, { key: 'u2', hike: { area: 'x' } }, 'nope'
      ]
    })).toEqual([
      { key: 'ono-yama', guide: 'ono-yama', pics: [{ img: IMG('e'), w: 10, h: 10 }], cover: null },
      { key: 'u1', hike: { name: 'x', area: '', track: null }, pics: [], cover: null }
    ]);
    expect(sharedTrailsOf(null)).toEqual([]);
  });

  it('a `POST /share` reply never names a static kind', () => {
    expect(readReplyOf({ ok: true, kind: 'trails', ref: 'all', exp: 'e', data: {} })).toBeNull();
  });
});

describe('the secret', () => {
  it('32 bytes of crypto.getRandomValues as base64url: 43 characters; read from a fragment', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) seen.add(newShareSecret());
    expect(seen.size).toBe(100);
    for (const s of seen) expect(isShareSecret(s)).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(newShareSecret((b) => b.fill(255))).toBe('_'.repeat(42) + '8');
    const s = [...seen][0];
    expect(secretFromHash(`#${s}`)).toBe(s);
    expect([secretFromHash('#short'), secretFromHash(`#${s}x`), isShareSecret(newShareToken())]).toEqual([null, null, false]);
  });
});

describe('GET /pub (contract/pub.ts)', () => {
  const SECRET = 'A'.repeat(43);
  const share = { id: '0123456789abcdef', kind: 'trails', secret: SECRET, version: '0123456789abcdef', snapshot: { trails: [] } };
  it('reads v1 and its static shares; drops a share that isn’t one; null for anything else', () => {
    expect(pubReplyOf({ v: 1, shares: [share] })).toEqual({ v: 1, shares: [share] });
    for (const bad of [{ ...share, kind: 'trips' }, { ...share, id: 'x' }, { ...share, secret: 'short' }, { ...share, version: 'v1' }, { ...share, snapshot: null }]) expect(pubReplyOf({ v: 1, shares: [bad] })).toEqual({ v: 1, shares: [] });
    expect([pubReplyOf({ v: 2, shares: [] }), pubReplyOf({ v: 1 }), pubReplyOf(null)]).toEqual([null, null, null]);
  });
  it('a version is the content’s: the same snapshot the same, any change another; 16 hex', async () => {
    const a = await pubVersion('trails', { trails: [] });
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await pubVersion('trails', { trails: [] })).toBe(a);
    expect(await pubVersion('trails', { trails: [{ key: 'ono-yama' }] })).not.toBe(a);
  });
  it('a guide trail’s published fields: never its plan or walked (dates, {p:} values)', () => {
    expect(PUB_GUIDE_FIELDS).not.toContain('plan');
    expect(PUB_GUIDE_FIELDS).not.toContain('walked');
    expect(PUB_GUIDE_FIELDS).toContain('description');
  });
});
