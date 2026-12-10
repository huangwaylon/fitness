// お金's アクセントカラー (docs/finance.md "The phone"): one of five presets per device in localStorage (DEVICE.moneyAccent,
// shared by the island's sheet and /money where they share storage), carried as `data-fin-accent` on each `.fin` root
// and the desk's, where fin-palette.css redefines --accent, --accent-hover and --accent-wash only.
import { DEVICE, localKV, readRaw, writeRaw } from '#lib/sync/storage.ts';

/** The presets, in swatch order; indigo (藍) is the default. */
export const ACCENTS = ['indigo', 'pine', 'teal', 'plum', 'sepia'] as const;
export type Accent = (typeof ACCENTS)[number];
/** @internal (exported for the tests) */
export const DEFAULT_ACCENT: Accent = 'indigo';
const ACCENT_KEY = DEVICE.moneyAccent;

const isAccent = (v: unknown): v is Accent => ACCENTS.includes(v as Accent);

function read(): Accent {
  const v = readRaw(localKV(), ACCENT_KEY);
  return isAccent(v) ? v : DEFAULT_ACCENT;
}

export const finAccent = $state<{ current: Accent }>({ current: read() });

/** An unknown name falls back to the default rather than being stored. */
export function setAccent(name: string): void {
  const next = isAccent(name) ? name : DEFAULT_ACCENT;
  finAccent.current = next;
  // (private mode: this visit only)
  writeRaw(localKV(), ACCENT_KEY, next);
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
