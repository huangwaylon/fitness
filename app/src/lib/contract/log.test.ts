// The log's schema (contract/log.ts): the registry keeps only known fields of their kinds, and the scrubbers leave
// nothing that could be a key, a health value, a name or a URL in a message or a stack.
import { describe, expect, it } from 'vitest';
import { BOOT_DEFAULTS, bootFields, cleanData as cleanPhone, isLogId, isToken, keyedEp, logRoute, logSheetOf, scrubMsg, scrubStack, LOG_EVENTS as PHONE_EVENTS } from './log.ts';
import { ALL_LOG_EVENTS, cleanAnyData, type AnyLogEvent } from './logRelay.ts';

const KEY = '3f9a'.repeat(16);
/** What must never come out: a key (whole or a piece), health values, Japanese text, names, a URL's fragment. */
const CANARIES = [KEY, KEY.slice(0, 32), KEY.slice(0, 20), '68.4', '22.3', '8564', '鮭の塩焼き', 'Chicken salad', 'Umeko', '#key=', 'island-fund.pages.dev', 'me@example.com'];
const leaks = (s: string) => CANARIES.filter((c) => s.includes(c));

describe('scrubMsg', () => {
  it('keeps the error as its fingerprint, without data', () => {
    const cases: [string, string][] = [
      ["undefined is not an object (evaluating 'e.stats().fps')", "undefined is not an object (evaluating 'e.stats().fps')"],
      ['Unexpected token \'C\', "Chicken salad 68.4" is not valid JSON', 'Unexpected token "…", "…" is not valid JSON'],
      [`Failed to fetch https://island-fund.pages.dev/pair#key=${KEY}`, 'Failed to fetch <url>'],
      [`bad key ${KEY} for Umeko`, 'bad key <id> for Umeko'],
      ['weight 68.4 out of range on 2026-11-01', 'weight # out of range on #-#-#'],
      ['鮭の塩焼き is missing', '… is missing'],
      ["TypeError: forced e2e error: weight 68.4, 鮭の塩焼き, 'a.b2'", "TypeError: forced e#e error: weight #, …, 'a.b#'"],
      ['a {"steps":8564} b [1,2]', 'a {…} b {…}'],
      // (an in-word apostrophe never opens a quote: the quoted text after it still goes)
      ["can't read 'Chicken salad'", 'cant read "…"'],
      ["Ume's list: 'Chicken salad' not found", 'Umes list: "…" not found'],
      ['x'.repeat(300), 'x'.repeat(120).replace(/x{16,}/, '<id>').slice(0, 120)]
    ];
    const bad: string[] = [];
    for (const [i, want] of cases) if (scrubMsg(i) !== want) bad.push(`${i.slice(0, 40)} → ${scrubMsg(i)} (want ${want})`);
    // the relay scrubs again: a second pass changes nothing
    for (const [i] of cases) if (scrubMsg(scrubMsg(i)) !== scrubMsg(i)) bad.push(`twice: ${scrubMsg(i)} → ${scrubMsg(scrubMsg(i))}`);
    expect(bad).toEqual([]);
  });

  it('never leaves a canary', () => {
    const inputs = [
      `JSON.parse: "{\\"key\\":\\"${KEY}\\",\\"weight\\":68.4}"`, `see me@example.com about 22.3 %`, `${KEY.slice(0, 20)} 8564 steps`,
      `https://island-fund.pages.dev/?demo#key=${KEY}`, `/pair#key=${KEY}`, `'Umeko' said 鮭の塩焼き`, `\`Chicken salad\``
    ];
    expect(inputs.flatMap((s) => leaks(scrubMsg(s)).map((c) => `${s} → ${c}`))).toEqual([]);
  });
});

describe('scrubStack', () => {
  it("reads Safari's and Chrome's frames as fn@file:line:col, the top four", () => {
    const safari = `stats@https://island-fund.pages.dev/_app/immutable/chunks/Island3D.BkX9a2.js:12:3456\nglobal code@https://island-fund.pages.dev/pair#key=${KEY}:1:20\n@https://x/_app/a.js?v=${KEY}:3:4\nf@x.js:1:1\ng@y.js:2:2`;
    expect(scrubStack(safari)).toBe('stats@Island3D.BkX9a2.js:12:3456\n?@pair:1:20\n?@a.js:3:4\nf@x.js:1:1');
    const chrome = `TypeError: Chicken salad 68.4\n    at Object.fps (https://h/_app/immutable/chunks/w.js:7:89)\n    at https://h/b.js:1:2`;
    expect(scrubStack(chrome)).toBe('Object.fps@w.js:7:89\n?@b.js:1:2');
    expect(leaks(scrubStack(safari) + scrubStack(chrome))).toEqual([]);
  });
});

describe('the registry', () => {
  it("is the phones' events (log.ts) and the relay's (logRelay.ts), each name once, a phone's cleaned alike", () => {
    expect(Object.values(PHONE_EVENTS).every((x) => x.src === 'c')).toBe(true);
    expect(Object.keys(ALL_LOG_EVENTS).length).toBeGreaterThan(Object.keys(PHONE_EVENTS).length);
    for (const e of Object.keys(PHONE_EVENTS) as (keyof typeof PHONE_EVENTS)[]) expect(ALL_LOG_EVENTS[e]).toBe(PHONE_EVENTS[e]);
    const d = { action: 'events', err: 'busy', ms: 123.456, sheet: 'food', x: 1 };
    expect(cleanPhone('api.fail', d)).toEqual(cleanAnyData('api.fail', d));
  });
});

describe('cleanAnyData', () => {
  it('keeps only the registry’s fields, each of its kind; every canary everywhere comes out', () => {
    const bad: string[] = [];
    for (const e of Object.keys(ALL_LOG_EVENTS) as AnyLogEvent[]) {
      const d: Record<string, unknown> = { key: KEY, weight: 68.4, name: 'Umeko', note: 'Chicken salad', [`sheet:${KEY}`]: 1, 'sheet:鮭': 2 };
      for (const k of Object.keys(ALL_LOG_EVENTS[e].f)) d[k] = k === 'msg' ? `${KEY} 68.4 鮭の塩焼き` : k === 'stack' ? `f@https://x/pair#key=${KEY}:1:2` : KEY;
      const out = JSON.stringify(cleanAnyData(e, d));
      for (const c of leaks(out)) bad.push(`${e}: ${c} in ${out}`);
      if (/weight|name|note|"key"/.test(out)) bad.push(`${e}: unknown field kept: ${out}`);
    }
    expect(bad).toEqual([]);
  });

  it('numbers bounded and rounded, closed sets closed, counters by kind', () => {
    expect(cleanAnyData('api.fail', { action: 'events', err: 'busy', ms: 123.456, http: Infinity, tries: '3' })).toEqual({ action: 'events', err: 'busy', ms: 123.5 });
    expect(cleanAnyData('api.fail', { action: 'drop_table', err: 'whatever' })).toEqual({});
    // (every err sync/transport.ts post logs is kept: a timeout's or a resume's was dropped till 2026-11-29)
    for (const err of ['timeout', 'resumed', 'hidden', 'offline', 'http', 'json', 'busy']) expect(cleanAnyData('api.fail', { action: 'events', err })).toEqual({ action: 'events', err });
    expect(cleanAnyData('use', { 'sheet:island.food': 2, 'ev:tally': 1, 'x:y': 1, 'route:/tent': 1, 'act:fish': true, 'swallow:tex.idb': 3 })).toEqual({ 'sheet:island.food': 2, 'swallow:tex.idb': 3 });
    // お金's swallowed failures (moneyCache.ts, standalone.svelte.ts pairing, the desk's store, MoneyView's preload)
    const fin = ['fin.idb.open', 'fin.idb.read', 'fin.idb.write', 'fin.idb.drop', 'fin.pair.net', 'fin.pair.reply', 'fin.desk.pair', 'fin.row.json', 'fin.form.chunk'];
    const counts = Object.fromEntries(fin.map((n) => [`swallow:${n}`, 1]));
    expect(cleanAnyData('use', counts)).toEqual(counts);
    // (the rooms' swallowed loads: a tent texture that failed, tent/textures.ts)
    expect(cleanAnyData('use', { 'swallow:tex.tent': 2 })).toEqual({ 'swallow:tex.tent': 2 });
    expect(cleanAnyData('req', { why: 'pocket short', ms: 1e12 })).toEqual({ ms: 1e7 });
    expect(cleanAnyData('perf.sheet', { sheet: 'food', first: true, chunk: 12.34, long: 48, title: 'ごはん', sheetName: 'x' })).toEqual({ sheet: 'food', first: true, chunk: 12.3, long: 48 });
    expect(cleanAnyData('perf.sheet', { sheet: 'island.food' })).toEqual({});
    expect(cleanAnyData('perf.scan', { frame: 412.3, dec50: 1.84, end: 'read', code: '4902102072618', name: 'コーラ' })).toEqual({ frame: 412.3, dec50: 1.8, end: 'read' });
    expect(cleanAnyData('perf.food', { set: 'off', ms: 2345.67, file: 'products.json', q: 'ラテ' })).toEqual({ set: 'off', ms: 2345.7 });
    expect(cleanAnyData('perf.food', { set: 'foods.json' })).toEqual({});
    expect(cleanAnyData('perf.room', { room: 'home', nav: 301.26, first: 512, models: -1, long: 88, n: 2, who: 'B' })).toEqual({ room: 'home', nav: 301.3, first: 512, models: -1, long: 88, n: 2 });
    expect(cleanAnyData('perf.room', { room: 'island' })).toEqual({});
    expect(cleanAnyData('perf.boot', { swUp: 40, swOwn: 212.4, swFresh: 230, swAns: 231, lastC: 'decor/illumi-tree', cardF: 900, cardA: 950, hid: true, url: '/art/x.webp' })).toEqual({ swUp: 40, swOwn: 212.4, swFresh: 230, swAns: 231, lastC: 'decor/illumi-tree', cardF: 900, cardA: 950, hid: true });
    expect(cleanAnyData('perf.boot', { ents: 4120 })).toEqual({ ents: 4120 });
    expect(cleanAnyData('storage.use', { shell: 20.1, shellN: 1040.2, artN: 512, shells: 2, ents: 3011, art: 4.4, name: 'island-shell-x' })).toEqual({ shell: 20.1, shellN: 1040.2, artN: 512, shells: 2, ents: 3011, art: 4.4 });
    // (where it was measured, 12-11: a route the log doesn't name is `other`'s, never kept as said)
    expect(cleanAnyData('storage.use', { useMb: 50, route: '/editor', pwa: false })).toEqual({ useMb: 50, route: '/editor', pwa: false });
    expect(cleanAnyData('storage.use', { route: '/secret/path' }).route).not.toBe('/secret/path');
    expect(cleanAnyData('perf.rest', { ac1: 'tod', aw1: 12, nd1: 'wash' })).toEqual({ ac1: 'tod', aw1: 12, nd1: 'wash' });
    expect(cleanAnyData('perf.rest', { ac1: 'flowers' })).toEqual({});
    // a graded sentence: closed sets and counts only, never the sentence (`s`) or the tip
    expect(cleanAnyData('sg.grade', { layer: 'ai', verdict: 'tip', ms: 1234, takes: 2, edited: true, resaid: false, err: 'timeout', s: 'I like apple.', tip: 'リンゴ' })).toEqual({ layer: 'ai', verdict: 'tip', ms: 1234, takes: 2, edited: true, resaid: false, err: 'timeout' });
    expect(cleanAnyData('sg.grade', { layer: 'rule', verdict: 'wrong' })).toEqual({});
    expect(cleanAnyData('perf.sg', { first: 182.44, models: -1, fps: 29.7, p95: 41.2, long: 0, calls: 33, dpr: 1.5, s: 64, seed: 'abcdefghij' })).toEqual({ first: 182.4, models: -1, fps: 29.7, p95: 41.2, long: 0, calls: 33, dpr: 1.5, s: 64 });
    expect(cleanAnyData('grade', { ms: 1500, inC: 13, ok: true, verdict: 'great', src: 'ai', fixed: 'I like apples.' })).toEqual({ ms: 1500, inC: 13, ok: true, verdict: 'great', src: 'ai' });
  });

  it('tokens, ids and routes', () => {
    expect([isToken('tent_full'), isToken('a b'), isToken(KEY.slice(0, 16)), isToken('Island3D.BkX9a2.js')]).toEqual([true, false, false, true]);
    expect([isLogId('k2j4h5g6f7'), isLogId(KEY), isLogId('abc')]).toEqual([true, false, false]);
    expect([logRoute('/tent/x?y'), logRoute(`/pair#key=${KEY}`), logRoute('/'), logRoute('/nope')]).toEqual(['/tent', '/pair', '/', 'other']);
    // (every page's crash says its route: すごろく, the speech test, ジム's page, a 共有リンク)
    expect(['/sugoroku', '/speech/x', '/gym', `/s#${KEY}`, '/share'].map(logRoute)).toEqual(['/sugoroku', '/speech', '/gym', 'other', 'other']);
  });

  it('an untimed sheet by its name\'s first word when that is a log sheet; else none', () => {
    expect(['shop.all', 'tent.sort', 'sugoroku.end', 'english-tools', 'places-filter', 'guestShop', 'other', 'gym.day', undefined].map(logSheetOf))
      .toEqual(['shop', 'tent', 'sugoroku', 'english', 'places', undefined, undefined, undefined, undefined]);
  });

  it('a members-only call\'s endpoint by its path\'s class, never the URL', () => {
    expect(['https://relay.dev/places?since=3', 'https://relay.dev/places/pics?id=ChIJ', 'https://gym.dev/gym/config', 'https://relay.dev/api/push/test', 'https://relay.dev/hiking',
      'https://relay.dev/img?id=1', 'https://relay.dev/stt', 'https://relay.dev/grade', `https://relay.dev/x#places`, 'https://places.dev/x'].map(keyedEp))
      .toEqual(['places', 'places', 'gym', 'todo', 'hike', 'img', 'stt', 'grade', 'other', 'other']);
  });

  it('fin.import keeps the import\'s counts only; the retired sync\'s fields (sync, changed, stale) are dropped', () => {
    expect(cleanAnyData('fin.import', { dry: false, sync: true, added: 1, changed: 2, stale: 3, dup: 4, bad: 0, ms: 12 })).toEqual({ dry: false, added: 1, dup: 4, bad: 0, ms: 12 });
  });

  it('perf.boot leaves a field out at its usual value; a reader takes BOOT_DEFAULTS for it', () => {
    const r = { shown: 900, sw: 'ctl', net: 0, garden: 'first', farm: 'late', fields: 'cache', tx: 3, txFail: 0, txWebp: 0, txOff: false, swRoom: 0, swCold: false, warm: true };
    const sent = bootFields(r);
    expect(sent).toEqual({ shown: 900, farm: 'late', tx: 3, swCold: false, warm: true });
    expect({ ...BOOT_DEFAULTS, ...sent }).toEqual(r);
    expect(cleanAnyData('perf.boot', sent)).toEqual(sent);
  });
});
