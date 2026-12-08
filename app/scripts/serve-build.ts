// Serves build-pages/ the way Cloudflare Pages does, for the e2e tests: the exact bytes CI deploys (the gate's build,
// `site`), under the base path, with 404.html (the SPA fallback) for any other path, and the headers Cloudflare Pages
// adds (build-pages/_headers, scripts/headers.ts: the CSP and the rest; not its Cache-Control: here nothing is cached).
// No dependencies, starts at once.
// `node scripts/serve-build.ts <port> [base]`.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const port = Number(process.argv[2] ?? 4173);
const base = (process.argv[3] ?? process.env.BASE_PATH ?? '').replace(/\/$/, '');
const root = join(import.meta.dirname, '..', 'build-pages');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

/** build-pages/_headers' rules (Pages' format: a path, `*` a wildcard, then indented `Name: value` lines). */
const RULES: { path: RegExp; headers: [string, string][] }[] = [];
try {
  for (const block of readFileSync(join(root, '_headers'), 'utf8').split(/\n(?=\S)/)) {
    const [head, ...lines] = block.trim().split('\n');
    if (!head) continue;
    const path = new RegExp(`^${head.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    const headers = lines.map((l) => l.trim().split(/:\s*(.*)/s).slice(0, 2) as [string, string]).filter(([k]) => k && k.toLowerCase() !== 'cache-control');
    RULES.push({ path, headers });
  }
} catch {
  /* no _headers: a build from before them */
}
const headersFor = (path: string): Record<string, string> => Object.fromEntries(RULES.filter((r) => r.path.test(path)).flatMap((r) => r.headers));

async function file(path: string): Promise<string | undefined> {
  try {
    const s = await stat(path);
    if (s.isFile()) return path;
    if (s.isDirectory()) return file(join(path, 'index.html'));
  } catch {
    // a page's own shell, as Pages serves it (`/gym` → gym.html: scripts/headers.ts)
    if (!/\.\w+$/.test(path) && existsSync(`${path}.html`)) return `${path}.html`;
  }
  return undefined;
}

createServer((req, res) => {
  serve(req, res).catch((e: unknown) => {
    console.error(req.url, e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
}).listen(port, '127.0.0.1', () => console.log(`build-pages on http://127.0.0.1:${port}${base}/`));

/** The e2e's stand-in for a deploy (sw-update.spec): `/__e2e/deploy` changes the service worker's bytes from then on,
 *  as a deploy's new worker would (a browser fetches a worker's script itself: Playwright can't route it). */
let deploys = 0;
/** `/__e2e/deploy-money?v=<v>` (money-sw.spec): お金's worker (`?entry=money`) and its shell are build <v>'s from then
 *  on (a deploy's new version: its own cache, its own shell), no `v` the build's own again. */
let moneyAs = '';
const builtVersion = (): string => (JSON.parse(readFileSync(join(root, '_app', 'version.json'), 'utf8')) as { version: string }).version;

async function serve(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/__e2e/deploy') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end(String(++deploys));
    return;
  }
  if (path === '/__e2e/deploy-money') {
    const v = url.searchParams.get('v') ?? '';
    moneyAs = /^[\w.-]{1,40}$/.test(v) ? v : '';
    res.writeHead(200, { 'content-type': 'text/plain' }).end(moneyAs);
    return;
  }
  if (path === base) {
    res.writeHead(301, { location: `${base}/${url.search}` }).end();
    return;
  }
  const inBase = path.startsWith(`${base}/`);
  const rel = inBase ? normalize(path.slice(base.length)).replace(/^(\.\.[/\\])+/, '') : '';
  const hit = inBase ? await file(join(root, rel)) : undefined;
  const served = hit ?? join(root, '404.html');
  // a page asked at `?e2eSlow=<ms>` answered that late (sw-update.spec: a launch's network past the worker's race); by
  // the URL, not the server's state, so the specs running alongside are untouched
  const slow = served.endsWith('.html') ? Number(url.searchParams.get('e2eSlow') ?? 0) : 0;
  if (slow > 0) await new Promise((r) => setTimeout(r, Math.min(slow, 10_000)));
  let body = await readFile(served);
  // the e2e's stand-in for a deploy's page (sw-update.spec): `?e2eVersion=<v>` serves the page as build <v>'s, its entry
  // chunks at new URLs (`?e2e=<v>`: in no cache, as a deploy's are), the bootstrap's CSP hash recomputed in the page and
  // the header
  const asVersion = served.endsWith('.html') ? (url.searchParams.get('e2eVersion') ?? (moneyAs && served === join(root, 'money', 'index.html') ? moneyAs : null)) : null;
  let csp: [string, string] | null = null;
  if (asVersion && /^[\w.-]{1,40}$/.test(asVersion)) {
    const html = body.toString('utf8');
    const boot = /<script>([\s\S]*?version: ")[^"]*("[\s\S]*?)<\/script>/.exec(html);
    if (boot) {
      const old = boot[0].slice('<script>'.length, -'</script>'.length);
      const next = `${boot[1]}${asVersion}${boot[2]}`.replace(/\/_app\/immutable\/entry\/[\w.-]+\.js/g, (u) => `${u}?e2e=${asVersion}`);
      const sha = (t: string) => `'sha256-${createHash('sha256').update(t).digest('base64')}'`;
      csp = [sha(old), sha(next)];
      body = Buffer.from(html.replace(old, () => next).replaceAll(csp[0], csp[1]));
    }
  }
  // `?e2eSlowBody=<ms>`: the page's headers at once, its body that late (a weak network's first bytes in time)
  const slowBody = served.endsWith('.html') ? Number(url.searchParams.get('e2eSlowBody') ?? 0) : 0;
  if (moneyAs && path.endsWith('/service-worker.js') && url.searchParams.get('entry') === 'money') body = Buffer.from(body.toString('utf8').replaceAll(builtVersion(), moneyAs));
  if (deploys && path.endsWith('/service-worker.js')) body = Buffer.concat([body, Buffer.from(`\n// e2e deploy ${deploys}\n`)]);
  // (a type of _headers' over the file's: the models')
  const ruled = Object.fromEntries(Object.entries(headersFor(path)).map(([k, v]) => [k.toLowerCase(), v]));
  // (a Range is answered whole, 200, as Pages answers it: curl, 2026-11-09, for .pak and .m4a alike)
  if (csp && ruled['content-security-policy']) ruled['content-security-policy'] = ruled['content-security-policy'].replaceAll(csp[0], csp[1]);
  const headers = { 'content-type': TYPES[extname(served)] ?? 'application/octet-stream', ...ruled, 'cache-control': 'no-store' };
  res.writeHead(hit ? 200 : 404, headers);
  if (slowBody > 0 && req.method !== 'HEAD') {
    res.write(body.subarray(0, 64));
    await new Promise((r) => setTimeout(r, Math.min(slowBody, 10_000)));
    res.end(body.subarray(64));
    return;
  }
  res.end(req.method === 'HEAD' ? undefined : body);
}
