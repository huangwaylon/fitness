// NH's Frozen series as a perfect snowboy's reward (docs/design.md "Snowballs"). NH gives its builder a Frozen DIY
// recipe; we have no crafting, so each perfect snowboy on the record (contract/snow.ts, the verdict the record checks)
// gives its builder the next Frozen piece they don't have yet, in NH's series order, as one of their finds in もようがえ
// (from the snowboy's day, like items.ts GIFTS). Nothing new is written: the pieces are a fold of the `snowboy` rows and
// the builder's buys (no balloon brings one: none has a ずかん id), so it's the same on every phone and the guest's too. All the
// series' pieces have models already (more.json); its rug, wallpaper and floors are free in もようがえ, so only the
// furniture is given. Kept apart from items.ts so the island's snowball chunk doesn't load the catalogue.
import type { SnowboyOp } from '#lib/contract/snow.ts';
import type { LocalDate, Who } from '#lib/types.ts';
import { dateMs, ZONE_OFFSET_MS } from '#lib/time/dates.ts';

/** The Frozen series' furniture in NH's order (nookipedia.com/wiki/Frozen_Series): the arch, bed, chair, counter,
 *  mini snowperson, partition, pillar, sculpture, table, frozen-treat set, tree and three-tiered snowperson. */
export const FROZEN: readonly string[] = ['f3499', 'f3502', 'f3503', 'f3505', 'f743', 'f3498', 'f3500', 'f3501', 'f3497', 'f4279', 'f3504', 'f5337'];

/** `who`'s Frozen pieces (null: the island's, anyone's snowboys: the pieces shared from SHARED_FROM), each with its
 *  day's start (Tokyo 00:00, ms): one for each of their perfect snowboys (a day's last row is it) before day `before`,
 *  the first of FROZEN neither in `owned` (the room codes had: the buys) nor given already. None once the whole series
 *  is had (NH: the snowflake only). */
export function frozenGifts(snowboys: readonly (SnowboyOp & { who: Who })[], who: Who | null, owned: ReadonlySet<string>, before: LocalDate = '9999-12-31'): [string, number][] {
  const last = new Map<LocalDate, SnowboyOp & { who: Who }>();
  for (const r of snowboys) last.set(r.d, r);
  const out: [string, number][] = [], given = new Set<string>();
  for (const d of [...last.keys()].sort()) {
    const r = last.get(d)!;
    if (d >= before || !r.perfect || (who !== null && r.who !== who)) continue;
    const c = FROZEN.find((x) => !owned.has(x) && !given.has(x));
    if (!c) break;
    given.add(c);
    out.push([c, dateMs(d) - ZONE_OFFSET_MS]);
  }
  return out;
}

/** The Frozen piece `who`'s perfect snowboy `op` gives (frozenGifts with it on the record), or null; `shared` (from
 *  SHARED_FROM): the island's next, whoever built the ones before (`owned` the island's). */
export function frozenOn(snowboys: readonly (SnowboyOp & { who: Who })[], who: Who, owned: ReadonlySet<string>, op: SnowboyOp, shared = false): string | null {
  const at = dateMs(op.d) - ZONE_OFFSET_MS;
  return frozenGifts([...snowboys, { ...op, who }], shared ? null : who, owned).find(([, t]) => t === at)?.[0] ?? null;
}
