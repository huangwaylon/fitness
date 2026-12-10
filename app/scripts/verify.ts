// The gate's checks that aren't e2e, as CI's `checks` job runs them, all at once (docs/ops/testing.md "Before you push").
// The first to fail prints its output and stops the rest; each prints one line with its time.
//
//   npm run verify -- [--quick] [--build]
//   npm run verify -- --push <sha> <base>     the pre-push hook's: what scripts/verifyPlan.ts plans for the push
//   npm run verify -- --only <a,b> [--build] [--related <file>…]   those steps only (the push's job on mbp3)
//
//   deps        `npm ci --dry-run` on a copy of package.json and the lockfile: the ERESOLVE (a peer conflict, typescript 7
//               against svelte-check's ^5 || ^6: run 42350564692) or the lockfile out of step that kills every job
//   check       svelte-check (npm run check without its svelte-kit sync: that runs once first, before every step,
//               as knip and vitest read .svelte-kit/ while check runs)
//   knip        npm run knip
//   knip-relay  relay/'s knip (its unused files and exports, as relay.yml runs it; skipped, with a note, before
//               `npm ci` in relay/)
//   vitest      npx vitest run (--quick: only the tests this branch's changes reach, `--changed` from where it left origin/main)
//   quarantine  scripts/e2e-quarantine.ts: every quarantined test has an owner
//   docs        scripts/docs-check.ts: the docs' links, anchors and paths, and the code's citations of them, resolve
//   build       --build: npm run build (the headers, load-budget's limits, judged by Node 24's zlib as CI's)
//   e2e         --push only, for a push changing app/src/** or app/e2e/** (scripts/verifyE2e.ts picks the specs, ~3 min
//               of test time): logic mode, Chromium and WebKit, no retry, on mbp3 at the pushed commit (mbp3-run --tb:
//               over the cable, unpushed is fine); mbp3 busy or away: here once the rest is green, on a free port.
//               SKIP_E2E=1 leaves it out. The rest of the e2e: `npm run e2e:ci-like`.
// A push's heavy steps (check, knip, vitest, build) run on mbp3 with its e2e, one job (MBP3_FALLBACK=away: it waits
// for a slot, this Mac kept free; here only when mbp3 doesn't answer); here: deps, knip-relay, quarantine, docs.
// A green run (not --quick) on a clean app/ leaves its stamp in the checkout's git dir (`verify-ok`: HEAD, its app/ tree,
// whether it built): the hook then skips a push of that tree, and runs `quick` for one rebased onto commits that
// touched none of its files (verifyPlan.ts).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from './ci.ts';
import { pickSpecs, specCost, type E2ePick } from './verifyE2e.ts';
import { buildReads, e2eDue, pushPlan, type Stamp } from './verifyPlan.ts';

const args = process.argv.slice(2);
const lines = (s: string | null) => (s ? s.split('\n').filter(Boolean) : []);
const stampFile = join(git('rev-parse', '--absolute-git-dir') ?? '.', 'verify-ok');
const readStamp = (): Stamp | null => {
  try {
    const s = JSON.parse(readFileSync(stampFile, 'utf8')) as Stamp;
    return typeof s.commit === 'string' && typeof s.tree === 'string' ? s : null;
  } catch {
    return null;
  }
};

const quick = args.includes('--quick');
let build = args.includes('--build');
/** The push's plan (--push) or --only: the steps it runs, null for all; `related`, quick's files for vitest. */
const onlyAt = args.indexOf('--only');
let only: string[] | null = onlyAt >= 0 ? args[onlyAt + 1].split(',') : null;
const relatedAt = args.indexOf('--related');
let related: string[] = relatedAt >= 0 ? args.slice(relatedAt + 1) : [];
/** The push's e2e (--push): the specs picked, null when not due; `e2eOk`, what the stamp says of them. */
let e2e: E2ePick | null = null;
let e2eOk = false;
const pushAt = args.indexOf('--push');
const pushSha = pushAt >= 0 ? args[pushAt + 1] : '';
const was = readStamp();
if (pushSha) {
  const base = args[pushAt + 2];
  const ours = lines(git('diff', '--name-only', base, pushSha, '--', '.'));
  const apart = was && git('cat-file', '-e', `${was.commit}^{commit}`) !== null ? lines(git('diff', '--name-only', was.commit, pushSha, '--', '.')) : null;
  const plan = pushPlan(was, git('rev-parse', `${pushSha}:app`) ?? '', ours, apart);
  const at = was?.commit.slice(0, 9);
  if (!e2eDue(plan, was)) e2eOk = true;
  else if (process.env.SKIP_E2E) console.log('verify: SKIP_E2E set: no e2e');
  else {
    const specs = lines(git('ls-tree', '--name-only', '--full-tree', pushSha, 'app/e2e/')).filter((f) => f.endsWith('.spec.ts')).map((f) => f.slice('app/'.length));
    let timings: Record<string, number> = {};
    try { timings = JSON.parse(git('show', `${pushSha}:app/e2e/timings.json`) ?? '{}'); } catch { /* none: each spec its guess */ }
    e2e = pickSpecs(ours, specs, specCost(timings));
    if (!e2e.specs.length) (e2e = null), (e2eOk = true);
  }
  if (plan.kind === 'skip' && !e2e) {
    console.log(`verify: app/ as verified at ${at}: nothing to run`);
    process.exit(0);
  }
  if (plan.kind === 'skip') {
    console.log(`verify: app/ as verified at ${at}: the e2e`);
    only = [];
  }
  if (plan.kind === 'build') {
    console.log(`verify: app/ as verified at ${at}, without the build: the build`);
    only = ['build'];
    build = true;
  } else if (plan.kind === 'quick') {
    related = plan.files.map((f) => f.slice('app/'.length)).filter((f) => existsSync(f));
    console.log(`verify: as verified at ${at} but for ${apart!.length} file(s) the rebase brought, none of this push's: vitest on what ${related.length} file(s) reach, the docs check`);
    only = related.length ? ['vitest', 'docs'] : ['docs'];
  } else build = ours.some(buildReads);
}

const deps = mkdtempSync(join(tmpdir(), 'verify-deps-'));
for (const f of ['package.json', 'package-lock.json']) copyFileSync(f, join(deps, f));

// (three-dot: what this branch changed, not what origin/main did since)
const since = quick ? git('merge-base', 'origin/main', 'HEAD') || 'origin/main' : '';

type Step = { name: string; cmd: string[]; cwd?: string; env?: NodeJS.ProcessEnv };
const relayKnip = existsSync('../relay/node_modules/.bin/knip');
if (!relayKnip && !only) console.log('skip  knip-relay (no relay/node_modules: npm ci in relay/)');
const steps: Step[] = [
  { name: 'deps', cmd: ['npm', 'ci', '--dry-run', '--ignore-scripts', '--no-audit', '--no-fund'], cwd: deps },
  { name: 'check', cmd: ['npx', 'svelte-check', '--tsconfig', './tsconfig.json'] },
  { name: 'knip', cmd: ['npm', 'run', 'knip'] },
  ...(relayKnip ? [{ name: 'knip-relay', cmd: ['npm', 'run', 'knip'], cwd: '../relay' }] : []),
  { name: 'vitest', cmd: related.length ? ['npx', 'vitest', 'related', '--run', '--passWithNoTests', ...related] : ['npx', 'vitest', 'run', ...(quick ? ['--changed', since] : [])] },
  { name: 'quarantine', cmd: ['node', 'scripts/e2e-quarantine.ts'] },
  { name: 'docs', cmd: ['node', 'scripts/docs-check.ts'] },
  ...(build ? [{ name: 'build', cmd: ['npm', 'run', 'build'] }] : []),
].filter((s) => !only || only.includes(s.name));

// a push's heavy steps and its e2e: on mbp3, one job (its own worktree at the pushed commit, --workers 4 a job);
// here, the e2e after the rest, when mbp3-run says 75 (away) or 255 (the link dropped)
const pw = (specs: string[]) => ['npx', 'playwright', 'test', '--project=chromium', '--project=webkit', '--retries=0', '--workers=4', '--reporter=list', '--grep-invert', '@render|@quarantine', ...specs];
const mbp3 = join(homedir(), '.local/bin/mbp3-run');
const heavy = ['check', 'knip', 'vitest', 'build'];
const away: Step[] = pushSha && existsSync(mbp3) ? steps.filter((s) => heavy.includes(s.name)) : [];
let here = !away.length && !(e2e && existsSync(mbp3));
const local = steps.filter((s) => !away.includes(s));
if (e2e) {
  const s = e2e.specs.map((f) => f.slice('e2e/'.length, -'.spec.ts'.length));
  console.log(`e2e   ${s.length} spec(s), ~${Math.round(e2e.ms / 1000)} s of test time a browser: ${s.join(', ')}${e2e.left.length ? ` (over the budget: ${e2e.left.length} more)` : ''}`);
}
if (!here) {
  const q = (a: string) => (/[|@]/.test(a) ? `'${a}'` : a);
  const names = away.map((s) => s.name);
  const parts = [
    ...(names.length ? [`node scripts/verify.ts --only ${names.join(',')}${build ? ' --build' : ''}${related.length && names.includes('vitest') ? ` --related ${related.join(' ')}` : ''}`] : []),
    ...(e2e ? [...(names.includes('build') ? [] : ['{ npm run build >build.log 2>&1 || { tail -40 build.log; exit 1; }; }']), `E2E_RENDER=none ${pw(e2e.specs).map(q).join(' ')}`] : []),
  ];
  local.push({ name: 'mbp3', cmd: [mbp3, '--tb', pushSha, 'app', parts.join(' && ')], env: { ...process.env, MBP3_FALLBACK: 'away' } });
}
const what = [...away.map((s) => s.name), ...(e2e ? ['e2e'] : [])].join(', ');

// the one sync, before the steps that read .svelte-kit/
const sync = () => {
  const r = spawnSync('npx', ['svelte-kit', 'sync'], { encoding: 'utf8' });
  if (r.status === 0) return true;
  console.log(`FAIL  sync  (npx svelte-kit sync)\n\n${(r.stdout + r.stderr).trim()}\n\nverify: red`);
  rmSync(deps, { recursive: true, force: true });
  process.exit(1);
};
if (local.some((s) => heavy.includes(s.name))) sync();

const t0 = performance.now();
const secs = (t: number) => `${((performance.now() - t) / 1000).toFixed(1)}s`;
const running = new Map<string, ChildProcess>();
let failed = false;
const stop = () => {
  // each step is its own process group (detached), so npm's children go with it
  for (const p of running.values()) try { process.kill(-p.pid!, 'SIGTERM'); } catch { /* gone */ }
  running.clear();
  rmSync(deps, { recursive: true, force: true });
};
process.on('SIGINT', () => { stop(); process.exit(130); });

/** Playwright's tally (`12 passed (1.1m)`, `1 failed`…), for the e2e's line. */
const tally = (out: string) => out.split('\n').map((l) => l.trim()).filter((l) => /^\d+ (passed|failed|flaky|skipped|did not run)/.test(l)).join(', ');
const run = (s: Step) => new Promise<void>((done) => {
  const t = performance.now();
  const p = spawn(s.cmd[0], s.cmd.slice(1), { cwd: s.cwd, env: s.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  running.set(s.name, p);
  let out = '';
  p.stdout!.on('data', (d) => (out += d));
  p.stderr!.on('data', (d) => (out += d));
  p.on('close', (code) => {
    if (!running.delete(s.name) || failed) return done(); // stopped
    // (mbp3 away, or the link dropped: here, after the rest)
    if (s.name === 'mbp3' && (code === 75 || code === 255)) {
      here = true;
      console.log(`mbp3  not there (${out.trim().split('\n').pop()}): ${what} here once the rest is green`);
    } else if (code === 0) {
      console.log(`ok    ${s.name.padEnd(11)}${secs(t)}${s.name === 'mbp3' ? `  ${what}${e2e ? `; Chromium + WebKit: ${tally(out)}` : ''}` : s.name === 'e2e-here' ? `  Chromium + WebKit: ${tally(out)}` : ''}`);
      // (mbp3's own lines, each step's time there)
      if (s.name === 'mbp3') for (const l of out.split('\n')) if (/^ok {4}/.test(l)) console.log(`      ${l}`);
    }
    else {
      failed = true;
      console.log(`FAIL  ${s.name.padEnd(11)}${secs(t)}  (${s.cmd.join(' ')})\n\n${out.trim()}\n`);
      const rest = [...running.keys()];
      stop();
      if (rest.length) console.log(`stopped: ${rest.join(', ')}`);
    }
    done();
  });
});
await Promise.all(local.map(run));
if (here && away.length && !failed) {
  sync();
  await Promise.all(away.map(run));
}
if (e2e && here && !failed) {
  // (this checkout's build: this run's, else built now; the port free, never another checkout's server)
  if (!steps.some((s) => s.name === 'build')) await run({ name: 'build', cmd: ['npm', 'run', 'build'] });
  const free = (p: number): Promise<boolean> => new Promise((ok) => {
    const sv = createServer().once('error', () => ok(false)).once('listening', () => sv.close(() => ok(true)));
    sv.listen(p, '127.0.0.1');
  });
  let port = 4600;
  while (port < 4700 && !(await free(port))) port++;
  if (!failed) await run({ name: 'e2e-here', cmd: pw(e2e.specs), env: { ...process.env, E2E_RENDER: 'none', E2E_PORT: String(port) } });
}
if (e2e && !failed) e2eOk = true;
stop();
console.log(failed ? `verify: red (${secs(t0)})` : `verify: green, ${steps.length + (e2e ? 1 : 0)} steps in ${secs(t0)}${here || !what ? '' : ` (${what} on mbp3)`}${quick || related.length ? ' (vitest on the changes only)' : ''}`);
// the stamp: green, not --quick, on a clean app/ (the tree checked is HEAD's), and HEAD the commit pushed
const head = git('rev-parse', 'HEAD');
if (!failed && !quick && git('status', '--porcelain', '--', '.') === '' && head && (!pushSha || pushSha === head)) {
  const tree = git('rev-parse', 'HEAD:app');
  // (the build: run now, or by the stamp's run, as the push's own files were then: verifyPlan.ts quick)
  if (tree) writeFileSync(stampFile, JSON.stringify({ commit: head, tree, build: build || (only !== null && !!was?.build), e2e: e2eOk } satisfies Stamp));
}
process.exit(failed ? 1 : 0);
