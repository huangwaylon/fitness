// ボット → 保養所's facilities (hotels.ts): the date notes and each stay's facilities by why (受付終了, the FY's seasons with
// their gap, 休館日, 掲載終了; an unknown FY never 季節外), the facilities merged from the roster and the runner's names
// (normName, U+FA1A), 施設's three parts and their summary agreeing with the bars, the 探す switches and the allow-list
// (derived from a Worker without one), the presets, the roster.
import { describe, expect, it } from 'vitest';
import { parseSettingsInput } from './contract.ts';
import { D10, D4, ROSTER, fiscalYear, type Region, type RosterHotel } from './roster.ts';
import { draftOf, sameDraft, toInput, type Draft } from './draft.ts';
import { applyPreset, closedOn, dateRows, delisted, hotelNote, hotelParts, hotelRows, hotelSummary, listOrder, nightOf, presetOf, seasonMiss, setSearch, toggleSearch } from './hotels.ts';
import { FY2026, NOW, STATUS, draft, jst } from './example.fixture.ts';

describe('dateRows', () => {
  it('counts days in Tokyo and notes 自動で確定, the D−4 facilities and the passed deadlines', () => {
    const d = draft({ dates: ['2026-11-25', '2026-11-24', '2026-11-23', '2026-11-20', '2026-11-16', '2026-11-13'], autoConfirm: true });
    expect(dateRows(d, NOW).map((r) => [r.date, r.days, r.note, r.text])).toEqual([
      ['2026-11-13', 0, 'late', '今夜 · 申込期限切れ'],
      ['2026-11-16', 3, 'late', 'あと3日 · 申込期限切れ'],
      ['2026-11-20', 7, 'd4', 'あと7日 · 4日前までの施設のみ'],
      ['2026-11-23', 10, null, 'あと10日'],
      ['2026-11-24', 11, 'auto', 'あと11日 · 自動で確定'],
      ['2026-11-25', 12, 'auto', 'あと12日 · 自動で確定']
    ]);
    expect(dateRows(d, NOW)[0].label).toBe('11/13（金）');
    expect(dateRows({ ...d, autoConfirm: false }, NOW).at(-1)!.note).toBeNull();
    // a minute past midnight in Tokyo the 23rd is 9 days away: D−4 only
    expect(dateRows(d, jst('2026-11-14T00:01:00')).find((r) => r.date === '2026-11-23')!.note).toBe('d4');
  });
  it('tonight is day 0; a stay already past in Tokyo isn’t listed', () => {
    const d = draft({ dates: ['2026-11-12', '2026-11-13', '2026-11-14'] });
    expect(dateRows(d, NOW).map((r) => [r.date, r.text])).toEqual([['2026-11-13', '今夜 · 申込期限切れ'], ['2026-11-14', 'あと1日 · 申込期限切れ']]);
    expect(dateRows(d, jst('2026-11-14T00:00:00')).map((r) => r.date)).toEqual(['2026-11-14']);
  });
});

describe('the stays: what can take each', () => {
  const R = (name: string, kind: RosterHotel['kind'], cutoff: 4 | 10 | null, region: Region = 'kanto', area = 'か'): RosterHotel => ({ name, region, area, kind, cutoff, verified: true });
  const roster = [R('四日', 'year', 4, 'kanto', 'い'), R('十日', 'year', 10, 'kanto', 'あ'), R('夏', 'summer', 4), R('冬', 'winter', 4), R('冬と夏', 'both', 4), R('契約なし', null, null)];
  const every = (dates: string[], over: Partial<Draft> = {}) => draft({ search: roster.map((r) => r.name).concat('新顔'), skip: [], dates, ...over });

  it('the fiscal year’s seasons: 夏季 7/1–9/30, 冬季 12/19–3/31, 夏季・冬季 neither in 10/1–12/18; an unknown FY never 季節外', () => {
    expect([fiscalYear('2026-04-01'), fiscalYear('2027-03-31'), fiscalYear('2027-04-01')]).toEqual([2026, 2026, 2027]);
    const miss = (kind: RosterHotel['kind'] | undefined, dates: string[]) => dates.map((x) => seasonMiss(kind, x, FY2026));
    expect(miss('summer', ['2026-06-30', '2026-07-01', '2026-09-30', '2026-10-01', '2027-03-31'])).toEqual(['夏季は7/1から', null, null, '夏季は9/30まで', '夏季は9/30まで']);
    expect(miss('winter', ['2026-08-01', '2026-12-18', '2026-12-19', '2027-03-31'])).toEqual(['冬季は12/19〜3/31', '冬季は12/19〜3/31', null, null]);
    expect(miss('both', ['2026-06-30', '2026-09-30', '2026-10-01', '2026-12-18', '2026-12-19', '2027-01-15'])).toEqual(['夏季は7/1から', null, '冬季は12/19から', '冬季は12/19から', null, null]);
    expect(miss('year', ['2026-11-01'])).toEqual([null]);
    expect(miss('direct', ['2026-11-01'])).toEqual([null]);
    expect(miss(undefined, ['2026-11-01'])).toEqual([null]);
    // a year without a row: nothing is out of season, and the night says the seasons aren't known
    expect(miss('summer', ['2027-04-01', '2027-10-01'])).toEqual([null, null]);
    expect(miss('both', ['2027-11-01'])).toEqual([null]);
    expect(seasonMiss('summer', '2099-11-01')).toBeNull();   // the real table: a year it has no row for
  });

  it('利用不可日 by fiscal year: NAGU 勝浦’s Tuesdays and Wednesdays and its new year, the others’ dates', () => {
    const of = (n: string) => ROSTER.find((r) => r.name === n)!;
    const nagu = of('NAGU 勝浦');
    expect(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-31', '2027-01-03', '2027-01-04'].map((x) => closedOn(nagu, x))).toEqual([
      'NAGU 勝浦は火・水曜休み', 'NAGU 勝浦は火・水曜休み', null, 'NAGU 勝浦は休館日', 'NAGU 勝浦は休館日', null
    ]);
    expect(closedOn(nagu, '2099-04-07')).toBeNull();   // a Tuesday in a year without a row
    expect(['2027-02-14', '2027-02-15', '2027-02-18', '2027-02-19'].map((x) => closedOn(of('蓼科東急ホテル'), x) !== null)).toEqual([false, true, true, false]);
    expect(['2026-07-23', '2026-07-24', '2026-07-26', '2026-12-30', '2027-01-02', '2027-01-03'].map((x) => closedOn(of('NASPAニューオータニ'), x) !== null)).toEqual([false, true, true, true, true, false]);
    expect(['2026-12-31', '2027-02-24', '2027-02-26'].map((x) => closedOn(of('ラビスタ函館ベイANNEX'), x) !== null)).toEqual([true, true, false]);
    expect(['2026-12-29', '2026-12-30', '2027-01-03', '2027-01-04'].map((x) => closedOn(of('ホテル日航アリビラ'), x) !== null)).toEqual([false, true, true, false]);
    expect(closedOn(of('リソルの森'), '2026-12-22')).toBeNull();
    expect(closedOn(null, '2026-12-22')).toBeNull();
    // on a night: 受付終了 first, then 季節外 (a Tuesday in the gap is 季節外), then 休館日
    const row = hotelRows(draft({ search: ['NAGU 勝浦'] }), []).find((r) => r.name === 'NAGU 勝浦')!;
    expect(nightOf(row, '2026-12-22', 39)).toEqual({ why: 'closed', line: 'NAGU 勝浦は火・水曜休み' });
    expect(nightOf(row, '2026-11-24', 11)).toEqual({ why: 'season', line: '冬季は12/19から' });
    expect(nightOf(row, '2026-12-22', 3)).toEqual({ why: 'cutoff', line: '4日前までの施設：12/18で受付終了' });
    expect(nightOf(row, '2026-12-24', 39)).toEqual({ why: 'check', line: null });
  });

  it('a weekday closure on Sunday (0 = 日; isoWeekday % 7)', () => {
    const sun: RosterHotel = { name: '日曜荘', region: 'kanto', area: 'か', kind: 'year', cutoff: 4, verified: true, closed: { 2026: { weekdays: [0] } } };
    expect(closedOn(sun, '2026-11-15')).toBe('日曜荘は日曜休み');   // a Sunday
    expect(closedOn(sun, '2026-11-16')).toBeNull();   // the Monday after
  });

  it('a night’s searched facilities by why: 探す, 受付終了 (its last day), 季節外, 掲載終了; the new ones D−4; VoiceOver’s line', () => {
    const d = every(['2026-11-15', '2026-11-20', '2026-11-30', '2026-12-18', '2026-12-19', '2027-03-31', '2027-04-01', '2027-10-01']);
    const rows = hotelRows(d, ['新顔'], null, roster);
    const dr = dateRows(d, NOW, rows, [], true, FY2026);
    expect(dr.map((r) => [r.date, r.able])).toEqual([
      ['2026-11-15', []],
      ['2026-11-20', ['四日', '新顔']],
      ['2026-11-30', ['四日', '十日', '新顔']],
      ['2026-12-18', ['四日', '十日', '新顔']],
      ['2026-12-19', ['四日', '十日', '冬', '冬と夏', '新顔']],
      ['2027-03-31', ['四日', '十日', '冬', '冬と夏', '新顔']],
      ['2027-04-01', ['四日', '十日', '夏', '冬', '冬と夏', '新顔']],
      ['2027-10-01', ['四日', '十日', '夏', '冬', '冬と夏', '新顔']]
    ]);
    expect(dr.every((r) => r.nights.size === 7)).toBe(true);
    // under D4 days: every facility 受付終了 (the bar fully hatched)
    expect(dr[0].parts.map((p) => [p.why, p.names.length])).toEqual([['cutoff', 7]]);
    expect(dr[1].parts).toEqual([
      { why: 'check', names: ['四日', '新顔'], lines: [] },
      { why: 'cutoff', names: ['十日'], lines: ['10日前までの施設：11/10で受付終了'] },
      { why: 'season', names: ['夏', '冬', '冬と夏'], lines: ['夏季は9/30まで', '冬季は12/19〜3/31', '冬季は12/19から'] },
      { why: 'gone', names: ['契約なし'], lines: [] }
    ]);
    expect(dr[1].aria).toBe('11/20（金）、あと7日、4日前までの施設のみ。7件中2件を探しています。受付終了で1件、季節外で3件、掲載終了で1件除外。');
    expect(dr[2].aria).toBe('11/30（月）、あと17日。7件中3件を探しています。季節外で3件、掲載終了で1件除外。');
    expect(dr.map((r) => r.noSeason)).toEqual([false, false, false, false, false, false, true, true]);
    // only the searched, in the list's order
    const off = setSearch(every(['2026-12-19']), ['四日'], false);
    expect(dateRows(off, NOW, hotelRows(off, ['新顔'], null, roster))[0]).toMatchObject({ able: ['十日', '冬', '冬と夏', '新顔'] });
    // and none searched: an empty bar
    const none = every(['2026-12-19'], { search: [] });
    expect(dateRows(none, NOW, hotelRows(none, [], null, roster))[0]).toMatchObject({ able: [], parts: [], aria: '12/19（土）、あと36日。0件中0件を探しています。' });
  });

  it('施設 in three parts: 探す (by region, 「12/19のみ」), 日程に合わない (the reason across the nights), 除外; the summary agrees with the bars', () => {
    const r3 = [...roster, R('外す', 'year', 4, 'near')];
    const d = every(['2026-11-20', '2026-12-19'], { skip: ['外す'] });
    const rows = hotelRows(d, ['新顔'], null, r3);
    const dr = dateRows(d, NOW, rows);
    const p = hotelParts(rows, dr);
    const names = (xs: { name: string }[]) => xs.map((r) => r.name);
    expect([names(p.search), p.regions.map((g) => [g.id, g.label, names(g.rows)]), names(p.unfit), names(p.off)]).toEqual([
      ['四日', '十日', '冬', '冬と夏', '新顔'], [['kanto', '関東', ['四日', '十日', '冬', '冬と夏']], ['new', '新しい施設', ['新顔']]], ['夏', '契約なし'], ['外す']
    ]);
    const meta = Object.fromEntries([...p.search, ...p.unfit, ...p.off].map((r) => [r.name, [r.meta, r.fresh, r.label]]));
    expect(meta).toEqual({
      冬と夏: ['か · 夏季・冬季 · 4日前まで · 12/19のみ', false, '冬と夏、探す、12/19のみ'],
      十日: ['あ · 通年 · 10日前まで · 12/19のみ', false, '十日、探す、12/19のみ'],
      四日: ['い · 通年 · 4日前まで', false, '四日、探す'],
      冬: ['か · 冬季 · 4日前まで · 12/19のみ', false, '冬、探す、12/19のみ'],
      新顔: ['新しい施設', true, '新顔、探す'],
      夏: ['季節外（夏季は9/30まで）', false, '夏、探す、季節外（夏季は9/30まで）'],
      契約なし: ['掲載終了', false, '契約なし、探す、掲載終了'],
      外す: ['か · 通年 · 4日前まで', false, '外す、除外']
    });
    expect(hotelSummary(p)).toEqual({ title: 'この日程で探す施設 5件', line: '関東 4・新しい施設 1', more: 'ほか2件は日程に合いません' });
    // the bars: every facility a night searches is in 探す, every one in 探す is searched on some night, the rest searched are 日程に合わない
    const checked = new Set(dr.flatMap((r) => r.able));
    expect([...checked].sort()).toEqual(names(p.search).sort());
    expect(dr.every((r) => r.nights.size === p.search.length + p.unfit.length)).toBe(true);
    // a night past every cutoff is left out (else every row 「のみ」, every reason 受付終了), unless it's the only kind
    const late = every(['2026-11-15', '2026-11-20']);
    const lr = hotelRows(late, [], null, roster);
    const lp = hotelParts(lr, dateRows(late, NOW, lr));
    expect([lp.unfit.find((r) => r.name === '夏')!.meta, lp.unfit.find((r) => r.name === '十日')!.meta]).toEqual(['季節外（夏季は9/30まで）', '申込は10日前まで（11/10で受付終了）']);
    expect(lp.search.find((r) => r.name === '四日')!.meta).toBe('い · 通年 · 4日前まで');
    const only = every(['2026-11-15']);
    const op = hotelParts(hotelRows(only, [], null, roster), dateRows(only, NOW, hotelRows(only, [], null, roster)));
    expect([op.search.length, op.unfit.length]).toEqual([0, 7]);
    // 「…のみ」 names three nights, then how many more
    const many = every(['2026-11-20', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
    const mr = hotelRows(many, [], null, roster);
    expect(hotelParts(mr, dateRows(many, NOW, mr)).search.find((r) => r.name === '冬')!.meta).toBe('か · 冬季 · 4日前まで · 12/19・12/20・12/21ほか1日のみ');

    // no nights (or only booked ones): every searched facility in 探す, none 「のみ」
    expect(hotelParts(rows, []).unfit).toEqual([]);
    expect(hotelParts(rows, []).search.every((r) => !r.meta.includes('のみ'))).toBe(true);
    const booked = dateRows(d, NOW, rows, [{ id: 'r:1', kind: 'confirmed', date: '2026-11-20', hotel: '四日', number: 'A1', at: NOW, runId: 'r' }]);
    expect(names(hotelParts(rows, booked).search)).toEqual(['四日', '十日', '冬', '冬と夏', '新顔']);
    expect(hotelParts(rows, booked).search.every((r) => !r.meta.includes('のみ'))).toBe(true);
    expect(hotelSummary(hotelParts([], []))).toEqual({ title: 'この日程で探す施設 0件', line: '', more: null });
  });

  it('the real roster: 11/16 past every cutoff, 11/21 only the D−4 ones, 11/24 the D−10 too: 「11/24のみ」; NAGU 勝浦 out of season, then closed on Tuesdays', () => {
    const d = draft({ dates: ['2026-11-16', '2026-11-21', '2026-11-24'] });
    const rows = hotelRows(d, []);
    const dr = dateRows(d, NOW, rows);
    expect(dr[0].parts.map((x) => x.why)).toEqual(['cutoff']);
    expect(dr[0].note).toBe('late');
    const p = hotelParts(rows, dr);
    expect(p.search.find((r) => r.name === 'トスラブ箱根ビオーレ')!.meta).toBe('箱根 · 直営 · 4日前まで');
    expect(p.search.find((r) => r.name === 'ホテルハーヴェスト那須')!.meta).toBe('那須 · 通年 · 10日前まで · 11/24のみ');
    expect(p.unfit.find((r) => r.name === 'NAGU 勝浦')).toMatchObject({ meta: '季節外（冬季は12/19から）' });
    expect(new Set(dr.flatMap((r) => r.able))).toEqual(new Set(p.search.map((r) => r.name)));
    // a Tuesday in the season gap and one in winter: both reasons, in the bar's order
    const nagu = draft({ dates: ['2026-11-24', '2026-12-22'] });
    const nr = hotelRows(nagu, []);
    expect(hotelParts(nr, dateRows(nagu, NOW, nr)).unfit.find((r) => r.name === 'NAGU 勝浦')!.meta).toBe('季節外（冬季は12/19から）・休館日');
  });

  it('a stay with a 予約確定 says it is booked and no longer searched', () => {
    const b = { id: 'r:1', kind: 'confirmed' as const, date: '2026-11-21', hotel: 'NAGU 勝浦', number: 'A1', at: NOW, runId: 'r' };
    const rows = dateRows(draft(), NOW, hotelRows(draft(), []), [b, { ...b, kind: 'hold', date: '2026-11-22' }]);
    expect(rows.map((r) => [r.date, r.note, r.text, r.able.length > 0])).toEqual([
      ['2026-11-21', 'booked', 'あと8日 · 予約済み・探していません', false], ['2026-11-22', 'd4', 'あと9日 · 4日前までの施設のみ', true]
    ]);
    // a runner from before (it keeps looking): only 予約済み
    expect(dateRows(draft(), NOW, hotelRows(draft(), []), [b], false)[0].text).toBe('あと8日 · 予約済み');
  });
});

describe('hotelRows', () => {
  const R = (name: string, region: Region, verified = true, over: Partial<RosterHotel> = {}): RosterHotel => ({ name, region, area: 'どこ', kind: 'year', cutoff: 10, verified, ...over });
  const roster = [R('鳴子温泉　湯元　吉祥', 'far'), R('NAGU 勝浦', 'kanto'), R('リソルの森', 'kanto', false), R('ゆふいん山水館', 'far'), R('ホテル日航アリビラ', 'far'), R('熱海後楽園ホテル', 'near')];
  /** Every listed name searched (the allow-list), nothing skipped. */
  const open = (over: Partial<Draft> = {}) => draft({ search: [...roster.map((r) => r.name)], skip: [], ...over });

  it('merges the runner’s names into the roster by normName (U+FA1A, full-width spaces), a stable order by group, the rest as new', () => {
    const rows = hotelRows(open(), ['鳴子温泉 湯元 吉祥', 'ＮＡＧＵ　勝浦', '新しいホテル'], null, roster);
    expect(rows.map((r) => [r.name, r.group, r.fresh])).toEqual([
      ['NAGU 勝浦', 'kanto', false], ['リソルの森', 'kanto', false], ['熱海後楽園ホテル', 'near', false],
      ['鳴子温泉　湯元　吉祥', 'far', false], ['ゆふいん山水館', 'far', false], ['ホテル日航アリビラ', 'far', false], ['新しいホテル', 'new', true]
    ]);
    // 探す is the allow-list: the new one is in it nowhere, so undecided (the banner), not searched
    expect(rows.filter((r) => !r.search).map((r) => [r.name, r.undecided])).toEqual([['新しいホテル', true]]);
    // a switch never moves a row
    const after = hotelRows(toggleSearch(open(), rows[0]), ['新しいホテル'], null, roster);
    expect(after.map((r) => r.name)).toEqual(rows.map((r) => r.name));
    expect(after.find((r) => r.name === 'NAGU 勝浦')).toMatchObject({ search: false, undecided: false });
  });

  it('skipping wins over the allow-list; a saved priority is let be (no ★: every facility alike)', () => {
    const rows = hotelRows(open({ skip: ['ゆふいん 山水館', '消えた施設'] }), [], null, roster);
    expect(rows.filter((r) => !r.search).map((r) => [r.name, r.group, r.undecided])).toEqual([['ゆふいん山水館', 'far', false], ['消えた施設', 'new', false]]);
    expect(draftOf({ ...STATUS.settings, priority: ['NAGU'] })).not.toHaveProperty('priority');
  });

  it('notes the area, the roster’s kind and cutoff, or 新しい施設 (名前未確認 and 似た名前 not on the rows)', () => {
    const rows = hotelRows(open(), ['新しいホテル'], null, roster);
    expect(rows.map(hotelNote)).toEqual([...Array(6).fill('どこ · 通年 · 10日前まで'), '新しい施設']);
    expect(hotelNote({ ...rows[0], roster: null, fresh: false })).toBe('');
  });

  it('keeps a saved entry listed after the draft lets it go (on no roster, never seen)', () => {
    const saved = { search: ['昔の施設'], skip: ['消えた施設'] };
    const d = open();
    expect(hotelRows(d, [], null, roster).map((r) => r.name)).not.toContain('消えた施設');
    expect(hotelRows(d, [], saved, roster).filter((r) => r.roster === null).map((r) => [r.name, r.search, r.undecided])).toEqual([
      ['昔の施設', false, true], ['消えた施設', false, true]
    ]);
  });

  it('links an unverified roster name and a site name, one inside the other: 探す on one doesn’t cover the other', () => {
    const d = open({ skip: ['リソルの森'] });
    const rows = hotelRows(d, ['リソルの森 グランヴォー スパヴィレッジ'], null, roster);
    const site = rows.find((r) => r.fresh)!;
    expect([site.name, site.search, site.similar]).toEqual(['リソルの森 グランヴォー スパヴィレッジ', false, 'リソルの森']);
    expect(hotelNote(site)).toBe('新しい施設');   // (似た名前: the new facility's banner says it)
    expect(rows.find((r) => r.name === 'リソルの森')!.similar).toBe('リソルの森 グランヴォー スパヴィレッジ');
    // a verified roster name isn't linked (its spelling is the site's)
    expect(hotelRows(d, ['NAGU 勝浦 別館'], null, roster).every((r) => r.similar === null)).toBe(true);
  });

  it('off and on again is the same draft, and passes the contract', () => {
    const d = open();
    const off = setSearch(d, ['NAGU 勝浦'], false);
    expect([off.search.includes('NAGU 勝浦'), off.skip]).toEqual([false, ['NAGU 勝浦']]);
    expect(sameDraft(setSearch(off, ['NAGU 勝浦'], true), d)).toBe(true);
    expect(parseSettingsInput(toInput(off, null, NOW), NOW).ok).toBe(true);
  });

  it('orders the list: 関東 / 近郊 / 遠方 / 新しい施設, an area’s rows together, the areas in the roster’s order', () => {
    const r2 = [R('京', 'far', true, { area: '京都' }), R('箱', 'kanto', true, { area: '箱根' }), R('熱', 'near', true, { area: '熱海' }), R('勝', 'kanto', true, { area: '勝浦' }), R('箱2', 'kanto', true, { area: '箱根' })];
    const rows = hotelRows(draft({ search: [...r2.map((r) => r.name), '新'], skip: [] }), ['新'], null, r2);
    expect(listOrder(rows).map((r) => r.name)).toEqual(['箱', '箱2', '勝', '熱', '京', '新']);
  });

  it('presets: 関東だけ, 近郊まで, 全部; the one matching is shown', () => {
    const r2 = [...roster, R('トスラブ箱根ビオーレ', 'kanto', true, { kind: 'direct', cutoff: 4 }), R('スキージャム勝山', 'far', false, { kind: null, cutoff: null })];
    const rows = (d: Draft) => hotelRows(d, ['新しいホテル'], null, r2);
    const base = open();
    const on = (d: Draft) => rows(d).filter((r) => r.search).map((r) => r.name);
    const kanto = applyPreset(base, rows(base), 'kanto');
    expect(on(kanto)).toEqual(['NAGU 勝浦', 'リソルの森', 'トスラブ箱根ビオーレ']);
    expect(presetOf(rows(kanto))).toBe('kanto');
    expect(on(applyPreset(base, rows(base), 'near'))).toEqual(['NAGU 勝浦', 'リソルの森', 'トスラブ箱根ビオーレ', '熱海後楽園ホテル']);
    const all = applyPreset(kanto, rows(kanto), 'all');
    // 全部: every row but the one on no roster (スキージャム勝山), which only its own switch turns on
    expect(rows(all).filter((r) => !r.search).map((r) => r.name)).toEqual(['スキージャム勝山']);
    expect(rows(all).filter(delisted).map((r) => r.name)).toEqual(['スキージャム勝山']);
    expect(presetOf(rows(all))).toBe('all');
    expect(presetOf(rows(setSearch(all, ['スキージャム勝山'], true)))).toBeNull();
    expect(presetOf(rows(setSearch(all, ['リソルの森'], false)))).toBeNull();
    expect(parseSettingsInput(toInput(kanto, null, NOW), NOW).ok).toBe(true);
  });
});

describe('the allow-list', () => {
  it('the PUT carries the draft’s, the skipped left out (the example skips one it lists)', () => {
    const d = draftOf(STATUS.settings);
    expect(d.search).toEqual(['NAGU 勝浦', 'ブルーベリーヒル勝浦']);
    expect(sameDraft(d, draftOf(STATUS.settings))).toBe(true);
    const body = toInput(setSearch(d, ['リソルの森'], true), null, NOW);
    expect(body.search).toEqual(['NAGU 勝浦', 'リソルの森']);
    expect(toInput(setSearch(d, ['リソルの森'], false), null, NOW).skip).toContain('リソルの森');
    expect(parseSettingsInput(body, NOW).ok).toBe(true);
  });
  it('saved: taken as it is; a facility offered since is undecided until someone switches it', () => {
    const s = { ...STATUS.settings, search: ['NAGU 勝浦'] };
    expect(draftOf(s).search).toEqual(['NAGU 勝浦']);
    const rows = hotelRows(draftOf(s), ['新しいホテル']);
    expect(rows.filter((r) => r.search).map((r) => r.name)).toEqual(['NAGU 勝浦']);
    expect(rows.find((r) => r.name === '新しいホテル')).toMatchObject({ group: 'new', undecided: true });
    expect(rows.find((r) => r.name === 'ゆふいん山水館')).toMatchObject({ undecided: false });   // skipped: decided
    expect(sameDraft(draftOf(s), draftOf({ ...s, search: ['ＮＡＧＵ 勝浦'] }))).toBe(true);
    expect(sameDraft(draftOf(s), setSearch(draftOf(s), ['新しいホテル'], true))).toBe(false);
  });
});

describe('the roster', () => {
  it('tags every facility 関東, 近郊 or 遠方, with a known cutoff', () => {
    expect(ROSTER.every((r) => ['kanto', 'near', 'far'].includes(r.region))).toBe(true);
    expect(ROSTER.every((r) => r.cutoff === null || r.cutoff === D4 || r.cutoff === D10)).toBe(true);
    const of = (n: string) => ROSTER.find((r) => r.name === n)!.region;
    expect([of('トスラブ箱根ビオーレ'), of('ホテルハーヴェスト那須'), of('日光千姫物語')]).toEqual(['kanto', 'kanto', 'kanto']);
    expect([of('熱海後楽園ホテル'), of('ラビスタ富士河口湖'), of('ホテルハーヴェスト旧軽井沢'), of('ホテルハーヴェスト伊東')]).toEqual(['near', 'near', 'near', 'near']);
    expect([of('ホテル日航アリビラ'), of('定山渓 ゆらく草庵'), of('ゆふいん山水館')]).toEqual(['far', 'far', 'far']);
    // the user's moves (2026-11-13)
    expect([of('スパリゾートハワイアンズ モノリスタワー'), of('蓼科東急ホテル'), of('ホテルハーヴェスト斑尾'), of('ホテルハーヴェスト浜名湖'), of('NASPAニューオータニ')]).toEqual(['far', 'far', 'far', 'near', 'near']);
    // an area each (the prefecture where none finer is known), and 利用不可日 only on the five whose pages list them
    expect(ROSTER.every((r) => r.area.length > 0)).toBe(true);
    const area = (n: string) => ROSTER.find((r) => r.name === n)!.area;
    expect([area('トスラブ箱根ビオーレ'), area('ラビスタ熱海テラス'), area('ホテルハーヴェスト旧軽井沢'), area('ホテル日航プリンセス京都')]).toEqual(['箱根', '熱海', '軽井沢', '京都']);
    expect(ROSTER.filter((r) => r.closed).map((r) => r.name).sort()).toEqual(['NAGU 勝浦', 'NASPAニューオータニ', 'ホテル日航アリビラ', 'ラビスタ函館ベイANNEX', '蓼科東急ホテル'].sort());
    expect(ROSTER.filter((r) => r.closed).every((r) => r.kind === 'winter' || r.kind === 'both')).toBe(true);
  });
});
