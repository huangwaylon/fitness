// The pre-push hook's history guards (.githooks/pre-push), run as git runs it against repos made here: a bare `origin`
// and clones of it in a temp dir (no network). Each push changes a file outside app/ and docs/, so the hook stops after
// its guards (nothing of verify runs): its exit code is the guards' verdict. Main was squashed 2026-12-17: a clone from
// before must reset onto it, never push the old history up.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOK = join(import.meta.dirname, '..', '..', '.githooks', 'pre-push');
const ZERO = '0'.repeat(40);
const NOREPLY = { GIT_AUTHOR_NAME: 'waymu', GIT_AUTHOR_EMAIL: '15660492+waymu@users.noreply.github.com', GIT_COMMITTER_NAME: 'waymu', GIT_COMMITTER_EMAIL: '15660492+waymu@users.noreply.github.com' };
let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, ...NOREPLY } }).trim();
/** A commit of one file (outside app/ and docs/) on `cwd`'s HEAD: its sha. */
function commit(cwd: string, name: string, env: Record<string, string> = {}): string {
  writeFileSync(join(cwd, name), name);
  git(cwd, 'add', name);
  execFileSync('git', ['commit', '-q', '-m', name], { cwd, env: { ...process.env, ...NOREPLY, ...env } });
  return git(cwd, 'rev-parse', 'HEAD');
}
/** A bare origin with `main` at one commit, and a clone of it (origin/main fetched). */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'pre-push-'));
  dirs.push(root);
  const origin = join(root, 'origin.git'), seed = join(root, 'seed'), clone = join(root, 'clone');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'init', '-q', '-b', 'main', seed);
  commit(seed, 'a.txt');
  git(seed, 'push', '-q', '--no-verify', origin, 'main');
  git(root, 'clone', '-q', origin, clone);
  return { root, origin, clone };
}
/** The hook as git runs it for a push of `local` over the remote's `remote` (one ref line on stdin). */
function hook(cwd: string, local: string, remote: string, env: Record<string, string> = {}) {
  const r = spawnSync('sh', [HOOK, 'origin', 'unused'], { cwd, input: `refs/heads/main ${local} refs/heads/main ${remote}\n`, encoding: 'utf8', env: { ...process.env, ...env, SKIP_VERIFY: '' } });
  return { code: r.status, err: r.stderr };
}

describe('pre-push: the history guards (main squashed 2026-12-17)', () => {
  it('a push on top of main passes', () => {
    const { clone } = setup();
    const main = git(clone, 'rev-parse', 'origin/main');
    expect(hook(clone, commit(clone, 'b.txt'), main).code).toBe(0);
  });

  it('a commit under a personal e-mail is refused', () => {
    const { clone } = setup();
    const main = git(clone, 'rev-parse', 'origin/main');
    const sha = commit(clone, 'b.txt', { GIT_AUTHOR_EMAIL: 'someone@example.com', GIT_COMMITTER_EMAIL: 'someone@example.com' });
    const r = hook(clone, sha, main);
    expect([r.code, /noreply/.test(r.err)]).toEqual([1, true]);
  });

  it('a commit whose committer alone is a personal e-mail (a rebase under another config) is refused', () => {
    const { clone } = setup();
    const main = git(clone, 'rev-parse', 'origin/main');
    const r = hook(clone, commit(clone, 'b.txt', { GIT_COMMITTER_EMAIL: 'someone@example.com' }), main);
    expect([r.code, r.err.includes('committer someone@example.com')]).toEqual([1, true]);
  });

  it('history sharing nothing with the remote main is refused, the remote sha known here or not; NEW_HISTORY lets it through, BIG_PUSH not', () => {
    const { clone } = setup();
    const main = git(clone, 'rev-parse', 'origin/main');
    // (another root, as a clone from before the squash holds: its commits under the noreply address, as Dependabot's are)
    git(clone, 'checkout', '-q', '--orphan', 'old');
    git(clone, 'rm', '-q', '-rf', '.');
    const old = commit(clone, 'old.txt');
    for (const remote of [ZERO, main]) {
      // pushed as a new branch (the remote sha zero), or onto main, whose sha this clone has (the usual push)
      expect(hook(clone, old, remote)).toMatchObject({ code: 1, err: expect.stringContaining('shares no history') });
      // BIG_PUSH=1 is for the size guard only
      expect(hook(clone, old, remote, { BIG_PUSH: '1' })).toMatchObject({ code: 1, err: expect.stringContaining('shares no history') });
      // NEW_HISTORY=1: past the guard, on to the whole verify as any history-carrying push (here: no app/node_modules
      // to run it with, the step after the guards)
      const meant = hook(clone, old, remote, { NEW_HISTORY: '1' });
      expect([meant.err.includes('shares no history'), meant.err.includes('node_modules')]).toEqual([false, true]);
    }
  });

  it('NEW_HISTORY still checks the e-mails of what origin has not got', () => {
    const { clone } = setup();
    git(clone, 'checkout', '-q', '--orphan', 'old');
    git(clone, 'rm', '-q', '-rf', '.');
    const old = commit(clone, 'old.txt', { GIT_AUTHOR_EMAIL: 'me@personal.example' });
    expect(hook(clone, old, ZERO, { NEW_HISTORY: '1' })).toMatchObject({ code: 1, err: expect.stringContaining('author me@personal.example') });
  });

  it('main moved on the remote after this clone fetched (another push, an App merge): fetched, the push goes on', () => {
    const { root, origin, clone } = setup();
    const main = git(clone, 'rev-parse', 'origin/main');
    const other = join(root, 'other');
    git(root, 'clone', '-q', origin, other);
    commit(other, 'theirs.txt');
    git(other, 'push', '-q', '--no-verify', origin, 'main');
    const mine = commit(clone, 'b.txt');
    // a new branch, and onto main at the sha this clone saw (the push itself then fails as non-fast-forward: npm run push rebases)
    expect(hook(clone, mine, ZERO).code).toBe(0);
    expect(hook(clone, mine, main).code).toBe(0);
  });

  it("a clone from before the squash, never fetched: fetched, then refused as history sharing nothing with main's", () => {
    const { root, origin, clone } = setup();
    // main rewritten on the remote (a new root) after this clone's last fetch
    const other = join(root, 'other');
    git(root, 'init', '-q', '-b', 'main', other);
    const rewritten = commit(other, 'new-root.txt');
    git(other, 'push', '-q', '--no-verify', '--force', origin, 'main');
    // (git hands the hook the remote's sha as the remote has it: the rewritten main, not in this clone)
    expect(hook(clone, commit(clone, 'b.txt'), rewritten)).toMatchObject({ code: 1, err: expect.stringContaining('shares no history') });
  });
});
