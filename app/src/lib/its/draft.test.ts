// ボット → 保養所's draft (draft.ts): the draft and its PUT body (Tokyo's day boundaries), 設定's rows, the stays and 日付's
// night calendar.
import { describe, expect, it } from 'vitest';
import { parseSettingsInput } from './contract.ts';
import { addDate, addDates, changedParts, nightGrid, removeDate, sameDraft, settingsSummary, toInput, toggleColumn, toggleNight } from './draft.ts';
import { bookingRows } from './bookings.ts';
import { NOW, STATUS, TODAY, draft, example, jst } from './example.fixture.ts';

describe('the draft', () => {
  it('is the settings’ editable part; the same when only the order of dates or skips or their spelling differs', () => {
    const d = draft();
    expect({ ...d, search: [] }).toEqual({ intervalSec: 15, dates: ['2026-11-21', '2026-11-22'], guests: 2, search: [], skip: ['ゆふいん山水館', 'ブルーベリーヒル勝浦'], autoConfirm: false });
    expect(sameDraft(d, draft({ dates: ['2026-11-22', '2026-11-21'], skip: ['ﾌﾞﾙｰﾍﾞﾘｰﾋﾙ勝浦', 'ゆふいん 山水館'] }))).toBe(true);
    expect(sameDraft(d, draft({ guests: 3 }))).toBe(false);
    expect(sameDraft(d, draft({ autoConfirm: true }))).toBe(false);
    expect(sameDraft(d, removeDate(d, '2026-11-21'))).toBe(false);
  });

  it('設定’s rows: 自動で確定 is 通知’s (its summary and 未保存), 間隔と人数 only 確認の間隔 and 人数', () => {
    const d = draft(), on = draft({ autoConfirm: true }), p = { search: [], off: [] };
    expect(settingsSummary(d, p, false)).toMatchObject({ detail: '15秒・2人', notify: 'オフ' });
    expect(settingsSummary(on, p, true)).toMatchObject({ detail: '15秒・2人', notify: 'オン・自動で確定' });
    expect(changedParts(on, d)).toEqual({ dates: false, hotels: false, detail: false, notify: true });
    expect(changedParts(draft({ guests: 3 }), d)).toEqual({ dates: false, hotels: false, detail: true, notify: false });
  });

  it('becomes a body the Worker takes, from the updatedAt it began at', () => {
    const body = toInput(draft(), 1794540000000, NOW);
    // no priority: the app ranks no facility (the saved ['NAGU'] let go on the next 保存; the Worker wants the list)
    expect({ ...body, search: undefined }).toEqual({ ...example.settingsInput, search: undefined, priority: [] });
    // the Worker keeps the allow-list as sent (its spaces folded)
    expect(parseSettingsInput(body, NOW)).toEqual({ ok: true, value: { ...body, search: body.search.map((n) => n.replace(/\s+/g, ' ')) } });
  });

  it('drops a stay that passed in Tokyo while it was open (so the body still passes)', () => {
    const d = draft({ dates: ['2026-11-13', '2026-11-20'] });
    expect(toInput(d, null, jst('2026-11-13T23:59:00')).dates).toEqual(['2026-11-13', '2026-11-20']);
    const after = toInput(d, null, jst('2026-11-14T00:00:00'));
    expect(after.dates).toEqual(['2026-11-20']);
    expect(parseSettingsInput(after, jst('2026-11-14T00:00:00')).ok).toBe(true);
    // the phone's UTC day doesn't matter: 2026-11-13T15:00Z is already the 14th in Tokyo
    expect(toInput(d, null, Date.parse('2026-11-13T15:00:00Z')).dates).toEqual(['2026-11-20']);
  });

  it('adds a date from tonight (Tokyo) to MAX_DAYS_AHEAD, once, at most MAX_DATES', () => {
    const d = draft({ dates: [] });
    expect(addDate(d, '2026-11-13', NOW)).toMatchObject({ ok: true, draft: { dates: ['2026-11-13'] } });
    expect(addDate(d, '2026-11-13', Date.parse('2026-11-13T15:30:00Z'))).toEqual({ ok: false, why: 'past' });
    expect(addDate(d, '2027-12-18', NOW).ok).toBe(true);
    expect(addDate(d, '2027-12-19', NOW)).toEqual({ ok: false, why: 'far' });
    expect(addDate(d, '2026-02-30', NOW)).toEqual({ ok: false, why: 'bad' });
    expect(addDate(draft(), '2026-11-21', NOW)).toEqual({ ok: false, why: 'dup' });
    const full = draft({ dates: Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`) });
    expect(addDate(full, '2027-01-05', NOW)).toEqual({ ok: false, why: 'full' });
    // stays already past in Tokyo (hidden, never sent) don't count toward MAX_DATES, and leave the draft
    const stale = draft({ dates: [...Array.from({ length: 19 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`), '2026-11-12', '2026-11-20'] });
    const added = addDate(stale, '2026-11-21', NOW);
    expect(added.ok && added.draft.dates).toEqual(['2026-11-20', '2026-11-21']);
    expect(addDate(stale, '2026-11-12', NOW)).toEqual({ ok: false, why: 'past' });
    expect(addDate(draft({ dates: ['2026-11-12'] }), '2026-11-20', NOW)).toMatchObject({ ok: true, draft: { dates: ['2026-11-20'] } });
    const r = addDate(draft(), '2026-11-15', NOW);
    expect(r.ok && r.draft.dates).toEqual(['2026-11-15', '2026-11-21', '2026-11-22']);
    expect(r.ok && parseSettingsInput(toInput(r.draft, null, NOW), NOW).ok).toBe(true);
  });
});

describe('the stays: the calendar', () => {
  it('日付’s calendar: this month or next, Monday first; a tap puts a night in or out, a column does the month’s settable nights, 20 at most', () => {
    const d = draft({ dates: ['2026-11-21'] });
    const g = nightGrid('2026-11', d, NOW, bookingRows(STATUS, TODAY));
    expect(g.map((w) => w.length)).toEqual([7, 7, 7, 7, 7, 7]);   // the whole month: 10/26–12/6
    expect([g[0][0].date, g[0][0].inMonth, g[0][6].date]).toEqual(['2026-10-26', false, '2026-11-01']);
    expect(g[2].slice(0, 4).every((c) => !c.live && c.inMonth)).toBe(true);   // 11/9–12 passed: faint
    expect(g[5][1]).toMatchObject({ date: '2026-12-01', inMonth: false, live: false });   // next month's: blank
    expect(nightGrid('2026-12', d, NOW)[0][0].date).toBe('2026-11-30');
    const c = Object.fromEntries(g.flat().map((x) => [x.date, x]));
    expect([c['2026-11-12'].live, c['2026-11-13'].live, c['2026-11-13'].today]).toEqual([false, true, true]);   // past nights inert
    expect(c['2026-11-21']).toMatchObject({ on: true, label: '11/21（土）、探す日' });
    expect(c['2026-11-22']).toMatchObject({ on: false, mark: 'action', label: '11/22（日）、要対応' });   // the hold waiting
    const on = toggleNight(d, '2026-11-20', NOW);
    expect(on.ok && on.draft.dates).toEqual(['2026-11-20', '2026-11-21']);
    const off = toggleNight(d, '2026-11-21', NOW);
    expect(off.ok && off.draft.dates).toEqual([]);
    const full = draft({ dates: Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`) });
    expect(toggleNight(full, '2026-11-20', NOW)).toEqual({ ok: false, why: 'full' });
    // a Saturday's column (col 5): 11/14, 21, 28 (the 7th passed); any in, so a second tap takes them all out
    expect(toggleColumn(d, g, 5, NOW).draft.dates).toEqual([]);   // one in (11/21): the tap takes the column out
    const sat = toggleColumn(draft({ dates: [] }), g, 5, NOW);
    expect([sat.draft.dates, sat.over]).toEqual([['2026-11-14', '2026-11-21', '2026-11-28'], 0]);
    expect(toggleColumn(sat.draft, nightGrid('2026-11', sat.draft, NOW), 5, NOW).draft.dates).toEqual([]);
    const near = toggleColumn(draft({ dates: full.dates.slice(0, 19) }), g, 5, NOW);
    expect([near.draft.dates.length, near.over]).toEqual([20, 2]);
    // cut short by the cap: the next tap takes the one that fit out
    expect(toggleColumn(near.draft, g, 5, NOW).draft.dates).toEqual(full.dates.slice(0, 19));
    expect(parseSettingsInput(toInput(near.draft, null, NOW), NOW).ok).toBe(true);
    const added = addDates(draft({ dates: ['2026-11-12', '2026-11-21'] }), ['2026-11-20', '2026-11-21'], NOW);
    expect(added.draft.dates).toEqual(['2026-11-20', '2026-11-21']);
  });
});
