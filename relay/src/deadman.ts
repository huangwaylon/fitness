// The alerting's dead-man's switch (docs/ops/runbook.md §0): health.yml reads `/health/log` every half hour, and every
// alert but this one comes from it. The record keeps the last read's time (noted at most every NOTE_MS); the 03:00
// cron (index.ts) opens "Ops: alerting: no health run in 3 h" when it is older than STALE_MS, with the GitHub App's
// token (its/worker/src/ghApp.ts, narrowed to `issues: write` on fitness). One issue at a time: an open one gets a
// comment; a fresh read later closes it.

/** The storage keys: the last read's time (ms), and the issue this opened (its number). */
export const HEALTH_READ = 'health|read', HEALTH_ISSUE = 'health|issue';
/** A read this old at 03:00 is a stopped health check. */
export const STALE_MS = 3 * 3_600_000;
/** The last read's time is written at most this often (~48 rows a day at most). */
export const NOTE_MS = 30 * 60_000;
export const DEADMAN_TITLE = 'Ops: alerting: no health run in 3 h';
const API = 'https://api.github.com/repos/huangwaylon/fitness';
const UA = 'island-fund-relay (huangwaylon/fitness relay)';

export interface DeadmanDeps {
  storage: { get<T>(k: string): Promise<T | undefined>; put<T>(k: string, v: T): Promise<void>; delete(k: string): Promise<boolean> };
  now: number;
  fetch: typeof fetch;
  /** The App's installation token (null: none minted). */
  token(): Promise<string | null>;
}

/** What the check did: `ok` (fresh), `first` (no read noted yet: now is), `opened`, `commented`, `closed`, or why not
 *  (`no_token`, `gh_<status>`). */
export type DeadmanOut = 'ok' | 'first' | 'opened' | 'commented' | 'closed' | 'no_token' | `gh_${number}`;

/** The 03:00 check. Never throws but for the fetch's own. */
export async function deadmanCheck(d: DeadmanDeps): Promise<DeadmanOut> {
  const last = await d.storage.get<number>(HEALTH_READ);
  if (last === undefined) return (await d.storage.put(HEALTH_READ, d.now), 'first');
  const fresh = d.now - last < STALE_MS;
  const mine = await d.storage.get<number>(HEALTH_ISSUE);
  if (fresh && mine === undefined) return 'ok';
  const token = await d.token();
  if (!token) return 'no_token';
  const gh = (path: string, method = 'GET', body?: unknown) => d.fetch(`${API}${path}`, {
    method,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const hours = Math.floor((d.now - last) / 3_600_000);
  if (fresh) {
    const r = await gh(`/issues/${mine}`, 'PATCH', { state: 'closed' });
    if (!r.ok && r.status !== 404) return `gh_${r.status}`;
    await d.storage.delete(HEALTH_ISSUE);
    return 'closed';
  }
  const why = `The relay's 03:00 check: \`/health/log\` last read ${hours} h ago (health.yml reads it every 30 min, dispatched by its-bot). Investigate: docs/ops/runbook.md §0 (its-bot's dispatch, health.yml's runs, the HEALTH_TOKEN secret).`;
  // (one at a time: this one's, else any open `Ops: alerting:` issue)
  let open = mine;
  if (open === undefined) {
    const r = await gh('/issues?state=open&labels=alert&per_page=50');
    if (!r.ok) return `gh_${r.status}`;
    const list = (await r.json()) as { number?: unknown; title?: unknown; pull_request?: unknown }[];
    const hit = Array.isArray(list) ? list.find((i) => !i.pull_request && typeof i.title === 'string' && i.title.startsWith('Ops: alerting:')) : undefined;
    open = typeof hit?.number === 'number' ? hit.number : undefined;
  }
  if (open !== undefined) {
    const r = await gh(`/issues/${open}/comments`, 'POST', { body: why });
    if (r.ok) return (await d.storage.put(HEALTH_ISSUE, open), 'commented');
    if (r.status !== 404 && r.status !== 410) return `gh_${r.status}`;
  }
  const r = await gh('/issues', 'POST', { title: DEADMAN_TITLE, body: why, labels: ['alert'] });
  if (!r.ok) return `gh_${r.status}`;
  const n = ((await r.json()) as { number?: unknown }).number;
  if (typeof n === 'number') await d.storage.put(HEALTH_ISSUE, n);
  return 'opened';
}
