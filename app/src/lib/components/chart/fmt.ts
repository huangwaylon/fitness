// The charts' formatters: the axis numbers, the range label (shown and spoken), the dates and weekdays under the axis, a
// bucket's title and a period's change (a value with its unit: goals.ts valueText).
import type { LocalDate } from '#lib/types.ts';
import type { GoalId } from '#lib/contract/goals.ts';
import type { Range } from '#lib/model/health.ts';
import type { Ahead } from '#lib/model/pace.ts';
import type { WeighIn } from '#lib/model/weight.ts';
import { daysBetween, isoWeekday } from '#lib/time/dates.ts';
import { formatNum, t } from '#lib/i18n/index.ts';
import { formatDate, md, weekdayOf } from '#lib/i18n/format.ts';
import { monthLabel } from '#lib/i18n/month.ts';
import { valueText } from '../health/goals.ts';

/** An axis number: `600`, `8,000`, `2.5` (a step under 1: ごはん's salt); every number of an axis whose `top` reaches
 *  10,000 in k (`5k`, `10k`, `15k`, not `5,000` beside `10k`). */
export const axisNum = (v: number, top = v): string =>
  top >= 10000 && v ? `${Math.round(v / 100) / 10}k` : Number.isInteger(v) ? formatNum(v) : String(Math.round(v * 10) / 10);

/** A value over its bar: `620`, `1,033`, `12.4k` (4 digits whole: a kcal day read as 1.0k said nothing); every bar of a
 *  chart whose axis `top` reaches 10,000 in k, as its axis is (`9.7k` beside `10.5k`, not `9,797`). */
export const barNum = (v: number, top = v): string => (top >= 10000 ? `${(Math.floor(v / 100) / 10).toFixed(1)}k` : formatNum(Math.floor(v)));

/** A nice axis: 0 to a round top over `max`, about three steps. */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = 0; v < max + step * 0.999; v += step) out.push(v);
  return out;
}

/** Which ends of a range carry their year: the start when it isn't this year's or the range crosses a year, the end when
 *  it crosses one. */
function years(r: Range, today: LocalDate): { a: boolean; b: boolean } {
  const y = (d: LocalDate) => d.slice(0, 4);
  return { a: y(r.from) !== y(today) || y(r.from) !== y(r.to), b: y(r.to) !== y(r.from) };
}

/** The visible range: `10/2〜10/31`, with the year when it isn't this year's (`2025/12/30〜1/5`); months for 1年. */
export function rangeLabel(r: Range, today: LocalDate): string {
  if (r.unit === 'month') return t('kiroku.range', { a: monthLabel(r.from), b: monthLabel(r.to) });
  const ys = years(r, today);
  const a = ys.a ? `${r.from.slice(0, 4)}/${md(r.from)}` : md(r.from);
  const b = ys.b ? `${r.to.slice(0, 4)}/${md(r.to)}` : md(r.to);
  return t('kiroku.range', { a, b });
}

/** The chart's range in words (its aria label): days with their weekdays (`11月8日（土）〜11月14日（金）`, the years as
 *  rangeLabel's: `2025年12月30日（火）〜2026年1月5日（月）`), else as shown. */
export function spokenRange(r: Range, today: LocalDate): string {
  if (r.unit !== 'day') return rangeLabel(r, today);
  const ys = years(r, today);
  return t('health.rangeSpoken', { a: formatDate(r.from, { year: ys.a }), b: formatDate(r.to, { year: ys.b }) });
}

/** A label under the axis: its bucket, its date (`''`: none there), its weekday (day units: `土`), 6 / 7 for 土 / 日,
 *  and whether it is today's. */
interface XLabel {
  i: number;
  text: string;
  wd?: string;
  dow?: 6 | 7;
  now?: boolean;
}

/** 1週's days carry their weekday under the date (a row more under the axis: the charts' H and pad.b). */
export const weekdayRow = (r: Range): boolean => r.unit === 'day' && r.buckets.length <= 7;

/** A bucket's days (a month's ~30.4): how far a day moves along a chart's axis. */
export const bucketDays = (r: Range): number => (r.unit === 'day' ? 1 : r.unit === 'week' ? 7 : 30.44);

/** 体重's projection on a chart of `r` (DotChart): the room past the range's end, in buckets, out to its end at the
 *  axis's own time scale, and the points drawn, which the y-axis reads too (an undrawn end once stretched it). */
export function aheadGeo(r: Range, a: Ahead | null): { room: number; pts: WeighIn[] } {
  if (!a) return { room: 0, pts: [] };
  return { room: Math.max(0, daysBetween(r.to, a.to.date)) / bucketDays(r), pts: [a.from, a.to] };
}

/** Which buckets get a date under the axis: about one per `px`, counted back from the newest. 1週: a weekday under
 *  every bar (the dates at their own cadence); 1か月: a step of whole weeks, each labelled by its date alone (every one
 *  the newest day's weekday: 「土」 five times said nothing). */
export function xLabels(r: Range, plotW: number, today?: LocalDate, px = 46): XLabel[] {
  const n = r.buckets.length;
  const day = r.unit === 'day';
  let step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / px))));
  if (day && n > 7) step = Math.ceil(step / 7) * 7;
  const out: XLabel[] = [];
  for (let i = n - 1; i >= 0; i -= day && n <= 7 ? 1 : step) {
    const d = r.buckets[i].from;
    const dated = (n - 1 - i) % step === 0;
    const text = !dated ? '' : r.unit !== 'month' ? md(d) : d.slice(5, 7) === '01' || i < step ? monthLabel(d) : monthLabel(d, { year: false });
    const l: XLabel = { i, text };
    if (day && n <= 7) {
      const w = isoWeekday(d);
      l.wd = weekdayOf(d);
      if (w >= 6) l.dow = w as 6 | 7;
    }
    if (day && d === today) l.now = true;
    out.unshift(l);
  }
  return out;
}

/** A rounded number signed with a true minus (`−`), `+` above 0, `±` at 0, then `abs` of its size: the one way. */
export const signed = (r: number, abs: (a: number) => string = String): string => (r < 0 ? '−' : r > 0 ? '+' : '±') + abs(Math.abs(r));

/** `+12%` / `−8%` / `±0%` (a true minus sign). */
export const pctText = (c: number): string => signed(Math.round(c * 100), (a) => `${a}%`);

/** A change in the card's unit: `−0.4%`, `+0.2`, `±0.0 kg` (a true minus sign, one decimal); `–` when there's none yet. */
export function deltaText(id: GoalId, d: number | null): string {
  if (d === null) return '–';
  return signed(Math.round(d * 10) / 10, (a) => valueText(id, a, 1));
}

/** A bucket's title, for its callout: the day (formatDate: `11月4日（水）`), or a week's or month's days (`10/27–11/2`). */
export function bucketTitle(r: Range, i: number, today: LocalDate): string {
  const b = r.buckets[i];
  return r.unit === 'day' ? formatDate(b.from) : rangeLabel({ ...r, from: b.from, to: b.to, unit: 'day' }, today);
}
