// The model tests' rows (contract/api.ts EventRow, MetricRow) and Tokyo times, written once for every test.
import type { EventRow, MetricRow } from '#lib/contract/api.ts';
import type { PersonId, Who } from '#lib/types.ts';

/** A Tokyo wall-clock time on `date` as the rows' ISO instant. */
export const jst = (date: string, hm = '12:00'): string => new Date(`${date}T${hm}:00+09:00`).toISOString();
/** The same, in ms. */
export const jstMs = (date: string, hm = '12:00'): number => Date.parse(jst(date, hm));

/** An event row builder with its own id counter (`prefix` + 1, 2…, unless an id is given). */
export function events(prefix = 'e') {
  let n = 0;
  return (at: string, person: Who, type: string, data: object | string, id = `${prefix}${++n}`): EventRow =>
    [at, person, id, type as EventRow[3], typeof data === 'string' ? data : JSON.stringify(data)];
}

/** A metric row. */
export const metric = (at: string, person: PersonId, date: string, m: MetricRow[3], v: number): MetricRow => [at, person, date, m, v];
