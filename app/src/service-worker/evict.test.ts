// The caps and evictors (evict.ts): audio's classes, the room's, art's, tiles' and pictures' bounds.
import { describe, expect, it } from 'vitest';
import { staleFonts, staleCaches } from './caches.ts';
import { MAP_META_CACHE, isTileJson, tileKey, AUDIO_CACHE, isAudio, isMusic, precachable } from './paths.ts';
import { artEvict, ART_CAP_BYTES, ART_CAP_N, ART_KEEP_MS, TILE_CAP_N, TILE_CAP_BYTES, bytesEvict, PAK_UNUSED_MS, ROOM_UNUSED_MS, ROOM_CAP_N, ROOM_CAP_BYTES, ROOM_KEEP_MS, lruEvict, roomEvict, staleUse, type RoomIndex } from './evict.ts';
import { keepable } from './fetches.ts';
import { roomFiles, warmable } from './launch.ts';

describe('audio cache (an LRU per class)', () => {
  const m = (h: string) => `https://x.example/fitness/audio/music/hour-${h}.m4a?v=0a1b2c3d`;
  const kk = (id: string) => `https://x.example/fitness/audio/kk/${id}.m4a?v=0a1b2c3d`;
  const fx = (id: string) => `https://x.example/fitness/audio/sfx/${id}.m4a?v=0a1b2c3d`;

  it('keeps the 3 most recently used music files, oldest out first; a room’s track is music', () => {
    expect(lruEvict([m('07'), fx('coin'), m('08'), m('09'), m('10'), m('11')])).toEqual([m('07'), m('08')]);
    const room = 'https://x.example/fitness/audio/places/shop.m4a?v=1';
    expect(lruEvict([room, m('07'), m('08'), m('09')])).toEqual([room]);
  });

  it('K.K.’s songs have their own two: a run of songs never pushes the hours out', () => {
    expect(lruEvict([m('07'), kk('kk-a'), kk('kk-b'), kk('kk-c'), m('08')])).toEqual([kk('kk-a')]);
    expect(lruEvict([kk('kk-a'), `https://x.example/fitness/audio/kk/aircheck/kk-b.m4a?v=1`])).toEqual([]);
  });

  it('effects keep a few too (an old version of a re-cut file ages out); nothing under the limits', () => {
    expect(lruEvict([fx('coin'), m('07'), m('08')])).toEqual([]);
    const many = Array.from({ length: 10 }, (_, i) => fx(`radio-${i}`));
    expect(lruEvict(many)).toEqual(many.slice(0, 2));
  });

  it('a hit is re-put only when it isn’t its class’s most recent already', () => {
    const keys = [m('07'), m('08'), kk('kk-a'), fx('coin')];
    expect([staleUse(keys, m('08')), staleUse(keys, m('07')), staleUse(keys, kk('kk-a')), staleUse(keys, fx('coin'))]).toEqual([false, true, false, false]);
  });

  it('tells audio and music paths apart', () => {
    expect([isAudio('/fitness/audio/sfx/coin.m4a'), isMusic('/fitness/audio/sfx/coin.m4a'), isMusic('/fitness/audio/music/opening.m4a')]).toEqual([true, false, true]);
    // the event music sits with the hours, the rooms' too; K.K.'s songs are their own class, never precached
    expect([isMusic('/fitness/audio/music/halloween.m4a'), isMusic('/fitness/audio/places/shop.m4a'), isMusic('/fitness/audio/kk/kk-march.m4a'), precachable('audio/kk/kk-march.m4a')]).toEqual([true, true, false, false]);
    expect(isAudio('/fitness/art/fruit/peach.webp')).toBe(false);
  });

  it('the audio cache survives a new build', () => {
    expect(staleCaches([AUDIO_CACHE, 'island-shell-1', 'island-shell-2'], 'island-shell-2', [AUDIO_CACHE])).toEqual([]);
  });
});

describe('the maps offline: tiles and the TileJSON', () => {
  const U = (s: string) => new URL(s);
  it("keys a tile by its URL; OpenFreeMap's without the week's build (last week's tile answers under this week's TileJSON)", () => {
    expect(tileKey(U('https://tiles.openfreemap.org/planet/20261101_080013_pt/12/3629/1612.pbf'))).toBe('https://tiles.openfreemap.org/planet/_/12/3629/1612.pbf');
    expect(tileKey(U('https://tiles.openfreemap.org/planet/20261108_080013_pt/12/3629/1612.pbf'))).toBe('https://tiles.openfreemap.org/planet/_/12/3629/1612.pbf');
    const usgs = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/12/1430/657', gsi = 'https://cyberjapandata.gsi.go.jp/xyz/std/12/3629/1612.png';
    expect([tileKey(U(usgs)), tileKey(U(gsi))]).toEqual([usgs, gsi]);
  });
  it('the TileJSON is not a tile; no other host is either (the relay stays live)', () => {
    expect([isTileJson(U('https://tiles.openfreemap.org/planet')), tileKey(U('https://tiles.openfreemap.org/planet'))]).toEqual([true, null]);
    for (const u of ['https://relay.example/api/snapshot', 'https://tiles.openfreemap.org/fonts/x.pbf', 'https://example.com/12/1/2.png']) expect(tileKey(U(u))).toBeNull();
  });
  it('never keeps an opaque answer (it would cost quota unread), a partial or a failed one', () => {
    const opaque = { ok: false, status: 0, type: 'opaque' } as Response;
    expect([keepable(new Response('x')), keepable(opaque), keepable(new Response('x', { status: 206 })), keepable(new Response('', { status: 404 }))]).toEqual([true, false, false, false]);
  });
  it('a bounded cache lets the least recently used go till it fits (bytesEvict), never one used within keepMs', () => {
    const idx: RoomIndex = { a: [30, 1], b: [30, 3], c: [30, 2], d: [30, 9] };
    expect(bytesEvict(idx, 10, 70)).toEqual(['a', 'c']);
    expect(bytesEvict(idx, 10, 200)).toEqual([]);
    expect(bytesEvict(idx, 10, 0, 8)).toEqual(['a']);
    // and by count: past maxN entries, the least recently used, within the bytes or not (never one used within keepMs)
    expect(bytesEvict(idx, 10, 200, 0, 2)).toEqual(['a', 'c']);
    expect(bytesEvict(idx, 10, 70, 0, 1)).toEqual(['a', 'c', 'b']);
    expect(bytesEvict(idx, 10, 200, 7.5, 1)).toEqual(['a', 'c']);
    expect([TILE_CAP_N, TILE_CAP_BYTES]).toEqual([300, 30_000_000]);
  });
  it('the runtime caches outlive builds; one no longer kept goes (the tiles\' Cache API cache from before IndexedDB)', () => {
    expect(staleCaches(['island-shell-1', 'island-tiles-v1', MAP_META_CACHE, 'island-shell-2', 'island-shell-3'], 'island-shell-3', [MAP_META_CACHE], [])).toEqual(['island-shell-1', 'island-tiles-v1']);
  });
});

describe('the room cache\'s bound (roomEvict)', () => {
  const R = 'https://x/room/';
  const day = 24 * 3600_000, now = 100 * day;
  it('a file\'s older versions go at once (a re-converted model\'s old ?v=), the newest stays', () => {
    const idx: RoomIndex = { [`${R}models/a.glb?v=1`]: [10, now - 5 * day], [`${R}models/a.glb?v=2`]: [10, now - 4 * day], [`${R}wall/w.webp`]: [5, now - 6 * day] };
    expect(roomEvict(idx, now)).toEqual([`${R}models/a.glb?v=1`]);
  });
  it('over the bound, the least recently used first, till it fits', () => {
    const idx: RoomIndex = { [`${R}a.glb?v=1`]: [20, now - 4 * day], [`${R}b.glb?v=1`]: [20, now - 6 * day], [`${R}c.glb?v=1`]: [20, now - 5 * day] };
    expect(roomEvict(idx, now, 45)).toEqual([`${R}b.glb?v=1`]);
    expect(roomEvict(idx, now, 20).sort()).toEqual([`${R}b.glb?v=1`, `${R}c.glb?v=1`]);
    expect(roomEvict(idx, now, 60)).toEqual([]);
  });
  it('never what was used lately (what the island shows now), even over the bound', () => {
    const idx: RoomIndex = { [`${R}world3d/tree.glb?v=1`]: [50, now - 1000], [`${R}player/mesh/x.glb?v=1`]: [50, now - ROOM_KEEP_MS - 1] };
    expect(roomEvict(idx, now, 10)).toEqual([`${R}player/mesh/x.glb?v=1`]);
    expect(roomEvict({ [`${R}world3d/tree.glb?v=1`]: [ROOM_CAP_BYTES * 2, now] }, now)).toEqual([]);
  });
  it('the island\'s KTX2s read back from the page\'s own cache (a `used` message) outlive packs used since; untold, they went first', () => {
    // (fetched once at the first launch 10 days ago; every launch since read their textures from IndexedDB)
    const tex = [`${R}tex/aaaa.ktx2p?e=1`, `${R}tex/bbbb.ktx2p?e=1`];
    const idx: RoomIndex = { [tex[0]]: [2_000_000, now - 10 * day], [tex[1]]: [1_400_000, now - 10 * day], [`${R}villagers3d/judy.glb`]: [1_500_000, now - 5 * day], [`${R}shop/counter.glb?v=1`]: [1_000_000, now - 4 * day] };
    expect(roomEvict(idx, now, 3_000_000).sort()).toEqual(tex);
    for (const u of roomFiles([...tex, 'https://y/room/tex/cccc.ktx2p', `${R.replace('/room/', '/art/')}x.webp`, 7], 'https://x')) idx[u] = [idx[u][0], now - 60_000];
    expect(roomEvict(idx, now, 3_000_000).sort()).toEqual([`${R}shop/counter.glb?v=1`, `${R}villagers3d/judy.glb`]);
    expect(Object.keys(idx)).toHaveLength(4);
  });
  it('roomFiles: ours, under /room/, each once', () => {
    expect(roomFiles([`${R}tex/a.ktx2p?e=1`, `${R}tex/a.ktx2p?e=1`, 'https://y/room/b.glb', 'https://x/art/c.webp', 'not a url', null], 'https://x')).toEqual([`${R}tex/a.ktx2p?e=1`]);
  });
  it('a player\'s pack is never precached; a part\'s old slice (?s=from-to, till 2026-11-10) goes at once', () => {
    expect(precachable('room/player/everyday.1a2b3c4d.pak')).toBe(false);
    const P = `${R}player/top-3.aaaaaaaa.pak`;
    const idx: RoomIndex = { [`${P}?s=0-99`]: [100, now - 50 * day], [`${P}?s=100-199`]: [100, now], [P]: [600_000, now - 6 * day], [`${R}player/hat.bbbbbbbb.pak?s=0-9`]: [10, now] };
    expect(roomEvict(idx, now).sort()).toEqual([`${R}player/hat.bbbbbbbb.pak?s=0-9`, `${P}?s=0-99`, `${P}?s=100-199`]);
  });
  it('a pack unused for 7 days goes whatever the bound (a repack renamed its groups, leaving the old ones); a model stays', () => {
    const idx: RoomIndex = {
      [`${R}pack/wall.2724d759.pak`]: [320_000, now - PAK_UNUSED_MS - 1], [`${R}pack/m-wall-19.8e75d3b0.pak`]: [64_000, now - PAK_UNUSED_MS + 1000],
      [`${R}player/everyday.1a2b3c4d.pak`]: [333_000, now - 8 * day], [`${R}models/a.glb?v=1`]: [10, now - 10 * day]
    };
    expect(roomEvict(idx, now).sort()).toEqual([`${R}pack/wall.2724d759.pak`, `${R}player/everyday.1a2b3c4d.pak`]);
  });
  it('any other file unused for 14 days goes whatever the bound (a visitor\'s model, a tray\'s icons seen once)', () => {
    const idx: RoomIndex = { [`${R}villagers3d/judy.glb`]: [10, now - ROOM_UNUSED_MS - 1], [`${R}icons/a.webp`]: [1, now - ROOM_UNUSED_MS + 1000], [`${R}world3d/tree.glb?v=1`]: [10, now] };
    expect(roomEvict(idx, now)).toEqual([`${R}villagers3d/judy.glb`]);
  });
  it('by count: past ROOM_CAP_N files the least recently used go, never one used within ROOM_KEEP_MS (the phones: ~1,600 of ~22 KB, far under the bytes)', () => {
    expect(ROOM_CAP_N).toBe(1000);
    const idx: RoomIndex = Object.fromEntries(Array.from({ length: ROOM_CAP_N + 3 }, (_, i) => [`${R}icons/${i}.webp`, [20_000, now - 5 * day + i]]));
    expect(roomEvict(idx, now)).toEqual([`${R}icons/0.webp`, `${R}icons/1.webp`, `${R}icons/2.webp`]);
    for (const u in idx) idx[u] = [20_000, now - 1000];
    expect(roomEvict(idx, now), 'all used lately: none').toEqual([]);
  });
  it('offline: neither the count nor the unused rule lets a file go (it couldn\'t be had again); the bytes\' bound and a stale version still do', () => {
    const many: RoomIndex = Object.fromEntries(Array.from({ length: ROOM_CAP_N + 3 }, (_, i) => [`${R}icons/${i}.webp`, [20_000, now - 5 * day + i]]));
    many[`${R}villagers3d/judy.glb`] = [10, now - ROOM_UNUSED_MS - 1];
    expect(roomEvict(many, now, undefined, undefined, undefined, false)).toEqual([]);
    const idx: RoomIndex = { [`${R}models/a.glb?v=1`]: [10, now - 5 * day], [`${R}models/a.glb?v=2`]: [10, now - 4 * day], [`${R}b.glb`]: [50, now - 6 * day] };
    expect(roomEvict(idx, now, 30, undefined, undefined, false)).toEqual([`${R}models/a.glb?v=1`, `${R}b.glb`]);
  });
  it('the font cache: the files the build’s style sheets don’t name go (a re-subset, the old slices); none if they name no font', () => {
    const F = 'https://x/fitness/_app/immutable/assets/';
    const keys = [`${F}zen-maru-gothic-93-500-normal.AAA.woff2`, `${F}zen-maru-gothic-93-500-normal.OLD.woff2`, `${F}zen-maru-gothic-90-700-normal.BBB.woff2`];
    const css = "@font-face{src:url(/fitness/_app/immutable/assets/zen-maru-gothic-93-500-normal.AAA.woff2) format('woff2')}@font-face{src:url(./zen-maru-gothic-90-700-normal.BBB.woff2)}";
    expect(staleFonts(keys, css)).toEqual([keys[1]]);
    expect(staleFonts(keys, 'body{color:red}')).toEqual([]);
  });
});

describe('the ずかん’s icon packs (the art cache, artEvict)', () => {
  const A = 'https://x.example/fitness/art/finds/pack/';
  const h = 3600_000, now = 1000 * h;
  it('cached on use in the art cache, never precached', () => {
    for (const p of ['art/finds/pack/tops.eeb71a81.pak', 'art/finds/pack/index.04376759.json']) expect([precachable(p), warmable([`https://x.example/${p}`], 'https://x.example').length]).toEqual([false, 1]);
  });
  it('a pack whose hash changed (a repack) goes at once, used lately or not; the newest name stays', () => {
    const idx: RoomIndex = {
      [`${A}tops.aaaaaaaa.pak`]: [2e5, now - 2 * h], [`${A}tops.bbbbbbbb.pak`]: [2e5, now - h], [`${A}tops-2.cccccccc.pak`]: [2e5, now - 90 * h],
      [`${A}index.dddddddd.json`]: [3e4, now - 3 * h], [`${A}index.eeeeeeee.json`]: [3e4, now], 'https://x.example/fitness/art/finds/items/fan.webp': [2e3, now - 99 * h]
    };
    expect(artEvict(idx, now).sort()).toEqual([`${A}index.dddddddd.json`, `${A}tops.aaaaaaaa.pak`]);
  });
  it('then the bound as before: the least recently used past 30 MB, never one used within 24 h', () => {
    expect([ART_CAP_BYTES, ART_KEEP_MS]).toEqual([30_000_000, 24 * h]);
    const idx: RoomIndex = { [`${A}tops.aaaaaaaa.pak`]: [20e6, now - 30 * h], [`${A}dress.bbbbbbbb.pak`]: [20e6, now - h] };
    expect(artEvict(idx, now)).toEqual([`${A}tops.aaaaaaaa.pak`]);
    idx[`${A}tops.aaaaaaaa.pak`][1] = now - 2 * h;
    expect(artEvict(idx, now)).toEqual([]);
  });
  it('and past ART_CAP_N files, the least recently used, never one used within 24 h', () => {
    expect(ART_CAP_N).toBe(500);
    const idx: RoomIndex = {};
    for (let i = 0; i < 520; i++) idx[`https://x.example/fitness/art/villagers/v${i}.webp`] = [9e3, now - (i < 30 ? 48 * h : h) - i];
    const out = artEvict(idx, now);
    expect(out).toHaveLength(20);
    expect(out.every((u) => idx[u][1] < now - 24 * h)).toBe(true);
    // all used today: none goes
    for (const u of Object.keys(idx)) idx[u][1] = now - h;
    expect(artEvict(idx, now)).toEqual([]);
  });
});
