// A production-shaped record at S times the live one (~5.4k metrics, ~3.9k events at 1), ending on the e2e's pinned day,
// for the on-demand launch-at-scale probe (e2e/zz-scale-probe.spec.ts, LAUNCH_SCALE=1; docs/ops/perf.md "Measuring"):
// bench-rows' synthetic years compacted, its meals sampled, dates shifted by whole weeks, every full week's harvest claimed.
import { compactRows } from '#lib/model/compact.ts';
import { addDays } from '#lib/time/dates.ts';
import { FIRST_DAY, foodRows, jst, syntheticRows } from './bench-rows.ts';
import type { EventRow, MetricRow } from '#lib/contract/api.ts';
import { BUG_IDS, FISH_IDS } from '#lib/components/museum/species.ts';
import LAYOUT from '../src/lib/layout/record-2026-11-03.json' with { type: 'json' };

/** The rows the probe adds to the e2e record's first full snapshot page, at `S` times the live record's size. */
export function scaleRows(S: number): { metrics: MetricRow[]; events: EventRow[] } {
  const END = '2026-11-04';
  const want = { m: Math.round(5413 * S), e: Math.round(3917 * S) };
  let days = 200;
  let rows = compactRows(syntheticRows(days), Date.parse(jst(addDays(FIRST_DAY, days - 1), '12:00')));
  while (rows.metrics.length < want.m) { days += 60; rows = compactRows(syntheticRows(days), Date.parse(jst(addDays(FIRST_DAY, days - 1), '12:00'))); }
  const lastDay = addDays(FIRST_DAY, days - 1);
  const shiftDays = 7 * Math.floor((Date.parse(END) - Date.parse(lastDay)) / 86_400_000 / 7);
  const sd = (d: string) => addDays(d, shiftDays), sa = (iso: string) => new Date(Date.parse(iso) + shiftDays * 86_400_000).toISOString();
  const sdata = (s: string) => s.replace(/\b(\d{4}-\d{2}-\d{2})(T[\d:.]+Z)?\b/g, (m, d, t) => (t ? sa(m) : sd(d)));
  const metrics: MetricRow[] = rows.metrics.slice(-want.m).map(([at, p, d, k, v]) => [sa(at), p, sd(d), k, v]);
  // the live record's rough mix of a snapshot's ~3,900 events (shares, rounded), × S
  const SHARE = { decor: 0.48, find: 0.16, food: 0.12, fin_e: 0.11, buy: 0.03, tally: 0.02 };
  const LIVE = Object.fromEntries(Object.entries(SHARE).map(([k, v]) => [k, Math.round(v * 3900)])) as Record<keyof typeof SHARE, number>;
  const n = (k: keyof typeof LIVE) => Math.round(LIVE[k] * S);
  const endMs = Date.parse(`${END}T12:00:00+09:00`), spanMs = (days - 1) * 86_400_000;
  const atOf = (i: number, of: number) => new Date(endMs - spanMs + Math.floor((spanMs * (i + 0.5)) / of)).toISOString();
  const dayOf = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
  const who = (i: number) => (i % 2 ? 'B' : 'A') as 'A' | 'B';
  const events: EventRow[] = rows.events.filter((e) => e[3] !== 'food' && e[3] !== 'food_repeat').map(([at, p, id, type, data]) => [sa(at), p, id, type, sdata(data)]);
  // decor: the user's island of 11-03 (its tiles, homes and pieces), then pieces taken away (tombstones: kept, read, folded)
  const lay = (LAYOUT as Record<string, unknown>[]).map((o, i) => { const { who: w, ...d } = o; return [atOf(i, n('decor')), w as 'A', `d${i}`, 'decor', JSON.stringify(d)] as EventRow; });
  events.push(...lay);
  for (let i = lay.length; i < n('decor'); i++) { const at = atOf(i, n('decor')); events.push([at, who(i), `d${i}`, 'decor', JSON.stringify({ sc: 'o', id: `oz${i}`, at: Date.parse(at), rm: true })]); }
  const sea = [...FISH_IDS, ...BUG_IDS];
  for (let i = 0; i < n('find'); i++) { const at = atOf(i, n('find')); events.push([at, who(i), `f${i}`, 'find', JSON.stringify({ kind: i % 3 ? 'fish' : 'bug', id: sea[i % sea.length] })]); }
  const food = foodRows(days).filter((e) => e[3] === 'food');
  for (let i = 0; i < n('food'); i++) { const [at, p, id, type, data] = food[Math.floor((i * food.length) / n('food'))]; events.push([sa(at), p, id, type, sdata(data)]); }
  for (let i = 0; i < n('fin_e'); i++) { const at = atOf(i, n('fin_e')); events.push([at, who(i), `x${i}`, 'fin_e', JSON.stringify({ id: `fe${i}`, k: 'x', d: dayOf(at), amt: 300 + ((i * 137) % 9000), payer: who(i), ps: 5000, desc: 'スーパー', cat: '食費' })]); }
  for (let i = 0; i < n('buy'); i++) { const at = atOf(i, n('buy')); events.push([at, who(i), `b${i}`, 'buy', JSON.stringify({ item: 'f3672', price: 1200, d: dayOf(at) })]); }
  for (let i = 0; i < n('tally'); i++) { const at = atOf(i, n('tally')); events.push([at, who(i), `t${i}`, 'tally', JSON.stringify({ date: dayOf(at), counts: { [`fish:${FISH_IDS[i % FISH_IDS.length]}`]: 1 + (i % 3) } })]); }
  events.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  // (every full week up to the pinned day's claimed by both, as a real record's: no harvest left open over the launch)
  const lastWeek = events.filter((e) => e[3] === 'harvest').map((e) => (JSON.parse(e[4]) as { week: string }).week).sort().at(-1)!;
  for (let wk = addDays(lastWeek, 7); addDays(wk, 7) <= END; wk = addDays(wk, 7))
    for (const p of ['A', 'B'] as const) events.push([jst(addDays(wk, 6), '22:38'), p, `h:${p}x${wk}`, 'harvest', JSON.stringify({ week: wk })]);
  return { metrics, events };
}
