// Every file a Worker bundles of the repo: its entry's relative imports, followed (type-only too: checking more is
// harmless). scripts/deploy.sh's clean-tree check asks for them, so an uncommitted change to any never deploys under a
// clean `sha`, and no list of paths is kept by hand.
//   node <this> [entry]   (from the Worker's folder; default src/index.ts): one path a line, relative to it
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

export function bundled(entry: string): string[] {
  const seen = new Set<string>();
  const todo = [resolve(entry)];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const p = resolve(dirname(f), m[1]);
      const hit = [p, `${p}.ts`, `${p}/index.ts`].find((x) => existsSync(x) && !x.endsWith('/'));
      if (!hit) throw new Error(`${relative(process.cwd(), f)} imports ${m[1]}: no such file`);
      todo.push(hit);
    }
  }
  return [...seen].sort();
}

if (import.meta.main) console.log(bundled(process.argv[2] ?? 'src/index.ts').map((f) => relative(process.cwd(), f)).join('\n'));
