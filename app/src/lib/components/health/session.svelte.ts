// The health sheet's session (docs/design.md "Kenkou"): what stays picked while the app runs (whose data, けんこう's
// period and card group, ごはん's くわしく) and 健康's one choice kept on this phone (〰 傾向線).
import type { Group, Period } from '#lib/model/health.ts';
import { DEVICE, devicePref, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
import type { Who } from '#lib/types.ts';

/** The sheet's tabs (HealthSheet: 健康 · ごはん). */
export type KenkouTab = 'health' | 'food';

/** Whose data (健康) and whose day (ごはん): one pick for both tabs, kept for the session. `who` null: this phone's
 *  person. `member`: the last member picked, what 健康 shows while the guest is picked (it has no guest data; its pill
 *  says so). */
export const whose = $state<{ who: Who | null; member: 'A' | 'B' | null }>({ who: null, member: null });

export function pickWhose(w: Who): void {
  whose.who = w;
  if (w !== 'G') whose.member = w;
}

/** けんこう's period and card group, kept while the panel stays open (the tab shown last: HealthSheet's rememberTab). */
export const last: { period: Period; group: Group } = { period: 'week', group: 'activity' };

/** The panel closed: the next opening starts at 1週 on かつどう. */
export function resetHealth(): void {
  last.period = 'week';
  last.group = 'activity';
}

/** ごはん's summary's くわしく open or not, kept for the session. */
export const foodLast: { more: boolean } = { more: false };

/** 〰 傾向線, the toggle on 体重's card (every からだ card's trend line and 体重's projection; on by default; off: the
 *  thin line through the measurements), kept on this phone. */
export const weightLineOn = (): boolean => readJson<boolean>(localKV(), DEVICE.weightLine) !== false;
export const setWeightLine = (on: boolean): void => void writeJson(localKV(), DEVICE.weightLine, on);

/** 健康's 平均 · 最新: each card's big number, the period's average (the default) or its last measurement, kept on this
 *  phone. */
export type HealthShow = 'avg' | 'latest';
export const healthShow = devicePref<HealthShow>(DEVICE.healthShow, (v) => (v === 'avg' || v === 'latest' ? v : null), 'avg');
