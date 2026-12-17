// The CI scripts' GitHub and Cloudflare Pages calls (the deploy's guards, the gate's plan, the flaky ledger): one
// client, so each asks the same way and a refusal says why (the status, the rate limit, the body's message).
import { execFileSync, spawnSync } from 'node:child_process';

/** A variable the script can't do without: red when unset. */
export const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`no ${k}`);
  return v;
};

/** git's answer (trimmed), or null when it fails (its stderr kept out of the log). */
export const git = (...a: string[]): string | null => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** compare/{base}...{head}: `ahead` = head descends from base, `behind` = head is an ancestor of base. */
export type Order = 'identical' | 'ahead' | 'behind' | 'diverged';

const gh = (...a: string[]) => execFileSync('gh', a, { encoding: 'utf8' }).trim();
let repo = '', token = '';

async function call(url: string, auth: string, o: { signal?: AbortSignal; redirect?: RequestRedirect }) {
  const r = await fetch(url, {
    headers: { authorization: `Bearer ${auth}`, accept: url.startsWith('https://api.github.com/') ? 'application/vnd.github+json' : 'application/json', 'user-agent': 'island-fund-ci' },
    signal: o.signal ?? AbortSignal.timeout(20_000),
    redirect: o.redirect
  });
  if (r.ok || (o.redirect === 'manual' && r.status === 302)) return r;
  // (a 403 is a rate limit or a permission: its headers and the body's message say which)
  const left = r.headers.get('x-ratelimit-remaining'), reset = r.headers.get('x-ratelimit-reset');
  const body = (await r.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ');
  throw new Error(`${r.status} from ${url.split('?')[0].replace(/accounts\/[^/]+/, 'accounts/…')}${left !== null ? ` (rate limit left ${left}, reset ${reset})` : ''}${body ? `: ${body}` : ''}`);
}

/** GitHub's REST API under repos/<this repo>/: GITHUB_REPOSITORY and GH_TOKEN in CI; run locally (npm run
 *  e2e:flakes), the gh CLI's repo and token, so a dev needs no token of their own. `redirect:
 *  'manual'` answers a 302 as is (an artifact's download URL). */
export function ghFetch(path: string, o: { signal?: AbortSignal; redirect?: RequestRedirect } = {}) {
  repo ||= process.env.GITHUB_REPOSITORY ?? gh('repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner');
  token ||= process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? gh('auth', 'token');
  return call(`https://api.github.com/repos/${repo}${path && `/${path}`}`, token, o);
}
export const ghJson = async <T>(path: string, o: { signal?: AbortSignal } = {}) => (await (await ghFetch(path, o)).json()) as T;

/** How head stands to base (compare/{base}...{head}). Two commits with no history in common (one from before main's
 *  squash, 2026-12-17: GitHub's 404 "No common ancestor") are `diverged`. */
export async function ghCompare(base: string, head: string): Promise<Order> {
  let s: string | undefined;
  try {
    s = (await ghJson<{ status?: string }>(`compare/${base}...${head}?per_page=1`)).status;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('404 ') && e.message.includes('No common ancestor')) return 'diverged';
    throw e;
  }
  if (!['identical', 'ahead', 'behind', 'diverged'].includes(s ?? '')) throw new Error(`compare ${base}...${head}: status ${s}`);
  return s as Order;
}

/** Cloudflare Pages' live (canonical) production deployment of PAGES_PROJECT: its commit (what wrangler's --commit-hash
 *  gave it; null when it has none) and when it was made. */
export async function pagesLive(): Promise<{ commit: string | null; at: number | null }> {
  const r = await call(`https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/pages/projects/${env('PAGES_PROJECT')}`, env('CLOUDFLARE_API_TOKEN'), {});
  type Project = { canonical_deployment?: { created_on?: string; deployment_trigger?: { metadata?: { commit_hash?: unknown } } } };
  const d = (await r.json()) as { success?: boolean; result?: Project };
  if (!d?.success || !d.result) throw new Error('no project in the answer');
  const c = d.result.canonical_deployment, hash = c?.deployment_trigger?.metadata?.commit_hash;
  return { commit: typeof hash === 'string' && /^[0-9a-f]{7,40}$/.test(hash) ? hash : null, at: c?.created_on ? Date.parse(c.created_on) : null };
}
