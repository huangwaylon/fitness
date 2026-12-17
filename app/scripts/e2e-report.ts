// The e2e run's failures from Playwright's JSON report (playwright-results.json), for CI's job summary and annotations
// (docs/ops/testing.md): each failed test once, with how many of its runs failed (a --repeat-each hunt runs it N times).
// `node scripts/e2e-report.ts [report.json] [heading]`: Markdown on stdout (for $GITHUB_STEP_SUMMARY); with ANNOTATE=1,
// instead one ::warning per test at its file and line (it shows on the spec). Exit 0 whatever it finds: the caller
// decides what a failure means. VERDICT=1 (for a run that failed): exit 0 only when every failed test failed for the
// browser itself crashing under Playwright (ENV: the flake hunt's macOS WebKit, "Cannot find parent object
// browser@…", or a page closed under a test in a report where that crash shows: e2e-verdict.ts), which the summary
// names apart; else (or no report, or no failed test in it) 1. A run Playwright stopped at its --global-timeout (the
// flake hunt's 110 min) says so and how many tests it never ran; stopped with no failed test, VERDICT is 0 (what ran is
// clean; the caller reads the stop itself). STOPPED=1: only that count on stdout, nothing when the run wasn't stopped.
import { existsSync, readFileSync } from 'node:fs';
import { CRASH, isEnv } from './e2e-verdict.ts';
import { eachTest, type PwReport } from './pwReport.ts';

const [file = 'playwright-results.json', heading = 'Failed e2e tests'] = process.argv.slice(2);
if (!existsSync(file)) {
  if (!process.env.ANNOTATE) console.log(`### ${heading}\n\nNo report (${file}): the run broke before its tests did (the build? the server?).`);
  process.exit(process.env.VERDICT ? 1 : 0);
}
const report = JSON.parse(readFileSync(file, 'utf8')) as PwReport;
const clean = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '');
const rows: { where: string; title: string; failed: number; runs: number; error: string; errors: string[] }[] = [];
for (const t of eachTest(report)) {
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
/** stopped at the run's time limit (Playwright's "Timed out waiting Ns for the test suite to run"): the tests with no
 *  run (the one cut off reports skipped too; a test skipped by its own condition counts as well) */
const stopped = (report.errors ?? []).some((e) => /Timed out waiting \S+ for the test suite to run/.test(clean(e.message ?? '')));
const unrun = stopped ? [...eachTest(report)].filter((t) => !t.results.some((r) => r.status !== 'skipped')).length : 0;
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
  if (stopped) console.log(`**Stopped at the run's time limit (--global-timeout): ${unrun} tests not run or skipped.**\n`);
  if (!list.length) console.log('None.');
  for (const r of list) console.log(`- \`${r.where}\` ${r.title}: failed ${r.failed} of ${r.runs}${env.includes(r) ? ' (the browser crashed: environment, not the test)' : ''}. ${r.error.replace(/`/g, "'")}`);
}
// (a run that failed with no failed test in its report broke some other way: red; unless stopped at its time limit)
if (process.env.VERDICT && ((!list.length && !stopped) || list.length > env.length)) process.exit(1);
