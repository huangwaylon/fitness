// The gym bot's contract (gym/README.md "The app"): what ボット → ジム reads (the members-only GET /gym/config) and
// sends (POST /gym/act), the public GET /status's payload, the fixed rules both sides draw from, and Tokyo's days and
// clock times. The Worker (gym/src) owns the rules and imports this file; the app reads it. No DOM, no Worker types: it
// imports only contract/guards.ts and contract/tokyo.ts.
import { isRec } from '../contract/guards.ts';
import { addDays, clockAt, isoWeekday, localDateAt } from '../contract/tokyo.ts';

// ---- Tokyo days and clock times: a day is 'YYYY-MM-DD', a clock time 'HH:MM' (both compare as text) ----

export type Day = string;
export type Clock = string;
/** Who acts from the app (POST /gym/act): a member (the guest's key reads /gym/config but is refused there). @public (gym/src) */
export type Member = 'A' | 'B';

/** The Tokyo day of an instant; its clock time (seconds dropped); a day `n` days on: contract/tokyo.ts's. */
export { addDays, clockAt, localDateAt };
/** The instant of a Tokyo day and clock time. */
export const at = (day: Day, clock: Clock): number => Date.parse(`${day}T${clock}:00+09:00`);
/** 0 = Monday … 6 = Sunday. */
export const weekday = (day: Day): number => isoWeekday(day) - 1;
/** Saturday or Sunday: オフ (🔕) unless set. @public (gym/src) */
export const isWeekend = (day: Day): boolean => weekday(day) >= 5;
export const minutesOf = (clock: Clock): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
/** Minutes since midnight as a clock time (kept within the day: 23:59 at most). */
export const clockFrom = (minutes: number): Clock => {
  const m = Math.max(0, Math.min(minutes, 24 * 60 - 1));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// ---- The fixed rules ----

/** Days checked without a setting: today and the next 3, but not a Saturday or Sunday (isWeekend: オフ unless set).
 *  The gym allows 3 reservations at a time, so a few near weekdays at lunch are the usual; the rest wait for a
 *  setting. @public (gym/src) */
export const DAYS_TO_CHECK = 4;
/** What those days are checked for: slots that start and end inside it (12:00 and 12:30). */
export const DEFAULT_WINDOW: readonly [Clock, Clock] = ['12:00', '13:00'];
/** Slots are 30 minutes and start 10:00–21:30. */
export const OPENS = '10:00';
export const CLOSES = '22:00';
export const SLOT_MINUTES = 30;
/** The last slot's start: a ⏰ starts by then, and a ⏳ is before it. */
export const LAST_START = '21:30';
/** The gym's booking page (hacomono: ELEMENT 戸越銀座店's schedule; the bot's Referer too): where a slot is booked. LINE's
 *  alert and 🔎 end with it, the app's いま空いている枠 opens it (through GYMS.togoshi.book). @public (gym/src) */
export const BOOK_URL = 'https://element-gym.hacomono.jp/reserve/schedule/56/44/';
/** How far ahead a day can be set, today included (the gym publishes about 4 weeks ahead). */
export const DAYS_SHOWN = 25;

// ---- The gyms: one home gym; a day may be checked at another instead (DayRow.gym) ----

/** @public (gym/src) */
export type GymId = 'togoshi' | 'chikusa';
/** The gym a day is checked at unless set to another. @public (gym/src, the app's GymPage) */
export const HOME_GYM = 'togoshi' satisfies GymId;
/** Whether a gym act's `fill` sets 🔔 終日 on the day: it has no saved rule (an unset day, or an unset weekend, whose
 *  'skip' is its usual one: a weekend's オフ is never saved, DayRow). A saved 通知オフ, 時間指定 or 終日 is kept.
 *  @public (gym/src) */
export const fillsOn = (row: Pick<DayRow, 'rule' | 'weekend'>): boolean => row.rule === null || (row.weekend && row.rule === 'skip');
/** The gyms a day can be set to besides the home gym. @public (gym/src, the app's GymPage) */
export type AwayGym = Exclude<GymId, 'togoshi'>;
/** @public (gym/src, the app's GymPage) */
export const AWAY_GYMS: readonly AwayGym[] = ['chikusa'];
/** The gyms, home first (the day editor's ジム pills, the bulk bar's). @public (gym/src) */
export const GYM_IDS: readonly GymId[] = [HOME_GYM, ...AWAY_GYMS];
export const isGymId = (x: unknown): x is GymId => (GYM_IDS as readonly unknown[]).includes(x);
export interface GymInfo {
  /** `ELEMENT 戸越銀座店`, `名古屋・千種店` */
  label: string;
  /** In a word: `名古屋` (the pills, toasts, the bulk bar, the changes list). */
  short: string;
  /** The booth checked (千種: its lessons are per booth), or null (戸越: the gym's 自由枠). */
  booth: string | null;
  /** Where a slot is booked (LINE's alert and 🔎, the app's 予約ページ). */
  book: string;
}
export const GYMS: Readonly<Record<GymId, GymInfo>> = {
  togoshi: { label: 'ELEMENT 戸越銀座店', short: '戸越銀座', booth: null, book: BOOK_URL },
  chikusa: { label: '名古屋・千種店', short: '名古屋', booth: 'Aブース', book: 'https://element-gym.hacomono.jp/reserve/schedule/69/69/' }
};
/** A gym's whole name, as the app says it: 「名古屋・千種店 Aブース」, 「ELEMENT 戸越銀座店」 (LINE's: gym/src/messages.ts PLACE). */
export const gymName = (g: GymId): string => (GYMS[g].booth ? `${GYMS[g].label} ${GYMS[g].booth}` : GYMS[g].label);
/** An old (v1) page's away act's 種類 (read, ignored). */
type AwayKind = 'any' | 'weight' | 'pilates';
/** @public (gym/src, the app's GymPage) */
export const AWAY_KINDS: readonly AwayKind[] = ['any', 'weight', 'pilates'];
/** An away gym's lesson, by its program: 💪 ウェイト, 🧘 マシンピラティス, both (ウェイト／ピラティス), or another program
 *  (その他). Each is alerted. */
export type LessonKind = 'weight' | 'pilates' | 'both' | 'other';
export const LESSON_KINDS: readonly LessonKind[] = ['weight', 'pilates', 'both', 'other'];
/** An old (v1) page's away period: its days (both included) at `gym`. */
interface Away { gym: AwayGym; from: Day; to: Day; kind: AwayKind }
/** An away period's nights at most (`to` − `from`). */
export const AWAY_MAX_NIGHTS = 14;

/** Why an away period from `from` to `to` can't be set at `today`, or null: it has ended (`day_passed`), ends before it
 *  starts or is longer than AWAY_MAX_NIGHTS (`bad_away`), or ends past the days shown (`day_too_far`). A `from` before
 *  today is fine and kept as sent (a period under way changed, e.g. ended a day early, re-sends its `from`: its past days are
 *  simply never checked). */
export function awayRefusal(from: Day, to: Day, today: Day): 'day_passed' | 'bad_away' | 'day_too_far' | null {
  if (to < today) return 'day_passed';
  if (to < from || to > addDays(from, AWAY_MAX_NIGHTS)) return 'bad_away';
  return to > addDays(today, DAYS_SHOWN - 1) ? 'day_too_far' : null;
}
/** Minutes between checks; 15 at first. */
export const INTERVALS = [10, 15, 30, 60] as const;
/** 🔎: once a minute for everyone (LINE and the app share it). @public (gym/src) */
export const CHECK_COOLDOWN_MS = 60_000;
/** One lessons call answers this many days from its `date_from`, whatever its `date_to` (the site's limit): an away
 *  gym's days are asked per this many. @public (gym/src) */
export const LESSON_DAYS = 7;
/** The most requests one check makes: the home gym's two programs, and a lessons call per LESSON_DAYS of the days shown.
 *  @public (gym/test) */
export const CHECK_ASKS_MAX = 2 + Math.ceil(DAYS_SHOWN / LESSON_DAYS);
/** The pause before each of a check's requests after its first (ms, the least and the most): the alarm's, and the
 *  app's 今すぐ確認 (someone waiting on it: shorter, still a second at least, to be polite to the site). @public (gym/src) */
export const ASK_GAP_MS = { alarm: [2000, 5000], app: [1000, 1500] } as const;
/** How long the app waits for its 今すぐ確認 (POST /gym/act `check`): a few seconds a request at its most, 30 s at least. */
export const CHECK_ACT_MS = Math.max(30_000, CHECK_ASKS_MAX * 5_000);
/** POST /gym/act's body, at most. @public (gym/src) */
export const ACT_MAX_BYTES = 2048;
/** The app's changes kept (runtime.changes). @public (gym/src) */
export const CHANGES_KEPT = 12;

/** A day's saved rule: any open slot, none, or the slots inside a time range. */
export type Rule = 'any' | 'skip' | [Clock, Clock];

// ---- ⏳ (check from): one rule for LINE's picker, the Worker and the app's editor ----

/** The window a ⏳ must leave a slot in, by the day's rule in force: 🔔 the opening hours, ⏰ its range, 🔕 and 💤
 *  (undefined or null) DEFAULT_WINDOW, which a ⏳ gives them. */
export const fromWindow = (rule: Rule | null | undefined): readonly [Clock, Clock] =>
  rule === 'any' ? [OPENS, CLOSES] : Array.isArray(rule) ? rule : DEFAULT_WINDOW;

/** The first instant a ⏳ on `day` is too late for: the window's last slot starts then (a slot counts only if it
 *  starts after the ⏳). @public (gym/src) */
export const fromLimit = (day: Day, rule: Rule | null | undefined): number => at(day, fromWindow(rule)[1]) - SLOT_MINUTES * 60_000;

/** Why a ⏳ at `when` for `day` is refused at `now`, or null: it has passed, it is after the day, or it leaves no slot
 *  in the day's window. Any Tokyo date from today up to the day itself. */
export function fromRefusal(day: Day, when: number, now: number, rule: Rule | null | undefined): 'from_passed' | 'from_after_day' | 'from_after_window' | null {
  if (when <= now) return 'from_passed';
  if (localDateAt(when) > day) return 'from_after_day';
  return when >= fromLimit(day, rule) ? 'from_after_window' : null;
}

// ---- GET /gym/config ----

/** 📋's day row, in the bot's words (messages.ts statusView). */
export interface StatusDay {
  day: Day;
  /** `10/5（月）` */
  date: string;
  /** 🔔 終日, ⏰ 12:00〜13:00（ふだん）, 🔕 通知オフ（ふだん）, 💤 まだチェックしない（…） */
  rule: string;
  /** ⏳ 16:00から */
  from: string | null;
  /** Nothing announced that day (🔕, 💤). */
  soft: boolean;
  /** The gym it's checked at. Older Workers leave it out: HOME_GYM. */
  gym?: GymId;
}

/** One of the 25 days the calendar shows (today first). */
export interface DayRow {
  day: Day;
  /** The saved rule; null = none (ふだん within the default days, else 確認しない). An unset weekend day is 'skip' (its
   *  rule in force: an app from before weekends went off shows it as オフ). */
  rule: Rule | null;
  /** No saved rule, and a default weekday: DEFAULT_WINDOW applies. */
  usual: boolean;
  /** A Saturday or Sunday (isWeekend): オフ when unset, which 🧹 goes back to. Older Workers leave it out (read as
   *  false: their weekends are like any day). */
  weekend: boolean;
  /** ⏳: not checked before this instant (it may be on an earlier day, set from LINE). */
  from: number | null;
  /** The slot starts already announced that day (each time once). */
  announced: Clock[];
  /** 🧹 has something to clear (a rule, a ⏳ or an announced time). */
  resettable: boolean;
  /** The day's setting (rule and ⏳, not the announced times) as a short hash: sent back as `base`, a 409 `stale`
   *  when it moved since. */
  base: string;
  /** The gym it's checked at: its booking page is GYMS[gym].book. Older Workers leave it out: HOME_GYM. */
  gym?: GymId;
}

/** What an app change did (runtime.changes), worded by each side. */
export const CHANGE_KINDS = ['any', 'skip', 'range', 'reset', 'from', 'unfrom', 'interval', 'pause', 'resume', 'away', 'home', 'gym', 'unset'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export interface Change {
  t: number;
  by: Member;
  /** NAME_A / NAME_B (the Worker's secrets), else メンバーA / B. */
  who: string;
  a: ChangeKind;
  d: Day | null;
  /** range */
  s?: Clock;
  e?: Clock;
  /** from: the instant */
  at?: number;
  /** interval: minutes */
  m?: number;
  /** gym: the day's gym set (HOME_GYM: back home); `filled`: 🔔 終日 set with it on a day with no rule (`fill`), so
   *  its undo clears the rule too */
  g?: GymId;
  filled?: true;
  /** As LINE says it: `11/14（金）🔔 終日（ウェイ）` */
  text: string;
}

export interface GymConfig {
  v: 1;
  now: number;
  /** 📋's parts and LINE's text (`text`), as the group sees them. */
  title: string;
  days: StatusDay[];
  notice: string | null;
  check: string;
  text: string;
  paused: boolean;
  intervalMin: number;
  lastCheck: number | null;
  nextCheck: number | null;
  /** The calendar: today and the next DAYS_SHOWN - 1 days. */
  rows: DayRow[];
  defaultDays: number;
  intervals: readonly number[];
  /** 🔎's cooldown ends then (null: ready). */
  checkReadyAt: number | null;
  /** A check is running now. */
  checking: boolean;
  /** The app's last changes, newest first: the latest per day and check setting (LINE never names them). */
  changes: Change[];
  /** The slots the last check found open that the days' settings ask for and that haven't started, a row a time
   *  (announced or not), and that check's time (a check that failed whole keeps the one before). Older Workers leave
   *  both out. */
  open?: OpenSlot[];
  openAt?: number | null;
  /** An old (v1) page's away period: always null (each day has its gym: DayRow.gym); `awayBase`, its away act's base. */
  away?: Away | null;
  awayBase?: string;
}

// ---- POST /gym/act ----

/** `unset`: the day's saved rule cleared, back to its usual one (ふだん: the default window, a weekend off, else not
 *  checked yet), its ⏳, announced times and gym kept: the undo of a gym act's `fill` (its `filled` days). */
export type DayAct = 'any' | 'skip' | 'reset' | 'unfrom' | 'unset';
/** A day in a bulk act, with the `base` it was seen at. */
interface BulkDay { d: Day; base?: string }
/** A day's gym in a day act (the gym is part of each day's setting; any open lesson there, each alert naming its
 *  kind): absent keeps the day's, HOME_GYM sends it home. 🧹 and ふだんに戻す keep it. */
interface DayGym { gym?: GymId }
export type ActInput =
  | ({ a: DayAct; d: Day; base?: string } & DayGym)
  | ({ a: 'range'; d: Day; s: Clock; e: Clock; base?: string } & DayGym)
  /** `at`: a clock time on `d`, or an instant (the undo of a ⏳ set from LINE). */
  | ({ a: 'from'; d: Day; at: Clock | number; base?: string } & DayGym)
  /** The gym alone (a day, or the calendar's select mode), the rules as they are; `fill`: a day of them with no rule
   *  saved also gets 🔔 終日 (any) in the same act and change (a trip never "set but checked for nothing": a day past
   *  the default days, a weekend off; the app sends it for an away gym, never for HOME_GYM). */
  | { a: 'gym'; d: Day; gym: GymId; fill?: true; base?: string }
  | { a: 'gym'; days: BulkDay[]; gym: GymId; fill?: true }
  | { a: 'interval'; m: number }
  | { a: 'pause' }
  | { a: 'resume' }
  | { a: 'check' }
  /** The calendar's select mode: one act for every day, all or nothing. */
  | ({ a: DayAct; days: BulkDay[] } & DayGym)
  | ({ a: 'range'; s: Clock; e: Clock; days: BulkDay[] } & DayGym);

/** An old (v1) page's away period (its `kind` ignored): set = `gym` on its days (today..`to`), cleared = home on the
 *  days at an away gym. Its refusals: awayRefusal's, `stale` (against `awayBase`). The Worker reads it; this app never
 *  sends it. */
type AwayAct = { a: 'away'; gym: AwayGym; from: Day; to: Day; kind: AwayKind; base?: string } | { a: 'away'; clear: true; base?: string };
/** A POST /gym/act body as the Worker reads it: the app's act, or an old page's away act. @public (gym/src) */
export type ActBody = ActInput | AwayAct;

export type ActError =
  | 'bad_action' | 'not_json' | 'too_large' | 'day_too_far'
  | 'day_passed' | 'bad_range' | 'bad_away' | 'from_passed' | 'from_after_day' | 'from_after_window'
  | 'stale' | 'paused' | 'running' | 'cooldown' | 'site_failed' | 'failed'
  | 'unauthorized' | 'no_keys' | 'origin' | 'method' | 'mode_off';

/** Each refusal's HTTP status. */
export const ACT_STATUS: Record<ActError, number> = {
  bad_action: 400, not_json: 400, too_large: 413, day_too_far: 400,
  day_passed: 422, bad_range: 422, bad_away: 422, from_passed: 422, from_after_day: 422, from_after_window: 422,
  stale: 409, paused: 409, running: 429, cooldown: 429, site_failed: 502, failed: 500,
  unauthorized: 401, no_keys: 401, origin: 403, method: 405, mode_off: 503
};

/** An open slot, a row a time (🔎's answer, /gym/config's `open`). At an away gym: `gym`, and the lesson's `kind`
 *  (its `programs`: weight training, pilates pilates, both both, other none), its `start` and `end` any clock time
 *  (isClock: lessons on the quarter hour; HOME_GYM's are on the half hour). Older Workers leave both out: HOME_GYM. */
export interface OpenSlot { day: Day; start: Clock; end: Clock; programs: ('training' | 'pilates')[]; gym?: GymId; kind?: LessonKind }

/** @public (gym/src) */
export type ActAnswer =
  /** `filled`: a gym act's days whose rule `fill` set to 🔔 終日 (none: empty), for its undo (`unset` them, the gym back). */
  | { ok: true; changed: boolean; reply: string; config: GymConfig; lines?: string[]; partial?: boolean; slots?: OpenSlot[]; filled?: Day[] }
  /** `hint`: the bot's words (as LINE's 🤔); `config` with a 409 `stale` (and when known). */
  | { ok: false; error: ActError; hint?: string; config?: GymConfig };

const DAY_SHAPE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HALF_HOUR = /^([01]\d|2[0-3]):(00|30)$/;
export const isDay = (v: unknown): v is Day => typeof v === 'string' && DAY_SHAPE.test(v) && addDays(v, 0) === v;
/** Any clock time (an away gym's lessons start and end on the quarter hour: OpenSlot's `start` and `end` there). */
export const isClock = (v: unknown): v is Clock => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
/** A clock time on the half hour (or 24:00's stand-in, CLOSES, as an end). */
export const isSlotClock = (v: unknown): v is Clock => typeof v === 'string' && (HALF_HOUR.test(v) || v === CLOSES);
const isBase = (v: unknown): v is string | undefined => v === undefined || (typeof v === 'string' && /^[0-9a-z]{1,12}$/.test(v));
const DAY_ACTS: readonly string[] = ['any', 'skip', 'reset', 'unfrom', 'unset'];

/** A POST /gym/act body as the Worker reads it, or null when it isn't one (the shape only: the days' and times' rules
 *  are the bot's). Unknown keys are ignored. */
export function parseActInput(x: unknown): ActBody | null {
  if (!isRec(x) || typeof x.a !== 'string') return null;
  const a = x.a;
  if (a === 'pause' || a === 'resume' || a === 'check') return { a };
  if (a === 'interval') return (INTERVALS as readonly unknown[]).includes(x.m) ? { a, m: x.m as number } : null;
  /** The day act's gym, or null when it's malformed (a `kind` is ignored as any unknown key). */
  const dayGym = (): DayGym | null => (x.gym === undefined ? {} : isGymId(x.gym) ? { gym: x.gym } : null);
  if (a === 'away') {
    if (!isBase(x.base)) return null;
    const base = x.base === undefined ? {} : { base: x.base };
    if (x.clear === true) return { a, clear: true, ...base };
    if (!(AWAY_GYMS as readonly unknown[]).includes(x.gym) || !isDay(x.from) || !isDay(x.to) || !(AWAY_KINDS as readonly unknown[]).includes(x.kind)) return null;
    return { a, gym: x.gym as AwayGym, from: x.from, to: x.to, kind: x.kind as AwayKind, ...base };
  }
  const range = a === 'range';
  if (!range && !DAY_ACTS.includes(a) && a !== 'from' && a !== 'gym') return null;
  const g = dayGym();
  if (!g || (a === 'gym' && !g.gym)) return null;
  if (range && (!isSlotClock(x.s) || !isSlotClock(x.e))) return null;
  if ('days' in x) {
    if (a === 'from' || !Array.isArray(x.days) || !x.days.length || x.days.length > DAYS_SHOWN) return null;
    const days: BulkDay[] = [];
    for (const d of x.days) {
      if (!isRec(d) || !isDay(d.d) || !isBase(d.base) || days.some((y) => y.d === d.d)) return null;
      days.push(d.base === undefined ? { d: d.d } : { d: d.d, base: d.base });
    }
    if (a === 'gym') return { a, days, gym: g.gym!, ...(x.fill === true ? { fill: true as const } : {}) };
    return range ? { a, s: x.s as Clock, e: x.e as Clock, days, ...g } : { a: a as DayAct, days, ...g };
  }
  if (!isDay(x.d) || !isBase(x.base)) return null;
  const base = x.base === undefined ? {} : { base: x.base };
  if (a === 'gym') return { a, d: x.d, gym: g.gym!, ...(x.fill === true ? { fill: true as const } : {}), ...base };
  if (range) return { a, d: x.d, s: x.s as Clock, e: x.e as Clock, ...base, ...g };
  if (a === 'from') {
    const ok = (typeof x.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.at)) || (typeof x.at === 'number' && Number.isFinite(x.at));
    return ok ? { a, d: x.d, at: x.at as Clock | number, ...base, ...g } : null;
  }
  return { a: a as DayAct, d: x.d, ...base, ...g };
}

// ---- GET /status's payload (the Worker's gym/src/status.ts decides it; the app shows it: gym/status.ts) ----

export type Verdict = 'healthy' | 'degraded' | 'failing' | 'late' | 'broken' | 'stopped' | 'off';
export type Reason =
  | 'mode_off' | 'paused' | 'no_alarm' | 'no_group' | 'webhook_wrong' | 'overdue'
  | 'site_failing' | 'program_failing' | 'push_retry' | 'quota_high';
/** @public (gym/src) */
/** What a check fetches: 戸越's two programs, an away gym's lessons. */
export type CheckPart = 'training' | 'pilates' | 'lessons';
export type Outcome = 'ok' | 'timeout' | 'rate_limited' | 'http_4xx' | 'http_5xx' | 'empty' | 'error';
export interface Check {
  t: number;                 // start, ms since epoch
  by: 'alarm' | 'tap';       // the alarm, or a 🔎 tap
  web?: true;                // the 🔎 was the app's (a peek: nothing marked announced)
  ms: number;                // duration
  idle?: true;               // an alarm with no day to check: nothing fetched
  r?: Partial<Record<CheckPart, Outcome>>;   // what it fetched (戸越's programs for home days, `lessons` for away days); absent when idle
  open: number;              // matching open slots (total)
  fresh: number;             // of which new (announced now)
  push: 'none' | 'ok' | 'held' | 'failed';       // held = 🔎: marked announced, not pushed
}
export interface GymStatus {
  v: 1;
  now: number;
  mode: 'bot' | 'off';
  sha: string | null;
  verdict: Verdict;
  reasons: Reason[];         // every reason that applies, in rule order; verdict = the first's
  intervalMin: number;
  paused: boolean;
  nextCheck: number | null;  // the alarm
  lastCheck: number | null;
  lastOk: number | null;     // the last check with every program ok
  lastError: { t: number; code: Outcome | 'push_failed' } | null;
  failures: number;          // fully failed checks in a row
  siteDownSent: boolean;
  retryPending: boolean;     // a failed push waiting for its retry
  checks: Check[];           // newest first: the last CHECKS_MS (a day), at most CHECKS_KEPT
  line: { used: number | null; limit: number | null; webhookOk: boolean | null; asOf: number | null };
}
export const VERDICTS: readonly Verdict[] = ['healthy', 'degraded', 'failing', 'late', 'broken', 'stopped', 'off'];
export const REASONS: readonly Reason[] = ['mode_off', 'paused', 'no_alarm', 'no_group', 'webhook_wrong', 'overdue', 'site_failing', 'program_failing', 'push_retry', 'quota_high'];
export const OUTCOMES: readonly Outcome[] = ['ok', 'timeout', 'rate_limited', 'http_4xx', 'http_5xx', 'empty', 'error'];
