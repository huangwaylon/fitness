// knip in production mode over the money's code (docs/ops/testing.md "Before you push"): the tests aren't entry
// points, so an export only a test uses, or a file only tests reach, is reported, and fails this. Scoped to the
// folders kept clean of them (SCOPE); the rest of the app's production report is noise for now. An export a test
// needs carries `@internal (exported for the tests)`, one kept for a caller to come `@public (who)` (knip leaves both).
//
//   npm run knip (after knip itself), or node scripts/knip-prod.ts
import { spawnSync } from 'node:child_process';

/** The folders this holds to it (prefixes of app-relative paths), and the files in them owned elsewhere for now. */
const SCOPE = ['src/lib/components/finance/', 'src/lib/finance/'];
/** The desk's import (stream 3b of お金 v3 rewrites it): its own report till then. */
const SKIP = /\/desk\/(BankImport\.svelte|ImportPanel\.svelte|bankStage\.ts|import[A-Za-z]*\.ts)$/;
/** Files made for a caller still to come (each with who): drop one from here as its caller lands. */
const PENDING: Record<string, string> = { 'src/lib/finance/recurringNear.ts': "the bank import's recurring suggestion (desk/bankStage.ts)" };

type Item = { name: string; line?: number; col?: number };
type Issue = { file: string } & Record<string, Item[] | unknown>;
const KINDS = ['files', 'exports', 'types', 'enumMembers', 'duplicates', 'nsExports', 'nsTypes'];

const r = spawnSync('npx', ['knip', '--production', '--reporter', 'json', '--no-exit-code'], { encoding: 'utf8', maxBuffer: 64 << 20 });
if (r.status !== 0 && !r.stdout) {
  process.stderr.write(r.stderr);
  process.exit(1);
}
const report = JSON.parse(r.stdout) as { issues: Issue[] };
const found: string[] = [];
for (const it of report.issues) {
  if (!SCOPE.some((p) => it.file.startsWith(p)) || SKIP.test(it.file) || it.file in PENDING) continue;
  for (const k of KINDS) {
    const list = it[k];
    if (!Array.isArray(list)) continue;
    for (const x of list as Item[]) found.push(`${it.file}${x.line ? `:${x.line}` : ''}  ${k === 'files' ? 'a file only tests reach' : `${k}: ${x.name}`}`);
  }
}
if (found.length) {
  console.error(`knip:prod: ${found.length} used only by tests (or by nothing) in ${SCOPE.join(', ')}:\n${found.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`knip:prod: ok (${SCOPE.join(', ')})`);
