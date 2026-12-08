// The main catalog's split (i18n/island.ts): ja.json / en.json hold exactly the strings a bare page can show (お金,
// 共有リンク, ジム: what their modules name, statically or in a chunk they load, and the root layout's, the error page's
// and hooks.client's), so their first load carries no island copy; island.ja.json / island.en.json the rest, merged in
// by the island's shell. A key a bare page names left in the island's part would show raw there.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import ja from './ja.json';
import en from './en.json';
import jaIsland from './island.ja.json';
import enIsland from './island.en.json';

const SRC = join(import.meta.dirname, '..', '..');
/** The bare pages, the friends' viewer (src/pub: the main catalog without the island's) and what every page loads before
 *  its own (the root layout, the error page, the client hooks). */
const ENTRIES = ['routes/money/+page.svelte', 'routes/gym/+page.svelte', 'pub/main.ts', 'routes/+layout.svelte', 'routes/+layout.ts', 'routes/+error.svelte', 'hooks.client.ts'];
/** Imported only on the island's routes (the layout's: its shell, and +layout.ts's and hooks.client's island-only chunks): static imports only. */
const STATIC_ONLY = /^(routes\/\+layout\.(ts|svelte)|hooks\.client\.ts)$/;
const STATIC = /^\s*import\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
const ANY = /(?:^\s*import\s+(?!type\b)(?:[^'";]*?\s+from\s+)?|import\(\s*)['"]([^'"]+)['"]/gm;

function resolveFrom(from: string, spec: string): string | null {
  const p = spec.startsWith('#lib/') ? join(SRC, 'lib', spec.slice(5)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  return p && [p, `${p}.ts`].find((c) => existsSync(c) && /\.(ts|svelte)$/.test(c)) || null;
}
/** The modules a bare page can run: its own, statically or in a chunk it loads. */
function bareModules(): string[] {
  const seen = new Set(ENTRIES.map((e) => join(SRC, e)));
  const queue = [...seen];
  while (queue.length) {
    const f = queue.shift()!;
    if (f.endsWith('/routes/AppShell.svelte')) continue;
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(STATIC_ONLY.test(relative(SRC, f)) ? STATIC : ANY)) {
      const r = resolveFrom(f, m[1]);
      if (r && !seen.has(r)) (seen.add(r), queue.push(r));
    }
  }
  return [...seen].filter((f) => !f.endsWith('/routes/AppShell.svelte'));
}

describe('the main catalog’s split', () => {
  const code = bareModules().map((f) => readFileSync(f, 'utf8')).join('\n');
  const literals = new Set([...code.matchAll(/(['"`])([\w.:/-]+)\1/g)].map((m) => m[2]));
  const prefixes = [...code.matchAll(/`([\w.:/-]+)\$\{/g), ...code.matchAll(/['"]([\w.:/-]+)['"]\s*\+/g), ...code.matchAll(/"([\w.:/#-]+)\{/g)].map((m) => m[1]);
  const covers = (p: string, key: string) => key.startsWith(p) && (p.endsWith('.') || key[p.length] === '.');
  const named = (k: string) => literals.has(k) || prefixes.some((p) => covers(p, k));

  it('every key a bare page names is in ja.json / en.json, never only the island’s part', () => {
    expect(Object.keys(jaIsland).filter(named)).toEqual([]);
  });
  it('ja.json / en.json hold only what a bare page names (the rest is the island’s: island.ja.json)', () => {
    expect(Object.keys(ja).filter((k) => !named(k))).toEqual([]);
  });
  it('each part has the same keys in both languages, and none in both parts', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
    expect(Object.keys(enIsland).sort()).toEqual(Object.keys(jaIsland).sort());
    expect(Object.keys(ja).filter((k) => k in jaIsland)).toEqual([]);
  });
  it('the island’s shell merges them in, and the layout first for an English phone', () => {
    expect(readFileSync(join(SRC, 'routes/AppShell.svelte'), 'utf8')).toContain("import '#lib/i18n/island.ts';");
    expect(readFileSync(join(SRC, 'routes/+layout.ts'), 'utf8')).toContain("import('#lib/i18n/island.ts')");
  });
});
