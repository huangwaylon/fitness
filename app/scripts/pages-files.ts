// Pages' caps on what a deploy uploads (lib/static-budget.ts), after the build (npm run build runs it): no file over
// PAGES_FILE_MAX (Pages refuses one over 25 MiB), and the files with the deploy's kept chunks (scripts/deploy-keep.ts
// MAX_KEPT) within PAGES_MAX_FILES. Over either, the build fails: pack or split what grew.
//   node scripts/pages-files.ts [dir]
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MAX_KEPT, PAGES_FILE_MAX, PAGES_MAX_FILES } from '../src/lib/static-budget.ts';

/** What breaks Pages' caps (empty: none): each file over PAGES_FILE_MAX, then the count with the kept chunks. */
export function pagesOver(files: readonly { path: string; size: number }[]): string[] {
  const out = files.filter((f) => f.size > PAGES_FILE_MAX).map((f) => `${f.path}: ${(f.size / 1048576).toFixed(1)} MiB, over ${PAGES_FILE_MAX / 1048576} MiB`);
  if (files.length + MAX_KEPT > PAGES_MAX_FILES) out.push(`${files.length} files + ${MAX_KEPT} kept, over Pages' ${PAGES_MAX_FILES}`);
  return out;
}

if (import.meta.main) {
  const dir = process.argv[2] ?? join(import.meta.dirname, '../build-pages');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => {
    const p = join(d.parentPath, d.name);
    return { path: relative(dir, p), size: statSync(p).size };
  });
  const over = pagesOver(files);
  for (const l of over) console.error(`pages-files: ${l}`);
  if (over.length) process.exit(1);
  console.log(`pages-files: ok (${files.length} files + ${MAX_KEPT} kept of ${PAGES_MAX_FILES}, none over ${PAGES_FILE_MAX / 1048576} MiB)`);
}
