// A snowboy (docs/design.md "Snowballs", docs/backend.md#events `snowboy`): one winter day's two snowballs stacked, the
// smaller on top (world/snowball.ts rollAlong `stacked`). The builder's phone sends `{id, d, at, b, h, perfect}`: its
// Tokyo day `d` (one a day: `id` is `sb-<d>`, the record's slot, the latest kept), where it stands, the body's and the
// head's sizes (0–100, the live `roll`'s) and whether it's perfect (NH's: two large balls, the head a little smaller;
// the record checks the verdict). It stands its day and the next three, melting a stage a day (snowboyStage), gone on
// the fourth. Pure and dependency-free but the contract (the relay imports it).
import { isLocalDate } from './api.ts';
import { isInt, only } from './ops.ts';
import { WORLD_X, WORLD_Z } from './layout.ts';
import { dayNum, localDateAt, nextDay, prevDay } from './tokyo.ts';
import type { LocalDate } from '../types.ts';

export interface SnowboyOp {
  id: string;
  d: LocalDate;
  at: [number, number];
  /** The body's size and the head's (0–100, the head never the larger). */
  b: number;
  h: number;
  perfect: boolean;
}

/** The days a snowboy stands (its day's stage 0 to SNOWBOY_DAYS − 1, melting). */
const SNOWBOY_DAYS = 4;
/** The large snowflake's goods id (contract/pocket.ts GOODS). */
export const SNOWFLAKE = 'large-snowflake';

/** A day's snowboy id (its slot). */
export const snowboyId = (d: LocalDate): string => `sb-${d}`;

/** NH's perfect snowboy (spec, the fan rule): both balls at least 85 and the head 80–95 % of the body. */
export const snowboyPerfect = (b: number, h: number): boolean => b >= 85 && h >= 85 && h <= b * 0.95 && h >= b * 0.8;

/** A `snowboy`'s data (exactly its six keys, its day's id, a point on the island, the head no larger, the verdict
 *  right), or null. `now`: the record's clock (its day yesterday to tomorrow; omitted: any day, as the model reads). */
export function snowboyOf(d: Record<string, unknown>, now?: number): SnowboyOp | null {
  if (!only(d, ['id', 'd', 'at', 'b', 'h', 'perfect']) || !isLocalDate(d.d) || d.id !== snowboyId(d.d)) return null;
  if (now !== undefined) {
    const today = localDateAt(now);
    if (d.d > nextDay(today) || d.d < prevDay(today)) return null;
  }
  const at = d.at;
  if (!Array.isArray(at) || at.length !== 2 || !isInt(at[0], ...WORLD_X) || !isInt(at[1], ...WORLD_Z)) return null;
  if (!isInt(d.b, 0, 100) || !isInt(d.h, 0, d.b as number) || d.perfect !== snowboyPerfect(d.b as number, d.h as number)) return null;
  return { id: d.id, d: d.d, at: [at[0], at[1]], b: d.b as number, h: d.h, perfect: d.perfect as boolean };
}

/** Its melting stage on `date` (0 the day it's built … 3), or null: not built yet, or melted away. */
export function snowboyStage(built: LocalDate, date: LocalDate): number | null {
  const n = dayNum(date) - dayNum(built);
  return n >= 0 && n < SNOWBOY_DAYS ? n : null;
}

/** Whether my stack gives me a large snowflake (NH: a perfect snowboy, and the first always): perfect, or no snowboy of
 *  mine on the record before (`mine`: how many). The day's claim (`sf:<me>:b`) keeps it once. */
export const buildGift = (perfect: boolean, mine: number): boolean => perfect || mine === 0;

/** Whether talking to him today may give a large snowflake (NH: a perfect one's, each of the three days after): the
 *  day's claim (`sf:<me>:t`) keeps it once a day a person. */
export const talkGift = (perfect: boolean, stage: number): boolean => perfect && stage >= 1 && stage < SNOWBOY_DAYS;
