// Usage: [BENCH_YEARS=5] npm run bench   (plain Node ≥ 24, no build step)
// Times the compute-on-read model on (1) the golden 10-week rows and (2) realistic synthetic rows (scripts/bench-rows.ts:
// both people, hourly syncs) at year 1 and year 3, raw and after `compactRows` (what the client caches), then (3) the
// app's own paths at year 3: a poll, the minute tick, the IndexedDB write and the cold start from the cache; each also
// with the meal log on top (bench-rows.ts foodRows: 3 people × ~10 entries a day, every op as a polling phone gets it).
// Acceptance: year 3, compacted, reduce + buildWeekView ≤ 15 ms on a laptop, with food within a few ms of without
// (the island never reads food: its rows are kept raw, model/food.ts folds them when the sheet reads them). (4) 体's
// pace (model/pace.ts) at year 3 with daily weigh-ins and the meal log, on a fresh State: ≤ 15 ms.
import { performance } from 'node:perf_hooks';
import { buildWeekView } from '#lib/model/week.ts';
import { bellsLedger } from '#lib/model/bells.ts';
import { dayDetail } from '#lib/model/history.ts';
import { compactRows } from '#lib/model/compact.ts';
import { reduce, type State } from '#lib/model/state.ts';
import { addDays, weekKeyOf } from '#lib/time/dates.ts';
import type { SnapshotRows } from '#lib/contract/api.ts';
import { applySnapshot, configureCache, loadCache, saveCache, cacheWritten, type SnapshotCache } from '#lib/sync/cache.ts';
import { composeModel } from '#lib/store/view.ts';
import { IDBFactory } from 'fake-indexeddb';
import golden from '../src/lib/model/fixtures/timeline-rows.json' with { type: 'json' };
import { FIRST_DAY, foodRows, jst, syntheticRows, withEvents } from './bench-rows.ts';
import { foodDay, foodEntries } from '#lib/model/food.ts';
import { paceOf, weightLine } from '#lib/model/pace.ts';
import type { EventRow, MetricRow } from '#lib/contract/api.ts';

// The median of RUNS (after a warm-up): steadier than the mean on a busy machine.
const RUNS = 7;
const report = (label: string, ms: number[]) =>
  console.log(`  ${label.padEnd(24)} ${ms.sort((a, b) => a - b)[RUNS >> 1].toFixed(1).padStart(7)} ms`);
function time(label: string, fn: (i: number) => unknown): void {
  fn(RUNS); // warm up
  const ms: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    fn(i);
    ms.push(performance.now() - t0);
  }
  report(label, ms);
}
async function timeAsync(label: string, fn: (i: number) => Promise<unknown>): Promise<void> {
  await fn(RUNS);
  const ms: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    await fn(i);
    ms.push(performance.now() - t0);
  }
  report(label, ms);
}

const count = (r: SnapshotRows) => r.metrics.length + r.events.length;
const mb = (r: SnapshotRows) => (Buffer.byteLength(JSON.stringify(r)) / 1e6).toFixed(2);
const midweek = (days: number) => Date.parse(jst(addDays(FIRST_DAY, days - 4), '12:00'));

// BENCH_YEARS=5: a longer record (the acceptance is year 3).
const Y = Number(process.env.BENCH_YEARS ?? 3), D = Y * 364;
const year3 = syntheticRows(D);
const food3 = foodRows(D);
const cases: [string, SnapshotRows, number][] = [
  ['golden rows, end of the timeline', golden as unknown as SnapshotRows, Date.parse('2027-01-12T15:00:00Z')]
];
for (const [label, days] of [['year 1', 364], [`year ${Y}`, D]] as const) {
  const now = midweek(days);
  const raw = days === D ? year3 : syntheticRows(days);
  const small = compactRows(raw, now);
  const food = days === D ? food3 : foodRows(days);
  cases.push([`${label}, hourly syncs, raw`, raw, now], [`${label}, hourly syncs, compacted`, small, now]);
  cases.push([`${label}, compacted, with food`, compactRows(withEvents(raw, food), now), now]);
}

for (const [name, rows, now] of cases) {
  console.log(`${name}: ${count(rows)} rows (${rows.metrics.length} metrics), ${mb(rows)} MB of JSON`);
  time('reduce', () => reduce(rows));
  time('reduce + buildWeekView', () => buildWeekView(reduce(rows), 'A', now));
  // What the app pays per poll or tick once the snapshot carries `rev`: locked weeks' earnings are reused.
  time('… with a rev', () => buildWeekView(reduce(rows, 'bench'), 'A', now));
  const wk = weekKeyOf(new Date(now + 9 * 3600_000).toISOString().slice(0, 10));
  // A fresh State per call (like the app after each poll), so per-State caches only help within one State.
  const fresh = () => Array.from({ length: RUNS + 1 }, () => reduce(rows));
  for (const [label, fn] of [
    ['buildWeekView', (st) => buildWeekView(st, 'A', now)],
    ['bellsLedger', (st) => bellsLedger(st, now)],
    ['dayDetail', (st) => dayDetail(st, addDays(wk, -7), now)]
  ] as [string, (st: State) => unknown][]) {
    const states = fresh();
    time(label, (i) => fn(states[i]));
  }
}
console.log(`compactRows on year ${Y}:`);
time('compactRows', () => compactRows(year3, midweek(D)));

// The app's paths at year 3, with a rev (as live): what a poll, the minute tick and a cold start cost; without and with food.
const now3 = midweek(D);
const iso = (t: number) => new Date(t).toISOString();
const today3 = new Date(now3 + 9 * 3600_000).toISOString().slice(0, 10);
async function appPaths(label: string, rows: SnapshotRows): Promise<void> {
  console.log(`app paths, year ${Y}, ${label} (the cache as the client keeps it):`);
  const first = () => applySnapshot(null, { me: 'A', now: iso(now3), rev: 'bench', rows }, now3);
  time('first fetch → cache', first);
  const cache = first();
  console.log(`  cache: ${count(cache.rows)} rows, ${mb(cache.rows)} MB of JSON`);
  const empty = { metrics: [], events: [] };
  time('empty poll → cache', (i) => applySnapshot(cache, { me: 'A', now: iso(now3 + (i + 1) * 60_000), rev: 'bench', rows: empty }, now3));
  const lastMetric = cache.rows.metrics.at(-1)!;
  const oneRow = (i: number) => ({ metrics: [[iso(now3 + i * 1000 + 1), lastMetric[1], lastMetric[2], lastMetric[3], Number(lastMetric[4]) + i + 1]], events: [] }) as SnapshotRows;
  time('poll + 1 row → view', (i) => {
    const c = applySnapshot(cache, { me: 'A', now: iso(now3 + i * 1000 + 2), rev: 'bench', rows: oneRow(i) }, now3);
    const m = composeModel(c, [], now3);
    return buildWeekView(m.state, m.me, m.now);
  });
  const model = composeModel(cache, [], now3);
  time('minute tick → view', (i) => buildWeekView(model.state, 'A', now3 + (i + 1) * 60_000));
  if (rows.events.some((r) => r[3] === 'food')) {
    // The sheet: open on today (first read of a State's food), then after a poll that brings one more meal.
    // A cold start's rows (fresh objects: nothing parsed yet), each reduced up front.
    const cold = Array.from({ length: RUNS + 1 }, () => reduce(structuredClone(cache.rows), 'bench'));
    time('sheet: foodDay, first', (i) => foodDay(cold[i], 'A', today3));
    const meal = (i: number, after: string): SnapshotRows => {
      const at = Date.parse(after) + 1000; // the record's clock: after every row
      const data = { id: `fbench${String(i).padStart(4, '0')}`, at, d: today3, m: 'l', g: 150, f: { id: 'mext:01088', n: 'ごはん', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0 } };
      return { metrics: [], events: [[iso(at), 'B', `bench-${i}`, 'food', JSON.stringify(data)]] };
    };
    let c = cache;
    foodDay(composeModel(c, [], now3).state, 'A', today3);
    time('sheet: poll + 1 meal', (i) => {
      c = applySnapshot(c, { me: 'A', now: iso(now3 + i * 1000 + 4), rev: 'bench', rows: meal(c.rows.events.length, c.since!) }, now3);
      const st = composeModel(c, [], now3).state;
      foodEntries(st, 'A');
      return foodDay(st, 'A', today3);
    });
  }
  const idb = new IDBFactory();
  configureCache({ indexedDB: idb });
  await timeAsync('saveCache, meta only', async (i) => {
    await saveCache({ ...cache, fetchedAt: now3 + i } as SnapshotCache);
    await cacheWritten();
  });
  // A poll that brought a row: the rows changed (a new rows object), so they are written too.
  let saved = cache;
  await timeAsync('saveCache, + 1 row', async (i) => {
    const r = oneRow(1000 + i + saved.rows.metrics.length);
    saved = { ...saved, rows: { ...saved.rows, metrics: [...saved.rows.metrics, ...r.metrics] }, fetchedAt: now3 + i };
    await saveCache(saved);
    await cacheWritten();
  });
  await timeAsync('cold start → view', async () => {
    configureCache({ indexedDB: idb }); // a new page load: nothing in memory
    const c = (await loadCache())!;
    const m = composeModel(c, [], now3);
    return buildWeekView(m.state, m.me, m.now);
  });
}
await appPaths('no food', year3);
await appPaths('with food', withEvents(year3, food3));

// 体's pace at year 3: both people weighing in each morning (with the scale's lean mass), a goal each, the meal log; a
// fresh State per call (the sheet after a poll), both people's pace and 体重's line.
{
  const days = D, metrics: MetricRow[] = [...year3.metrics];
  for (let i = 0; i < days; i++) {
    const d = addDays(FIRST_DAY, i);
    for (const [p, kg] of [['A', 74 - i / 300], ['B', 58 - i / 500]] as const) {
      metrics.push([jst(d, '07:30'), p, d, 'weight', Math.round((kg + Math.sin(i) * 0.6) * 10) / 10], [jst(d, '07:30'), p, d, 'lean_kg', Math.round(kg * 0.75 * 10) / 10]);
    }
  }
  const goals: EventRow[] = (['A', 'B'] as const).map((p, i) => [jst(FIRST_DAY, '21:00'), p, `bench-goal-${i}`, 'pref', JSON.stringify({ key: 'goalWeight', value: p === 'A' ? 66 : 54 })]);
  const rows = withEvents({ ...year3, metrics }, [...goals, ...food3].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  console.log(`pace, year ${Y}: ${count(rows)} rows`);
  const states = Array.from({ length: RUNS + 1 }, () => reduce(rows));
  time('paceOf + weightLine ×2', (i) => (['A', 'B'] as const).map((p) => [paceOf(states[i], p, now3), weightLine(states[i], p, now3)]));
}
