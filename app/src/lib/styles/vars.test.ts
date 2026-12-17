// Every `var(--x)` with no fallback names a custom property that something in src/ defines: a declaration
// (`--x: …` in tokens.css, a <style>, a style="" or a style string in script), `style:--x`, `setProperty('--x')` or
// `@property --x`. An undefined one makes the whole declaration invalid at computed time: `animation: shift 150ms
// var(--ease)` draws no animation at all (review 11/13 B1), a mask or z-index silently drops (B2).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(css|svelte|ts|js)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

it('every var(--x) without a fallback is defined somewhere in src/', () => {
  const defined = new Set<string>();
  const uses: { at: string; name: string }[] = [];
  for (const f of files(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/(--[\w-]+)['"`]?\s*:/g)) defined.add(m[1]);
    for (const m of s.matchAll(/(?:setProperty\(\s*|style:|@property\s+)['"`]?(--[\w-]+)/g)) defined.add(m[1]);
    for (const m of s.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
      uses.push({ at: `${relative(SRC, f)}:${s.slice(0, m.index).split('\n').length}`, name: m[1] });
    }
  }
  expect(uses.length).toBeGreaterThan(1000);
  expect(uses.filter((u) => !defined.has(u.name)).map((u) => `${u.at} ${u.name}`)).toEqual([]);
});

// お金's palette (finance/fin-palette.css) is scoped to `.fin` / `.fin-palette`: one of its own names read outside
// お金's files always draws its fallback (the kit's grabber and the calendar's name search did, review UIK-06). The
// toast and the version line are drawn inside お金 too: its look there, their fallback the kit's.
it('お金’s own palette names are read only inside お金', () => {
  const all = files(SRC).map((f) => ({ f: relative(SRC, f), s: readFileSync(f, 'utf8') }));
  const fin = (f: string) => /^(lib\/components\/finance|routes\/money)\/|^lib\/components\/ui\/(Toast|AppVersion)\.svelte$/.test(f);
  const palette = readFileSync(join(SRC, 'lib/components/finance/fin-palette.css'), 'utf8');
  const elsewhere = new Set(all.filter((x) => !fin(x.f)).flatMap((x) => [...x.s.matchAll(/(--[\w-]+)['"`]?\s*:/g)].map((m) => m[1])));
  const own = new Set([...palette.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]).filter((n) => !elsewhere.has(n)));
  expect(own.size).toBeGreaterThan(5);
  const leaks = all.filter((x) => !fin(x.f)).flatMap((x) => [...x.s.matchAll(/var\(\s*(--[\w-]+)/g)].filter((m) => own.has(m[1])).map((m) => `${x.f} ${m[1]}`));
  expect(leaks).toEqual([]);
});
