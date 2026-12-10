// This phone's small per-day records of the island (sync/storage.ts SCENE): a record of a Tokyo date reads blank on any
// other day, so a new day starts fresh with nothing to clean up. Losing one only replays a flourish.
import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';

/** A record kept for one day under `key`: `read(date)` (blank on another day; a field kept in another shape than the
 *  blank's, a broken or an older build's, reads as the blank's) and `patch(date, fields)` (the blank's fields only: an
 *  older build's others are dropped). */
export function dayRecord<T extends object>(key: string, blank: T) {
  const keys = Object.keys(blank) as (keyof T)[];
  const sameKind = (a: unknown, b: unknown) => (Array.isArray(b) ? Array.isArray(a) : typeof a === typeof b);
  const read = (date: string): T & { date: string } => {
    const d = readJson<Partial<T> & { date?: string }>(localKV(), key);
    const out: T = { ...blank };
    if (d && d.date === date) for (const k of keys) if (sameKind(d[k], blank[k])) out[k] = d[k] as T[keyof T];
    return { ...out, date };
  };
  return { read, patch: (date: string, p: Partial<T>): void => void writeJson(localKV(), key, { ...read(date), ...p }) };
}
