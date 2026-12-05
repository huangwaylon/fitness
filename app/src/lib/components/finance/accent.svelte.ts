// お金's アクセントカラー (the old app's lib/theme.js): one of five presets, a per-device preference kept in localStorage
// (`island.money.accent`: the island's sheet and the /money app read the same one where they share storage; the home
// screen's app has its own). Each `.fin` root (MoneyView, FinSheet) and the desk's carry it as `data-fin-accent`, where
// fin-palette.css's presets redefine --accent, --accent-hover and --accent-wash and nothing else: the island around it
// never changes. The desk offers the same swatches in its 設定 and follows a change made in another tab.

/** The presets, in swatch order; indigo (藍) is the default. */
export const ACCENTS = ['indigo', 'pine', 'teal', 'plum', 'sepia'] as const;
export type Accent = (typeof ACCENTS)[number];
/** @internal (exported for the tests) */
export const DEFAULT_ACCENT: Accent = 'indigo';
const ACCENT_KEY = 'island.money.accent';

const isAccent = (v: unknown): v is Accent => ACCENTS.includes(v as Accent);

function read(): Accent {
  try {
    const v = globalThis.localStorage?.getItem(ACCENT_KEY);
    return isAccent(v) ? v : DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

export const finAccent = $state<{ current: Accent }>({ current: read() });

/** An unknown name falls back to the default rather than being stored. */
export function setAccent(name: string): void {
  const next = isAccent(name) ? name : DEFAULT_ACCENT;
  finAccent.current = next;
  try {
    localStorage.setItem(ACCENT_KEY, next);
  } catch {
    /* private mode: this visit only */
  }
}

/** Follows a change made in another tab of this browser (the phone view's 設定 in one, the desk in another); the
 *  returned function stops. */
export function followAccent(): () => void {
  const on = (e: StorageEvent) => {
    if (e.key === ACCENT_KEY) finAccent.current = read();
  };
  addEventListener('storage', on);
  return () => removeEventListener('storage', on);
}
