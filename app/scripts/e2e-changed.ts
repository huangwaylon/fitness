// The e2e spec files a change touched (docs/ops/testing.md "The gate"): the gate runs each of their tests 3× unretried
// (playwright.config.ts E2E_X3), on top of the whole logic tier; over MAX_CHANGED (a sweep) none, as the tier runs them
// once anyway. Locally `npm run e2e:ci-like -- --changed` runs them 5×.
//
//   node scripts/e2e-changed.ts <base>          what this branch changed since it left <base> (three-dot), the working
//                                               tree too: one e2e/… path a line
//   node scripts/e2e-changed.ts --range <a> <b> what <b> changed since <a> (CI: a push's `before`..`after`); <a> not a
//                                               commit here (a new branch, a force push): nothing
//   … --budget <ms>                             the cheapest of them first up to <ms> of Chromium test time
//                                               (e2e/timings.json): the gate's WebKit lane (E2E_WK2)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './ci.ts';

const MAX_CHANGED = 8;
const isSpec = (f: string) => /^app\/e2e\/[^/]+\.spec\.ts$/.test(f);
const isCommit = (rev: string) => !!rev && !/^0+$/.test(rev) && git('cat-file', '-t', `${rev}^{commit}`) === 'commit';

/** the changed spec files (e2e/x.spec.ts), deleted ones left out; [] past `max` */
export function changedSpecs(files: string[], max = MAX_CHANGED): string[] {
  const specs = [...new Set(files.filter(isSpec))].map((f) => f.replace(/^app\//, '')).sort();
  return specs.length > max ? [] : specs;
}

/** the cheapest specs first while their summed cost stays within `ms` */
export function withinBudget(specs: string[], cost: (spec: string) => number, ms: number): string[] {
  let sum = 0;
  return [...specs].sort((a, b) => cost(a) - cost(b) || a.localeCompare(b)).filter((s) => (sum + cost(s) <= ms ? ((sum += cost(s)), true) : false));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const diff = (...revs: string[]) => (git('diff', '--name-only', '--no-renames', '--diff-filter=d', ...revs, '--', ':(top)app/e2e') ?? '').split('\n').filter(Boolean);
  let files: string[] = [];
  if (args[0] === '--range') {
    const [, a, b] = args;
    if (isCommit(a) && isCommit(b)) files = diff(a, b);
  } else {
    const base = args[0] ?? 'origin/main';
    files = diff((isCommit(base) && git('merge-base', base, 'HEAD')) || 'HEAD~1');
  }
  let specs = changedSpecs(files);
  const budget = args.includes('--budget') ? Number(args[args.indexOf('--budget') + 1]) : 0;
  if (budget) {
    const times = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'e2e', 'timings.json'), 'utf8')) as Record<string, number>;
    const cost = (spec: string) => Object.entries(times).reduce((a, [k, ms]) => (k.startsWith(`${spec.replace(/^e2e\//, '')} › `) ? a + ms : a), 0);
    specs = withinBudget(specs, cost, budget);
  }
  if (!specs.length && files.filter(isSpec).length) console.error(`e2e-changed: ${files.filter(isSpec).length} specs changed (over ${MAX_CHANGED}: a sweep, none ×3)`);
  if (specs.length) console.log(specs.join('\n'));
}
