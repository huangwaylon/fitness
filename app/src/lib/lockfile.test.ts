import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CI installs from the public registry. A lockfile written behind a private npm mirror bakes in hosts the
// GitHub runner can't reach, and `npm ci` fails with no useful message.
// Every lockfile in the repo: the app's, the three Workers' and the deploy job's wrangler.
const LOCKS = ['app', 'relay', 'gym', 'its/worker', 'tools/pages-deploy'].map((d) => `../../../${d}/package-lock.json`);

describe('package-lock.json', () => {
  it('is every lockfile of the repo', () => {
    const all = execFileSync('git', ['ls-files', '--full-name', '*package-lock.json', ':(top)**/package-lock.json'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    expect([...new Set(all)].sort()).toEqual(LOCKS.map((p) => p.slice(9)).sort());
  });

  it.each(LOCKS)('%s resolves every package from registry.npmjs.org', (path) => {
    const lock = readFileSync(new URL(path, import.meta.url), 'utf8');
    // any scheme (http://, git+ssh://, …), not just https://: each must be the public registry over https
    const hosts = new Set([...lock.matchAll(/"resolved": "([a-z+]+:\/\/[^/"]+)/g)].map((m) => m[1]));
    expect([...hosts]).toEqual(['https://registry.npmjs.org']);
  });
});
