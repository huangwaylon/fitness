// The bot's state, saved as JSON (version 5; a version 3 one reads with every day at the home gym, a version 4 one's
// away period as its days' gym).
//
// Each date has at most one saved rule:
//   - ANY          → alert for any open slot that day (🔔 終日)
//   - SKIP         → no alerts that day (🔕 通知オフ)
//   - [start, end] → only slots inside that time range (⏰)
//   - nothing      → SKIP on a Saturday or Sunday; else DEFAULT_WINDOW within the next DAYS_TO_CHECK days,
//                    otherwise not checked yet (💤)
//
// A checked day can also have a "check from" time (⏳): the day is ignored until then. It's kept when the rule
// changes between ANY and a range unless it then leaves no slot in the day's window (the contract's fromLimit),
// cleared by SKIP, and dropped once it has passed.
//
// Each slot time (day + start, whichever program) is announced at most once, even if it's booked and freed again
// later. Records are dropped once the time has passed.
//
// Each date may also have a gym (version 5, `gyms`): checked there only, any open lesson (no gym: the home gym). Kept
// through 🧹 (a gym changes only by itself), dropped once the day has passed. An announced time at an away gym is kept
// with its gym (`chikusa@<time>`), so the same time at the other gym is another slot.
//
// Also the bot-wide check settings: the interval between checks and whether checks are paused.
// Mutations set `dirty`; the bot then saves the state.
import { CHECK_INTERVAL_MINUTES, DAYS_TO_CHECK, DEFAULT_WINDOW } from './config.ts';
import { addDays, localDateAt, isoJst, type Clock, type Day } from './time.ts';
import { AWAY_GYMS, HOME_GYM, fromLimit, isWeekend, type AwayGym, type GymId } from '../../app/src/lib/gym/contract.ts';

export const VERSION = 5;
export const ANY = 'any';
export const SKIP = 'skip';
export type Rule = 'any' | 'skip' | [Clock, Clock];
/** null = any time of day. */
export type Window = [Clock, Clock] | null;

/** Version 3's shape: saved while no day has a gym and no away gym's time is kept, so a Worker from before the gyms
 *  (a rollback) reads it whole (review G-03). */
type StateJsonV3 = Omit<StateJsonV5, 'version' | 'gyms'> & { version: 3 };
/** Version 4's shape with the days' gyms beside it: saved while they are one run of days at one gym (a trip), so the
 *  Worker before the days' gyms (v1's away period, a rollback) reads the trip as its period (review V2-01). */
type StateJsonV4 = Omit<StateJsonV5, 'version'> & { version: 4; away: { gym: AwayGym; from: Day; to: Day; kind: 'any' } | null };
export type StateJson = StateJsonV3 | StateJsonV4 | StateJsonV5;

interface StateJsonV5 {
  version: 5;
  interval_minutes: number;
  paused: boolean;
  days: Record<Day, 'any' | 'skip' | [Clock, Clock]>;
  check_from: Record<Day, string>;
  /** An announced time: its instant (the home gym), or `<gym>@<instant>` (an away gym). */
  notified: string[];
  /** The days at an away gym. */
  gyms: Record<Day, AwayGym>;
}

/** An announced time's key: its instant (the home gym's) or `<gym>@<instant>`. */
const noteKey = (start: number, gym?: AwayGym): string => (gym ? `${gym}@${start}` : String(start));

/** Days checked (for DEFAULT_WINDOW) unless set otherwise; a weekend day among them isn't (usualRule). */
export function defaultDays(today: Day): Day[] {
  return Array.from({ length: DAYS_TO_CHECK }, (_, i) => addDays(today, i));
}

/** DEFAULT_WINDOW as a rule (a fresh copy: rules are stored as given). */
const defaultRule = (): Rule => [DEFAULT_WINDOW[0], DEFAULT_WINDOW[1]];

const sameRule = (a: Rule | undefined, b: Rule | undefined): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1]);

const byKey = <T>(m: Map<Day, T>): [Day, T][] => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

// Parsing a saved state: anything malformed throws.

function parseDay(value: unknown): Day {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || addDays(value, 0) !== value) {
    throw new Error(`bad day: ${JSON.stringify(value)}`);
  }
  return value;
}

function parseClock(value: unknown): Clock {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error(`bad time: ${JSON.stringify(value)}`);
  }
  return value;
}

/** An ISO instant with its offset. */
function parseInstant(value: unknown): number {
  const ms = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value)
    : NaN;
  if (Number.isNaN(ms)) throw new Error(`bad time: ${JSON.stringify(value)}`);
  return ms;
}

function parseRule(value: unknown): Rule {
  if (value === ANY || value === SKIP) return value;
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`bad rule: ${JSON.stringify(value)}`);
  return [parseClock(value[0]), parseClock(value[1])];
}

/** An announced time as saved: `<instant>` or `<away gym>@<instant>`. */
function parseNotified(value: unknown): [number, AwayGym | undefined] {
  const m = typeof value === 'string' ? /^([a-z]+)@(.+)$/.exec(value) : null;
  if (!m) return [parseInstant(value), undefined];
  if (!(AWAY_GYMS as readonly string[]).includes(m[1]!)) throw new Error(`bad gym: ${JSON.stringify(value)}`);
  return [parseInstant(m[2]), m[1] as AwayGym];
}

const isAwayGym = (v: unknown): v is AwayGym => (AWAY_GYMS as readonly unknown[]).includes(v);

/** Version 4's away period as its days' gyms (its kind dropped: any lesson), at most 15 days (its bound). */
function awayDays(value: unknown): [Day, AwayGym][] {
  if (value === undefined || value === null) return [];
  const v = value as Record<string, unknown>;
  if (typeof v !== 'object' || Array.isArray(v) || !isAwayGym(v.gym)) throw new Error(`bad away: ${JSON.stringify(value)}`);
  const from = parseDay(v.from), to = parseDay(v.to);
  if (to < from || to > addDays(from, 30)) throw new Error(`bad away: ${JSON.stringify(value)}`);
  const out: [Day, AwayGym][] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push([d, v.gym]);
  return out;
}

function entries(value: unknown): [string, unknown][] {
  if (value === undefined) return [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`bad state: ${JSON.stringify(value)}`);
  }
  return Object.entries(value);
}

export class Store {
  /** Minutes between checks. */
  intervalMinutes: number;
  /** No automatic checks until resumed. */
  paused: boolean;
  dirty = false;
  private rulesByDay: Map<Day, Rule>;
  private checkFromByDay: Map<Day, number>;
  /** Announced times by key (noteKey): the instant, and the away gym's when it was there. */
  private notifiedStarts: Map<string, number>;
  /** The days at an away gym. */
  private gymByDay: Map<Day, AwayGym>;

  constructor(data?: unknown) {
    const d = (data === undefined ? { version: VERSION } : data) as Record<string, unknown>;
    if (typeof d !== 'object' || d === null || Array.isArray(d) || ![3, 4, 5].includes(d.version as number)) {
      throw new Error('unsupported state (version 5, 4 or 3 expected)');
    }
    this.rulesByDay = new Map(entries(d.days).map(([day, v]) => [parseDay(day), parseRule(v)]));
    this.checkFromByDay = new Map(entries(d.check_from).map(([day, v]) => [parseDay(day), parseInstant(v)]));
    if (d.notified !== undefined && !Array.isArray(d.notified)) throw new Error('bad state: notified');
    this.notifiedStarts = new Map(((d.notified ?? []) as unknown[]).map(parseNotified).map(([t, gym]) => [noteKey(t, gym), t]));
    // (version 3: every day at home; 4: its away period's days at its gym)
    this.gymByDay = new Map(d.version === 5 || (d.version === 4 && d.gyms !== undefined) ? entries(d.gyms).map(([day, g]): [Day, AwayGym] => {
      if (!isAwayGym(g)) throw new Error(`bad gym: ${JSON.stringify(g)}`);
      return [parseDay(day), g];
    }) : d.version === 4 ? awayDays(d.away) : []);
    const interval = d.interval_minutes ?? CHECK_INTERVAL_MINUTES;
    // at least a minute: 0 or less would check again at once, over and over (a hand-edited restore)
    if (typeof interval !== 'number' || !Number.isFinite(interval) || interval < 1) {
      throw new Error('bad state: interval_minutes');
    }
    const paused = d.paused ?? false;
    if (typeof paused !== 'boolean') throw new Error('bad state: paused');
    this.intervalMinutes = interval;
    this.paused = paused;
  }

  /** The state as saved. */
  toJSON(): StateJson {
    const notified = [...this.notifiedStarts].sort(([, a], [, b]) => a - b).map(([k, t]) => (k.includes('@') ? `${k.slice(0, k.indexOf('@'))}@${isoJst(t)}` : isoJst(t)));
    const v3 = {
      interval_minutes: this.intervalMinutes,
      paused: this.paused,
      days: Object.fromEntries(this.rules().map(([day, r]): [Day, Rule] => [day, typeof r === 'string' ? r : [r[0], r[1]]])),
      check_from: Object.fromEntries(byKey(this.checkFromByDay).map(([day, t]) => [day, isoJst(t)])),
      notified,
    };
    if (!this.gymByDay.size && !notified.some((n) => n.includes('@'))) return { version: 3, ...v3 };
    const gyms = byKey(this.gymByDay), json = { ...v3, gyms: Object.fromEntries(gyms) };
    // (one run of days at one gym: version 4 with it as v1's period too, a rollback's; else version 5)
    const [first, last] = [gyms[0], gyms.at(-1)];
    const run = !first || (gyms.every(([d, g], i) => g === first[1] && d === addDays(first[0], i)) && last![0] <= addDays(first[0], 30));
    if (run) return { version: 4, ...json, away: first ? { gym: first[1], from: first[0], to: last![0], kind: 'any' } : null };
    return { version: VERSION, ...json };
  }

  // --- the days' gyms ---

  /** The gym a day is checked at. */
  gymOn(day: Day): GymId {
    return this.gymByDay.get(day) ?? HOME_GYM;
  }

  /** Give a day its gym (HOME_GYM: none saved). Returns false if that's what it already was. */
  setGym(day: Day, gym: GymId): boolean {
    if (this.gymOn(day) === gym) return false;
    if (gym === HOME_GYM) this.gymByDay.delete(day);
    else this.gymByDay.set(day, gym as AwayGym);
    this.dirty = true;
    return true;
  }

  /** The days at an away gym, in date order. */
  gyms(): [Day, AwayGym][] {
    return byKey(this.gymByDay);
  }

  /** Days at an away gym from `today` on dropped when passed (a check's purge; config's too). */
  dropPastGyms(today: Day): void {
    for (const d of this.gymByDay.keys()) if (d < today && this.gymByDay.delete(d)) this.dirty = true;
  }

  // --- day rules ---

  /** The saved rule, if any. */
  rule(day: Day): Rule | undefined {
    return this.rulesByDay.get(day);
  }

  /** A day's rule when nothing is saved (ふだん, which 🧹 goes back to): SKIP on a Saturday or Sunday, DEFAULT_WINDOW
   *  for the other default days, else undefined (not checked yet). */
  usualRule(day: Day, today: Day): Rule | undefined {
    if (isWeekend(day)) return SKIP;
    return defaultDays(today).includes(day) ? defaultRule() : undefined;
  }

  /** The rule in force: the saved one, else the usual. */
  effectiveRule(day: Day, today: Day): Rule | undefined {
    return this.rulesByDay.get(day) ?? this.usualRule(day, today);
  }

  /** Give a day its rule. Returns false if that's what it already was. */
  setRule(day: Day, rule: Rule, today: Day): boolean {
    const before = this.effectiveRule(day, today);
    if (rule === SKIP) this.changeCheckFrom(day, null);
    if (sameRule(rule, this.usualRule(day, today))) {
      // The usual anyway; keeps the saved list short.
      if (this.rulesByDay.delete(day)) this.dirty = true;
    } else if (!sameRule(this.rulesByDay.get(day), rule)) {
      this.rulesByDay.set(day, typeof rule === 'string' ? rule : [rule[0], rule[1]]);
      this.dirty = true;
    }
    this.dropLateFrom(day, today);
    return !sameRule(this.effectiveRule(day, today), before);
  }

  /** A ⏳ that leaves no slot in the day's window (its rule changed since, or saved before 🔔 stopped at 21:30) can
   *  never let the day alert: dropped. Returns true if one was. */
  private dropLateFrom(day: Day, today: Day): boolean {
    const from = this.checkFromByDay.get(day);
    return from !== undefined && from >= fromLimit(day, this.effectiveRule(day, today)) && this.changeCheckFrom(day, null);
  }

  /** The day's saved rule cleared (its usual one in force), its ⏳ kept unless it then leaves no slot. Returns false if
   *  none was saved. */
  clearRule(day: Day, today: Day): boolean {
    if (!this.rulesByDay.delete(day)) return false;
    this.dirty = true;
    this.dropLateFrom(day, today);
    return true;
  }

  /** Clear everything for a day, including which of its times were announced, so they can alert again once the day
   *  is checked. Returns false if there was nothing to clear. */
  reset(day: Day): boolean {
    if (!this.hasAnything(day)) return false;
    this.rulesByDay.delete(day);
    this.checkFromByDay.delete(day);
    for (const [k, t] of this.notifiedStarts) if (localDateAt(t) === day) this.notifiedStarts.delete(k);
    this.dirty = true;
    return true;
  }

  /** True if `reset` would clear something for the day. */
  hasAnything(day: Day): boolean {
    return this.rulesByDay.has(day) || this.checkFromByDay.has(day) || [...this.notifiedStarts.values()].some((t) => localDateAt(t) === day);
  }

  /** When checking the day starts, if set. */
  checkFrom(day: Day): number | undefined {
    return this.checkFromByDay.get(day);
  }

  /** Only check the day from `when` on (null = right away). A day that isn't checked gets DEFAULT_WINDOW.
   *  Returns false if nothing changed. */
  setCheckFrom(day: Day, when: number | null, today: Day): boolean {
    if (when !== null) {
      const rule = this.effectiveRule(day, today);
      if (rule === SKIP || rule === undefined) this.setRule(day, defaultRule(), today);
    }
    return this.changeCheckFrom(day, when);
  }

  private changeCheckFrom(day: Day, when: number | null): boolean {
    if ((this.checkFromByDay.get(day) ?? null) === when) return false;
    if (when === null) this.checkFromByDay.delete(day);
    else this.checkFromByDay.set(day, when);
    this.dirty = true;
    return true;
  }

  /** The saved rules in date order. */
  rules(): [Day, Rule][] {
    return byKey(this.rulesByDay);
  }

  /** Days with a saved rule, a check-from time or an away gym, in date order. */
  daysWithSettings(): Day[] {
    return [...new Set([...this.rulesByDay.keys(), ...this.checkFromByDay.keys(), ...this.gymByDay.keys()])].sort();
  }

  /** What to look for on each date that's checked right now, in date order. */
  windows(now: number): Map<Day, Window> {
    const today = localDateAt(now);
    const windows = new Map<Day, Window>();
    for (const d of [...new Set([...defaultDays(today), ...this.rulesByDay.keys()])].sort()) {
      const rule = this.effectiveRule(d, today);
      if (rule !== SKIP && now >= (this.checkFromByDay.get(d) ?? now)) windows.set(d, rule === ANY ? null : rule!);
    }
    return windows;
  }

  /** Forget rules for past days, "check from" times that have passed or leave no slot, and slot records that have
   *  passed. */
  purge(now: number): void {
    const today = localDateAt(now);
    let changed = false;
    for (const d of this.rulesByDay.keys()) {
      if (d < today) changed = this.rulesByDay.delete(d) || changed;
    }
    for (const [d, t] of this.checkFromByDay) {
      if (t <= now || d < today) changed = this.checkFromByDay.delete(d) || changed;
      else changed = this.dropLateFrom(d, today) || changed;
    }
    for (const [k, t] of this.notifiedStarts) {
      if (t <= now) changed = this.notifiedStarts.delete(k) || changed;
    }
    if (changed) this.dirty = true;
    this.dropPastGyms(today);
  }

  // --- notifications ---

  /** Whether the time was announced (at the home gym, or at `gym`). */
  isNotified(start: number, gym?: AwayGym): boolean {
    return this.notifiedStarts.has(noteKey(start, gym));
  }

  markNotified(starts: Iterable<number>, gym?: AwayGym): void {
    for (const t of starts) {
      if (!this.notifiedStarts.has(noteKey(t, gym))) {
        this.notifiedStarts.set(noteKey(t, gym), t);
        this.dirty = true;
      }
    }
  }

  /** A day's announced starts at its gym now (gymOn: a cleared period's times aren't the home gym's), in time order. */
  notifiedOn(day: Day): number[] {
    const gym = this.gymOn(day);
    return [...this.notifiedStarts].filter(([k, t]) => localDateAt(t) === day && (gym === 'togoshi' ? !k.includes('@') : k.startsWith(`${gym}@`)))
      .map(([, t]) => t).sort((a, b) => a - b);
  }

  /** The announced slot starts (any gym), in time order. */
  notified(): number[] {
    return [...this.notifiedStarts.values()].sort((a, b) => a - b);
  }

  // --- check settings ---

  /** Returns false if that's what it already was. */
  setInterval(minutes: number): boolean {
    if (this.intervalMinutes === minutes) return false;
    this.intervalMinutes = minutes;
    this.dirty = true;
    return true;
  }

  /** Returns false if that's what it already was. */
  setPaused(paused: boolean): boolean {
    if (this.paused === paused) return false;
    this.paused = paused;
    this.dirty = true;
    return true;
  }
}
