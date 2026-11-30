// The history views' pager (HistorySheet, desk HistoryDrawer and HistoryPanel): a feed read FEED_PAGE groups at a
// time, もっと見る for more; a read started before a reset() is dropped when it lands.
import { post } from '#lib/sync/transport.ts';
import { FEED_PAGE, FEED_START, LOG_LIMIT, feedGroups, logError, readFeed, type Feed, type FeedFilter, type LogFilter, type LogPage, type LogRead } from './history.ts';

/** One finlog page, newest first, past `after`; a refusal as logError says it. */
export async function finlogPage(f: LogFilter, after?: number, key?: string): Promise<LogPage | { error: string }> {
  const r = await post<LogPage>('finlog', { ...f, desc: true, limit: LOG_LIMIT, ...(after !== undefined ? { after } : {}) }, key ? { key } : {});
  return r.ok ? { rows: r.rows, ...(r.next !== undefined ? { next: r.next } : {}) } : { error: logError(r) };
}

export class FeedPager {
  feed = $state.raw<Feed>(FEED_START);
  want = $state(FEED_PAGE);
  busy = $state(false);
  /** The last read's refusal (what was read before it stays shown). */
  error = $state<string | null>(null);
  span = $state.raw<FeedFilter>({});
  #read: LogRead = () => Promise.resolve({ rows: [] });
  #gen = 0;
  readonly all = $derived(feedGroups(this.feed, this.span));
  readonly groups = $derived(this.all.slice(0, this.want));
  readonly hasMore = $derived(!this.feed.done || this.all.length > this.want);

  constructor(read?: LogRead) {
    if (read) this.#read = read;
  }

  /** Back to the first page of `read` within `span`; nothing read till fill(). */
  reset(read: LogRead, span: FeedFilter = {}): void {
    this.#gen++;
    this.#read = read;
    this.span = span;
    this.feed = FEED_START;
    this.want = FEED_PAGE;
    this.busy = false;
    this.error = null;
  }

  /** Reads on till `want` groups show (or all is read). */
  async fill(): Promise<void> {
    const gen = this.#gen;
    this.busy = true;
    this.error = null;
    const { error, ...rest } = await readFeed(this.feed, this.#read, this.want, this.span);
    if (gen !== this.#gen) return;
    this.busy = false;
    this.feed = rest;
    this.error = error ?? null;
  }

  /** もっと見る: FEED_PAGE more groups shown, read when not yet. */
  more(): void {
    if (this.busy) return;
    this.want += FEED_PAGE;
    void this.fill();
  }
}
