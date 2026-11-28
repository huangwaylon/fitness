// お金's palette (fin.css: the old app's tokens.css values and its five アクセントカラー presets) reads: every text
// on the ground it sits on at 4.5:1, every control's edge and graphic at 3:1, for each preset; and the presets are the
// swatch list's, in its order (accent.svelte.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast } from '#lib/styles/wcag.ts';
import { ACCENTS, DEFAULT_ACCENT } from './accent.svelte.ts';

const css = readFileSync(join(import.meta.dirname, 'fin.css'), 'utf8');
const root = css.slice(css.indexOf('.fin {'), css.indexOf('}', css.indexOf('.fin {')));
/** A colour token's hex in the `.fin` block. */
const tok = (name: string): string => root.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`))![1];
/** Each preset's three values, as fin.css writes them. */
const presets = Object.fromEntries(
  [...css.matchAll(/\.fin\[data-fin-accent='(\w+)'\], \.fin \[data-fin-swatch='\1'\] \{ --accent: (#[0-9a-f]{6}); --accent-hover: (#[0-9a-f]{6}); --accent-wash: (#[0-9a-f]{6}); \}/g)].map(
    (m) => [m[1], { accent: m[2], hover: m[3], wash: m[4] }],
  ),
);

describe('お金’s palette', () => {
  it('has the old app’s five presets in its swatch order, indigo the default and the base', () => {
    expect(Object.keys(presets)).toEqual([...ACCENTS]);
    expect(DEFAULT_ACCENT).toBe('indigo');
    expect(presets.indigo.accent).toBe(tok('--accent'));
    expect(presets.indigo.wash).toBe(tok('--accent-wash'));
  });

  it('reads at 4.5:1: each ink on the page, the cards and the sheets; the soft inks on the sunken fills; danger', () => {
    for (const ground of ['--bg', '--f-surface']) {
      for (const ink of ['--ink', '--ink-2', '--ink-3', '--danger']) expect(contrast(tok(ink), tok(ground)), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const ink of ['--ink', '--ink-2']) expect(contrast(tok(ink), tok('--sunken')), `${ink} on --sunken`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok('--danger-text'), tok('--danger'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok('--danger-text'), tok('--danger-hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it('holds 3:1 for a control’s edge, the empty state’s glyph and the danger line', () => {
    expect(contrast(tok('--line-input'), tok('--f-surface'))).toBeGreaterThanOrEqual(3);
    expect(contrast(tok('--ink-3'), tok('--sunken'))).toBeGreaterThanOrEqual(3);
    expect(contrast(tok('--danger'), tok('--sunken'))).toBeGreaterThanOrEqual(3);
  });

  for (const name of ACCENTS) {
    it(`${name}: white on the fill (and pressed) at 4.5:1, the inks on its wash, the accent as a line or glyph at 3:1`, () => {
      const p = presets[name];
      expect(contrast(tok('--accent-text'), p.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tok('--accent-text'), p.hover)).toBeGreaterThanOrEqual(4.5);
      // a settlement's row: its title and amount in ink, its meta in ink-2 (never ink-3 on the wash)
      for (const ink of ['--ink', '--ink-2']) expect(contrast(tok(ink), p.wash), `${ink} on the wash`).toBeGreaterThanOrEqual(4.5);
      // the focus ring, ✓ (record), the settled dot, the swatch's disc, the meter on its track
      for (const ground of ['--bg', '--f-surface', '--sunken']) expect(contrast(p.accent, tok(ground)), `on ${ground}`).toBeGreaterThanOrEqual(3);
      expect(contrast(p.accent, p.wash)).toBeGreaterThanOrEqual(3);
    });
  }
});
