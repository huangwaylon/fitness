// もようがえ's shelf (tent/shelf.ts): kinds, the forgiving search, the filters, the sorts.
import { describe, expect, it } from 'vitest';
import { ITEMS, RUGS, STARTER, WALLS } from './items.ts';
import { NO_FILTERS, facets, filterCount, fold, haystack, kindOf, matches, queryOf, shelve, sizeLabel, type Entry, type ShelfCtx } from './shelf.ts';
import { INTERACTIVE } from './interactive.ts';
import { codesOf } from './toggles.ts';
import type { HhaTable } from './hha.ts';

const codes = Object.keys(ITEMS);
const pick = (fn: (c: string) => boolean) => codes.find(fn)!;

describe('kindOf', () => {
  it('one kind each: rug > ceiling > wall > critter > small > furniture; wallpapers and floors', () => {
    expect(kindOf(RUGS[0])).toBe('rugs');
    expect(kindOf(pick((c) => !!ITEMS[c].cl))).toBe('ceiling');
    expect(kindOf(pick((c) => !!ITEMS[c].wl && !ITEMS[c].rug))).toBe('walled');
    expect(kindOf(pick((c) => !!ITEMS[c].cr))).toBe('critters');
    expect(kindOf(pick((c) => !!ITEMS[c].sm && !ITEMS[c].wl && !ITEMS[c].cr && !ITEMS[c].cl && !ITEMS[c].rug))).toBe('small');
    expect(kindOf('f4081')).toBe('furniture');
    expect(kindOf(WALLS[0])).toBe('wall');
    expect(kindOf('g5018')).toBe('floor');
    // every piece in exactly one
    const n = new Map<string, number>();
    for (const c of codes) n.set(kindOf(c), (n.get(kindOf(c)) ?? 0) + 1);
    expect([...n.values()].reduce((a, b) => a + b)).toBe(codes.length);
  });
});

describe('fold and the search', () => {
  it('kana either way, half width, case, dakuten, small kana, ー and spaces', () => {
    expect(fold('ベッド')).toBe(fold('へっと'));
    expect(fold('ﾍﾞｯﾄﾞ')).toBe(fold('ベッド'));
    expect(fold('Log BED')).toBe('logbed');
    expect(fold('ロングソファー')).toBe(fold('ろんぐそふぁ'));
    expect(fold('まるた の ベッド')).toBe(fold('まるたのベッド'));
  });
  it('every term must hit (AND); a kanji word reads as its kana (OR)', () => {
    const h = fold('まるたのスツール|家具|まるた|ブラウン');
    expect(matches(h, queryOf('まるた'))).toBe(true);
    expect(matches(h, queryOf('マルタ　スツール'))).toBe(true);
    expect(matches(h, queryOf('まるた ベッド'))).toBe(false);
    expect(matches(h, queryOf('椅子'))).toBe(true);
    expect(matches(h, queryOf('丸太'))).toBe(true);
    expect(matches(h, queryOf('茶'))).toBe(true);
    expect(matches(h, queryOf('時計'))).toBe(false);
    expect(queryOf('  ')).toEqual([]);
  });
  it('the haystack holds both names, the kind, the series, colours and themes', () => {
    const hha: HhaTable = { f4038: { p: 103, s: 'log', c: ['Brown', 'Beige'], t: ['garden'] } };
    const label = (k: string) => ({ 'tent.tab.furniture': '家具', 'tent.series.log': 'まるた', 'tent.colour.Brown': 'ブラウン', 'tent.theme.garden': 'ガーデン' })[k] ?? '';
    const h = haystack('f4038', ['まるたのスツール', 'log stool'], label, hha);
    for (const q of ['stool', 'まるた', 'log', 'ぶらうん', 'brown', 'beige', 'がーでん', '家具']) expect(matches(h, queryOf(q)), q).toBe(true);
    // a group's name finds its pieces (ジム, キャンプ), in either language
    const group = (k: string) => ({ 'tent.filter.gym': 'ジム', 'tent.filter.camp': 'キャンプ' })[k] ?? '';
    expect(matches(haystack('f290', ['ランニングマシン'], group), queryOf('ジム'))).toBe(true);
    expect(matches(haystack('f290', ['ランニングマシン'], group), queryOf('gym'))).toBe(true);
    expect(matches(haystack('f1430', ['キャンプファイア'], group), queryOf('camp'))).toBe(true);
    expect(matches(haystack('f330', ['バーベキューグリル'], group), queryOf('きゃんぷ'))).toBe(true);
    expect(matches(haystack('f4038', ['まるたのスツール'], group), queryOf('ジム'))).toBe(false);
  });
});

describe('shelve', () => {
  const sofa = 'f4039', stool = 'f4038', bed = 'f4041', lamp = 'f4050', bike = 'f287', grill = 'f330';
  const hha: HhaTable = {
    [sofa]: { p: 300, s: 'log', c: ['Brown'] },
    [stool]: { p: 100, s: 'log', c: ['Brown', 'Beige'] },
    [bed]: { p: 500, s: 'log', c: ['Brown', 'Green'], t: ['living room'] },
    [lamp]: { p: 200, s: 'rattan', c: ['Beige'], t: ['living room'] },
    [bike]: { p: 50, c: ['Black'] },
    [grill]: { p: 80, c: ['Black'], t: ['outdoors'] }
  };
  const entries: Entry[] = [
    { code: bike, got: 300, src: 'buy' },
    { code: lamp, got: 200, src: 'find' },
    { code: sofa, got: 0, src: 'start' },
    { code: stool, got: 0, src: 'start' },
    { code: bed, got: 0, src: 'start' },
    { code: grill, got: 0, src: 'start' }
  ];
  const names: Record<string, string> = { [sofa]: 'まるたのソファ', [stool]: 'まるたのスツール', [bed]: 'まるたのベッド', [lamp]: 'ラタンのテーブルランプ', [bike]: 'エクササイズバイク', [grill]: 'バーベキューグリル' };
  const ctx = (counts: [string, number][] = []): ShelfCtx => ({ hha, counts: new Map(counts), hay: (c) => fold(names[c]), name: (c) => names[c] });
  const run = (o: Partial<Parameters<typeof shelve>[1]>, counts: [string, number][] = []) =>
    shelve(entries, { kind: null, query: [], filters: NO_FILTERS, sort: 'new', ...o }, ctx(counts)).map((e) => e.code);

  it('a kind, newest got first, then the catalogue order', () => {
    expect(run({ kind: 'furniture' })).toEqual([bike, sofa, stool, bed, grill]);
    expect(run({ kind: 'small' })).toEqual([lamp]);
    expect(run({})).toEqual([bike, lamp, sofa, stool, bed, grill]);
  });
  it('the sorts: 五十音, a series together, size, points', () => {
    expect(run({ sort: 'name' })).toEqual([bike, grill, stool, sofa, bed, lamp]);
    expect(run({ sort: 'series' })).toEqual([stool, sofa, bed, lamp, bike, grill]);
    expect(run({ sort: 'size' })[0]).toBe(bed);
    expect(run({ sort: 'points' })).toEqual([bed, sofa, lamp, stool, grill, bike]);
  });
  it('a search across kinds', () => {
    expect(run({ query: queryOf('まるた') })).toEqual([sofa, stool, bed]);
    expect(run({ query: queryOf('ばいく') })).toEqual([bike]);
  });
  it('filters: OR within a group, AND across; the room, the source, the gym and the camp, size', () => {
    const f = (o: Partial<typeof NO_FILTERS>) => ({ ...NO_FILTERS, ...o });
    expect(run({ filters: f({ colour: ['Beige', 'Black'] }) })).toEqual([bike, lamp, stool, grill]);
    expect(run({ filters: f({ colour: ['Brown'], theme: ['living room'] }) })).toEqual([bed]);
    expect(run({ filters: f({ series: ['rattan'] }) })).toEqual([lamp]);
    expect(run({ filters: f({ src: ['find', 'buy'] }) })).toEqual([bike, lamp]);
    expect(run({ filters: f({ room: ['in'] }) }, [[stool, 2]])).toEqual([stool]);
    expect(run({ filters: f({ room: ['out'] }) }, [[stool, 2]])).toEqual([bike, lamp, sofa, bed, grill]);
    expect(run({ filters: f({ theme: ['gym'] }) })).toEqual([bike]);
    expect(run({ filters: f({ theme: ['camp'] }) })).toEqual([grill]);
    expect(run({ filters: f({ theme: ['gym', 'camp'] }) })).toEqual([bike, grill]);
    expect(run({ filters: f({ size: ['1'] }) })).toEqual(entries.filter((e) => ITEMS[e.code].w * ITEMS[e.code].d === 1).map((e) => e.code));
    expect(filterCount(f({ colour: ['Beige', 'Black'], room: ['in'] }))).toBe(3);
  });
  it('facets: what I have, with counts; colours in NH order, the gym and the camp first among themes', () => {
    const fx = facets(entries, hha);
    expect(fx.colour).toEqual([['Black', 2], ['Brown', 3], ['Beige', 2], ['Green', 1]]);
    expect(fx.series).toEqual([['log', 3], ['rattan', 1]]);
    expect(fx.theme).toEqual([['gym', 1], ['camp', 1], ['living room', 2], ['outdoors', 1]]);
  });
  it('1,000 owned pieces: a search and a sort in n log n steps, never a pass over the list per piece', () => {
    // (the work counted, not timed: every read of the list, of a piece, of the context and every name comparison; a
    // bound in ms fails on a loaded machine)
    const work = (n: number) => {
      let ops = 0;
      const counted = <T extends object>(o: T): T => new Proxy(o, { get: (t, k, r) => (ops++, Reflect.get(t, k, r)) });
      const many: Entry[] = codes.slice(0, n).map((code, i) => ({ code, got: i, src: STARTER.includes(code) ? 'start' : 'buy' }));
      const hay = new Map(many.map((e) => [e.code, fold(`${e.code} item ${e.code.length}`)]));
      const collator = { compare: (a: string, b: string) => (ops++, a < b ? -1 : a > b ? 1 : 0) } as Intl.Collator;
      const c: ShelfCtx = { counts: new Map(), hay: (k) => (ops++, hay.get(k)!), name: (k) => (ops++, k), collator };
      const out = shelve(counted(many.map(counted)), { kind: null, query: queryOf('item'), filters: NO_FILTERS, sort: 'name' }, c);
      expect(out).toHaveLength(n);
      return ops;
    };
    expect(codes.length).toBeGreaterThanOrEqual(1000);
    const [small, big] = [work(250), work(1000)];
    // (n log n: 4 × log 1000 / log 250 = 5× (5.4 counted); a pass over the list per piece or per comparison: 16× and more)
    expect(big / small).toBeLessThan(7);
  });
});

describe('遊べる and the size sorts', () => {
  const S: ShelfCtx = { counts: new Map(), hay: () => '', name: (c) => c };
  const all = (list: readonly string[], o: Partial<Parameters<typeof shelve>[1]>) =>
    shelve(list.map((code, i) => ({ code, got: -i, src: 'free' as const })), { kind: null, query: [], filters: NO_FILTERS, sort: 'new', ...o }, S).map((e) => e.code);
  it('the rugs by size: 大きい順 by tiles then width, 小さい順 the other way; each icon says w×d', () => {
    const area = (c: string) => ITEMS[c].w * ITEMS[c].d;
    const big = all(RUGS, { sort: 'size' }), small = all(RUGS, { sort: 'small' });
    for (let i = 1; i < big.length; i++) {
      const [a, b] = [big[i - 1], big[i]];
      expect(area(a) > area(b) || (area(a) === area(b) && ITEMS[a].w >= ITEMS[b].w), `${a} ${b}`).toBe(true);
    }
    for (let i = 1; i < small.length; i++) {
      const [a, b] = [small[i - 1], small[i]];
      expect(area(a) < area(b) || (area(a) === area(b) && ITEMS[a].w <= ITEMS[b].w), `${a} ${b}`).toBe(true);
    }
    expect(new Set(big.map(area)).size).toBeGreaterThan(2);
    const r = RUGS[0];
    expect(sizeLabel(r)).toBe(`${ITEMS[r].w}×${ITEMS[r].d}`);
    expect(sizeLabel(WALLS[0])).toBeNull();
  });
  it('the `does` filter (OR within) and its facet in DOES order; searched by the action words', () => {
    const piano = codesOf('keys').find((c) => ITEMS[c])!, chair = 'f4038', tv = 'f1009', plain = codes.find((c) => !INTERACTIVE.has(c) && !ITEMS[c].rug)!;
    const list = [piano, chair, tv, plain];
    expect(all(list, { filters: { ...NO_FILTERS, does: ['music'] } })).toEqual([piano]);
    expect(all(list, { filters: { ...NO_FILTERS, does: ['sit', 'switch'] } })).toEqual([chair, tv]);
    expect(facets(list.map((code) => ({ code, got: 0, src: 'start' as const })), undefined).does).toEqual([['sit', 1], ['music', 1], ['switch', 1]]);
    const label = (k: string) => ({ 'tent.tab.play': '遊べる', 'tent.does.music': '楽器', 'tent.does.sit': '座る・寝る' })[k] ?? '';
    for (const q of ['がっき', '楽器', 'あそべる', '遊べる']) expect(matches(haystack(piano, ['ピアノ'], label), queryOf(q)), q).toBe(true);
    expect(matches(haystack(chair, ['まるたのスツール'], label), queryOf('すわる'))).toBe(true);
    expect(matches(haystack(plain, ['x'], label), queryOf('あそべる'))).toBe(false);
  });
});
