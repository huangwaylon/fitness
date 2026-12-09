// The ITS booker's Worker (its/README.md) as ボット's 保養所 tab talks to it: GET /its/status, PUT /its/settings,
// POST /its/run and the push routes (POST /its/push/*: lib/its/push.ts), each with this phone's key (the guest's reads the status and pushes; the Worker refuses it 401 on /its/settings and /its/run).
// Answers are checked (parseStatus, on contract/guards.ts: another version, a proxy's page or garbage is null); a call
// never throws, and a failure is logged (`its.fail`: the call, the HTTP status, the Worker's error code, the request id;
// never the key). lib/keyed.ts with a request id (the Worker logs it as `rid=`) and the body read either way (a 409's
// status in it), logged as its.fail (its code and rid, which keyed.fail doesn't carry). No demo mode:
// ボット has no 保養所 tab there (the e2e mocks the Worker).
import {
  BOOKING_KINDS, EVENT_KINDS, INTERVALS_SEC, MAX_NAME, MAX_SITE_NAME, PHASES, PUSH_ROUTES, REASONS, VERDICTS, isDate, isId, isName,
  type BookingEntry, type IntervalSec, type ItsEvent, type ItsPushStatus, type ItsSettings, type ItsSettingsInput, type ItsStatus, type Member,
  type PushEndpointInput, type PushKind, type PushOutcome, type PushSubscribeInput,
  type Reason, type RunInput, type ScanMinute, type Verdict
} from './contract.ts';
import { keyed } from '#lib/keyed.ts';
import { botErr, errCode } from '#lib/bots/types.ts';
import { getKey } from '#lib/sync/storage.ts';
import { isRec, numOrNull, strOrNull, strs } from '#lib/contract/guards.ts';
import { log } from '#lib/sync/log.ts';
import { ITS_ORIGIN } from '#lib/config/origins.ts';

/** The Worker's origin; VITE_ITS_URL overrides it (empty = ボット's 保養所 tab hidden), as GYM_URL does. */
export const ITS_URL: string = (import.meta.env?.VITE_ITS_URL as string | undefined) ?? ITS_ORIGIN;

const member = (x: unknown): Member | null => (x === 'A' || x === 'B' ? x : null);
/** The names the contract allows (isName: no control or bidi character, ≤ max), the rest left out. */
const names = (x: unknown, max: number): string[] => (Array.isArray(x) ? x.filter((s): s is string => isName(s, max)) : []);

function parseSettings(x: unknown): ItsSettings | null {
  if (!isRec(x) || typeof x.paused !== 'boolean' || typeof x.autoConfirm !== 'boolean' || !INTERVALS_SEC.includes(x.intervalSec as IntervalSec)) return null;
  if (!Number.isInteger(x.guests) || !Array.isArray(x.dates) || !x.dates.every(isDate)) return null;
  return {
    v: 1, paused: x.paused, intervalSec: x.intervalSec as IntervalSec, dates: [...x.dates as string[]], guests: x.guests as number,
    skip: names(x.skip, MAX_SITE_NAME), priority: names(x.priority, MAX_NAME), autoConfirm: x.autoConfirm, updatedAt: numOrNull(x.updatedAt), updatedBy: member(x.updatedBy),
    // the allow-list, from a Worker that keeps one (absent: every facility not skipped is searched)
    ...(Array.isArray(x.search) ? { search: names(x.search, MAX_SITE_NAME) } : {})
  };
}

function parseBooking(x: unknown): BookingEntry | null {
  if (!isRec(x) || !BOOKING_KINDS.includes(x.kind as BookingEntry['kind']) || !isDate(x.date) || !isName(x.hotel, MAX_SITE_NAME) || numOrNull(x.at) === null) return null;
  return { id: strOrNull(x.id) ?? '', kind: x.kind as BookingEntry['kind'], date: x.date, hotel: x.hotel, ...(typeof x.number === 'string' ? { number: x.number } : {}), at: x.at as number, runId: strOrNull(x.runId) ?? '' };
}

function parseEvent(x: unknown): ItsEvent | null {
  if (!isRec(x) || !EVENT_KINDS.includes(x.kind as ItsEvent['kind']) || numOrNull(x.t) === null) return null;
  return {
    runId: strOrNull(x.runId) ?? '', seq: numOrNull(x.seq) ?? 0, t: x.t as number, kind: x.kind as ItsEvent['kind'],
    ...(isDate(x.date) ? { date: x.date } : {}), ...(typeof x.hotel === 'string' ? { hotel: x.hotel } : {}), ...(typeof x.detail === 'string' ? { detail: x.detail } : {})
  };
}

function parseRunner(x: unknown): ItsStatus['runner'] {
  if (!isRec(x) || numOrNull(x.lastSeen) === null || numOrNull(x.startedAt) === null) return null;
  const sv = isRec(x.solves) ? x.solves : {};
  const err = isRec(x.lastError) && numOrNull(x.lastError.at) !== null ? x.lastError : null;
  const fails: Record<string, number> = {};
  if (isRec(x.failuresByStep)) for (const [k, v] of Object.entries(x.failuresByStep)) if (numOrNull(v) !== null) fails[k] = v as number;
  return {
    runId: strOrNull(x.runId) ?? '', runUrl: strOrNull(x.runUrl), sha: strOrNull(x.sha), host: x.host === 'local' ? 'local' : 'actions',
    startedAt: x.startedAt as number, deadline: numOrNull(x.deadline),
    phase: PHASES.find((p) => p === x.phase) ?? 'starting',
    scans: numOrNull(x.scans) ?? 0, scanFailures: numOrNull(x.scanFailures) ?? 0, lastScanAt: numOrNull(x.lastScanAt), lastOkAt: numOrNull(x.lastOkAt),
    solves: { ok: numOrNull(sv.ok) ?? 0, failed: numOrNull(sv.failed) ?? 0, lastOkAt: numOrNull(sv.lastOkAt), lastSecs: numOrNull(sv.lastSecs), lastSpot: sv.lastSpot === 'centre' || sv.lastSpot === 'left' ? sv.lastSpot : null },
    failuresByStep: fails,
    lastError: err && { at: err.at as number, step: strOrNull(err.step) ?? '?', status: numOrNull(err.status), cls: strOrNull(err.cls) ?? '?' },
    unsynced: numOrNull(x.unsynced) ?? 0, lastSeen: x.lastSeen as number,
    settingsAt: numOrNull(x.settingsAt), mailOk: typeof x.mailOk === 'boolean' ? x.mailOk : null
  };
}

/** One minute of the last hour's reads (`recentMinutes`), or null when garbled. */
function parseMinute(x: unknown): ScanMinute | null {
  if (!isRec(x) || numOrNull(x.minute) === null || numOrNull(x.n) === null) return null;
  const codes: Record<string, number> = {};
  if (isRec(x.codes)) for (const [k, v] of Object.entries(x.codes)) if (isId(k) && numOrNull(v) !== null) codes[k] = v as number;
  return { minute: x.minute as number, n: x.n as number, ok: numOrNull(x.ok) ?? 0, fail: numOrNull(x.fail) ?? 0, avail: numOrNull(x.avail) ?? 0, ...(Object.keys(codes).length ? { codes } : {}) };
}

/** A GET /its/status answer as the page reads it, or null when it isn't one. The verdict, the time and the settings
 *  must be there; a garbled booking, event or reason is left out. */
export function parseStatus(x: unknown): ItsStatus | null {
  if (!isRec(x) || x.v !== 1 || numOrNull(x.now) === null || !VERDICTS.includes(x.verdict as Verdict)) return null;
  const settings = parseSettings(x.settings);
  if (!settings) return null;
  const lease = isRec(x.lease) && numOrNull(x.lease.until) !== null ? { holder: strOrNull(x.lease.holder) ?? '', host: x.lease.host === 'local' ? 'local' as const : 'actions' as const, until: x.lease.until as number } : null;
  const dispatch = isRec(x.dispatch) && numOrNull(x.dispatch.at) !== null ? { at: x.dispatch.at as number, ok: x.dispatch.ok === true, status: numOrNull(x.dispatch.status) } : null;
  const c = x.control;
  const control = isRec(c) && (c.action === 'start' || c.action === 'stop') && member(c.by) && numOrNull(c.at) !== null ? { action: c.action as RunInput['action'], by: member(c.by)!, at: c.at as number } : null;
  return {
    v: 1, now: x.now as number, mode: x.mode === 'on' ? 'on' : 'off', sha: strOrNull(x.sha), verdict: x.verdict as Verdict,
    reasons: strs(x.reasons).filter((r): r is Reason => REASONS.includes(r as Reason)),
    settings, runner: parseRunner(x.runner), lease, dispatch, control,
    bookings: Array.isArray(x.bookings) ? x.bookings.map(parseBooking).filter((b): b is BookingEntry => b !== null) : [],
    events: Array.isArray(x.events) ? x.events.map(parseEvent).filter((e): e is ItsEvent => e !== null) : [],
    seen: names(x.seen, MAX_SITE_NAME),
    lastPreflight: numOrNull(x.lastPreflight),
    recentMinutes: Array.isArray(x.recentMinutes) ? x.recentMinutes.map(parseMinute).filter((e) => e !== null) : [],
    // garbled: as push off (no key: 通知's 準備中)
    push: parsePush(x.push) ?? { A: 0, B: 0, G: 0, vapidPublic: null, lastSentAt: null, lastOutcome: null }
  };
}

/** A push status (`ItsStatus.push`, a push route's `push`), or null when garbled. */
function parsePush(x: unknown): ItsPushStatus | null {
  if (!isRec(x) || numOrNull(x.A) === null || numOrNull(x.B) === null) return null;
  const o = isRec(x.lastOutcome) && numOrNull(x.lastOutcome.at) !== null ? x.lastOutcome : null;
  return {
    A: x.A as number, B: x.B as number, G: numOrNull(x.G) ?? 0, vapidPublic: typeof x.vapidPublic === 'string' && /^[A-Za-z0-9_-]{80,100}$/.test(x.vapidPublic) ? x.vapidPublic : null,
    lastSentAt: numOrNull(x.lastSentAt),
    lastOutcome: o && {
      // (codes as the Worker sent them: the page shows none of it yet)
      at: o.at as number, kind: strOrNull(o.kind) as PushKind, code: strOrNull(o.code) as PushOutcome, status: numOrNull(o.status) ?? 0, ...(typeof o.reason === 'string' ? { reason: o.reason } : {})
    }
  };
}

/** A call's outcome: the status (every answer carries the current one), or why not: the Worker's error code (`conflict`
 *  for a 409: someone saved since this draft began, with the current status) or the phone's own (offline, timeout,
 *  json, no_key, http). */
export type ItsReply = { ok: true; status: ItsStatus } | ItsFail;
type ItsFail = { ok: false; err: string; http: number | null; status: ItsStatus | null; rid?: string };
/** A push route's outcome: the push status after it, or why not (the Worker's code: rate_limited, not_subscribed,
 *  push_off, …, or the phone's). */
export type PushReply = { ok: true; push: ItsPushStatus } | { ok: false; err: string; http: number | null };
type Op = 'status' | 'settings' | 'run' | 'push_subscribe' | 'push_unsubscribe' | 'push_test';

/** A call's whole answer waited for this long (`timeout`). */
const CALL_MS = 20_000;

/** One call: the answer read by `parse` (null: not one), or why not. */
async function call<T>(op: Op, method: 'GET' | 'PUT' | 'POST', path: string, body: unknown, signal: AbortSignal | undefined, url: string,
  parse: (json: unknown) => T | null): Promise<{ ok: true; value: T } | ItsFail> {
  // (a dead signal sends nothing: aborted)
  const c = await keyed(`${url}${path}`, getKey(), { method, cache: 'no-store', json: body, ...(signal ? { signal } : {}), rid: true, read: true, own: true }, CALL_MS);
  let r: { ok: true; value: T } | ItsFail;
  if (c.ok) {
    const v = parse(c.body);
    r = v ? { ok: true, value: v } : { ok: false, err: 'json', http: c.res.status, status: null, rid: c.rid };
  } else if (!c.res) r = { ok: false, err: botErr(c.why), http: null, status: null, ...(c.rid ? { rid: c.rid } : {}) };
  else {
    const o = isRec(c.body) ? c.body : {};
    r = { ok: false, err: c.res.status === 409 ? 'conflict' : errCode(o.error), http: c.res.status, status: parseStatus(o.status) ?? parseStatus(c.body), rid: c.rid };
  }
  // leaving the page (its abort) is no failure; a refusal the page words and expects: info
  if (!r.ok && r.err !== 'no_key' && !signal?.aborted) {
    const level = r.err === 'offline' || r.err === 'rate_limited' || r.err === 'not_subscribed' ? 1 : 2;
    log('its.fail', { op, err: r.err, rid: c.rid, ms: c.ms ?? 0, ...(r.http === null ? {} : { http: r.http }) }, level);
  }
  return r;
}

const asStatus = (r: { ok: true; value: ItsStatus } | ItsFail): ItsReply => (r.ok ? { ok: true, status: r.value } : r);
const statusCall = (op: Op, method: 'GET' | 'PUT' | 'POST', path: string, body: unknown, signal: AbortSignal | undefined, url: string) =>
  call(op, method, path, body, signal, url, parseStatus).then(asStatus);

/** GET /its/status. */
export const fetchStatus = (signal?: AbortSignal, url = ITS_URL): Promise<ItsReply> => statusCall('status', 'GET', '/its/status', undefined, signal, url);
/** PUT /its/settings: the draft, from the `updatedAt` it began at. */
export const putSettings = (input: ItsSettingsInput, signal?: AbortSignal, url = ITS_URL): Promise<ItsReply> => statusCall('settings', 'PUT', '/its/settings', input, signal, url);
/** POST /its/run: 開始 or 停止, at once. */
export const postRun = (action: RunInput['action'], signal?: AbortSignal, url = ITS_URL): Promise<ItsReply> => statusCall('run', 'POST', '/its/run', { action } satisfies RunInput, signal, url);

/** POST /its/push/subscribe, /unsubscribe, /test (lib/its/push.ts): `{ok: true, push}`, or why not (a Worker without
 *  the routes: 404). Logged as the other calls (never the endpoint or the keys: they are in the body only). */
export const pushCall = (route: keyof typeof PUSH_ROUTES, body: PushSubscribeInput | PushEndpointInput, signal?: AbortSignal, url = ITS_URL): Promise<PushReply> =>
  call(`push_${route}`, 'POST', PUSH_ROUTES[route], body, signal, url, (x) => (isRec(x) && x.ok === true ? parsePush(x.push) : null))
    .then((r) => (r.ok ? { ok: true, push: r.value } : { ok: false, err: r.err, http: r.http }));
