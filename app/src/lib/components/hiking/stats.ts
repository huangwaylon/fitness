// A trail's figures for ui/StatStrip (the list's cards, a trail's peek): 距離 · 標高差 · 時間 (· 難易度), in the phone's
// km / mi and the reader's locale; a figure a registered hike lacks, a dash.
import type { IconName } from '../ui/Icon.svelte';
import type { Locale } from '#lib/i18n/index.ts';
import type { Trail } from '#lib/hiking/types.ts';
import { DIFF, S, fmtTime } from '#lib/hiking/strings.ts';
import { pick } from '#lib/i18n/pair.ts';
import { kmParts, mParts } from '#lib/units.ts';

type Cell = { icon?: IconName; value: string; unit?: string; label: string };

export function trailStats(t: Trail, l: Locale, diff = false): Cell[] {
  const cells: Cell[] = [
    { icon: 'distance', label: pick(S.statDist, l), ...(t.lengthKm ? kmParts(t.lengthKm) : { value: '—' }) },
    { icon: 'mountain', label: pick(S.statGain, l), ...(t.gainM || !t.user ? mParts(t.gainM) : { value: '—' }) },
    { icon: 'clock', label: pick(S.statTime, l), value: t.time ? fmtTime(t.time, l) : '—' }
  ];
  if (diff) cells.push({ label: pick(S.statDiff, l), value: pick(DIFF[t.diff], l) });
  return cells;
}
