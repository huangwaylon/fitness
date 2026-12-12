// The week store's data source: the live record's sync or the demo. The store only composes
// and shows; everything that differs between the two lives behind this interface, so no demo branch can reach live
// storage, the queue or the network.
import type { EventType } from '#lib/contract/api.ts';
import type { WeekView } from '#lib/types.ts';
import type { QueuedEvent } from '#lib/sync/queue.ts';
import type { SnapshotCache } from '#lib/sync/cache.ts';
import type { ComposedModel } from './view.ts';

/** A banner held open (hover/focus) keeps its action unsent for at most this long (then both end). */
export const HOLD_MAX_MS = 2 * 60_000;

export interface SendOptions {
  /** An undo window: shown at once, not sent before then. */
  holdMs?: number;
  /** Kept all or none with the other sends of this id (sync/queue.ts `group`): the shop's ぜんぶ かう. */
  group?: string;
  /** A money edit's base: the data it was made over (contract/api.ts FIN_BASE_KEY; a stale one refused, review LM-04). */
  base?: Record<string, unknown>;
}

/** A tap's outcome, known at once (the queue retries until the server acks). */
export interface SendResult {
  ok: boolean;
  /** Only with `holdMs`: take the action back while it is still held (returns false once it was sent). */
  undo?: () => boolean;
  /** Only with `holdMs`: keep holding it (`null`: as long as allowed) or send it `ms` from now; returns the ms granted. */
  hold?: (ms: number | null) => number;
  /** Only with `holdMs`: its data replaced while it is still held, sent `holdMs` from now (one recompute, where an undo
   *  and a send are two); false once it was sent. */
  replace?: (data: Record<string, unknown>, holdMs: number) => boolean;
}

/** The store's status fields a backend drives, and its recompute. */
export interface Host {
  status: 'loading' | 'ready' | 'error' | 'unconfigured';
  syncing: boolean;
  offline: boolean;
  lastSync: Date | null;
  /** The rows are the record's as of this session: a snapshot came, or the relay's welcome said the cache has its last
   *  change (the demo: always). False until then, and again after pairing as someone else. */
  current: boolean;
  /** The rows or events changed: recompute the view. */
  changed(): void;
}

export interface Backend {
  /** The rows the view is composed from (null: nothing to show yet). */
  cache(): SnapshotCache | null;
  /** Events applied on top of the rows (oldest first). */
  events(): QueuedEvent[];
  /** Load, then sync. `background` refreshes respect a floor; `fresh` ones never reuse a fetch already in flight. */
  /** `unpark`: the user asked (a tap on the unsent line): events set aside go again too (queue.ts unpark). */
  refresh(opts: { background?: boolean; fresh?: boolean; unpark?: boolean }): Promise<void>;
  send(type: EventType, data: Record<string, unknown>, opts: SendOptions): SendResult;
  /** Several events at once (a burst: the editor's save), shown at once and sent together: one queue write and one
   *  recompute of the view. No undo or hold. `group`: kept all or none (SendOptions group). */
  sendMany?(events: readonly { type: EventType; data: Record<string, unknown> }[], group?: string): void;
  /** Forget the cached state (after pairing as someone else). */
  reset(): void;
  /** A last touch to the view (the demo's `?demo=harvest`). */
  decorate?(m: ComposedModel, v: WeekView): void;
  /** The model's clock (ms). Default the device's; the demo follows the scene clock, so `?date=` moves its calendar. */
  now?(): number;
}
