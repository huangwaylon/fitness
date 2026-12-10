// What this phone opens (DECISIONS L4, track C §7 #2): each feature's openings by Tokyo day, the last USE_DAYS kept on
// this phone only (DEVICE.featureUse: never synced or sent), so the quiet moment after a launch makes ready this
// phone's own most used, not every sheet (island/sheetChunks.ts prefetchSheets: B's ごはん and shop, A's ボット and
// 英語), and a feature the phone never opens costs it nothing: a rare one isn't precached (vite.config.ts
// feature-names) and is fetched only on its first opening. Counted where a sheet opens (ui/Sheet.svelte, its usage
// id) and where a room page mounts (routes/shop).
import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
import { tokyoDayNum } from '#lib/contract/live-protocol.ts';
import { version } from '$app/env';

/** The days whose openings count. */
export const USE_DAYS = 14;
/** The features made ready at a launch's quiet moment: this phone's most opened. */
const TOP_N = 3;

type Uses = Record<string, Record<string, number>>;

const read = (): Uses => {
  const u = readJson<Uses>(localKV(), DEVICE.featureUse);
  return u && typeof u === 'object' ? u : {};
};

/** A feature opened now (its id: a sheet's usage id, `shop`); days past USE_DAYS dropped as it's written. Never in the
 *  friends' viewer (pub/shims.ts version `pub`), which keeps nothing on their phones. */
export function noteUse(id: string, now = Date.now()): void {
  if (version === 'pub') return;
  const u = read(), day = tokyoDayNum(now);
  const mine = (u[id] ??= {});
  mine[day] = (mine[day] ?? 0) + 1;
  writeJson(localKV(), DEVICE.featureUse, prune(u, day));
}

/** Only the last USE_DAYS days' counts, and only the features with one. Pure. */
function prune(u: Uses, today: number): Uses {
  const out: Uses = {};
  for (const [id, days] of Object.entries(u)) {
    const kept = Object.fromEntries(Object.entries(days).filter(([d, n]) => today - Number(d) < USE_DAYS && typeof n === 'number' && n > 0));
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}

/** Of `ids`, the ones this phone opened in the last USE_DAYS, most opened first (on a tie, the most recent day), at
 *  most `n`. */
export function topUses(ids: readonly string[], n = TOP_N, now = Date.now()): string[] {
  const today = tokyoDayNum(now), u = prune(read(), today);
  const sum = (id: string) => Object.values(u[id] ?? {}).reduce((a, b) => a + b, 0);
  const last = (id: string) => Math.max(-1, ...Object.keys(u[id] ?? {}).map(Number));
  return ids.filter((id) => sum(id) > 0).sort((a, b) => sum(b) - sum(a) || last(b) - last(a)).slice(0, n);
}

/** Whether this phone opened `id` in the last USE_DAYS. */
export const usedLately = (id: string, now = Date.now()): boolean => topUses([id], 1, now).length > 0;
