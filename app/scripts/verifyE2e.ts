// The pre-push e2e's specs (scripts/verify.ts --push; docs/ops/testing.md "Before you push"): for a push that changes
// app/src/** or app/e2e/**, the spec files it changed or added, then the specs named after its other changed files
// (`fishing3d.ts` → `fishing3d*.spec.ts`, kebab-cased, stems of 4+ characters), each group cheapest first by
// e2e/timings.json, up to BUDGET_MS of test time. verify runs them in logic mode in Chromium and WebKit on mbp3.

/** About 3 minutes of test time (timings.json's Chromium numbers, one project). */
const BUDGET_MS = 180_000;
/** A spec with no timings yet (new): what it's guessed to take. */
const NEW_MS = 30_000;

/** The specs a push changed or added (`files`: its changed files, repo paths) that exist at the pushed commit (`specs`:
 *  its e2e/*.spec.ts, app-relative). The one place a "specs changed since a base" helper would plug in. */
export const changedSpecs = (files: readonly string[], specs: readonly string[]): string[] => {
  const have = new Set(specs);
  return files.filter((f) => /^app\/e2e\/[^/]+\.spec\.ts$/.test(f)).map((f) => f.slice('app/'.length)).filter((s) => have.has(s));
};

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** The specs named after a changed source or e2e helper file: `src/lib/fish/fishing3d.ts` → e2e/fishing3d*.spec.ts. */
export const namedSpecs = (files: readonly string[], specs: readonly string[]): string[] => {
  const out = new Set<string>();
  for (const f of files) {
    if (!/^app\/(src|e2e)\/.+\.(ts|svelte)$/.test(f) || /\.(spec|test)\.ts$/.test(f)) continue;
    const stem = kebab(f.split('/').pop()!.replace(/\..*$/, ''));
    if (stem.length < 4) continue;
    for (const s of specs) if (s.startsWith(`e2e/${stem}`)) out.add(s);
  }
  return [...out];
};

/** A spec's test time (ms) by timings.json (keys `name.spec.ts › title`). */
export const specCost = (timings: Record<string, number>) => {
  const per = new Map<string, number>();
  for (const [k, ms] of Object.entries(timings)) {
    const spec = `e2e/${k.split(' › ')[0]}`;
    per.set(spec, (per.get(spec) ?? 0) + ms);
  }
  return (spec: string) => per.get(spec) ?? NEW_MS;
};

export type E2ePick = { specs: string[]; ms: number; left: string[] };

/**
 * The push's specs: none unless it changed app/src/** or app/e2e/**; the changed ones first, then the named ones, each
 * group cheapest first, while the sum stays within `budget` (the first always taken). `left`: the ones over it.
 */
export function pickSpecs(files: readonly string[], specs: readonly string[], cost: (spec: string) => number, budget = BUDGET_MS): E2ePick {
  if (!files.some((f) => /^app\/(src|e2e)\//.test(f))) return { specs: [], ms: 0, left: [] };
  const changed = changedSpecs(files, specs);
  const named = namedSpecs(files, specs).filter((s) => !changed.includes(s));
  const cheap = (a: string, b: string) => cost(a) - cost(b) || a.localeCompare(b);
  const out: string[] = [];
  const left: string[] = [];
  let ms = 0;
  for (const s of [...changed.sort(cheap), ...named.sort(cheap)]) {
    if (out.length && ms + cost(s) > budget) left.push(s);
    else (out.push(s), (ms += cost(s)));
  }
  return { specs: out, ms, left };
}
