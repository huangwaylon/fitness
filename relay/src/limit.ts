// Counts per key in a fixed window (a minute, an hour), in memory: the isolate's and the objects' rate limits. A new
// object or isolate forgets them; each limit's doc says why that is enough.

export class WindowCounter<K = string> {
  private win = -1;
  private n = new Map<K, number>();
  /** `maxKeys`: past that many keys in a window, the count starts over (a flood of keys forgets the window early). */
  constructor(private readonly windowMs: number, private readonly maxKeys = Infinity) {}

  private at(now: number): Map<K, number> {
    const w = Math.floor(now / this.windowMs);
    if (w !== this.win) (this.win = w), this.n.clear();
    return this.n;
  }

  /** Count one for `k` (at `now`); its count in this window, this one included. */
  hit(k: K, now: number): number {
    const n = this.at(now);
    if (!n.has(k) && n.size >= this.maxKeys) n.clear();
    const v = (n.get(k) ?? 0) + 1;
    n.set(k, v);
    return v;
  }

  /** `k`'s count in this window (at `now`), uncounted. */
  get(k: K, now: number): number {
    return this.at(now).get(k) ?? 0;
  }
}
