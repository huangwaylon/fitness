// No island kit look on お金's phone screens: a class its components use that the island's global CSS also styles
// (theme.css's .chip, .btn, .card …) would draw the kit's borders, lips and shadows inside `.fin` (2026-12-08: the
// category chips came out as island chips under theme.css's .chip). Only the scopes fin.css means to meet are allowed.
// The desk (desk/) has its own guard. Pure (reads the sources).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../../..');
const HERE = import.meta.dirname;
/** The global classes お金 uses on purpose: MoneyApp's root scopes (`kit`, `sheet-copy`: the bars' type) and theme.css's
 *  visually hidden text (a control's name). */
const MEANT = new Set(['kit', 'sheet-copy', 'sr-only']);

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return p.endsWith('components/finance') ? [] : cssFiles(p);
    return n.endsWith('.css') ? [p] : [];
  });
}
const globalClasses = new Set(cssFiles(join(SRC, 'lib')).flatMap((f) =>
  [...readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1])));

/** Every class a phone component writes (class="…", class:name), its `{…}` expressions aside. */
function classesIn(src: string): string[] {
  return [...src.matchAll(/\bclass(?::([\w-]+)|="([^"]*)")/g)].flatMap((m) => (m[1] ? [m[1]] : m[2].replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean)));
}

describe('お金’s phone screens draw no island kit', () => {
  const files = readdirSync(HERE).filter((f) => f.endsWith('.svelte'));
  it('reads the phone’s components and the island’s styles', () => {
    expect(files.length).toBeGreaterThan(15);
    expect(globalClasses.has('chip')).toBe(true);
  });
  it('no class of theirs is one the island’s global CSS styles, but the scopes meant', () => {
    const leaks = files.flatMap((f) => classesIn(readFileSync(join(HERE, f), 'utf8')).filter((c) => globalClasses.has(c) && !MEANT.has(c)).map((c) => `${f}: .${c}`));
    expect(leaks).toEqual([]);
  });
});
