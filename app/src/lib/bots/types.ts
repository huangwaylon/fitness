// ボット's one shape for every bot (docs/bots.md): a driver reads a bot's status and words it; the tone is
// health (colour), `needsLook` whether a person must act (the dot's 「!」). Pure: no client, no i18n, so the island's
// chunk (the HUD's dot, components/bots/summary.svelte.ts) can rank the bots without loading one.
import type { KeyedMiss } from '#lib/keyed.ts';

/** good 順調, busy 起動中・取得中 (drawn as good), warn 一部不調・遅れ・保留, bad 不調・故障, idle 待機中・停止中・オフ・まだ,
 *  unknown never read (不明). */
export type BotTone = 'good' | 'busy' | 'warn' | 'bad' | 'idle' | 'unknown';
/** The verdict's word, one table for the three bots (i18n/bots: `bots.w.*`). */
export type BotWord = 'healthy' | 'starting' | 'fetching' | 'trouble' | 'late' | 'held' | 'needsYou' | 'failing' | 'broken' | 'waiting' | 'stopped' | 'off' | 'none' | 'unknown';

export interface BotVerdict {
  tone: BotTone;
  /** The word's id (kept with the dot: the tab says it before the bot's chunk loads). */
  w: BotWord;
  word: string;
  sentence: string;
  needsLook: boolean;
  /** What the person must do, while `needsLook` (the verdict card's headline; else 「確認してください」). */
  act?: string;
}

/** The card as a bot's status reads it (its driver adds needsLook and act). */
export type VerdictView = Omit<BotVerdict, 'needsLook' | 'act'>;

/** A くわしく row (components/bots/FactList.svelte). */
export interface Fact { id: string; label: string; value: string; href?: string }

/** keyed.ts's miss in the bots' words (their pages and their logs': its.fail, gym.fail): no key `no_key`, no answer
 *  (or the caller's abort) `offline`, `timeout`; a status the caller words itself (`http`, the Worker's code). */
export const botErr = (why: KeyedMiss): string => (why === 'unpaired' ? 'no_key' : why === 'unreached' || why === 'aborted' ? 'offline' : why === 'timeout' ? 'timeout' : 'http');

/** A Worker's error code as the log may keep it (a short token), else `http`. */
export const errCode = (x: unknown): string => (typeof x === 'string' && /^[a-z_]{1,32}$/.test(x) ? x : 'http');

/** A read: the status, or why not (`offline`, `http`, `json`, `no_key`, a Worker's code); a refusal may carry the status. */
export type BotReply<S> = { ok: true; status: S } | { ok: false; err: string; http: number | null; status?: S | null };

export interface BotDriver<S> {
  fetch(signal?: AbortSignal): Promise<BotReply<S>>;
  /** A kept status read back (lastKnown), or null. */
  parse(x: unknown): S | null;
  verdict(s: S, now: number): BotVerdict;
  /** The shown page's poll (保養所 15 s while running, else 60 s). */
  pollMs(s: S | null): number;
}

/** What a dot shows: tone and 「!」. */
export interface BotMark { tone: BotTone; needsLook: boolean }

const RANK: readonly BotTone[] = ['bad', 'warn', 'unknown', 'busy', 'good', 'idle'];

/** The worst of some tones (bad > warn > unknown > busy > good > idle); `none` for none. */
export const worstTone = <T extends BotTone>(tones: readonly T[], none: T): T => (RANK.find((r) => tones.includes(r as T)) as T | undefined) ?? none;

/** The worst of some bots (worstTone), needing a look when any does; null for none. */
export function worst(list: readonly BotMark[]): BotMark | null {
  if (!list.length) return null;
  return { tone: worstTone(list.map((m) => m.tone), 'unknown'), needsLook: list.some((m) => m.needsLook) };
}

/** A dot as drawn: busy as good; a good or idle bot needing a look raised to warn, its word 要対応 (`w`). */
export function shown(m: BotMark & { w?: BotWord | null }): { tone: Exclude<BotTone, 'busy'>; look: boolean; w: BotWord } {
  const base = m.tone === 'busy' ? 'good' : m.tone;
  const raise = m.needsLook && (base === 'good' || base === 'idle');
  return { tone: raise ? 'warn' : base, look: m.needsLook, w: raise ? 'needsYou' : (m.w ?? 'unknown') };
}

/** A status read at `at` is stale at `now` once older than 3 polls. */
export const staleAt = (at: number | null, pollMs: number, now: number): boolean => at === null || now - at > 3 * pollMs;
