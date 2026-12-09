// wrangler.toml: [env.test.vars] replaces [vars] as a whole (wrangler doesn't inherit vars into an env), so a var added
// at the top and not to the test copy's is unset there. Every top-level var is in the test copy's too (its value may
// differ: ARCHIVE_RELEASE, the shed shares).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const toml = readFileSync(`${import.meta.dirname}/../wrangler.toml`, 'utf8');
/** The keys of a [section]'s `KEY = "…"` lines, to the next section. */
const keys = (section: string) => {
  const from = toml.indexOf(`\n[${section}]\n`);
  expect(from, `[${section}]`).toBeGreaterThan(-1);
  const body = toml.slice(from + section.length + 4).split(/\n\[/)[0];
  return [...body.matchAll(/^([A-Z][A-Z0-9_]*) = /gm)].map((m) => m[1]);
};

describe('wrangler.toml vars', () => {
  it('the test copy has every var production has', () => {
    const top = keys('vars'), test = new Set(keys('env.test.vars'));
    expect(top.length).toBeGreaterThan(5);
    expect(top.filter((k) => !test.has(k))).toEqual([]);
  });
});
