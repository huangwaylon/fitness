// The record's rows read in `at` order (store.ts): a snapshot's rows since a time, whole or a page at a time, with the
// late rows a poll also gets; the cursor of a page.
import { CURSOR_RE, SNAPSHOT_PAGE_MAX, type EventRow, type MetricRow, type PersonId, type SnapshotRows, type Who } from '../../app/src/lib/contract/api.ts';
import type { Bind, Sql } from './sql.ts';

/** A late row is returned to a poll whose `since` is at most this much after its arrival (the servers' clocks). */
export const LATE_MARGIN_MS = 10_000;
const SEQ_MAX = 9e15;

/** A page's place (contract/api.ts CURSOR_RE): the last row's `at`, its table and its seq. */
export interface Cursor { at: string; t: 'm' | 'e'; seq: number }
/** A cursor from the wire, or undefined when it isn't one. */
export function cursorOf(x: unknown): Cursor | undefined {
  const m = typeof x === 'string' ? CURSOR_RE.exec(x) : null;
  return m ? { at: m[1], t: m[2] as 'm' | 'e', seq: Number(m[3]) } : undefined;
}
export const isPageSize = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= SNAPSHOT_PAGE_MAX;

export type MetricCols = { at: string; person: PersonId; date: string; metric: MetricRow[3]; value: number };
export type EventCols = { at: string; person: Who; id: string; type: EventRow[3]; data: string };

export const METRIC_COLS = 'at, person, date, metric, value';
export const EVENT_COLS = 'at, person, id, type, data';
export const metricRow = (r: MetricCols): MetricRow => [r.at, r.person, r.date, r.metric, r.value];
export const eventRow = (r: EventCols): EventRow => [r.at, r.person, r.id, r.type, r.data];
/** `at`, then `seq`. */
const byAt = (x: { at: string; seq: number }, y: { at: string; seq: number }): number => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.seq - y.seq);

/** Every row after `since` ('' = all), in `at` order: the `at` index, and the late rows that came in after it. */
export function rowsSince(sql: Sql, since: string): SnapshotRows {
  const pick = <T extends Record<string, Bind>>(tab: 'metrics' | 'events', cols: string): (T & { seq: number; at: string })[] => {
    const rows = sql.exec<T & { seq: number; at: string }>(`SELECT seq, ${cols} FROM ${tab} WHERE at > ? ORDER BY at, seq`, since).toArray();
    if (!since) return rows;
    const extra = lateRows<T>(sql, tab, cols, since);
    return extra.length ? [...rows, ...extra].sort(byAt) : rows;
  };
  return { metrics: pick<MetricCols>('metrics', METRIC_COLS).map(metricRow), events: pick<EventCols>('events', EVENT_COLS).map(eventRow) };
}

/** The late rows a poll at `since` also gets: stamped at or before it, arrived after it less LATE_MARGIN_MS; `only` a
 *  further clause and its binds (the money's types: finance.ts rows). */
export function lateRows<T extends Record<string, Bind>>(sql: Sql, tab: 'metrics' | 'events', cols: string, since: string, only?: { where: string; binds: readonly Bind[] }): (T & { seq: number; at: string })[] {
  return sql.exec<T & { seq: number; at: string }>(`SELECT seq, ${cols} FROM ${tab} WHERE late > ? AND at <= ?${only ? ` AND ${only.where}` : ''}`, Date.parse(since) - LATE_MARGIN_MS, since, ...(only?.binds ?? [])).toArray();
}

/** The rows a caller never gets (the guest's: store.ts), skipped by rowsPage as it reads. */
export interface Hide { m: (r: MetricRow) => boolean; e: (r: EventRow) => boolean }

/** A page's one read: both tables' rows after a cursor merged in (at, table, seq) order (metrics first at an `at`),
 *  so it reads the rows it hands out and one more, never a table's `limit` it then leaves (R9c snapshot trim: the
 *  two reads of 2 (limit + 1) rows a page read twice what a whole fetch sent). Binds: the cursor's at twice and the
 *  metrics' seq floor, the same for events, the rows. */
const PAGE_SQL = `SELECT 0 AS k, seq, ${METRIC_COLS}, NULL AS id, NULL AS type, NULL AS data FROM metrics WHERE at >= ? AND (at > ? OR seq > ?)
  UNION ALL SELECT 1, seq, at, person, NULL, NULL, NULL, id, type, data FROM events WHERE at >= ? AND (at > ? OR seq > ?)
  ORDER BY at, k, seq LIMIT ?`;
type PageRow = MetricCols & EventCols & { k: 0 | 1; seq: number };

/**
 * A page of the rows after `since`: the next `limit` in (at, table, seq) order after `after` (null: the first page,
 * which also brings the late rows), with the cursor of its last row when there are more (`next`). The pages together
 * are rowsSince(since); a row written between two pages comes in a later one (its `at` is after every row handed
 * out before), so a phone that applies the pages together has the record as of the last one. Reads limit + 1 rows
 * (PAGE_SQL).
 * `hide`: rows left out and not counted; the read goes on past them (the page's missing rows + 1 at a time) until the
 * page has `limit` rows or the rows end, so `next` is always the last row the page holds (never a hidden row's place)
 * and a run of hidden rows never stalls the paging.
 */
export function rowsPage(sql: Sql, since: string, after: Cursor | null, limit: number, hide?: Hide): { rows: SnapshotRows; next: string | null } {
  let c: Cursor = after ?? { at: since, t: 'e', seq: SEQ_MAX };
  const metrics: (MetricCols & { seq: number })[] = [], events: (EventCols & { seq: number })[] = [];
  let n = 0, last: string | null = null, more: boolean;
  for (;;) {
    // (the rows of one `at` go metrics first, then events: past an event's row none of that `at`'s metrics are left)
    const want = limit - n;
    const rs = sql.exec<PageRow>(PAGE_SQL, c.at, c.at, c.t === 'm' ? c.seq : SEQ_MAX, c.at, c.at, c.t === 'e' ? c.seq : -1, want + 1).toArray();
    let i = 0;
    for (; i < rs.length && n < limit; i++) {
      const r = rs[i];
      c = { at: r.at, t: r.k ? 'e' : 'm', seq: r.seq };
      if (r.k) {
        const e = { seq: r.seq, at: r.at, person: r.person, id: r.id, type: r.type, data: r.data };
        if (hide?.e(eventRow(e))) continue;
        events.push(e);
      } else {
        const m = { seq: r.seq, at: r.at, person: r.person as PersonId, date: r.date, metric: r.metric, value: r.value };
        if (hide?.m(metricRow(m))) continue;
        metrics.push(m);
      }
      last = `${c.at}|${c.t}|${c.seq}`;
      n++;
    }
    // (a read of want + 1 rows may have more past its last)
    more = i < rs.length || rs.length > want;
    if (n >= limit || !more) break;
  }
  if (!after && since) {
    const lm = lateRows<MetricCols>(sql, 'metrics', METRIC_COLS, since).filter((r) => !hide?.m(metricRow(r)));
    const le = lateRows<EventCols>(sql, 'events', EVENT_COLS, since).filter((r) => !hide?.e(eventRow(r)));
    if (lm.length) metrics.push(...lm), metrics.sort(byAt);
    if (le.length) events.push(...le), events.sort(byAt);
  }
  return { rows: { metrics: metrics.map(metricRow), events: events.map(eventRow) }, next: more ? last : null };
}
