// The gym bot's settings as ボット's ジム tab talks to them (docs/bots.md; the shapes are the shared contract.ts): the
// members-only GET /gym/config (lib/keyed.ts) and POST /gym/act (lib/bots/call.ts, logged as gym.fail `act`), both with
// this phone's key. Answers are checked (contract/guards.ts): garbage is a failure, never shown.
import { getKey } from '#lib/sync/storage.ts';
import { linkKey } from './linkKey.ts';
import { keyed } from '#lib/keyed.ts';
import { errCode } from '#lib/bots/types.ts';
import { botCall, failOf, logFail } from '#lib/bots/call.ts';
import { isNum, isRec, isText } from '#lib/contract/guards.ts';
import { GYM_URL } from './status.ts';
import { takeEarly } from './early.ts';
import {
  CHANGE_KINDS, CHECK_ACT_MS, DAYS_SHOWN, HOME_GYM, INTERVALS, LESSON_KINDS, at, isClock, isDay, isGymId as isGym, isSlotClock,
  type ActInput, type Change, type ChangeKind, type Day, type DayRow, type GymConfig, type LessonKind, type OpenSlot, type Rule, type StatusDay
} from './contract.ts';

export type { GymConfig };

const str = (x: unknown): x is string => isText(x, 2000);
const optStr = (x: unknown): string | null | undefined => (x === null ? null : str(x) ? x : undefined);
const optNum = (x: unknown): number | null | undefined => (x === null || x === undefined ? null : isNum(x) ? x : undefined);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

function parseDay(x: unknown): StatusDay | null {
  if (!isRec(x) || !isDay(x.day) || !str(x.date) || !str(x.rule)) return null;
  const from = optStr(x.from ?? null);
  const soft = x.soft ?? false;
  return from === undefined || typeof soft !== 'boolean' ? null : { day: x.day, date: x.date, rule: x.rule, from, soft, ...(isGym(x.gym) ? { gym: x.gym } : {}) };
}

function parseRule(x: unknown): Rule | null | undefined {
  if (x === null || x === 'any' || x === 'skip') return x;
  return Array.isArray(x) && x.length === 2 && isSlotClock(x[0]) && isSlotClock(x[1]) ? [x[0], x[1]] : undefined;
}

function parseRow(x: unknown): DayRow | null {
  if (!isRec(x) || !isDay(x.day) || typeof x.usual !== 'boolean' || typeof x.resettable !== 'boolean' || typeof x.base !== 'string' || !Array.isArray(x.announced)) return null;
  const rule = parseRule(x.rule);
  const from = optNum(x.from);
  if (rule === undefined || from === undefined || !x.announced.every((c) => typeof c === 'string' && CLOCK.test(c))) return null;
  return { day: x.day, rule, usual: x.usual, weekend: x.weekend === true, from, announced: [...(x.announced as string[])], resettable: x.resettable, base: x.base.slice(0, 12), ...(isGym(x.gym) ? { gym: x.gym } : {}) };
}

/** A change, or null when garbled (left out). */
function parseChange(x: unknown): Change | null {
  if (!isRec(x) || !isNum(x.t) || (x.by !== 'A' && x.by !== 'B') || !(CHANGE_KINDS as readonly string[]).includes(x.a as string) || !str(x.who) || !str(x.text)) return null;
  if (x.d !== null && !isDay(x.d)) return null;
  return {
    t: x.t, by: x.by, who: x.who.slice(0, 40), a: x.a as ChangeKind, d: x.d as string | null, text: x.text,
    ...(isSlotClock(x.s) && isSlotClock(x.e) ? { s: x.s, e: x.e } : {}), ...(isNum(x.at) ? { at: x.at } : {}), ...(isNum(x.m) ? { m: x.m } : {}),
    ...(isGym(x.g) ? { g: x.g } : {}), ...(x.filled === true ? { filled: true as const } : {})
  };
}

/** Open slots (🔎's, the config's `open`): the readable ones (at most a half hour's each of every day shown: garbage
 *  never unbounded; the page groups them by day). */
function parseSlots(x: unknown): OpenSlot[] {
  if (!Array.isArray(x)) return [];
  // (the away gym's lessons start on the quarter hour: any clock there; the home gym's are on the half hour)
  return x.filter((s): s is OpenSlot => {
    if (!isRec(s) || !isDay(s.day) || !Array.isArray(s.programs)) return false;
    const clock = isGym(s.gym) && s.gym !== HOME_GYM ? isClock : isSlotClock;
    return clock(s.start) && clock(s.end);
  }).slice(0, DAYS_SHOWN * 48).map((s) => ({
    day: s.day, start: s.start, end: s.end, programs: s.programs.filter((p) => p === 'training' || p === 'pilates'),
    ...(isGym(s.gym) ? { gym: s.gym } : {}), ...((LESSON_KINDS as readonly unknown[]).includes(s.kind) ? { kind: s.kind as LessonKind } : {})
  }));
}

/** A /gym/config answer as the page reads it, or null when it isn't one (another version, a proxy's page, garbage, an
 *  older Worker without the rows). All or nothing for the calendar and 📋's words; a garbled change is left out. */
export function parseConfig(x: unknown): GymConfig | null {
  if (!isRec(x) || x.v !== 1 || !isNum(x.now) || !str(x.title) || !str(x.check) || !Array.isArray(x.days) || typeof x.paused !== 'boolean') return null;
  if (!Array.isArray(x.rows) || !x.rows.length || !isNum(x.intervalMin)) return null;
  const days = x.days.map(parseDay);
  const rows = x.rows.map(parseRow);
  const notice = optStr(x.notice ?? null);
  const [lastCheck, nextCheck, checkReadyAt] = [optNum(x.lastCheck), optNum(x.nextCheck), optNum(x.checkReadyAt)];
  if (days.some((d) => d === null) || rows.some((r) => r === null) || notice === undefined) return null;
  if (lastCheck === undefined || nextCheck === undefined || checkReadyAt === undefined) return null;
  const intervals = Array.isArray(x.intervals) ? x.intervals.filter((m): m is number => (INTERVALS as readonly unknown[]).includes(m)) : [...INTERVALS];
  return {
    v: 1, now: x.now, title: x.title, days: days as StatusDay[], notice, check: x.check, text: typeof x.text === 'string' ? x.text : '', paused: x.paused,
    intervalMin: x.intervalMin, lastCheck, nextCheck, rows: rows as DayRow[], defaultDays: isNum(x.defaultDays) ? x.defaultDays : 4,
    intervals: intervals.length ? intervals : [...INTERVALS], checkReadyAt, checking: x.checking === true,
    changes: Array.isArray(x.changes) ? x.changes.slice(0, 20).map(parseChange).filter((c): c is Change => c !== null) : [],
    open: parseSlots(x.open), openAt: optNum(x.openAt) ?? null
  };
}

/** Whether `after`, the settings read again after a 今すぐ確認 whose answer was lost (a timeout, the network), show a
 *  check that ran since `before`: its time past the last one before, and the 🔎 cooldown on (a 🔎 within the minute). */
export const checkRan = (before: GymConfig | null, after: GymConfig): boolean =>
  !after.checking && after.lastCheck !== null && after.checkReadyAt !== null && after.lastCheck > (before?.lastCheck ?? -Infinity);

/** いま空いている枠: the last check's open slots that haven't started by `now` (an older Worker's config: none). */
export const openAt = (cfg: GymConfig, now: number): OpenSlot[] => (cfg.open ?? []).filter((s) => at(s.day, s.start) > now);

/** A fetch's outcome: the settings, or `hide` (no key, a Worker without the route or the rows, or that won't take the
 *  key), `failed` (a server error, garbage) or `unreached` (no answer: offline, a timeout, or a preflight an older
 *  Worker refused without CORS, which the browser can't tell apart; the caller's abort too, which the page ignores). */
export type ConfigReply = { ok: true; config: GymConfig } | { ok: false; why: 'hide' | 'failed' | 'unreached' | 'link' };

/** How long /gym/config's whole answer is waited for (a hung network: lie-fi), then `unreached`: the last one kept is
 *  shown meanwhile (gymActs.svelte.ts). */
const CONFIG_MS = 15_000;

/** GET /gym/config with this phone's key (the LINE link's first: linkKey.ts; `link` when the Worker refuses that one:
 *  401, a rotated LINK_KEY on an old card) (lib/keyed.ts: its failure logged as keyed.fail `gym`); the read gym.html
 *  began, if it did (early.ts). Never throws. */
export async function fetchConfig(signal?: AbortSignal, url = GYM_URL, key = linkKey() ?? getKey(), ms = CONFIG_MS): Promise<ConfigReply> {
  const late = AbortSignal.timeout(ms), both = signal ? AbortSignal.any([signal, late]) : late;
  const r = await keyed(url && `${url}/gym/config`, key, { signal: both, cache: 'no-store' }, undefined, (s) => takeEarly('c', url, s, key));
  if (!r.ok && r.why === 'refused' && r.res?.status === 401 && key && key === linkKey()) return { ok: false, why: 'link' };
  if (!r.ok) return { ok: false, why: r.why === 'unpaired' || r.why === 'refused' ? 'hide' : r.why === 'failed' ? 'failed' : 'unreached' };
  // (the body under the same deadline: the signal aborts its read too)
  const json: unknown = await r.res.json().catch(() => (late.aborted ? undefined : null));
  if (json === undefined) return { ok: false, why: 'unreached' };
  const config = parseConfig(json);
  if (config) return { ok: true, config };
  // a Worker from before the calendar: 📋's parts only
  return { ok: false, why: isRec(json) && json.v === 1 && !('rows' in json) ? 'hide' : 'failed' };
}

/** What ジム's settings show after a fetch, given the last good answer: hidden until one comes (an unreached Worker is
 *  most likely an older one, so no error), then a failure keeps it under the retry row; `hide` and `link` drop it. */
export function settle(cfg: GymConfig | null, r: ConfigReply): { cfg: GymConfig | null; state: 'hidden' | 'ok' | 'failed' } {
  if (r.ok) return { cfg: r.config, state: 'ok' };
  if (r.why === 'hide' || r.why === 'link' || (r.why === 'unreached' && !cfg)) return { cfg: null, state: 'hidden' };
  return { cfg, state: 'failed' };
}

// ---- POST /gym/act ----

/** An act's outcome: the config after it (🔎: its lines and slots too), or why not: the Worker's code (`stale` with the
 *  config, `cooldown` with the seconds, the bot's `hint` in its words) or the phone's (offline, timeout, json, no_key). */
export type ActReply =
  /** `filled`: a gym act's days its `fill` set to 終日 (their undo `unset`s them). */
  | { ok: true; changed: boolean; config: GymConfig; lines?: string[]; partial?: boolean; slots?: OpenSlot[]; filled?: Day[] }
  | { ok: false; err: string; http: number | null; hint?: string; config?: GymConfig; retryAfter?: number };

/** The codes the page words itself (the bot's refusals): logged at info, the rest at warn. */
const EXPECTED = new Set(['stale', 'cooldown', 'running', 'paused', 'mode_off', 'offline', 'day_passed', 'bad_range', 'from_passed', 'from_after_day', 'from_after_window']);

/** An act's whole answer waited for this long (`timeout`); 今すぐ確認's, the contract's CHECK_ACT_MS (its requests). */
const ACT_MS = 20_000;

/** POST /gym/act with this phone's key. Never throws; the caller's abort is no failure (an act passes none:
 *  components/bots/gymActs.svelte.ts; 今すぐ確認 the page's life). */
export async function postAct(input: ActInput, signal?: AbortSignal, url = GYM_URL, key = linkKey() ?? getKey()): Promise<ActReply> {
  // (a dead signal sends nothing: aborted)
  const c = await botCall(`${url}/gym/act`, key, { method: 'POST', json: input, signal }, input.a === 'check' ? CHECK_ACT_MS : ACT_MS);
  let r: ActReply;
  if (!c.res) r = { ok: false, ...failOf(c)!, http: null };
  else {
    const o = isRec(c.body) ? c.body : {};
    const config = parseConfig(o.config) ?? undefined;
    if (c.res.ok && o.ok === true && config) {
      r = {
        ok: true, changed: o.changed === true, config,
        ...(Array.isArray(o.filled) ? { filled: o.filled.filter(isDay).slice(0, 25) } : {}),
        ...(Array.isArray(o.lines) ? { lines: o.lines.filter((l): l is string => typeof l === 'string').slice(0, 200), partial: o.partial === true, slots: parseSlots(o.slots) } : {})
      };
    } else {
      const retry = Number(c.res.headers.get('Retry-After'));
      r = {
        ok: false, err: c.res.ok ? 'json' : errCode(o.error), http: c.res.status, ...(str(o.hint) ? { hint: o.hint } : {}), ...(config ? { config } : {}),
        ...(retry > 0 ? { retryAfter: retry } : {})
      };
    }
  }
  if (!r.ok) logFail('gym.fail', 'act', r, c, signal, EXPECTED.has(r.err) ? 1 : 2);
  return r;
}
