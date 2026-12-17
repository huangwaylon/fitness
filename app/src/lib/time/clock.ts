// Scene clock: the device time, or `?date=YYYY-MM-DDTHH:mm` (Tokyo time; testing seasonal events, the night).
// The preview lasts for this page load only (kept across in-app navigation, never persisted). Test mode only (the dev
// server, a test's browser: ui-state/testMode.ts): on the live site a moved clock would stamp the record's writes (a
// catch, a day row) with another day, so `?date=` and `e2e.date` are the device's time there.
// Every wall-clock reading (sky, season, naps, the host's greeting, the phone clock) goes through jst(): the model's
// days and cutoffs are Tokyo's, so the island agrees with them on a phone set to another zone.
import { localDateAt, parseInstant, ZONE_OFFSET_MS } from './dates.ts';
import { createSubscriber } from 'svelte/reactivity';

let offset: number | null = null;

const stored = (k: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(k);
  } catch {
    return null;
  }
};
/** Whether test mode may switch on: ui-state/testMode.ts testModeAllowed's test (time/ imports no ui-state). */
const testing = (): boolean => import.meta.env.DEV || stored('e2e.testMode') === '1';
/** The e2e's pinned scene clock (`localStorage['e2e.date']`, set by playwright.config.ts for every test; docs/ops/
 *  testing.md "Hermetic"): a `?date=` for a load that has none, so no test reads the real day, hour or seeded sky. A
 *  live phone never sets it. */
const e2eDate = (): string | null => stored('e2e.date');

function init(): number {
  if (offset !== null) return offset;
  offset = 0;
  if (typeof location === 'undefined' || !testing()) return offset;
  const q = new URLSearchParams(location.search).get('date') ?? e2eDate();
  if (q) {
    try {
      offset = parseInstant(q) - Date.now();
    } catch {
      /* not a date: the device time */
    }
  }
  return offset;
}

export function now(): Date {
  return new Date(Date.now() + init());
}

/** Whether a `?date=` preview moved the scene clock off the device's (the real weather's hours are then another day's). */
export const clockMoved = (): boolean => init() !== 0;

type Doc = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/**
 * The timer behind `minuteNow`: `update` as the scene clock's minute changes, but not while the page is hidden (a
 * background tab still fires timers, and nothing is on screen to change): a missed minute updates once on return.
 * Returns the cleanup.
 */
export function minuteTimer(update: () => void, doc: Doc | undefined = globalThis.document): () => void {
  let id: ReturnType<typeof setTimeout>;
  let missed = false;
  const arm = () => {
    const d = now();
    id = setTimeout(() => {
      if (doc?.hidden) missed = true;
      else update();
      arm();
    }, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 20);
  };
  const onVisible = () => {
    if (doc?.hidden || !missed) return;
    missed = false;
    update();
  };
  doc?.addEventListener('visibilitychange', onVisible);
  arm();
  return () => {
    clearTimeout(id);
    doc?.removeEventListener('visibilitychange', onVisible);
  };
}

/** One timer for every clock on screen, while anything reads it. */
const minuteTick = createSubscriber((update) => minuteTimer(update));

/** The scene clock, reactive: an effect or template that reads it re-runs at each new minute (HUD, the panel, the
 *  island's naps, the theme, the store's recompute). */
export function minuteNow(): Date {
  minuteTick();
  return now();
}

/** Tokyo wall-clock fields of an instant (month 1–12, weekday 0 = Sunday). */
interface Jst {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}
export function jst(d: Date = now()): Jst {
  const t = new Date(d.getTime() + ZONE_OFFSET_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(), hour: t.getUTCHours(), minute: t.getUTCMinutes(), weekday: t.getUTCDay() };
}

/** Tokyo `YYYY-MM-DD` of the scene clock. */
export const dayKey = (d = now()): string => localDateAt(d.getTime());
