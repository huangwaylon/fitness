// お金's palette (fin-palette.css: the old app's tokens.css values and its five アクセントカラー presets, shared by the
// phone's page and the desk) reads: every text on the ground it sits on at 4.5:1, every control's edge and graphic at
// 3:1, for each preset, on the phone (fin.css) and on the desk (desk/*.svelte); and the presets are the swatch list's, in
// its order (accent.svelte.ts).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast } from '#lib/styles/wcag.fixture.ts';
import { ACCENTS, DEFAULT_ACCENT } from './accent.svelte.ts';

const css = readFileSync(join(import.meta.dirname, 'fin-palette.css'), 'utf8');
const head = '.fin, .fin-palette {';
const root = css.slice(css.indexOf(head), css.indexOf('}', css.indexOf(head)));
/** A colour token's hex in the palette's block. */
const tok = (name: string): string => root.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`))![1];
/** Each preset's three values, as fin-palette.css writes them. */
const presets = Object.fromEntries(
  [...css.matchAll(/:is\(\.fin, \.fin-palette\)\[data-fin-accent='(\w+)'\], \[data-fin-swatch='\1'\] \{ --accent: (#[0-9a-f]{6}); --accent-hover: (#[0-9a-f]{6}); --accent-wash: (#[0-9a-f]{6}); \}/g)].map(
    (m) => [m[1], { accent: m[2], hover: m[3], wash: m[4] }],
  ),
);
const at = (min: number, fg: string, bg: string, what: string) => expect(contrast(fg, bg), what).toBeGreaterThanOrEqual(min);

describe('お金’s palette', () => {
  it('has the old app’s five presets in its swatch order, indigo the default and the base', () => {
    expect(Object.keys(presets)).toEqual([...ACCENTS]);
    expect(DEFAULT_ACCENT).toBe('indigo');
    expect(presets.indigo.accent).toBe(tok('--accent'));
    expect(presets.indigo.wash).toBe(tok('--accent-wash'));
  });

  it('reads at 4.5:1: each ink on the page, the cards and the sheets; the soft inks on the sunken fills; danger', () => {
    for (const ground of ['--bg', '--f-surface']) {
      for (const ink of ['--ink', '--ink-2', '--ink-3', '--danger']) at(4.5, tok(ink), tok(ground), `${ink} on ${ground}`);
    }
    for (const ink of ['--ink', '--ink-2']) at(4.5, tok(ink), tok('--sunken'), `${ink} on --sunken`);
    at(4.5, tok('--danger-text'), tok('--danger'), 'white on danger');
    at(4.5, tok('--danger-text'), tok('--danger-hover'), 'white on danger, pressed');
  });

  it('holds 3:1 for a control’s edge, the empty state’s glyph and the danger line', () => {
    at(3, tok('--line-input'), tok('--f-surface'), 'a control’s edge on a card');
    at(3, tok('--ink-3'), tok('--sunken'), 'the empty glyph');
    at(3, tok('--danger'), tok('--sunken'), 'the notice’s line');
  });

  for (const name of ACCENTS) {
    it(`${name}: white on the fill (and pressed) at 4.5:1, the inks on its wash, the accent as a line or glyph at 3:1`, () => {
      const p = presets[name];
      at(4.5, tok('--accent-text'), p.accent, 'white on the accent');
      at(4.5, tok('--accent-text'), p.hover, 'white on the accent, pressed');
      // a settlement's row: its title and amount in ink, its meta in ink-2 (never ink-3 on the wash)
      for (const ink of ['--ink', '--ink-2']) at(4.5, tok(ink), p.wash, `${ink} on the wash`);
      // the focus ring, ✓ (record), the settled dot, the swatch's disc, the meter on its track
      for (const ground of ['--bg', '--f-surface', '--sunken']) at(3, p.accent, tok(ground), `on ${ground}`);
      at(3, p.accent, p.wash, 'on the wash');
    });
  }
});

describe('the desk (お金の管理) in the same palette', () => {
  const dir = join(import.meta.dirname, 'desk');
  const sources = readdirSync(dir).filter((f) => f.endsWith('.svelte')).map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const);
  // where the desk draws: the ground (header, filters, the table's head and totals), white (rows, panels, dialogs, the
  // drawer, menus), the sunken fill (a row under the mouse or waiting, 支出's pill, the preview's balance), the accent's
  // wash (a chosen row, the bulk bar, the month this is)
  const grounds = ['--bg', '--f-surface', '--sunken'];

  it('draws in fin-palette.css’s tokens only: no fitness palette colour, no literal colour', () => {
    for (const [f, src] of sources) {
      const style = src.slice(src.indexOf('<style>'));
      expect(style, f).not.toMatch(/var\(--(c-|person-|hl\b|coral-text\)|leaf-text\)|ok-bg|warn-soft|sky-text|text-soft\)|sh-float\)|focus\))/);
      expect(style, f).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
    }
    expect(sources.find(([f]) => f === 'DeskApp.svelte')![1]).toMatch(/class="desk fin-palette" data-fin-accent=\{finAccent\.current\}/);
  });

  it('control edges (--ink-4) hold 3:1 on the ground, white and the sunken fill; inks, danger and the ground’s soft ink 4.5:1', () => {
    for (const g of grounds) {
      at(3, tok('--ink-4'), tok(g), `a control’s edge on ${g}`);
      for (const ink of ['--ink', '--ink-2', '--danger']) at(4.5, tok(ink), tok(g), `${ink} on ${g}`);
    }
    // a column head, a panel's small heading, a menu's note: ink-3 only on the ground and white
    for (const g of ['--bg', '--f-surface']) at(4.5, tok('--ink-3'), tok(g), `--ink-3 on ${g}`);
    // the live badge's dots: away (danger), waiting (ink-3)
    at(3, tok('--danger'), tok('--bg'), 'the away dot');
    at(3, tok('--ink-3'), tok('--bg'), 'the waiting dot');
  });

  for (const name of ACCENTS) {
    it(`${name}: a chosen row, the bulk bar, 精算 and the recorded month on the wash; the pressed tab and 保存 in white`, () => {
      const p = presets[name];
      // a chosen row's cells, its 削除 tag, the bulk bar's words; 精算's pill, a recorded month, 作成 in the accent
      for (const fg of [tok('--ink'), tok('--ink-2'), tok('--danger'), p.accent]) at(4.5, fg, p.wash, `${fg} on the wash`);
      // the bulk bar's controls and the focus ring there
      at(3, tok('--ink-4'), p.wash, 'a control’s edge on the wash');
      // the focus ring, the bulk bar's edge, a cell's editor, a ticked box, the live dot, on every ground
      for (const g of grounds) at(3, p.accent, tok(g), `the accent on ${g}`);
      // a pressed tab, 保存, a chosen メモ chip (and the hover's darker fill)
      at(4.5, tok('--accent-text'), p.accent, 'white on the accent');
      at(4.5, tok('--accent-text'), p.hover, 'white on the accent, hovered');
    });
  }
});
