// Push HEAD to main through the race (docs/ops/testing.md "Before you push"): rebase onto origin/main, push (the hook
// verifies), and when main moved meanwhile, rebase and push again: the hook then runs only what the commits that
// landed touched (scripts/verifyPlan.ts `quick`), or nothing. A rebase that conflicts stops it, the conflict left as is.
// The pace (soft, never a refusal): past PUSHES_PER_HOUR commits on main in the last hour (the team's ~15 an hour: each
// push starts the gate's run on the workflow token's ~1,000/h, which no local call can read; the 2026-11-17/18 403s; the
// flaky ledger is read once a 10-minute slot: e2e-flakes.ts), or this gh login short of TOKEN_LOW requests (its own
// quota, the watches' and these calls'), a note to batch commits.
//
// Main red (its newest finished gate run failed: a push's, or a dispatched one's: kalori-scrape.yml's deploy,
// automerge's GITHUB_TOKEN fallback, a hand's redeploy): refused, naming that run, its red jobs and the commits
// since the last green one (whoever broke it is among them: a newer push replaces a waiting run, so a red commit's own
// gate may never have finished, 12-10). Push the fix with `-- --red-ok`; the gh CLI unreadable, nothing refused.
//
//   npm run push [-- --tries 6] [-- --red-ok]
import { spawnSync } from 'node:child_process';
import { git } from './ci.ts';

const PUSHES_PER_HOUR = 15, TOKEN_LOW = 500;
const args = process.argv.slice(2);

/** A note when main's pace or the token's quota says to batch (best effort: either unreadable, nothing said). */
function pace(): void {
  const n = (git('log', 'origin/main', '--first-parent', '--since=1.hour', '--format=%H') ?? '').split('\n').filter(Boolean).length;
  if (n >= PUSHES_PER_HOUR) console.warn(`push: ${n} commits on main in the last hour (soft ceiling ${PUSHES_PER_HOUR}): batch the next ones`);
  const q = spawnSync('gh', ['api', 'rate_limit', '--jq', '.resources.core.remaining'], { encoding: 'utf8', timeout: 5_000 });
  const left = Number(q.stdout);
  if (q.status === 0 && Number.isFinite(left) && left < TOKEN_LOW) console.warn(`push: this gh login has ${left} requests left this hour: watch runs with \`gh run watch -i 30\`, not the 3-s default`);
}
const tries = Number(args[args.indexOf('--tries') + 1]) || 6;

type Run = { databaseId: number; headSha: string; status: string; conclusion: string; event?: string };
/** the gate runs of main: a push's and a dispatched one's (kalori-scrape.yml's, automerge's fallback, a redeploy) */
const GATE_EVENTS = ['push', 'workflow_dispatch'];
/** Main's gate red: the run, its red jobs and the commits since the last green run, as lines; null when green, still
 *  running or unreadable. */
export function redLines(runs: Run[], jobs: (id: number) => string[], log: (from: string, to: string) => string): string[] | null {
  const done = runs.filter((r) => (!r.event || GATE_EVENTS.includes(r.event)) && r.status === 'completed' && !['cancelled', 'skipped'].includes(r.conclusion));
  const [last] = done;
  if (!last || last.conclusion !== 'failure') return null;
  const green = done.find((r) => r.conclusion === 'success');
  return [
    `push: main is red: Deploy UI run ${last.databaseId}${last.event === 'workflow_dispatch' ? ' (dispatched)' : ''} on ${last.headSha.slice(0, 9)} failed (${jobs(last.databaseId).join(', ') || 'its jobs unread'})`,
    ...(green ? [`  the commits since the last green run (${green.headSha.slice(0, 9)}), one of them the cause:`, ...log(green.headSha, last.headSha).split('\n').filter(Boolean).map((l) => `    ${l}`)] : []),
    '  fix it first (the red is the next push\'s job), or push the fix with `npm run push -- --red-ok`'
  ];
}
function mainRed(): string[] | null {
  const gh = (...a: string[]) => {
    const r = spawnSync('gh', a, { encoding: 'utf8', timeout: 10_000 });
    return r.status === 0 ? r.stdout : null;
  };
  const list = gh('run', 'list', '--workflow', 'pages.yml', '--branch', 'main', '--limit', '30', '--json', 'databaseId,headSha,status,conclusion,event');
  if (!list) return null;
  try {
    return redLines(JSON.parse(list) as Run[], (id) => (gh('run', 'view', String(id), '--json', 'jobs', '--jq', '.jobs[] | select(.conclusion == "failure") | .name') ?? '').split('\n').filter(Boolean),
      (from, to) => git('log', '--max-count=15', '--format=%h %<(100,trunc)%s', `${from}..${to}`) ?? '');
  } catch {
    return null;
  }
}

/** A failed push, from `git push --porcelain`'s stdout: main moved under it (git's own status line for main says a
 *  rebase fixes it: rejected or remote-rejected, fetch first / non-fast-forward / cannot lock ref) → rebased and pushed
 *  again (porcelain's "!<tab>from:to<tab>[summary] (reason)"); else refused (the hook: a red check, an e-mail, the size; never tried again: a red e2e run twice would hide a
 *  flake, and the hook fetches a main that moved during it itself, 12-17). Only that line: the stdout carries the hook's
 *  too, verify's failed steps whole, and a test quoting these words would read as main moving (I4-01). */
export const afterPush = (stdout: string): 'again' | 'refused' =>
  /^!\t[^\t:]*:refs\/heads\/main\t\[(?:remote )?rejected\] \((?:fetch first|non-fast-forward|cannot lock ref)/m.test(stdout) ? 'again' : 'refused';

if (import.meta.main) {
  pace();
  if (!args.includes('--red-ok')) {
    const red = mainRed();
    if (red) {
      for (const l of red) console.error(l);
      process.exit(1);
    }
  }
  for (let i = 1; i <= tries; i++) {
    if (git('fetch', '-q', 'origin', 'main') === null) {
      console.error('push: git fetch origin main failed (the network?)');
      process.exit(1);
    }
    if (git('merge-base', '--is-ancestor', 'origin/main', 'HEAD') === null) {
      // (no history in common: a clone from before main's squash, 2026-12-17; a rebase would replay all of it)
      if (git('merge-base', 'origin/main', 'HEAD') === null) {
        console.error('push: HEAD shares no history with origin/main (main was squashed 2026-12-17): cherry-pick what is unpushed onto origin/main (a branch from it); nothing rebased, nothing pushed');
        process.exit(1);
      }
      const r = spawnSync('git', ['rebase', 'origin/main'], { stdio: 'inherit' });
      if (r.status !== 0) {
        console.error('push: the rebase stopped (a conflict?): resolve it and `git rebase --continue`, or `git rebase --abort`; then npm run push again');
        process.exit(1);
      }
    }
    // (the ref's status read from --porcelain's stdout, which carries the hook's output too: both shown)
    const p = spawnSync('git', ['push', '--porcelain', 'origin', 'HEAD:main'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    process.stdout.write(p.stdout);
    if (p.status === 0) {
      console.log(`push: on main (try ${i})`);
      process.exit(0);
    }
    if (afterPush(p.stdout) === 'refused') {
      console.error('push: refused');
      process.exit(1);
    }
    console.log(`push: main moved during the checks (try ${i} of ${tries}): rebasing onto it`);
  }
  console.error(`push: main kept moving for ${tries} tries`);
  process.exit(1);
}
