// This build's line (ui/AppVersion.svelte, the menu's foot and the /money app's 設定): its commit's time in Tokyo, made
// at build time (vite.config.ts `__APP_TIME__`: deterministic per commit), and its commit for VoiceOver. Pure.
import { ZONE_OFFSET_MS } from '#lib/time/dates.ts';

/** An instant (epoch ms) in Tokyo, short: `12/10 14:03`. */
export function stampOf(ms: number): string {
  const d = new Date(ms + ZONE_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0'), mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hh}:${mm}`;
}

/** A build's commit (its version `2026-12-10.9c9b67b`'s part after the date). */
export const shaOf = (version: string): string => version.slice(version.lastIndexOf('.') + 1);
