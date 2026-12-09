// ボット → 保養所's bookings (bookings.ts): the rows that need a person (a hold's deadline, the mail) and the
// human_needed codes in words.
import { describe, expect, it } from 'vitest';
import { bookingRows, needOf } from './bookings.ts';
import { needsAttention } from './view.ts';
import { STATUS, TODAY, status } from './example.fixture.ts';

describe('bookingRows', () => {
  const b = (kind: 'hold' | 'confirming' | 'confirmed' | 'failed', at: number, over: object = {}) => ({ id: `r:${at}`, kind, date: '2026-11-22', hotel: 'NAGU 勝浦', at, runId: 'r', ...over });
  it('a hold with a human_needed after it needs a person, with why', () => {
    expect(bookingRows(STATUS, TODAY)).toMatchObject([{ key: '2026-11-22\nnagu勝浦', state: 'action', date: '2026-11-22', hotel: 'NAGU 勝浦', label: '要対応', detail: '日付が近いため、メールから申込してください' }]);
  });
  it('予約確定 wins over an older human_needed; a hold alone is 仮押さえ; past stays are left out', () => {
    const t0 = STATUS.now;
    const s = status({
      bookings: [b('confirmed', t0 - 1000, { number: 'A123' }), b('hold', t0 - 5000), b('hold', t0 - 9000, { date: '2026-11-21', hotel: 'リソルの森' }), b('hold', t0, { date: '2026-11-12' })]
    });
    expect(bookingRows(s, TODAY).map((r) => [r.state, r.hotel, r.detail])).toEqual([['hold', 'リソルの森', '13:10に仮押さえ'], ['confirmed', 'NAGU 勝浦', '申込受付番号 A123']]);
  });
  it('a failed leg needs a person for 24 h; 申込中 while it’s filed', () => {
    const t0 = STATUS.now;
    const s = status({ events: [], bookings: [b('failed', t0 - 3600_000), b('hold', t0 - 3700_000), b('confirming', t0, { hotel: 'リソルの森' })] });
    expect(bookingRows(s, TODAY).map((r) => [r.state, r.detail])).toEqual([['action', '申込が完了しませんでした。サイトで確認してください'], ['applying', '13:10']]);
    expect(bookingRows(status({ ...s, now: t0 + 86_400_000 }), TODAY).map((r) => r.state)).toEqual(['applying', 'hold']);
  });
  it('a second hold on a night 予約確定 elsewhere, once lapsed, is quiet: 期限切れ, nothing to do', () => {
    const t0 = STATUS.now;
    const s = status({ bookings: [b('confirmed', t0 - 1000, { hotel: 'リソルの森', number: 'A1' }), ...STATUS.bookings] });
    // still live: the hold's own row, as loud as ever
    expect(bookingRows(s, TODAY).map((r) => [r.hotel, r.state])).toEqual([['NAGU 勝浦', 'action'], ['リソルの森', 'confirmed']]);
    const later = bookingRows(s, TODAY, t0 + 16 * 60_000);
    expect(later.map((r) => [r.hotel, r.state, r.label, r.detail, r.left, r.steps])).toEqual([
      ['リソルの森', 'confirmed', '予約確定', '申込受付番号 A1', null, []], ['NAGU 勝浦', 'lapsed', '期限切れ', '確定済みの日・期限切れ', null, []]
    ]);
    expect(needsAttention(status({ ...s, verdict: 'healthy', now: t0 + 16 * 60_000 }))).toBe(false);
    // a night with no 予約確定: still 期限切れ on its 要対応 row
    expect(bookingRows(STATUS, TODAY, t0 + 16 * 60_000)[0]).toMatchObject({ state: 'action', left: '期限切れ' });
  });
  it('words every human_needed code (a newer runner’s, an older one’s 「leg_…」 or 「code: detail」), else サイトで確認', () => {
    expect(['submit_unknown', 'leg_submit_unknown', 'unmapped: 事業所名', 'not_wanted: the date was removed', 'leg_timeout', 'confirming_unacked', 'leg_bogus', '', 'x'].map(needOf))
      .toEqual(['submit_unknown', 'submit_unknown', 'unmapped', 'not_wanted', 'leg_timeout', 'confirming_unacked', 'other', 'other', 'other']);
    const need = (detail: string) => bookingRows(status({ events: [{ ...STATUS.events[0], detail }] }), TODAY)[0];
    expect(need('submit_unknown').detail).toBe('申込済みの可能性：メールとサイトで確認');
    // one not applied for: finish it by mail before it lapses
    expect(need('lease_stale')).toMatchObject({ detail: '実行が途切れたため申込していません。メールから申込してください', left: 'あと15分ほどで無効' });
    expect([need('lease_stale').steps.length, need('lease_stale').notes.length]).toEqual([1, 2]);
    // one that may have been filed: no mail steps
    expect(need('no_completion').steps).toEqual([]);
  });
});

describe('a hold’s deadline and what to do', () => {
  it('a hold to finish by mail: the time left from its `at` + HOLD_SEC, the mail, that doing nothing costs nothing, inside D−10 the fee', () => {
    // the example's hold: 12:55, the stay 9 days away, near_date
    const [row] = bookingRows(STATUS, TODAY);
    expect([row.state, row.left, row.expired]).toEqual(['action', 'あと15分ほどで無効', false]);
    expect(row.steps).toEqual(['メール『NAGU 勝浦申込手続きのご案内』→ 申込する → 確認']); // the one act; what it costs under it
    expect(row.notes).toEqual(['何もしなければ自動で取り消されます。料金はかかりません。', '確定後の取り消しは有料です']);
    const later = bookingRows(STATUS, TODAY, STATUS.now + 15 * 60_000)[0];
    expect([later.left, later.expired, later.steps]).toEqual(['期限切れ', true, []]);
    expect(bookingRows(STATUS, TODAY, STATUS.now + 14.5 * 60_000)[0].left).toBe('あと1分ほどで無効');
  });
  it('no fee line for a stay 10+ days away; none of it for a failed leg, an application filed or a reservation', () => {
    const t0 = STATUS.now;
    const far = status({
      bookings: [{ ...STATUS.bookings[0], date: '2026-12-05' }],
      events: [{ ...STATUS.events[0], date: '2026-12-05', detail: 'auto_off' }]
    });
    expect(bookingRows(far, TODAY)[0].notes).toHaveLength(1);
    const b = (kind: 'hold' | 'confirming' | 'confirmed' | 'failed', at: number, over: object = {}) => ({ id: `r:${at}`, kind, date: '2026-12-05', hotel: 'NAGU 勝浦', at, runId: 'r', ...over });
    const rows = bookingRows(status({ events: [], bookings: [b('hold', t0 - 60_000), b('confirming', t0), b('hold', t0 - 60_000, { hotel: 'A' }), b('failed', t0, { hotel: 'A' }), b('hold', t0, { hotel: 'B' }), b('confirmed', t0, { hotel: 'B', number: '1' })] }), TODAY);
    expect(rows.map((r) => [r.hotel, r.state, r.left, r.steps.length])).toEqual([['A', 'action', null, 0], ['NAGU 勝浦', 'applying', null, 0], ['B', 'confirmed', null, 0]]);
    // a hold alone (auto-confirm on its way) shows its time left, no steps
    expect(bookingRows(status({ events: [], bookings: [b('hold', t0)] }), TODAY)[0]).toMatchObject({ state: 'hold', left: 'あと30分ほどで無効', steps: [] });
  });
});
