// The friends' site's publish asked of GitHub (docs/sharing.md "Publish"): a change a static share may show (its make
// or change, a trail's hike, track, photo or cover while one is live: share.ts) asks for a check PUB_DELAY_MS on;
// repeats in between fold into it (so two checks are PUB_DELAY_MS apart at least). A static share's end is a check at its
// time. The check runs at the record's one alarm (storeObject.ts arm) and dispatches umeway's publish.yml only when the
// static shares' versions moved since the last dispatch GitHub took (contract/pub.ts pubVersion). 公開する
// (`share_publish`) dispatches at the alarm's next run, whatever the versions, at most once a PUB_NOW_MS. No token
// (GH_PUBLISH_TOKEN unset): none of it. A failed dispatch is never tried again (the next change's or the nightly run
// carries it). Free of the Workers runtime (test/pubDispatch.test.ts).

export const PUB_DISPATCH_URL = 'https://api.github.com/repos/umeway/umeway.github.io/actions/workflows/publish.yml/dispatches';
export const PUB_DELAY_MS = 2 * 60_000;
const PUB_NOW_MS = 60_000;

/** The plan as kept (the object's storage, one key): the next check's time, the last check's, the versions GitHub last
 *  took (share id.version, space-separated), whether 公開する asked. */
interface PubState { due: number | null; at: number; v: string; now: boolean }
const NONE: PubState = { due: null, at: 0, v: '', now: false };
const KEY = 'pub_dispatch';

export interface PubIO {
  token: string | undefined;
  kv: { get<T>(k: string): T | undefined; put<T>(k: string, v: T): void };
  now(): number;
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** `pub.dispatch`: GitHub's status (0: no answer), or `notoken` once. */
  log(d: { ok: boolean; st?: number; why: 'notoken' | 'now' | 'change' }): void;
}

export class PubPlan {
  private s: PubState | null = null;
  private told = false;

  constructor(private io: PubIO) {}

  private get state(): PubState {
    return (this.s ??= { ...NONE, ...this.io.kv.get<PubState>(KEY) });
  }
  private put(s: PubState): void {
    this.s = s;
    this.io.kv.put(KEY, s);
  }
  private get on(): boolean {
    return !!this.io.token?.trim();
  }
  /** On, else told once. */
  private ask(): boolean {
    if (!this.on && !this.told) {
      this.told = true;
      this.io.log({ ok: false, why: 'notoken' });
    }
    return this.on;
  }

  /** A change the site may show: a check PUB_DELAY_MS on, unless one is pending. True: a new time (arm the alarm). */
  soon(): boolean {
    if (!this.ask() || this.state.due !== null) return false;
    this.put({ ...this.state, due: this.io.now() + PUB_DELAY_MS });
    return true;
  }

  /** 公開する: a dispatch at the alarm's next run (now); `busy` within PUB_NOW_MS of the last check or one pending. */
  now(): 'ok' | 'busy' | 'off' {
    if (!this.ask()) return 'off';
    const s = this.state, now = this.io.now();
    if (s.now || now - s.at < PUB_NOW_MS) return 'busy';
    this.put({ ...s, due: now, now: true });
    return 'ok';
  }

  /** The alarm's time for it: the check's, or the next static share's end (`end`), the earlier; null: none. */
  at(end: () => number | null): number | null {
    if (!this.on) return null;
    const due = this.state.due, e = end();
    return due === null ? e : e === null ? due : Math.min(due, e);
  }

  /** At the alarm: a check if one is due or a static share ended since the last (`ended(since)`); a dispatch if 公開する
   *  asked or the versions moved (`versions`: null when they can't be read now, the read budget spent: none). */
  async run(ended: (since: number) => boolean, versions: () => Promise<string | null>): Promise<void> {
    if (!this.on) return;
    const s = this.state, now = this.io.now();
    if ((s.due === null || s.due > now) && !ended(s.at)) return;
    // (in memory while it runs: a change meanwhile asks for a check of its own)
    this.s = { ...s, due: null, at: now, now: false };
    let v: string | null = null, took = s.v;
    try {
      v = await versions();
    } catch {
      v = null;
    }
    if (s.now || (v !== null && v !== s.v)) {
      const st = await this.dispatch();
      this.io.log({ ok: st === 204, st, why: s.now ? 'now' : 'change' });
      if (st === 204 && v !== null) took = v;
    }
    this.put({ ...this.state, v: took });
  }

  /** POST the workflow's dispatch; its status (204 taken), 0 without an answer in 10 s. */
  private async dispatch(): Promise<number> {
    try {
      const r = await this.io.fetch(PUB_DISPATCH_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.io.token!.trim()}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'island-fund-relay' },
        body: JSON.stringify({ ref: 'main' }),
        signal: AbortSignal.timeout(10_000)
      });
      return r.status;
    } catch {
      return 0;
    }
  }
}
