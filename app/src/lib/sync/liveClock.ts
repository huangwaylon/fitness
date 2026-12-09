// The relay's clock as the live socket measures it (docs/backend.md#live-relay): the best of a few pings' offsets, kept
// on the phone across reloads so what it stamps before the first welcome is on the relay's clock too.
import { LIVE, localKV, readJson, writeJson } from './storage.ts';

/** The kept clock offset is rewritten when it moved this much (ms), or its measure is this old; one further off than a
 *  day is no offset, and one measured over OFFSET_TTL_MS ago (or "later" than now: the device's clock was set back
 *  since) is trusted no more. */
const OFFSET_KEEP_MS = 50;
const OFFSET_REFRESH_MS = 30 * 60_000;
const OFFSET_MAX_MS = 86_400_000;
const OFFSET_TTL_MS = 6 * 3_600_000;

/** The best clock offset from (rtt, offset) samples: the shortest round trip's. */
export function bestOffset(samples: readonly { rtt: number; off: number }[]): number {
  let best: { rtt: number; off: number } | null = null;
  for (const s of samples) if (!best || s.rtt < best.rtt) best = s;
  return best ? best.off : 0;
}

/** The relay's clock less the device's as last measured on this phone (localStorage `island.liveOffset` = `{off, at}`:
 *  `at` the device's clock when measured) while it's fresh, else 0; `keep(off)` writes a new one (only when it moved
 *  OFFSET_KEEP_MS or its measure is OFFSET_REFRESH_MS old). */
export function keptOffset(): { off: number; keep(off: number): void } {
  const now = Date.now();
  const o = readJson<{ off?: unknown; at?: unknown }>(localKV(), LIVE.offset);
  const ok = o && typeof o.off === 'number' && Number.isFinite(o.off) && Math.abs(o.off) < OFFSET_MAX_MS && typeof o.at === 'number' && o.at <= now && now - o.at < OFFSET_TTL_MS;
  let saved = ok ? (o.off as number) : 0, savedAt = ok ? (o.at as number) : 0;
  return {
    off: saved,
    keep(off) {
      const t = Date.now();
      if (Math.abs(off - saved) < OFFSET_KEEP_MS && t >= savedAt && t - savedAt < OFFSET_REFRESH_MS) return;
      saved = off;
      savedAt = t;
      writeJson(localKV(), LIVE.offset, { off: Math.round(off), at: t });
    }
  };
}
