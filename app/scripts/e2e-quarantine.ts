// The e2e quarantine (docs/ops/testing.md "Tags"): the tests tagged @quarantine, each with who owns it and why.
// `node scripts/e2e-quarantine.ts`: lists them (Markdown, for a job summary); exits 1 when one has no
// `annotation: { type: 'quarantine', description: 'owner: …' }`: a quarantined test nobody owns is a deleted test.
//
// And Linux WebKit's (e2e/quarantine-webkit.txt, the gate's WebKit lane's --test-list-invert, pages.yml): what Linux CI's
// WebKit can't run that macOS's WebKit (the phones' engine) passes, each under a `# owner: …` comment, in a section: listed,
// red without one, in none, past its re-test date or naming a spec file that is gone.
//
// Playwright's list goes to a JSON file (never parsed out of stdout) and its exit code is not ours: a spec that throws
// as it loads (kikimimi-tile's readdirSync of build-pages, which `checks` never builds: runs 42322201114, 42331121941)
// fails the list, yet every other file's tests are in it. Such a file is a note in the summary, unless its source
// says @quarantine: then its owners can't be read, and that is red.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { eachTest, type PwReport } from './pwReport.ts';

const dir = mkdtempSync(join(tmpdir(), 'e2e-quarantine-'));
const out = join(dir, 'list.json');
const run = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json', '--project=chromium', '--grep', '@quarantine', '--pass-with-no-tests'], {
  encoding: 'utf8',
  maxBuffer: 64 << 20,
  env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: out },
});
let report: PwReport | null = null;
try { report = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null; } catch { /* below */ }
rmSync(dir, { recursive: true, force: true });
if (!report) {
  console.log(`### The e2e quarantine\n\n**Not listed**: \`playwright test --list\` wrote no report (exit ${run.status}).\n\n\`\`\`\n${`${run.stderr ?? ''}${run.stdout ?? ''}`.trim().slice(-2000)}\n\`\`\``);
  process.exit(1);
}

// (one project listed: a test per spec)
const rows = eachTest(report).map((t) => {
  const a = t.annotations.find((x) => x.type === 'quarantine');
  return { where: `e2e/${t.file}:${t.line}`, title: t.titles.join(' › '), why: a?.description && /owner:/i.test(a.description) ? a.description : null };
});

// a load error in a file without @quarantine hides none of the quarantine; one without a file (the config) hides all
const unread = (report.errors ?? []).map((e) => {
  const file = e.location?.file;
  const blind = !file || !existsSync(file) || readFileSync(file, 'utf8').includes('@quarantine');
  return { where: file ? `${relative(process.cwd(), file)}:${e.location!.line}` : 'playwright', why: (e.message ?? '').split('\n')[0], blind };
});

console.log(`### The e2e quarantine (${rows.length})\n`);
if (!rows.length) console.log('Empty.');
for (const r of rows) console.log(`- \`${r.where}\` ${r.title}: ${r.why ?? '**no owner** (add `annotation: { type: \'quarantine\', description: \'owner: …, since …, why\' }`)'}`);
if (unread.length) console.log(`\nNot loaded (${unread.length}):`);
for (const u of unread) console.log(`- \`${u.where}\` ${u.why}${u.blind ? ': **its quarantined tests can\'t be read**' : ' (no @quarantine in it)'}`);

// (comments above an entry are its reason; a blank line ends them. Sections: `## structural … run <id>` (the macOS tier
// run that passed them) and `## flaky, re-test by YYYY-MM-DD …`: every entry in one, a flaky one red past its date)
const wk: { line: string; why: string | null; gone: boolean; section: string | null; late: boolean }[] = [];
let why: string[] = [], section: string | null = null, late = false;
const today = new Date().toISOString().slice(0, 10);
for (const raw of (existsSync('e2e/quarantine-webkit.txt') ? readFileSync('e2e/quarantine-webkit.txt', 'utf8') : '').split('\n')) {
  const line = raw.trim();
  if (!line) why = [];
  else if (line.startsWith('## ')) {
    const by = /^## flaky, re-test by (\d{4}-\d{2}-\d{2})/.exec(line)?.[1];
    section = by ? `flaky, re-test by ${by}` : /^## structural\b.*\brun \d{6,}/.test(line) ? 'structural' : null;
    late = !!by && by < today;
  } else if (line.startsWith('#')) why.push(line.replace(/^#\s*/, ''));
  else wk.push({ line, why: why.some((w) => /owner:/i.test(w)) ? why.join(' ') : null, gone: !existsSync(join('e2e', line.split('›')[1]?.trim() ?? '')), section, late });
}
console.log(`\n### WebKit's quarantine (${wk.length}): \`e2e/quarantine-webkit.txt\`\n`);
if (!wk.length) console.log('Empty.');
for (const w of wk) console.log(`- \`${w.line}\` (${w.section ?? '**in no section**: `## structural … run <id>` or `## flaky, re-test by <date>`'}${w.late ? ', **its re-test date is past**' : ''}): ${w.why ?? '**no owner** (a `# owner: …, since …, why` line above it)'}${w.gone ? ' **(its spec file is gone)**' : ''}`);
if (rows.some((r) => !r.why) || unread.some((u) => u.blind) || wk.some((w) => !w.why || w.gone || !w.section || w.late)) process.exit(1);
