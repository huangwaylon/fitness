// WCAG 2 contrast for the tests that check a palette (styles/contrast.test, components/finance/fin.test): sRGB hex in.

/** '#rrggbb' → [r, g, b] 0–255. */
export const hex = (h: string): number[] => h.slice(1).match(/../g)!.map((x) => parseInt(x, 16));

/** sRGB hex → relative luminance. */
function lum(h: string): number {
  const c = hex(h).map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** The contrast ratio of two colours (1–21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** `c` at `pct` (0–1) over `ground`, as color-mix(in srgb) draws it. */
export const over = (c: string, ground: string, pct: number): string =>
  '#' + hex(c).map((v, i) => Math.round(v * pct + hex(ground)[i] * (1 - pct)).toString(16).padStart(2, '0')).join('');
