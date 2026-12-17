// The @quarantine tags' ages (docs/ops/testing.md "Flakes"): each tagged test's place, how long the tag has stood (git
// blame of its line) and its owner (the annotation's `owner: …`, else the line's author). Pure git and text, no
// Playwright: the nightly flake hunt's `file` job runs it on a sparse checkout and gives what is over 7 days to the
// `flake` label's "quarantine" issue (.github/scripts/ops-issue.sh), which closes itself once none is.
//
//   node app/scripts/quarantine-age.ts [--days 7]   prints WHY on line 1 (empty: none over), then a Markdown list
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Tagged = { where: string; owner: string; at: number };

/** the lines of a spec carrying the @quarantine tag (1-based), each with the owner its annotation names nearby */
export function tagsIn(src: string): { line: number; owner: string }[] {
  const lines = src.split('\n');
  const out: { line: number; owner: string }[] = [];
  lines.forEach((l, i) => {
    if (!/['"`]@quarantine['"`]|\s@quarantine\b/.test(l) || /^\s*(\/\/|\*)/.test(l)) return;
    const near = lines.slice(i, i + 6).join('\n');
    const owner = /owner:\s*([^,'"`\n]+)/i.exec(near)?.[1]?.trim() ?? '';
    out.push({ line: i + 1, owner });
  });
  return out;
}

/** the ones tagged `days` or more ago, oldest first */
export const overdue = (tags: Tagged[], now: number, days = 7) =>
  tags.filter((t) => now - t.at >= days * 86_400_000).sort((a, b) => a.at - b.at);

if (import.meta.main) {
  const args = process.argv.slice(2);
  const days = Number(args[args.indexOf('--days') + 1]) || 7;
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const dir = join(root, 'app', 'e2e');
  const tags: Tagged[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.spec.ts')))
    for (const t of tagsIn(readFileSync(join(dir, f), 'utf8'))) {
      const blame = execFileSync('git', ['blame', '--porcelain', '-L', `${t.line},${t.line}`, '--', `app/e2e/${f}`], { cwd: root, encoding: 'utf8' });
      const at = Number(/^author-time (\d+)$/m.exec(blame)?.[1] ?? 0) * 1000;
      const author = /^author (.+)$/m.exec(blame)?.[1] ?? 'unknown';
      tags.push({ where: `e2e/${f}:${t.line}`, owner: t.owner || author, at });
    }
  const late = overdue(tags, Date.now(), days);
  const age = (t: Tagged) => `${Math.floor((Date.now() - t.at) / 86_400_000)} d`;
  console.log(late.length ? `${late.length} quarantined over ${days} days: ${late.map((t) => t.where.replace(/^e2e\/|\.spec\.ts/g, '')).join(', ')}` : '');
  console.log(`### @quarantine (${tags.length}; over ${days} days: ${late.length})\n`);
  for (const t of tags) console.log(`- \`${t.where}\` ${age(t)}, owner ${t.owner}${late.includes(t) ? ': **over, fix or delete it**' : ''}`);
  if (!tags.length) console.log('None.');
}
