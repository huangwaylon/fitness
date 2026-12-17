// The e2e run's failures from Playwright's JSON report (playwright-results.json), for CI's job summary and annotations
// (docs/ops/testing.md): each failed test once, with how many of its runs failed (a --repeat-each hunt runs it N times).
// `node scripts/e2e-report.ts [report.json] [heading]`: Markdown on stdout (for $GITHUB_STEP_SUMMARY); with ANNOTATE=1,
// instead one ::warning per test at its file and line (it shows on the spec). Exit 0 whatever it finds: the caller
// decides what a failure means. VERDICT=1 (for a run that failed): exit 0 only when every failed test failed for the
// browser itself crashing under Playwright (ENV: the flake hunt's macOS WebKit, "Cannot find parent object
// browser@…", or a page closed under a test in a report where that crash shows: e2e-verdict.ts), which the summary
// names apart; else (or no report, or no failed test in it) 1. A run Playwright stopped at its --global-timeout (the
// flake hunt's 110 min) says so and how many tests it never ran; stopped with no failed test, VERDICT is 0 (what ran is
// clean; the caller reads the stop itself). STOPPED=1: only that count on stdout, nothing when the run wasn't stopped
// (nor when there is no report: a shard whose setup broke). Not run: never started, or cut off at the stop (a result
// left `skipped` with no skip/fixme annotation, a test the stop caught mid-run or tearing down after its failure: named,
// its trace in the artifact); a test skipped by its own condition is neither.
import { existsSync, readFileSync } from 'node:fs';
import { CRASH, isEnv } from './e2e-verdict.ts';
import { eachTest, type PwReport } from './pwReport.ts';

const [file = 'playwright-results.json', heading = 'Failed e2e tests'] = process.argv.slice(2);
if (!existsSync(file)) {
  if (process.env.STOPPED) process.exit(0);
  if (!process.env.ANNOTATE) console.log(`### ${heading}\n\nNo report (${file}): the run broke before its tests did (the build? the server?).`);
  process.exit(process.env.VERDICT ? 1 : 0);
}
const report = JSON.parse(readFileSync(file, 'utf8')) as PwReport;
const clean = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '');
const rows: { where: string; title: string; failed: number; runs: number; error: string; errors: string[] }[] = [];
const all = eachTest(report);
for (const t of all) {
  const ran = t.results.filter((r) => r.status !== 'skipped'), bad = ran.filter((r) => r.status !== 'passed');
  if (!ran.length) continue;
  const error = clean(bad[0]?.error?.message ?? bad[0]?.status ?? '').split('\n')[0].slice(0, 160);
  rows.push({ where: `e2e/${t.file}:${t.line}`, title: t.titles.join(' › '), failed: bad.length, runs: ran.length, error, errors: bad.map((r) => clean(r.error?.message ?? r.status)) });
}

// a test repeated N times shows once, its failures summed
const merged = new Map<string, (typeof rows)[number]>();
for (const r of rows) {
  const k = `${r.where} ${r.title}`, m = merged.get(k);
  if (m) (m.failed += r.failed), (m.runs += r.runs), m.errors.push(...r.errors);
  else merged.set(k, { ...r, errors: [...r.errors] });
  if (m && !m.error) m.error = r.error;
}
const list = [...merged.values()].filter((r) => r.failed).sort((a, b) => b.failed - a.failed);
/** stopped at the run's time limit (Playwright's "Timed out waiting Ns for the test suite to run"); the tests it didn't
 *  run: never started (no result), or cut off (a result left skipped with no skip/fixme annotation). A test skipped by
 *  its own condition is neither: at run time it has a skipped result with the annotation, and one skipped at load
 *  (test.skip(…) static, a describe's condition) carries it on the test even with no result, the stop never reaching it */
const stopped = (report.errors ?? []).some((e) => /Timed out waiting \S+ for the test suite to run/.test(clean(e.message ?? '')));
const selfSkipped = (t: (typeof all)[number]) => [...t.annotations, ...t.results.flatMap((r) => r.annotations ?? [])].some((a) => a.type === 'skip' || a.type === 'fixme');
const never = stopped ? all.filter((t) => !t.results.length && !selfSkipped(t)) : [];
const cutOff = stopped ? all.filter((t) => t.results.length && t.results.every((r) => r.status === 'skipped') && !selfSkipped(t)) : [];
const unrun = never.length + cutOff.length;
if (process.env.STOPPED) {
  if (stopped) console.log(unrun);
  process.exit(0);
}
/** the crash anywhere in this report (one shard's): a test's error, or the run's own */
const crashSeen = rows.some((r) => r.errors.some((e) => CRASH.test(e))) || (report.errors ?? []).some((e) => CRASH.test(clean(e.message ?? '')));
const env = list.filter((r) => isEnv(r.errors, crashSeen));
if (process.env.ANNOTATE) {
  for (const r of list) {
    const [f, line] = r.where.split(':');
    console.log(`::warning file=app/${f},line=${line},title=${heading}::${r.title} (failed ${r.failed} of ${r.runs})`);
  }
} else {
  console.log(`### ${heading}\n`);
  if (stopped) {
    console.log(`**Stopped at the run's time limit (--global-timeout): ${unrun} tests not run** (${never.length} never started, ${cutOff.length} cut off).\n`);
    for (const t of cutOff) console.log(`- cut off at the stop: \`e2e/${t.file}:${t.line}\` ${t.titles.join(' › ')} (mid-run, or tearing down after a failure: its trace, if any, is in the artifact)`);
    if (cutOff.length) console.log('');
  }
  if (!list.length) console.log('None.');
  for (const r of list) console.log(`- \`${r.where}\` ${r.title}: failed ${r.failed} of ${r.runs}${env.includes(r) ? ' (the browser crashed: environment, not the test)' : ''}. ${r.error.replace(/`/g, "'")}`);
}
// (a run that failed with no failed test in its report broke some other way: red; unless stopped at its time limit)
if (process.env.VERDICT && ((!list.length && !stopped) || list.length > env.length)) process.exit(1);
