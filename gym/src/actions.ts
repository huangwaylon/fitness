// What the buttons do, apart from drawing cards: ONE code path for LINE's taps (ui.ts maps a postback to a GymAction)
// and the app's POST /gym/act (parseAction reads its body, webAct runs it). `apply` changes the state and answers in
// the bot's words, or refuses with a code and LINE's hint. Also the bot interface they and the cards need, 📋's
// answer (status) and the app's /gym/config (config).
import {
  ACT_STATUS, CHANGES_KEPT, CHECK_COOLDOWN_MS, CLOSES, DAYS_SHOWN, HOME_GYM, INTERVALS, OPENS, awayRefusal, fillsOn, fromRefusal, fromWindow, isWeekend, parseActInput,
  type ActAnswer, type ActError, type Change, type ChangeKind, type DayRow, type GymConfig, type GymId, type Member, type OpenSlot
} from '../../app/src/lib/gym/contract.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { CheckFailed, slotEnd, type Slot } from './hacomono.ts';
import type { Line } from './line.ts';
import type { Check } from './status.ts';
import * as messages from './messages.ts';
import { ANY, SKIP, defaultDays, type Rule, type Store } from './store.ts';
import { addDays, at, clockAt, localDateAt, type Clock, type Day } from './time.ts';

/** An app change as kept in runtime.changes (the app's list only; LINE never names them). */
export interface StoredChange {
  t: number;
  by: Member;
  a: ChangeKind;
  d: Day | null;
  s?: Clock;
  e?: Clock;
  at?: number;
  m?: number;
  /** gym: the day's gym set; `filled`: 🔔 終日 set with it (fill) */
  g?: GymId;
  filled?: true;
  /** Made with the LINE menu's 📱 link (LINK_KEY, A's key there): named ジムボット, not A (anyone in the group has it). */
  link?: true;
}

/** What the buttons need from the bot (the Durable Object implements it). */
export interface Bot {
  store: Store;
  line: Line;
  /** The one group answered and alerted ('' until set up). */
  groupId: string;
  /** The last automatic or manual check (one that fetched). */
  lastCheck: number | null;
  /** The recent checks, newest first (an idle one: an alarm with no day to check). */
  checks: readonly Pick<Check, 't' | 'idle'>[];
  /** The next automatic check (null while stopped). */
  nextCheck(): Promise<number | null>;
  /** Fully failed checks in a row. */
  failures: number;
  /** A check is running. */
  checking: boolean;
  lastManualCheck: number | null;
  /** Check now; throws CheckFailed. `peek` (the app's 🔎): marks nothing announced, so the alarm still alerts. */
  runCheck(alert: boolean, peek?: boolean): Promise<Slot[]>;
  /** Write the state if it changed. */
  save(): Promise<void>;
  /** The check settings changed: reschedule. */
  wake(): Promise<void>;
  /** The app's last changes, newest first, one per day or check setting (runtime.changes). */
  changes: StoredChange[];
  /** A member's name: NAME_A / NAME_B, else メンバーA / B. */
  nameOf(who: Member): string;
  /** The app's gym page with the link key (the menu's 📱 button), or null when either is unset. */
  appLink: string | null;
  /** The last check's open slots that the days ask for, and its time (a check that failed whole keeps the ones before). */
  open: readonly Slot[];
  openAt: number | null;
}

/** One action, from a LINE tap or the app. */
export type GymAction =
  /** `gym`: the day's gym set too (the app's; absent keeps it). */
  | { a: 'any' | 'skip' | 'reset' | 'unfrom' | 'unset'; d: Day; gym?: GymId }
  | { a: 'range'; d: Day; s: Clock; e: Clock; gym?: GymId }
  | { a: 'from'; d: Day; at: number; gym?: GymId }
  /** The day's gym alone; `fill`: 🔔 終日 too when it has no saved rule. */
  | { a: 'gym'; d: Day; gym: GymId; fill?: boolean }
  | { a: 'interval'; m: number }
  | { a: 'pause' }
  | { a: 'resume' }
  /** `peek`: the app's (marks nothing; the answer only in the app). */
  | { a: 'check'; peek?: boolean }

type DayAction = Extract<GymAction, { d: Day }>;

/** Why an action can't be done: the code (the app's) and LINE's hint, in the bot's words. */
export interface Refusal {
  code: ActError;
  hint: string;
  /** cooldown: seconds until 🔎 can run. */
  retryAfter?: number;
}
/** Done: whether anything changed, the reply (LINE's text), and 🔎's lines and slots. */
export interface Applied {
  changed: boolean;
  reply: string;
  lines?: string[];
  slots?: Slot[];
  partial?: boolean;
  /** A gym act's fill set 🔔 終日 on its day. */
  filled?: boolean;
}
export const refused = <T extends object>(r: T | Refusal): r is Refusal => 'code' in r;

// --- the app's body ---

/** A POST /gym/act body read into actions (one, or one a day for the bulk form) with the `base` each was seen at,
 *  or why not: `bad_action` (not one), `day_too_far` (past the days shown), `bad_range` (outside the opening hours).
 *  A ⏳ clock time is on its day. */
export function parseAction(raw: unknown, now: number, store?: Store): { acts: { act: GymAction; base?: string }[]; bulk: boolean; awayBase?: string } | Refusal {
  const input = parseActInput(raw);
  if (!input) return { code: 'bad_action', hint: messages.OUTDATED };
  if (input.a === 'pause' || input.a === 'resume') return { acts: [{ act: { a: input.a } }], bulk: false };
  if (input.a === 'check') return { acts: [{ act: { a: 'check', peek: true } }], bulk: false };
  if (input.a === 'interval') return { acts: [{ act: { a: 'interval', m: input.m } }], bulk: false };
  if (input.a === 'away') {
    // (an old page's away period: as the gym on its days, today..to; cleared: home on every day at an away gym; its base
    // checked against awayBase, its kind dropped)
    const today = localDateAt(now);
    const base = input.base === undefined ? {} : { awayBase: input.base };
    if ('clear' in input) {
      const days = (store?.gyms() ?? []).map(([d]) => d).filter((d) => d >= today);
      return { acts: (days.length ? days : [today]).map((d) => ({ act: { a: 'gym', d, gym: HOME_GYM } })), bulk: true, ...base };
    }
    const code = awayRefusal(input.from, input.to, today);
    if (code === 'day_passed') return { code, hint: messages.awayPassed(input.to) };
    if (code === 'bad_away') return { code, hint: messages.BAD_AWAY };
    if (code === 'day_too_far') return { code, hint: messages.dayTooFar(input.to) };
    const acts: { act: GymAction }[] = [];
    for (let d = input.from < today ? today : input.from; d <= input.to; d = addDays(d, 1)) acts.push({ act: { a: 'gym', d, gym: input.gym } });
    return { acts, bulk: true, ...base };
  }
  if (input.a === 'range' && (input.s < OPENS || input.e > CLOSES)) return { code: 'bad_range', hint: messages.BAD_RANGE };
  const last = addDays(localDateAt(now), DAYS_SHOWN - 1);
  const days = 'days' in input ? input.days : [{ d: input.d, base: input.base }];
  const far = days.find((x) => x.d > last);
  if (far) return { code: 'day_too_far', hint: messages.dayTooFar(far.d) };
  const actOf = (d: Day): DayAction => {
    if (input.a === 'gym') return { a: 'gym', d, gym: input.gym, ...(input.fill ? { fill: true } : {}) };
    const gym = input.gym === undefined ? {} : { gym: input.gym };
    if (input.a === 'range') return { a: 'range', d, s: input.s, e: input.e, ...gym };
    if (input.a === 'from') return { a: 'from', d, at: typeof input.at === 'number' ? input.at : at(d, input.at), ...gym };
    return { a: input.a, d, ...gym };
  };
  return { acts: days.map((x) => ({ act: actOf(x.d), ...(x.base === undefined ? {} : { base: x.base }) })), bulk: 'days' in input };
}

// --- applying ---

/** Do one action (ui.ts's taps, and each of the app's), as at `now` (an app act's days all at its one instant). Never
 *  throws for a refusal. */
export async function apply(bot: Bot, act: GymAction, now = Date.now()): Promise<Applied | Refusal> {
  if (act.a === 'gym') {
    const refusal = dayRefusal(act, now);
    if (refusal) return refusal;
    return setGym(bot, act.d, act.gym, act.fill ?? false, localDateAt(now));
  }
  const r = await applyRule(bot, act, now);
  // (a day act's gym too: the same day's reply, now naming the gym)
  if ('d' in act && act.gym !== undefined && !refused(r) && bot.store.setGym(act.d, act.gym)) {
    return { changed: true, reply: messages.dayChanged(bot.store, act.d, localDateAt(now)) };
  }
  return r;
}

async function applyRule(bot: Bot, act: Exclude<GymAction, { a: 'gym' }>, now: number): Promise<Applied | Refusal> {
  if (act.a === 'check') return check(bot, act.peek ?? false, now);
  if (act.a === 'interval') return checkSetting(bot, bot.store.setInterval(act.m), messages.intervalNote(act.m));
  if (act.a === 'pause' || act.a === 'resume') {
    const paused = act.a === 'pause';
    return checkSetting(bot, bot.store.setPaused(paused), paused ? messages.PAUSED_NOTE : messages.RESUMED_NOTE);
  }
  const refusal = dayRefusal(act, now);
  if (refusal) return refusal;
  const today = localDateAt(now);
  if (act.a === 'reset') {
    if (!bot.store.reset(act.d)) return dayReply(bot, act.d, today, false);
    return { changed: true, reply: messages.dayReset(bot.store, act.d, today) };
  }
  if (act.a === 'unfrom') return dayReply(bot, act.d, today, bot.store.setCheckFrom(act.d, null, today));
  if (act.a === 'unset') return dayReply(bot, act.d, today, bot.store.clearRule(act.d, today));
  if (act.a === 'from') return setCheckFrom(bot, act.d, act.at, now);
  const rule: Rule = act.a === 'range' ? [act.s, act.e] : act.a === 'any' ? ANY : SKIP;
  const from = bot.store.checkFrom(act.d);
  const changed = bot.store.setRule(act.d, rule, today);
  // a ⏳ the new window leaves no slot after is dropped (store.setRule), and said so
  if (rule !== SKIP && from !== undefined && bot.store.checkFrom(act.d) === undefined) {
    return { changed: true, reply: `${messages.dayChanged(bot.store, act.d, today)}\n${messages.FROM_DROPPED}` };
  }
  return dayReply(bot, act.d, today, changed);
}

/** A day action that can't be done whatever the state: a day that has passed, a range that ends before it starts. */
function dayRefusal(act: DayAction, now: number): Refusal | null {
  if (act.d < localDateAt(now)) return { code: 'day_passed', hint: messages.dayPassed(act.d) };
  if (act.a === 'range' && act.e <= act.s) return { code: 'bad_range', hint: messages.BAD_RANGE };
  return null;
}

/** Only check a day from `when` on: the contract's fromRefusal (LINE's picker and the app's editor offer only what it
 *  takes), with the hint in the bot's words. */
function setCheckFrom(bot: Bot, day: Day, when: number, now: number): Applied | Refusal {
  const today = localDateAt(now);
  const rule = bot.store.effectiveRule(day, today);
  const code = fromRefusal(day, when, now, rule);
  if (code === 'from_passed') return { code, hint: messages.FROM_PASSED };
  if (code === 'from_after_day') return { code, hint: messages.fromAfterDay(day) };
  if (code) return { code, hint: messages.fromAfterWindow(day, rule === ANY ? null : fromWindow(rule)) };
  return dayReply(bot, day, today, bot.store.setCheckFrom(day, when, today));
}

/** A day's gym set; `fill`: 🔔 終日 too when the day has no saved rule (the contract's fillsOn: an unset day, or an
 *  unset weekend, whose オフ is its usual one), so a trip is never set but checked for nothing. */
function setGym(bot: Bot, day: Day, gym: GymId, fill: boolean, today: Day): Applied {
  const moved = bot.store.setGym(day, gym);
  const filled = fill && fillsOn({ rule: bot.store.rule(day) ?? null, weekend: isWeekend(day) }) && bot.store.setRule(day, ANY, today);
  if (!moved && !filled) return { changed: false, reply: messages.gymUnchanged(bot.store, day, today) };
  return { changed: true, reply: messages.dayChanged(bot.store, day, today), ...(filled ? { filled: true } : {}) };
}

function dayReply(bot: Bot, day: Day, today: Day, changed: boolean): Applied {
  const reply = changed ? messages.dayChanged : messages.dayUnchanged;
  return { changed, reply: reply(bot.store, day, today) };
}

async function checkSetting(bot: Bot, changed: boolean, note: string): Promise<Applied> {
  if (!changed) return { changed: false, reply: messages.checkSettings(bot.store) };
  await bot.wake(); // the alarm picks it up right away
  return { changed: true, reply: note };
}

/** 🔎: at most once a minute, shared by everyone (LINE and the app); refused while stopped or while a check runs. */
async function check(bot: Bot, peek: boolean, now: number): Promise<Applied | Refusal> {
  if (bot.store.paused) return { code: 'paused', hint: messages.CHECK_PAUSED };
  if (bot.checking) return { code: 'running', hint: messages.CHECK_RUNNING }; // waiting could outlast the reply token
  const wait = bot.lastManualCheck === null ? 0 : CHECK_COOLDOWN_MS - (now - bot.lastManualCheck);
  if (wait > 0) return { code: 'cooldown', hint: messages.checkCooldown(wait / 1000), retryAfter: Math.ceil(wait / 1000) };
  bot.lastManualCheck = now;
  let found: Slot[];
  let partial = false;
  try {
    found = await bot.runCheck(false, peek);
  } catch (e) {
    if (!(e instanceof CheckFailed)) {
      console.error('manual check failed', e);
      return { code: 'failed', hint: messages.ERROR };
    }
    if (e.allFailed) return { code: 'site_failed', hint: messages.CHECK_FAILED };
    [found, partial] = [e.found, true];
  }
  const lines = messages.openNow(found, partial);
  return { changed: false, reply: lines.join('\n'), lines, slots: found, partial };
}

// --- the app (POST /gym/act) ---

/** A text as a short hash: FNV-1a, base 36. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** A day's setting (its saved rule, ⏳ and gym, not the announced times) as a short hash. */
export function baseOf(store: Store, day: Day): string {
  // (its gym only when away: every home day's base as it was)
  const gym = store.gymOn(day);
  return hashOf(JSON.stringify([store.rule(day) ?? null, store.checkFrom(day) ?? null, ...(gym === HOME_GYM ? [] : [gym])]));
}

/** The days' gyms as a short hash: an old (v1) page's away act's `base` (config's awayBase). */
const awayBaseOf = (store: Store): string => hashOf(JSON.stringify(store.gyms()));

/** The app's act, start to end: read, the per-day `base` checked (409 `stale`, nothing applied, when any of its days
 *  changed since), applied all or nothing, kept in runtime.changes and saved. One log line per day (and per refusal),
 *  as LINE's taps log theirs, `(by web A)`. The answer carries the config after it. */
export async function webAct(bot: Bot, raw: unknown, by: Member, rid: string, link = false): Promise<{ status: number; body: ActAnswer; retryAfter?: number }> {
  const now = Date.now();
  const via = link ? ' via=link' : '';
  const tag = (a: string, d?: Day) => `act by=${by}${via} a=${a}${d ? ` d=${d}` : ''}`;
  const refuse = async (r: Refusal, a: string, d?: Day, withConfig = false) => {
    console.log(`${tag(a, d)} refused ${r.code} rid=${rid}`);
    const body: ActAnswer = { ok: false, error: r.code, hint: r.hint, ...(withConfig ? { config: await config(bot) } : {}) };
    return { status: ACT_STATUS[r.code], body, ...(r.retryAfter ? { retryAfter: r.retryAfter } : {}) };
  };
  const p = parseAction(raw, now, bot.store);
  const a = isRec(raw) && typeof raw.a === 'string' && /^[a-z]{1,12}$/.test(raw.a) ? raw.a : '?';
  if (refused(p)) return refuse(p, a);
  const first = p.acts[0].act;
  if (p.awayBase !== undefined && p.awayBase !== awayBaseOf(bot.store)) return refuse({ code: 'stale', hint: messages.STALE }, a, undefined, true);
  const stale = p.acts.find((x) => x.base !== undefined && 'd' in x.act && x.base !== baseOf(bot.store, x.act.d));
  if (stale) return refuse({ code: 'stale', hint: messages.STALE }, a, 'd' in stale.act ? stale.act.d : undefined, true);
  // all or nothing: a day's refusal before anything is applied (the bulk form has no ⏳, whose rules need the state)
  for (const { act } of p.acts) {
    const r = 'd' in act ? dayRefusal(act, now) : null;
    if (r) return refuse(r, a, 'd' in act ? act.d : undefined);
  }
  const done: { act: GymAction; before: string; r: Applied }[] = [];
  for (const { act } of p.acts) {
    const day = 'd' in act ? act.d : undefined;
    const before = loggedSetting(bot, day);
    const r = await apply(bot, act, now);
    if (refused(r)) {
      // only a single act refuses here (⏳'s rules and 🔎's need the state; the bulk form has neither, and its days
      // passed the checks above at this same instant), so nothing was applied before it and the save after is harmless
      if (done.length) throw new Error(`act refused mid-apply: ${r.code}`);
      return refuse(r, a, day, r.code === 'cooldown' || r.code === 'running');
    }
    done.push({ act, before, r });
  }
  const changed = done.filter((x) => x.r.changed);
  for (const { act, before } of done) {
    const day = 'd' in act ? act.d : undefined;
    const c = changed.some((x) => x.act === act);
    console.log(`${tag(act.a, day)} changed=${c ? 1 : 0} rid=${rid}`);
    if (c) console.log(`changed ${day ?? 'check settings'}: ${before} -> ${loggedSetting(bot, day)} (by web ${by}${via})`);
  }
  if (changed.length) {
    const fresh = changed.map(({ act, r }): StoredChange => ({ t: now, by, ...changeOf(act as Exclude<GymAction, { a: 'check' }>), ...(r.filled ? { filled: true as const } : {}), ...(link ? { link: true as const } : {}) }));
    bot.changes = latestChanges([...fresh.reverse(), ...bot.changes]);
    await bot.save();
  }
  const reply = done.map((x) => x.r.reply).join('\n');
  const filled = done.flatMap((x) => (x.r.filled && 'd' in x.act ? [x.act.d] : []));
  const answer: ActAnswer = { ok: true, changed: changed.length > 0, reply, config: await config(bot), ...(p.acts.some((x) => x.act.a === 'gym') ? { filled } : {}) };
  if (first.a === 'check') {
    const r = done[0].r;
    Object.assign(answer, { lines: r.lines, partial: r.partial ?? false, slots: openSlots(r.slots ?? []) });
    console.log(`act by=${by}${via} a=check open=${r.slots?.length ?? 0}${r.partial ? ' partial' : ''} rid=${rid}`);
  }
  return { status: 200, body: answer };
}

/** What an action did, for runtime.changes. */
function changeOf(act: Exclude<GymAction, { a: 'check' }>): Omit<StoredChange, 't' | 'by'> {
  if (act.a === 'gym') return { a: 'gym', d: act.d, g: act.gym };
  if (act.a === 'interval') return { a: 'interval', d: null, m: act.m };
  if (act.a === 'pause' || act.a === 'resume') return { a: act.a, d: null };
  const g = act.gym === undefined ? {} : { g: act.gym };
  if (act.a === 'range') return { a: 'range', d: act.d, s: act.s, e: act.e, ...g };
  if (act.a === 'from') return { a: 'from', d: act.d, at: act.at, ...g };
  return { a: act.a, d: act.d, ...g };
}

/** The changes as kept (newest first): only the latest per day, the interval and stop/restart (a day set, reset and
 *  set again is one entry, its last), at most CHANGES_KEPT. */
function latestChanges(changes: readonly StoredChange[]): StoredChange[] {
  const seen = new Set<string>();
  return changes.filter((c) => {
    // (an old page's away period, set or cleared, its own: never one with stop/restart)
    const key = c.d ?? (c.a === 'pause' || c.a === 'resume' ? 'run' : c.a);
    return !seen.has(key) && !!seen.add(key);
  }).slice(0, CHANGES_KEPT);
}

/** An away lesson's kind as the app's programs (the contract's OpenSlot). */
const PROGRAMS_OF = { weight: ['training'], pilates: ['pilates'], both: ['training', 'pilates'], other: [] } as const;

/** Slots for the app (🔎's, /gym/config's): a row per time, every program open then (an away gym's lesson its own
 *  row: its gym and kind). */
function openSlots(slots: Slot[]): OpenSlot[] {
  const byStart = new Map<string, OpenSlot>();
  for (const s of [...slots].sort((x, y) => x.start - y.start)) {
    const base = { day: localDateAt(s.start), start: clockAt(s.start), end: clockAt(slotEnd(s)) };
    if (s.gym) {
      byStart.set(`${s.gym}@${s.start}`, { ...base, programs: [...PROGRAMS_OF[s.kind]], gym: s.gym, kind: s.kind });
      continue;
    }
    const row = byStart.get(String(s.start)) ?? { ...base, programs: [] };
    if (!row.programs.includes(s.program.key)) row.programs.push(s.program.key);
    byStart.set(String(s.start), row);
  }
  return [...byStart.values()];
}


/** A day's saved setting (or the check settings), in English for the log. */
export function loggedSetting(bot: Bot, day?: Day): string {
  const store = bot.store;
  if (day === undefined) return `every ${store.intervalMinutes} min, ${store.paused ? 'stopped' : 'running'}`;
  const rule = store.rule(day);
  let text = rule === undefined ? 'default' : typeof rule === 'string' ? rule : `${rule[0]}-${rule[1]}`;
  const checkFrom = store.checkFrom(day);
  if (checkFrom !== undefined) text += `, from ${localDateAt(checkFrom).slice(5)} ${clockAt(checkFrom)}`;
  const announced = store.notified().filter((t) => localDateAt(t) === day).length;
  if (announced) text += `, ${announced} announced`;
  if (store.gymOn(day) !== HOME_GYM) text += `, at ${store.gymOn(day)}`;
  return text;
}

// --- 📋 and /gym/config ---

async function statusViewOf(bot: Bot, now: number): Promise<[messages.StatusView, number | null]> {
  const nextCheck = await bot.nextCheck();
  const idleAt = bot.checks[0]?.idle ? bot.checks[0].t : null;
  return [messages.statusView(bot.store, localDateAt(now), bot.lastCheck, nextCheck, bot.failures > 0, idleAt), nextCheck];
}

/** Every day that's checked or has a setting, and how checking goes (📋 設定を見る). */
export async function status(bot: Bot, now = Date.now()): Promise<string[]> {
  return messages.statusLines((await statusViewOf(bot, now))[0]);
}

/** The calendar's rows: today and the next DAYS_SHOWN - 1 days. */
function rowsOf(store: Store, now: number): DayRow[] {
  const today = localDateAt(now);
  return Array.from({ length: DAYS_SHOWN }, (_, i) => {
    const day = addDays(today, i);
    const saved = store.rule(day);
    const usual = store.usualRule(day, today);
    // an unset weekend as its rule in force, 'skip' (the contract's DayRow)
    const rule = saved ?? (usual === SKIP ? SKIP : undefined);
    return {
      day,
      rule: rule === undefined ? null : typeof rule === 'string' ? rule : [rule[0], rule[1]],
      usual: saved === undefined && Array.isArray(usual),
      weekend: isWeekend(day),
      from: store.checkFrom(day) ?? null,
      announced: store.notifiedOn(day).map((t) => clockAt(t)),
      resettable: store.hasAnything(day),
      base: baseOf(store, day),
      gym: store.gymOn(day)
    };
  });
}

/** GET /gym/config (members only: index.ts), for the app's ボット → ジム: 📋 設定を見る's answer as its parts (the words
 *  LINE shows, made by the same functions) with `text`, exactly LINE's reply, and the calendar's rows, the 🔎
 *  cooldown, the app's changes and the last check's open slots (the contract's GymConfig). */
export async function config(bot: Bot): Promise<GymConfig> {
  const now = Date.now();
  // (what has passed gone at once, as at a check: a paused bot runs none; a day's gym, rule and ⏳, so the calendar never
  // shows a ⏳ the editor has dropped, nor a base the next check moves)
  bot.store.purge(now);
  const [view, nextCheck] = await statusViewOf(bot, now);
  const { paused, intervalMinutes: intervalMin } = bot.store;
  const ready = bot.lastManualCheck === null ? null : bot.lastManualCheck + CHECK_COOLDOWN_MS;
  const changes: Change[] = bot.changes.map(({ link, ...c }) => {
    const who = link ? messages.LINK_NAME : bot.nameOf(c.by);
    return { ...c, who, text: messages.changeText(c, who) };
  });
  return {
    v: 1, now, ...view, text: messages.statusLines(view).join('\n'), paused, intervalMin, lastCheck: bot.lastCheck, nextCheck,
    rows: rowsOf(bot.store, now), defaultDays: defaultDays(localDateAt(now)).length, intervals: INTERVALS,
    checkReadyAt: ready !== null && ready > now ? ready : null, checking: bot.checking, changes,
    // (a slot whose day has since moved to another gym isn't its day's)
    open: openSlots(bot.open.filter((s) => s.start > now && (s.gym ?? HOME_GYM) === bot.store.gymOn(localDateAt(s.start)))), openAt: bot.openAt,
    away: null, awayBase: awayBaseOf(bot.store)
  };
}
