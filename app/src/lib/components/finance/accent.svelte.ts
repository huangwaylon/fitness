// お金's アクセントカラー (the old app's lib/theme.js): one of five presets, a per-device preference kept in localStorage
// (`island.money.accent`: the island's sheet and the /money app read the same one where they share storage; the home
// screen's app has its own). Each `.fin` root (MoneyView, FinSheet) carries it as `data-fin-accent`, where fin.css's
// presets redefine --accent, --accent-hover and --accent-wash and nothing else: the island around it never changes.

/** The presets, in swatch order; indigo (藍) is the default. */
export const ACCENTS = ['indigo', 'pine', 'teal', 'plum', 'sepia'] as const;
export type Accent = (typeof ACCENTS)[number];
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
