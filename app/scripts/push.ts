// Push HEAD to main through the race (docs/ops/testing.md "Before you push"): rebase onto origin/main, push (the hook
// verifies), and when main moved meanwhile, rebase and push again: the hook then runs only what the commits that
// landed touched (scripts/verifyPlan.ts `quick`), or nothing. A rebase that conflicts stops it, the conflict left as is.
// The pace (soft, never a refusal): past PUSHES_PER_HOUR commits on main in the last hour, or the GitHub token short of
// TOKEN_LOW requests, a note to batch commits (each push starts the gate's run on the workflow token's ~1,000/h; the
// 2026-11-17/18 403s; the flaky ledger is read once a 10-minute slot: e2e-flakes.ts).
//
//   npm run push [-- --tries 6]
import { spawnSync } from 'node:child_process';
import { git } from './ci.ts';

const PUSHES_PER_HOUR = 30, TOKEN_LOW = 500;
const args = process.argv.slice(2);

/** A note when main's pace or the token's quota says to batch (best effort: either unreadable, nothing said). */
function pace(): void {
  const n = (git('log', 'origin/main', '--first-parent', '--since=1.hour', '--format=%H') ?? '').split('\n').filter(Boolean).length;
  if (n >= PUSHES_PER_HOUR) console.warn(`push: ${n} commits on main in the last hour (soft ceiling ${PUSHES_PER_HOUR}): batch the next ones`);
  const q = spawnSync('gh', ['api', 'rate_limit', '--jq', '.resources.core.remaining'], { encoding: 'utf8', timeout: 5_000 });
  const left = Number(q.stdout);
  if (q.status === 0 && Number.isFinite(left) && left < TOKEN_LOW) console.warn(`push: the GitHub token has ${left} requests left this hour: watch runs with \`gh run watch -i 30\`, not the 3-s default`);
}
const tries = Number(args[args.indexOf('--tries') + 1]) || 6;

pace();
for (let i = 1; i <= tries; i++) {
  if (git('fetch', '-q', 'origin', 'main') === null) {
    console.error('push: git fetch origin main failed (the network?)');
    process.exit(1);
  }
  if (git('merge-base', '--is-ancestor', 'origin/main', 'HEAD') === null) {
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
  if (!/\[rejected\]|fetch first|non-fast-forward|cannot lock ref/.test(p.stdout)) {
    console.error('push: refused');
    process.exit(1);
  }
  console.log(`push: main moved during the checks (try ${i} of ${tries}): rebasing onto it`);
}
console.error(`push: main kept moving for ${tries} tries`);
process.exit(1);
