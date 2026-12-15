// Tests for message formatting.
import { describe, expect, it } from 'vitest';
import { DAYS_TO_CHECK } from '../src/config.ts';
import { PROGRAMS, type Slot } from '../src/hacomono.ts';
import * as m from '../src/messages.ts';
import { ANY, SKIP, Store } from '../src/store.ts';
import { at } from '../src/time.ts';
import { readFileSync } from 'node:fs';
import { openLessons } from '../src/hacomono.ts';
import { MAX_TEXT } from '../src/line.ts';
import { MAX_TIME_LINES, newSlots, openNow } from '../src/messages.ts';

const TODAY = '2026-10-03'; // a Saturday
const TRAINING = PROGRAMS[0]!;
const oct = (day: number, clock: string): number => at(`2026-10-${String(day).padStart(2, '0')}`, clock);

/** Days 4–5 set, 10/5 with a check-from the day before, and a far-off ANY. */
function setStore(): Store {
  const s = new Store();
  s.setRule('2026-10-04', SKIP, TODAY);
  s.setRule('2026-10-05', ['12:00', '14:00'], TODAY);
  s.setCheckFrom('2026-10-05', oct(4, '16:00'), TODAY);
  s.setRule('2026-10-20', ANY, TODAY);
  return s;
}

describe('messages', () => {
  it('labels days and rules', () => {
    expect(m.dayLabel('2026-10-05')).toBe('10/5（月）');
    expect(m.ruleLabel(ANY)).toBe('🔔 終日');
    expect(m.ruleLabel(SKIP)).toBe('🔕 通知オフ');
    expect(m.ruleLabel(['12:00', '13:00'])).toBe('⏰ 12:00〜13:00');
    expect(m.timeRange(oct(3, '21:30'), '22:00')).toBe('21:30〜22:00');
    expect(m.ruleLabel(undefined)).toBe('💤 まだチェックしない（3日前から自動で12:00〜13:00をチェック）');
  });

  it('includes the check-from in the day setting', () => {
    const s = new Store();
    s.setCheckFrom('2026-10-05', oct(4, '16:00'), TODAY);
    expect(m.daySetting(s, '2026-10-05', TODAY)).toBe('⏰ 12:00〜13:00（ふだん）　⏳ 10/4（日）16:00から');
  });

  it('leaves out the date of a same-day check-from', () => {
    const s = new Store();
    s.setCheckFrom('2026-10-05', oct(5, '11:00'), TODAY);
    expect(m.daySetting(s, '2026-10-05', TODAY)).toBe('⏰ 12:00〜13:00（ふだん）　⏳ 11:00から');
  });

  it('groups slot lines by day and time', () => {
    const slots: Slot[] = [...PROGRAMS].reverse().map((program) => ({ program, start: oct(4, '12:30') }));
    slots.push({ program: TRAINING, start: oct(3, '21:30') });
    expect(m.slotLines(slots)).toEqual([
      '10/3（土）',
      '・21:30〜22:00　💪 パーソナルトレーニング',
      '10/4（日）',
      '・12:30〜13:00　💪 パーソナルトレーニング・🧘 マシンピラティス',
    ]);
    expect(m.newSlots([{ program: TRAINING, start: oct(3, '12:00') }])).toEqual([
      '🟢 空きが出ました！', '10/3（土）', '・12:00〜12:30　💪 パーソナルトレーニング',
      '予約はこちら👉 https://element-gym.hacomono.jp/reserve/schedule/56/44/',
    ]);
  });

  it('lists what is open now', () => {
    const slot: Slot = { program: TRAINING, start: oct(3, '12:00') };
    expect(m.openNow([], false)).toEqual(['いまは空きがありません。引き続きチェックします。']);
    expect(m.openNow([], true)).toEqual(['取得できた範囲では、いま空きはありません。', '一部の情報を取得できませんでした。']);
    expect(m.openNow([slot], true)).toEqual([
      '🟢 いま空いている枠', '10/3（土）', '・12:00〜12:30　💪 パーソナルトレーニング', '一部の情報を取得できませんでした。', m.BOOK_LINE,
    ]);
  });

  it('names the actual buttons in the help', () => {
    for (const label of [m.ANY_LABEL, m.SKIP_LABEL, m.RANGE, m.CHECK_FROM, m.RESET, m.SET_DAY, m.OPEN_APP, m.MENU]) {
      expect(m.HELP_TEXT).toContain(label);
    }
    expect(m.HELP_TEXT).toContain(`${DAYS_TO_CHECK}日間`);
    expect(m.HELP_TEXT.startsWith('❓ 使い方\n予約に空きが出たら')).toBe(true);
  });

  it('says in the menu text when checks are stopped', () => {
    expect(m.panelText(false)).not.toContain('停止中');
    expect(m.panelText(true)).toBe(
      '🏋️ ジムの空き枠お知らせ\nELEMENT 戸越銀座店で予約の空きが出たら、ここでお知らせします。\n'
        + '💪 パーソナルトレーニング・🧘 マシンピラティス（トレーナー指名なし）\n下のボタンで、日ごとに通知の設定を変えられます。\n'
        + '⏸️ チェックは停止中です。「📱 アプリで設定」の「⋯」から再開できます。',
    );
  });

  it('leaves an unknown name out of a change', () => {
    expect(m.changedBy('👍', 'Bob')).toBe('👍\nBobさんが変更しました');
    expect(m.changedBy('👍', '')).toBe('👍');
  });

  it('shows the status of every checked or set day', () => {
    const s = setStore();
    const view = m.statusView(s, TODAY, oct(3, '08:45'), null, true);
    expect(m.statusLines(view)).toEqual([
      '📋 日ごとの設定',
      '・10/3（土）　🔕 通知オフ（ふだん）',
      '・10/4（日）　🔕 通知オフ（ふだん）',
      '・10/5（月）　⏰ 12:00〜14:00　⏳ 10/4（日）16:00から',
      '・10/6（火）　⏰ 12:00〜13:00（ふだん）',
      '・10/20（火）　🔔 終日',
      '⚠️ 現在、ジムの予約サイトに接続しにくい状態です。',
      '15分ごとにチェック・前回 08:45・次回 —',
    ]);
    // the parts: each day's rule and ⏳ apart, as daySetting words them
    expect(view.days[2]).toEqual({ day: '2026-10-05', date: '10/5（月）', rule: '⏰ 12:00〜14:00', from: '⏳ 10/4（日）16:00から', soft: false, gym: 'togoshi' });
    expect(view.days[1]).toEqual({ day: '2026-10-04', date: '10/4（日）', rule: '🔕 通知オフ（ふだん）', from: null, soft: true, gym: 'togoshi' });
    // soft: nothing announced that day (🔕, or 💤 not checked yet)
    expect(view.days.map((d) => d.soft)).toEqual([true, true, false, false, false]);
    const z = new Store(); // a default day's ⏳ alone, seen from a week before: 💤
    z.setCheckFrom('2026-10-05', oct(5, '09:00'), TODAY);
    expect(m.statusView(z, '2026-09-28', null, null, false).days.at(-1)).toMatchObject({ day: '2026-10-05', rule: expect.stringMatching(/^💤/), soft: true });
    s.setPaused(true);
    const paused = m.statusView(s, TODAY, null, null, false);
    expect([paused.notice, paused.check]).toEqual([null, m.CHECK_PAUSED]);
    expect(m.statusLines(paused).at(-1)).toBe(m.CHECK_PAUSED);
  });

  it('formats the check settings', () => {
    const s = new Store();
    expect(m.checkSettings(s)).toBe('🔧 チェック設定\n・間隔：15分ごと\n・状態：▶️ チェック中');
    s.setPaused(true);
    expect(m.checkSettings(s)).toContain('・状態：⏸️ 停止中（通知しません）');
    expect(m.intervalNote(30)).toBe('🔧 チェックの間隔を30分ごとにしました');
    expect(m.intervalLabel(15.0)).toBe('15分ごと');
    expect(m.checkCooldown(12.2)).toBe('⏱️ 13秒ほど待ってから、もう一度お試しください。');
  });

  it('marks the day buttons with whole emoji', () => {
    const s = setStore();
    expect(['2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-20']
      .map((d) => m.dayButton(s, d, TODAY))).toEqual([
      '10/3（土） 🔕', '10/4（日） 🔕', '10/5（月） ⏰⏳', '10/6（火） ⏰', '10/7（水） 💤', '10/20（火） 🔔',
    ]);
  });

  it('formats the day picker and day card texts', () => {
    const s = setStore();
    expect(m.pickDay('2026-10-05', '2026-10-11')).toBe(
      '🗓️ 10/5（月）〜10/11（日）\n日付を選んでください\n🔔 終日・🔕 通知オフ・⏰ 時間指定・💤 まだ・⏳ 開始時刻あり・📍千種店 Aブース',
    );
    expect(m.pickDay(TODAY, TODAY)).toBe('🗓️ 10/3（土）\n日付を選んでください\n🔔 終日・🔕 通知オフ・⏰ 時間指定・💤 まだ・⏳ 開始時刻あり・📍千種店 Aブース');
    expect(m.pickedDay(s, '2026-10-05', TODAY)).toBe('10/5（月）　いまの設定：⏰ 12:00〜14:00　⏳ 10/4（日）16:00から\nどうしますか？');
    expect(m.pickRangeEnd('2026-10-05', '12:30')).toBe('10/5（月）　12:30から何時まで通知しますか？');
    expect(m.fromAfterDay('2026-10-05')).toBe('チェック開始は10/5（月）までの日時にしてください。');
    expect(m.dayPassed('2026-10-02')).toBe('10/2（金）はもう過ぎています。');
  });

  it('answers settings changes', () => {
    const s = setStore();
    expect(m.dayChanged(s, '2026-10-05', TODAY)).toBe('👍 10/5（月）を ⏰ 12:00〜14:00　⏳ 10/4（日）16:00から にしました。');
    expect(m.dayReset(s, '2026-10-07', TODAY)).toBe(
      '👍 10/7（水）の設定をリセットしました。いまは 💤 まだチェックしない（3日前から自動で12:00〜13:00をチェック） です。',
    );
    expect(m.dayUnchanged(s, '2026-10-04', TODAY)).toBe('10/4（日）はすでに 🔕 通知オフ（ふだん） になっています。');
  });
});

describe('a big list (a trip\'s first alert: the recorded week at 千種店)', () => {
  const recorded = JSON.parse(readFileSync(`${import.meta.dirname}/fixtures/chikusa-lessons.json`, 'utf8'));
  const week = openLessons('chikusa', recorded);
  it('past MAX_TIME_LINES times: a line a day (its first times, ほかN件), under one LINE text, the page at the end', () => {
    expect(week.length).toBeGreaterThan(MAX_TIME_LINES);
    const lines = newSlots(week);
    const text = lines.join('\n');
    expect(text.length).toBeLessThan(MAX_TEXT);
    expect(lines.length).toBeLessThanOrEqual(2 + 7 + 2); // title, 📍, a line a day, the note, the page
    expect(lines.at(-2)).toBe('種類と残りの時間はアプリで確認できます');
    expect(lines.slice(0, 2)).toEqual(['🟢 空きが出ました！', '📍千種店 Aブース']);
    expect(lines.at(-1)).toBe('予約はこちら👉 https://element-gym.hacomono.jp/reserve/schedule/69/69/');
    expect(lines[2]).toMatch(/^・12\/19（土）　\d\d:\d\d(・\d\d:\d\d){0,4}( ほか\d+件)?$/);
    const shown = lines.slice(2, -2).reduce((n, l) => n + l.split('　')[1]!.split(' ')[0]!.split('・').length + Number(/ほか(\d+)件/.exec(l)?.[1] ?? 0), 0);
    expect(shown).toBe(week.length); // every lesson counted
    const now = openNow(week, false);
    expect([now[0], now.length <= 11, now.join('\n').length < MAX_TEXT]).toEqual(['🟢 いま空いている枠', true, true]);
  });
  it('up to MAX_TIME_LINES times: a line a time as ever', () => {
    const few = week.slice(0, MAX_TIME_LINES);
    expect(newSlots(few).filter((l) => l.startsWith('・')).length).toBe(MAX_TIME_LINES);
    expect(newSlots(few)).not.toContain('種類と残りの時間はアプリで確認できます');
  });
});

describe('a 名古屋 day in LINE\'s words: one name for the gym, 📍千種店 Aブース', () => {
  const away = (): Store => {
    const s = new Store();
    s.setGym('2026-10-10', 'chikusa');
    s.setRule('2026-10-10', ANY, TODAY);
    s.setCheckFrom('2026-10-10', oct(10, '16:00'), TODAY);
    s.setGym('2026-10-11', 'chikusa');
    return s;
  };
  it('a rule tap, 🧹, an unchanged gym act, 📋 and the day picker', () => {
    const s = away();
    expect(m.dayChanged(s, '2026-10-10', TODAY)).toBe('👍 10/10（土）を 🔔 終日　⏳ 16:00から　📍千種店 Aブース にしました。');
    expect(m.dayReset(s, '2026-10-11', TODAY)).toBe('👍 10/11（日）の設定をリセットしました。いまは 🔕 通知オフ（ふだん）　📍千種店 Aブース です。');
    expect(m.gymUnchanged(s, '2026-10-10', TODAY)).toBe('10/10（土）はすでに 📍千種店 Aブース です（🔔 終日　⏳ 16:00から）。');
    expect(m.statusLines(m.statusView(s, TODAY, null, null, false)).filter((l) => l.includes('10/10'))).toEqual(['・10/10（土）　🔔 終日　⏳ 16:00から　📍千種店 Aブース']);
    expect([m.dayButton(s, '2026-10-10', TODAY), m.dayButton(s, '2026-10-09', TODAY)]).toEqual(['10/10（土） 🔔⏳📍', '10/9（金） 💤']);
  });
  it('the app\'s changes list in the bot\'s words; an old page\'s away period set or cleared its own words', () => {
    expect(m.changeText({ a: 'gym', d: '2026-10-10', g: 'chikusa', filled: true }, 'ウェイ')).toBe('10/10（土）📍千種店 Aブース・🔔 終日（ウェイ）');
    expect(m.changeText({ a: 'gym', d: '2026-10-10', g: 'togoshi' }, 'ウェイ')).toBe('10/10（土）🏠 戸越銀座（ウェイ）');
    expect([m.changeText({ a: 'away', d: null }, 'うめ'), m.changeText({ a: 'home', d: null }, 'うめ')]).toEqual(['📍 ジムを変更（うめ）', '🏠 戸越銀座に戻す（うめ）']);
  });
  it('🔎 partial at both gyms: the note before the last booking page, as in the home form', () => {
    const lines = openNow([{ program: TRAINING, start: oct(5, '12:00') }, { gym: 'chikusa', kind: 'weight', start: oct(10, '12:00'), end: oct(10, '12:30') }], true);
    expect(lines.slice(-2)).toEqual(['一部の情報を取得できませんでした。', '予約はこちら👉 https://element-gym.hacomono.jp/reserve/schedule/69/69/']);
  });
});
