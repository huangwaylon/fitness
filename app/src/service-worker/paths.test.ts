// What each path is (paths.ts): the precache's rules and the guides' and maps' files.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carryPlan, olderDroppable } from './caches.ts';
import { PRECACHED_FONTS, carried, isGuidePhoto, carriedNameOf, isDecorArt, isFoodImg, precachable } from './paths.ts';
import { foodImgStale } from './food.ts';

describe('precache', () => {
  it('leaves the critters (fish, bugs, junk), the beach finds and the presents out: they are cached on first use', () => {
    for (const p of ['art/critters/sea-bass.webp', '/fitness/art/critters/common-butterfly.webp', 'art/finds/cowrie.webp', '/fitness/art/finds/t-rex-skull.webp', 'art/presents/froggy-chair.webp']) expect(precachable(p)).toBe(false);
  });
  it("leaves the maps' MapLibre out (its chunk, worker and CSS, the engines): kept once a map draws", () => {
    for (const p of ['_app/immutable/chunks/maplibre.D4lzds31.js', '/fitness/_app/immutable/workers/maplibre-gl-worker-Br3j0JGE.js', '_app/immutable/assets/maplibre.qvkd0SPb.css']) expect(precachable(p)).toBe(false);
    // the map's own light component and the rest of the chunks stay
    for (const p of ['_app/immutable/chunks/LRf9-Dmh.js', '_app/immutable/assets/TravelSheet.oVavZwKD.css']) expect(precachable(p)).toBe(true);
  });
  it('carries MapLibre; a plain chunk has no carried name', () => {
    expect(carried('_app/immutable/chunks/maplibre.D4lzds31.js')).toBe(true);
    expect(carriedNameOf('/_app/immutable/chunks/DjWTDWF4.js')).toBeNull();
  });
  it('leaves the features a phone may never open out (the English catalogs, the wedding board): kept once used', () => {
    const feats = ['_app/immutable/chunks/en.Ba527raq.js', '/fitness/_app/immutable/chunks/en-travel.DVtnZiTH.js', '_app/immutable/chunks/wedding.DQVcQLzo.js'];
    for (const p of feats) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(feats.map(carriedNameOf)).toEqual(['en', 'en-travel', 'wedding']);
    // their CSS, the menu's openers and a chunk merely named like one stay
    for (const p of ['_app/immutable/assets/WeddingSheet.x1.css', '_app/immutable/chunks/Co_ed_l8.js', '_app/immutable/chunks/weddings.Ab1.js', '_app/immutable/chunks/enx.Ab1.js', '_app/immutable/chunks/hiking.Ab1.js']) expect([precachable(p), carried(p)]).toEqual([true, false]);
  });
  it("ごはん's barcode decoder (its chunk and its wasm) left out, kept once used, carried by the name scan", () => {
    const scan = ['_app/immutable/chunks/scan.B1x2.js', '/fitness/_app/immutable/assets/zxing_reader.Dq9-z.wasm'];
    for (const p of scan) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(scan.map(carriedNameOf)).toEqual(['scan', 'scan']);
    expect(carryPlan(['_app/immutable/chunks/scan.N1.js', '_app/immutable/assets/zxing_reader.N2.wasm'], ['https://x.test/_app/immutable/chunks/scan.O1.js']).fetch).toEqual(['_app/immutable/chunks/scan.N1.js', '_app/immutable/assets/zxing_reader.N2.wasm']);
    for (const p of ['_app/immutable/chunks/scanner.Ab1.js', '_app/immutable/assets/other.Ab1.wasm']) expect(carried(p)).toBe(false);
  });
  it("the rarely opened left out since 12-10 (DECISIONS L4): すごろく's code under sg, 保存した場所 (places), the calendar (cal)", () => {
    const rare = ['_app/immutable/chunks/sg.Mt1.js', '/fitness/_app/immutable/chunks/places.P1.js', '_app/immutable/assets/places.P2.css', '_app/immutable/chunks/cal.C1.js', '_app/immutable/assets/cal.C2.css'];
    for (const p of rare) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(rare.map(carriedNameOf)).toEqual(['sg', 'places', 'places', 'cal', 'cal']);
    // the places' search data its own names; a chunk merely named like one stays
    expect(carriedNameOf('_app/immutable/assets/places-kinds.K1.json')).toBe('places-kinds');
    for (const p of ['_app/immutable/chunks/calendar.Ab1.js', '_app/immutable/chunks/placesx.Ab1.js']) expect(carried(p)).toBe(false);
  });
  it("英語すごろく's word lists left out, kept once used, carried by the name sg (all four once one is held)", () => {
    const sg = ['_app/immutable/chunks/sg.A1.js', '/fitness/_app/immutable/chunks/sg.B2.js'];
    for (const p of sg) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(sg.map(carriedNameOf)).toEqual(['sg', 'sg']);
    expect(carryPlan(['_app/immutable/chunks/sg.N1.js', '_app/immutable/chunks/sg.N2.js'], ['https://x.test/_app/immutable/chunks/sg.O1.js']).fetch).toEqual(['_app/immutable/chunks/sg.N1.js', '_app/immutable/chunks/sg.N2.js']);
    for (const p of ['_app/immutable/chunks/sgx.Ab1.js', '_app/immutable/chunks/sugoroku.Ab1.js']) expect(carried(p)).toBe(false);
  });
  it("お金's chunks left out, kept once used, carried by the name fin: a deploy that changes one fetches it (the sheet opens offline)", () => {
    const fin = ['_app/immutable/chunks/fin.A1.js', '/fitness/_app/immutable/chunks/fin.B2.js'];
    for (const p of fin) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(fin.map(carriedNameOf)).toEqual(['fin', 'fin']);
    expect(carryPlan(['_app/immutable/chunks/fin.N1.js', '_app/immutable/chunks/fin.B2.js'], ['https://x.test/_app/immutable/chunks/fin.O1.js', 'https://x.test/_app/immutable/chunks/fin.B2.js']))
      .toEqual({ copy: ['_app/immutable/chunks/fin.B2.js'], fetch: ['_app/immutable/chunks/fin.N1.js'] });
    for (const p of ['_app/immutable/chunks/finance.Ab1.js', '_app/immutable/chunks/finx.Ab1.js']) expect(carried(p)).toBe(false);
  });
  it("a feature's stylesheets (vite.config.ts feature-names: assets/<name>.<hash>.css) left out and carried with its chunks", () => {
    const css = ['_app/immutable/assets/fin.CNRbjdgx.css', '/fitness/_app/immutable/assets/editor.B-jgMNaZ.css', '_app/immutable/assets/wedding.dT2Fhi38.css', '_app/immutable/assets/museum.C6.css'];
    for (const p of css) expect([precachable(p), carried(p)]).toEqual([false, true]);
    expect(css.map(carriedNameOf)).toEqual(['fin', 'editor', 'wedding', 'museum']);
    expect(carryPlan(['_app/immutable/chunks/fin.N1.js', '_app/immutable/assets/fin.N2.css'], ['https://x.test/_app/immutable/chunks/fin.O1.js']).fetch).toEqual(['_app/immutable/chunks/fin.N1.js', '_app/immutable/assets/fin.N2.css']);
    // a plain stylesheet, one merely named like one, a feature's name on a CSS file outside assets/
    for (const p of ['_app/immutable/assets/DeskApp.x1.css', '_app/immutable/assets/finance.Ab1.css', '_app/immutable/assets/editors.Ab1.css']) expect([precachable(p), carried(p)]).toEqual([true, false]);
  });
  it('an install fetches a changed feature chunk by its name (the board: all of its chunks), the rest at first use', () => {
    const files = ['_app/immutable/chunks/en.N1.js', '_app/immutable/chunks/en-food.N2.js', '_app/immutable/chunks/en-tent.N5.js', '_app/immutable/chunks/wedding.N3.js', '_app/immutable/chunks/wedding.N4.js'];
    const old = (p: string) => `https://x.test/_app/immutable/chunks/${p}`;
    expect(carryPlan(files, [old('en.O1.js'), old('wedding.O3.js'), old('en-tent.N5.js')]))
      .toEqual({ copy: ['_app/immutable/chunks/en-tent.N5.js'], fetch: ['_app/immutable/chunks/en.N1.js', '_app/immutable/chunks/wedding.N3.js', '_app/immutable/chunks/wedding.N4.js'] });
  });
  it("an install copies the carried files an older shell holds, fetches a changed chunk by name and MapLibre's once a map drew", () => {
    const files = ['_app/immutable/chunks/en-food.NEW1.js', '_app/immutable/chunks/en-tent.SAME.js', '_app/immutable/chunks/en-gym.NEW4.js', '_app/immutable/chunks/maplibre.M2.js', '_app/immutable/assets/maplibre.C1.css'];
    const old = (p: string) => `https://x.test/fitness/_app/immutable/${p}`;
    // en-food changed (another hash held), en-tent the same, en-gym never loaded (en-gym-x is another chunk); no map drawn
    expect(carryPlan(files, [old('chunks/en-food.OLD1.js'), old('chunks/en-tent.SAME.js'), old('chunks/en-gym-x.X.js'), old('chunks/Ab.js')]))
      .toEqual({ copy: ['_app/immutable/chunks/en-tent.SAME.js'], fetch: ['_app/immutable/chunks/en-food.NEW1.js'] });
    // a map drew: its unchanged CSS copied, its changed chunk fetched
    expect(carryPlan(files, [old('assets/maplibre.C1.css')])).toEqual({ copy: ['_app/immutable/assets/maplibre.C1.css'], fetch: ['_app/immutable/chunks/maplibre.M2.js'] });
    expect(carryPlan(files, [])).toEqual({ copy: [], fetch: [] });
  });
  it("an older shell goes once this one holds this build's files of each feature it carried, by feature not URL (a changed chunk's new URL)", () => {
    const scope = 'https://x.test/fitness/', at = (p: string) => scope + p;
    const files = ['_app/immutable/chunks/wedding.NEW.js', '_app/immutable/chunks/en.SAME.js', '_app/immutable/chunks/maplibre.M2.js', '_app/immutable/assets/maplibre.C1.css', '_app/immutable/chunks/sg.N1.js'];
    // the older shell: the board at its old hash, en the same, a map drawn (MapLibre's old chunk), its page and a plain chunk
    const theirs = [at('_app/immutable/chunks/wedding.OLD.js'), at('_app/immutable/chunks/en.SAME.js'), at('_app/immutable/chunks/maplibre.M1.js'), at(''), at('_app/immutable/chunks/Ab.js')];
    const own = new Set([at(''), at('_app/immutable/chunks/wedding.NEW.js'), at('_app/immutable/chunks/en.SAME.js'), at('_app/immutable/chunks/maplibre.M2.js'), at('_app/immutable/assets/maplibre.C1.css')]);
    expect(olderDroppable(theirs, own, files, scope)).toBe(true);
    // (the URL test it replaces: the old board's URL is in no newer shell, so it kept the older shell)
    expect(theirs.filter((u) => carried(new URL(u).pathname)).every((u) => own.has(u))).toBe(false);
    // a carried file this shell lacks (its fetch failed at install: the older shell is still that feature's fallback)
    for (const gone of ['_app/immutable/chunks/wedding.NEW.js', '_app/immutable/assets/maplibre.C1.css']) expect(olderDroppable(theirs, new Set([...own].filter((u) => u !== at(gone))), files, scope), gone).toBe(false);
    // a feature this build no longer has, or one the older shell never held (sg): no hold
    expect(olderDroppable([...theirs, at('_app/immutable/chunks/museum.X.js')], own, files, scope)).toBe(true);
    expect(olderDroppable([], new Set(), files, scope)).toBe(true);
  });
  it('leaves the app icons out: the OS fetches them when the app is added', () => {
    // the tent's room: its models, surfaces and icons, cached on first use (megabytes: never at install)
    for (const p of ['room/models/f4041.glb', '/fitness/room/wall/w4840.webp', 'room/floor/g5018.webp', 'room/icons/f4081.webp']) expect(precachable(p)).toBe(false);
    for (const p of ['icons/icon-192.png', 'icons/apple-touch-icon-180.png', '/fitness/icons/icon-512.webp']) expect(precachable(p)).toBe(false);
  });
  it("leaves ごはん's pictures out (cached on first use), and drops the sheets a new index no longer names", () => {
    for (const p of ['/food-img/index.json', '/fitness/food-img/t-meat-0-1a2b3c4d.webp']) expect([isFoodImg(p), precachable(p)]).toEqual([true, false]);
    const keys = ['https://x/fitness/food-img/t-meat-0-1a2b3c4d.webp', 'https://x/fitness/food-img/t-meat-0-99999999.webp', 'https://x/fitness/food-img/index.json'];
    expect(foodImgStale(keys, JSON.stringify({ sheets: ['t-meat-0-1a2b3c4d.webp'] }))).toEqual([keys[1]]);
    expect([foodImgStale(keys, 'not json'), foodImgStale(keys, '{}')]).toEqual([[], []]);
    // the products' ids (off.json, the build's cut): only its index's version kept
    const off = ['https://x/fitness/food-img/off.json?v=o1', 'https://x/fitness/food-img/off.json?v=o2'];
    expect(foodImgStale(off, JSON.stringify({ sheets: [], off: 'o2' }))).toEqual([off[0]]);
  });
  it('leaves the layout’s 2D art and the world’s winter and night looks out (the 3D island draws models): cached on first use', () => {
    for (const p of ['art/deco/resident-services-winter.webp', 'art/trees/cedar-winter.webp', 'art/deco/airport-lit.webp',
      'art/deco/fence-bamboo.webp', 'art/deco/garden-lantern-white.webp', 'art/trees/bamboo.webp', 'art/flowers/purple-windflowers.webp', 'art/flowers/red-tulips.webp', 'art/flowers/pink-cosmos.webp',
      'art/trees/cedar.webp', '/fitness/art/trees/oak-spring-canopy.webp', 'art/bushes/holly.webp', 'art/deco/airport.webp', 'art/deco/birthday-cake.webp', 'art/decor/treadmill-0.webp', 'art/bridges/stone-front.webp']) {
      expect([isDecorArt(p.replace(/^\/?/, '/')), precachable(p)]).toEqual([true, false]);
    }
    // the birthday hats too: the 3D island draws them as models (R4 step 8), no DOM over it
    for (const p of ['art/deco/birthday-hat-blue.webp', '/fitness/art/deco/birthday-hat-pink.webp']) expect([isDecorArt(p.replace(/^\/?/, '/')), precachable(p)]).toEqual([true, false]);
  });
  it('keeps the shell, the default villagers and the scene art', () => {
    for (const p of ['_app/immutable/entry/app.js', 'art/fruit3d/peach.webp', 'art/villagers/goldie.webp', 'art/villagers/anchovy-icon.webp', 'manifest.webmanifest']) {
      expect(precachable(p)).toBe(true);
    }
  });
  it('leaves out audio, fonts, other villagers, the bundled manifests and .DS_Store (paths come without a leading slash)', () => {
    for (const p of ['audio/music/hour-07.m4a', 'audio/music/opening.m4a', 'audio/manifest.json', 'audio/sfx/coin.m4a',
      '_app/immutable/assets/zen-maru-gothic-54-500-normal.Dk3_x-9a.woff2', 'art/villagers/raymond.webp', 'art/manifest.json', 'icons/.DS_Store']) {
      expect(precachable(p)).toBe(false);
    }
    expect(precachable('/fitness/audio/music/hour-07.m4a')).toBe(false);
  });
});

describe('the guides offline: what is precached', () => {
  it("a trip's cover and every trail's track; the other photos (the heroes, the wedding's banner) and the trails' net files are cached on first view", () => {
    for (const p of ['travel/okinawa/hero.webp', '/fitness/travel/nz/hero.webp', 'wedding/hero.webp', '/fitness/wedding/hero.webp']) expect([precachable(p), isGuidePhoto(`/${p.replace(/^\//, '')}`)]).toEqual([false, true]);
    for (const p of ['/fitness/travel/nz/cover.webp', 'hiking/tracks/kinpu-odarumi.json', '/fitness/hiking/tracks/lake-22.json']) expect([precachable(p), isGuidePhoto(`/${p.replace(/^\//, '')}`)]).toEqual([true, false]);
    for (const p of ['travel/okinawa/camps/katsuren-beach.webp', 'travel/seattle/lake-22.webp', 'hiking/bands/lake-22.webp', 'hiking/net/kinpu-odarumi.json', 'fitness/hiking/net/akagi-kurobi.json', 'hiking/net/LICENSE']) expect([precachable(p), isGuidePhoto(`/${p}`)]).toEqual([false, true]);
  });

  it('Zen Maru Gothic\'s subsets, both weights, and Fredoka\'s Latin; the map\'s @fontsource slices on first use', () => {
    for (const p of ['_app/immutable/assets/zen-maru-gothic-500-kana.BuX2_a-1.woff2', '_app/immutable/assets/zen-maru-gothic-700-joyo.C9zz.woff2', '_app/immutable/assets/zen-maru-gothic-500-extra.a1.woff2', '/fitness/_app/immutable/assets/fredoka-latin-600-normal.x.woff2']) expect(precachable(p)).toBe(true);
    for (const p of ['_app/immutable/assets/zen-maru-gothic-119-500-normal.a.woff2', '_app/immutable/assets/zen-maru-gothic-6-700-normal.a.woff2', '_app/immutable/assets/zen-maru-gothic-latin-700-normal.a.woff2', '_app/immutable/assets/fredoka-latin-ext-600-normal.a.woff2']) expect(precachable(p)).toBe(false);
  });

  it('every font fonts.css loads is precached, and nothing else of Zen Maru Gothic\'s (a renamed subset is caught)', () => {
    const css = readFileSync(new URL('../lib/styles/fonts.css', import.meta.url), 'utf8');
    const files = [...css.matchAll(/url\(\.\/fonts\/([^)]+)\.woff2\)/g)].map((m) => `_app/immutable/assets/${m[1]}.Ab1-x.woff2`);
    expect(files).toHaveLength(6);
    for (const f of files) expect(PRECACHED_FONTS.test(`/${f}`), f).toBe(true);
  });
});
