// A GitHub REST call from the relay (deadman.ts, jobs.ts): the repo's API, the headers, and a deadline, so a hung call
// never holds an alarm or the /jobs refresh's single flight (jobsKeeper.ts) for the instance's life. (archive.ts keeps
// its own: a 30 s limit for uploads, its errors by step.)

const GH_API = 'https://api.github.com/repos/huangwaylon/fitness';
const UA = 'island-fund-relay (huangwaylon/fitness relay)';
/** A call's limit (GitHub answers these in well under a second). */
export const GH_TIMEOUT_MS = 10_000;

/** `path` under the repo (`/issues`, `/actions/…`), `body` as JSON; rejects with a TimeoutError past GH_TIMEOUT_MS. */
export function ghFetch(fetch: typeof globalThis.fetch, token: string, path: string, o: { method?: string; body?: unknown } = {}): Promise<Response> {
  return fetch(`${GH_API}${path}`, {
    method: o.method ?? 'GET',
    signal: AbortSignal.timeout(GH_TIMEOUT_MS),
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' },
    ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {})
  });
}
