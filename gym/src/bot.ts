// The bot (MODE 'bot'): one Durable Object holding the state, checking the gym on its alarm (each one runs a check and
// sets the next), pushing alerts and notices to the group, and answering the taps (ui.ts). The Worker calls it by RPC
// (index.ts).
import { DurableObject } from 'cloudflare:workers';
import { ASK_GAP_MS, AWAY_GYMS, HOME_GYM, LESSON_DAYS, type ActAnswer, type AwayGym, type CheckPart, type GymConfig, type GymId, type LessonKind, type Member, type Outcome } from '../../app/src/lib/gym/contract.ts';
import { config, webAct, type Bot, type StoredChange } from './actions.ts';
import type { Env } from './env.ts';
import { CheckFailed, fetchOpenLessons, fetchOpenSlots, matches, PROGRAMS, RateLimited, type Program, type Slot } from './hacomono.ts';
import { Line } from './line.ts';
import * as messages from './messages.ts';
import { CHECKS_KEPT, CHECKS_MS, FAILURES_BEFORE_WARNING, outcomeOf, statusOf, type Check, type GymStatus } from './status.ts';
import { Store, type StateJson } from './store.ts';
import { addDays, localDateAt, type Day } from './time.ts';
import { handle } from './ui.ts';

export const MAX_BACKOFF_MINUTES = 120;
/** LINE's quota and webhook (for /status) are read again on an alarm once they are this old. */
const LINE_FACTS_MS = 3600_000;
const NO_LINE_FACTS: GymStatus['line'] = { used: null, limit: null, webhookOk: null, asOf: null };

/** Storage keys: the state (Store.toJSON), and the runtime fields, saved too so an
 *  eviction loses nothing. A saved state that can't be read is kept aside under STATE_BAD. */
const STATE = 'state';
const STATE_BAD = 'state.bad';
const RUNTIME = 'runtime';

interface Runtime {
  failures: number;
  siteDownSent: boolean;
  retry: [string, string] | null;
  lastCheck: number | null;
  lastManualCheck: number | null;
  checks: Check[];
  lastOk: number | null;
  lastError: GymStatus['lastError'];
  line: GymStatus['line'];
  /** The app's changes (POST /gym/act), newest first, the latest per day or check setting. */
  changes: StoredChange[];
  /** The day's counts (Tokyo; the relay's 03:00 backup line: GET /gym/state's X-Bot-Day), today's and the day before's. */
  days?: Days;
  /** The last check's open slots (start, program) and its time: /gym/config's いま空いている枠. */
  open?: OpenKept;
  openAt?: number | null;
}

/** Checks run (an idle one isn't), those with a program failed (fail) or all (down), pushes sent and failed, the
 *  app's changes. */
/** (`views`: /gym/config read by the app's sheet; `pageViews` by /gym, the LINE menu's link: which one the members use) */
type DayKey = 'checks' | 'fail' | 'down' | 'push' | 'pushFail' | 'acts' | 'views' | 'pageViews';
/** A home slot (its program), or an away gym's lesson (`L`: its gym, kind and end). */
type OpenKept = ([start: number, program: Program['key']] | [start: number, lesson: 'L', gym: AwayGym, kind: LessonKind, end: number])[];
type Days = { cur: { d: string } & Partial<Record<DayKey, number>>; prev: ({ d: string } & Partial<Record<DayKey, number>>) | null };

/** An away gym's days (in date order) as its lessons calls: each from its first day to the last within LESSON_DAYS of
 *  it (the site answers no more a call), a gym at a time. */
export function chunksOf(days: readonly Day[], gymOn: (d: Day) => GymId): [AwayGym, Day, Day][] {
  const chunks: [AwayGym, Day, Day][] = [];
  for (const gym of AWAY_GYMS) {
    for (const d of days.filter((x) => gymOn(x) === gym)) {
      const last = chunks.at(-1);
      if (last && last[0] === gym && d <= addDays(last[1], LESSON_DAYS - 1)) last[2] = d;
      else chunks.push([gym, d, d]);
    }
  }
  return chunks;
}

export class GymBot extends DurableObject<Env> implements Bot {
  store = new Store();
  line: Line;
  groupId: string;
  /** Fully failed checks in a row. */
  failures = 0;
  /** The "site is down" warning went out, and the recovery notice hasn't yet. */
  siteDownSent = false;
  /** The last push that failed: its text and X-Line-Retry-Key. */
  retry: [string, string] | null = null;
  lastCheck: number | null = null;
  lastManualCheck: number | null = null;
  /** For /status: the recent checks (newest first), the last fully good one, the last error, LINE's facts. */
  checks: Check[] = [];
  lastOk: number | null = null;
  lastError: GymStatus['lastError'] = null;
  lineFacts = NO_LINE_FACTS;
  changes: StoredChange[] = [];
  days: Days = { cur: { d: '' }, prev: null };
  /** The last check's open slots that the days ask for (a check that failed whole keeps the ones before), and when. */
  open: Slot[] = [];
  openAt: number | null = null;
  /** The away gym's program ids not in its kinds, each logged once an instance (hacomono.ts AWAY_SITES). */
  private unknownSeen = new Set<number>();
  /** A push went out since LINE's facts were read (the quota changed). */
  private pushed = false;
  checking = false;
  /** One check at a time (an alarm and a 🔎 tap can interleave at each await). */
  private lock: Promise<void> = Promise.resolve();
  /** The alarm's check is running; `woken` = the check settings changed meanwhile. */
  private polling = false;
  private woken = false;
  private savedRuntime = '';

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.line = new Line(env.LINE_CHANNEL_TOKEN);
    this.groupId = env.LINE_GROUP_ID ?? '';
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  private async load(): Promise<void> {
    const saved = await this.ctx.storage.get(STATE);
    try {
      this.store = new Store(saved);
    } catch (e) { // broken or unsupported: start empty, the bad copy kept (GET /gym/state is the backup)
      console.error(`could not read the saved state (${e}); starting from an empty one`);
      await this.ctx.storage.put(STATE_BAD, saved);
      this.store = new Store();
    }
    const rt = await this.ctx.storage.get<Runtime>(RUNTIME);
    if (rt) ({ failures: this.failures, siteDownSent: this.siteDownSent, retry: this.retry, lastCheck: this.lastCheck,
      lastManualCheck: this.lastManualCheck, checks: this.checks = [], lastOk: this.lastOk = null,
      lastError: this.lastError = null, line: this.lineFacts = NO_LINE_FACTS, changes: this.changes = [], days: this.days = { cur: { d: '' }, prev: null }, openAt: this.openAt = null } = rt); // the defaults: saved before /status, /gym/act, the counts, the open slots
    this.open = (rt?.open ?? []).flatMap((x): Slot[] => x[1] === 'L' ? [{ gym: x[2], kind: x[3], start: x[0], end: x[4] }]
      : PROGRAMS.filter((p) => p.key === x[1]).map((program) => ({ program, start: x[0] })));
    this.store.purge(Date.now()); // e.g. a 🔔 ⏳ at 21:30 or later, saved before the rule
    this.savedRuntime = JSON.stringify(this.runtime());
    if (!this.groupId) console.warn("LINE_GROUP_ID isn't set: alerts can't be sent until it is");
  }

  private runtime(): Runtime {
    const { failures, siteDownSent, retry, lastCheck, lastManualCheck, checks, lastOk, lastError, changes, days, openAt } = this;
    const open: OpenKept = this.open.map((s) => (s.gym ? [s.start, 'L', s.gym, s.kind, s.end] : [s.start, s.program.key]));
    return { failures, siteDownSent, retry, lastCheck, lastManualCheck, checks, lastOk, lastError, line: this.lineFacts, changes, days, open, openAt };
  }

  /** `k` counted on today's (Tokyo) counts, a new day moving today's to the day before's (saved with the runtime). */
  count(k: DayKey): void {
    const today = localDateAt(Date.now());
    if (this.days.cur.d !== today) this.days = { cur: { d: today }, prev: this.days.cur.d ? this.days.cur : null };
    this.days.cur[k] = (this.days.cur[k] ?? 0) + 1;
  }

  /** The Tokyo day before's counts as the X-Bot-Day header says them (JSON), or null when none was kept. */
  async dayLine(): Promise<string | null> {
    const yesterday = localDateAt(Date.now() - 86_400_000);
    const d = [this.days.cur, this.days.prev].find((x) => x?.d === yesterday);
    return d ? JSON.stringify(d) : null;
  }

  /** Write the state if it changed, and the runtime fields if they did. */
  async save(): Promise<void> {
    if (this.store.dirty) {
      this.store.dirty = false; // before the await: a change meanwhile marks it again
      try {
        await this.ctx.storage.put(STATE, this.store.toJSON());
      } catch (e) {
        // (a put that threw: still to write, so the next save tries again rather than the change living in memory alone)
        this.store.dirty = true;
        throw e;
      }
    }
    const rt = JSON.stringify(this.runtime());
    if (rt !== this.savedRuntime) {
      await this.ctx.storage.put(RUNTIME, JSON.parse(rt));
      this.savedRuntime = rt;
    }
  }

  // --- RPC from the Worker ---

  /** A LINE webhook event (MODE 'bot'). */
  async handle(event: Record<string, unknown>): Promise<void> {
    await handle(this, event);
    await this.save();
    await this.ensureAlarm();
  }

  /** The state as saved (the backup). */
  async getState(): Promise<StateJson> {
    await this.ensureAlarm();
    return this.store.toJSON();
  }

  /** GET /status: memory only (and the alarm); never writes or sets an alarm. */
  async getStatus(): Promise<GymStatus> {
    const now = Date.now();
    const nextCheck = await this.nextCheck();
    const { failures, checks, lineFacts: line } = this;
    const mode = this.env.MODE, paused = this.store.paused, retryPending = this.retry !== null;
    return {
      v: 1, now, mode, sha: this.env.COMMIT ?? null,
      ...statusOf({ now, mode, paused, nextCheck, failures, retryPending, checks, line, groupSet: !!this.groupId,
        running: this.polling }),
      intervalMin: this.store.intervalMinutes, paused, nextCheck, lastCheck: this.lastCheck, lastOk: this.lastOk,
      lastError: this.lastError, failures, siteDownSent: this.siteDownSent, retryPending, checks, line,
    };
  }

  /** GET /gym/config: 📋 設定を見る's answer, for the app (actions.ts GymConfig); counted as a view (`link`: /gym's,
   *  the LINE menu's link key), the day's counts saved: one RUNTIME row written each read (an open page's 60 s poll,
   *  about 60 an hour), and the state when config purged something. */
  async getConfig(link = false): Promise<GymConfig> {
    this.count(link ? 'pageViews' : 'views');
    const c = await config(this); // (before the save: what it purges is saved too)
    await this.save();
    return c;
  }

  /** POST /gym/act (index.ts: a member's, its body read): the app's change or 🔎, on the taps' path (actions.ts
   *  webAct). Then the alarm, as after a tap. */
  /** `link`: sent with the LINE menu's 📱 link key (its changes named ジムボット). */
  async act(json: unknown, by: Member, rid: string, link = false): Promise<{ status: number; body: ActAnswer; retryAfter?: number }> {
    const r = await webAct(this, json, by, rid, link);
    if (r.status === 200) this.count('acts');
    await this.save();
    await this.ensureAlarm();
    return r;
  }

  /** NAME_A / NAME_B (secrets: not in the repo), else メンバーA / B. */
  get appLink(): string | null {
    const app = this.env.APP_URL?.trim().replace(/\/$/, ''), key = this.env.LINK_KEY?.trim();
    return app && key ? `${app}/gym#${key}` : null;
  }

  nameOf(who: Member): string {
    return (who === 'A' ? this.env.NAME_A : this.env.NAME_B)?.trim() || `メンバー${who}`;
  }

  /** Replace the state (a restore, or an edit by hand). Refused if Store can't read it (versions 3 to 5). */
  async putState(json: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      this.store = new Store(json);
    } catch (e) {
      return { ok: false, error: String(e instanceof Error ? e.message : e) };
    }
    this.store.dirty = true;
    await this.save();
    console.log('state imported');
    await this.wake();
    return { ok: true };
  }

  /** Start the checks if they aren't scheduled: the first alarm after the switch to MODE 'bot'. */
  async ensureAlarm(): Promise<void> {
    if (this.env.MODE !== 'bot' || this.store.paused || this.polling) return;
    if ((await this.ctx.storage.getAlarm()) !== null) return;
    console.log('no next check was set: checking now');
    await this.ctx.storage.setAlarm(Date.now());
  }

  // --- Bot (actions.ts) ---

  async nextCheck(): Promise<number | null> {
    return this.store.paused ? null : this.ctx.storage.getAlarm();
  }

  /** The check settings changed. Stopped: no alarm. Restarted: check now. A new interval: counted
   *  from the last check (now if that has passed). */
  async wake(): Promise<void> {
    if (this.store.paused) return this.ctx.storage.deleteAlarm();
    if (this.env.MODE !== 'bot') return;
    if (this.polling) { // the alarm sets the next one when its check ends
      this.woken = true;
      return;
    }
    const now = Date.now();
    const current = await this.ctx.storage.getAlarm();
    const next = (this.lastCheck ?? now) + this.store.intervalMinutes * 60_000;
    await this.ctx.storage.setAlarm(current === null ? now : Math.max(now, next));
  }

  /** Fetch both programs, alert on slot times not announced yet, and return the open slots that match. With
   *  `alert` false (🔎, whose reply lists them anyway) new times are only marked as announced; with `peek` too (the
   *  app's 🔎: the answer only in the app) nothing is, so the next alarm alerts the group. Throws CheckFailed (after
   *  alerting on whatever did succeed) if any program failed. */
  async runCheck(alert = true, peek = false): Promise<Slot[]> {
    const before = this.lock;
    let release!: () => void;
    this.lock = new Promise((r) => (release = r));
    await before;
    this.checking = true;
    try {
      return await this.check(alert, peek);
    } finally {
      this.checking = false;
      try {
        await this.save();
      } finally {
        release();
      }
    }
  }

  private async check(alert: boolean, peek: boolean): Promise<Slot[]> {
    const now = Date.now();
    const today = localDateAt(now);
    this.store.purge(now);
    let windows = this.store.windows(now);
    // each day at its gym (store.gymOn): the home gym's programs for its days, an away gym's lessons for its days
    const homeDays = [...windows.keys()].filter((d) => this.store.gymOn(d) === HOME_GYM);
    const lastDay = homeDays.at(-1) ?? today; // windows are in date order
    const idle = !windows.size;

    const found: Slot[] = [];
    const errors: Error[] = [];
    const r: Partial<Record<CheckPart, Outcome>> = {};
    let asked = 0;
    // (requests spaced out: a 🔎 (the app's or LINE's) less, someone waits on it)
    const [least, most] = ASK_GAP_MS[alert ? 'alarm' : 'app'];
    const ask = async (part: CheckPart, get: () => Promise<Slot[]>) => {
      if (asked++) await this.sleep(least + Math.random() * (most - least));
      try {
        found.push(...(await get()));
        r[part] ??= 'ok';
      } catch (e) {
        console.warn(`fetch failed for ${part}: ${e}`);
        errors.push(e instanceof Error ? e : new Error(String(e)));
        r[part] = outcomeOf(e); // (a part of several calls: failed when one did)
      }
    };
    // Always from today, so the response is never legitimately empty.
    for (const program of homeDays.length ? PROGRAMS : []) await ask(program.key, () => fetchOpenSlots(program, today, lastDay));
    // the away days by lessons calls (chunksOf), spaced as the others
    const chunks = chunksOf([...windows.keys()], (d) => this.store.gymOn(d));
    const unknown = new Set<number>();
    for (const [gym, from, to] of chunks) await ask('lessons', () => fetchOpenLessons(gym, from, to, unknown));
    for (const id of unknown) if (!this.unknownSeen.has(id) && this.unknownSeen.add(id)) console.warn(`unknown_program id=${id}`);
    const failed = Object.values(r).find((o) => o !== 'ok');
    if (!idle) this.count('checks');
    if (errors.length) this.count(errors.length === asked ? 'down' : 'fail');
    if (failed) this.lastError = { t: now, code: failed };
    else if (!idle) this.lastOk = now;

    windows = this.store.windows(now); // again: a tap may have changed a setting while fetching
    const open = found.filter((s) => {
      const day = localDateAt(s.start);
      if (!(s.start > now && windows.has(day) && matches(s, windows.get(day)!))) return false;
      // (the day's gym as it is now: any open lesson there)
      return (s.gym ?? HOME_GYM) === this.store.gymOn(day);
    });

    // Once per slot time (and gym): every program open at a new time is listed, later ones at that time aren't.
    const fresh = peek ? [] : open.filter((s) => !this.store.isNotified(s.start, s.gym));
    let push: Check['push'] = 'none';
    if (fresh.length) {
      try {
        if (alert) await this.push(messages.newSlots(fresh));
        this.store.markNotified(fresh.filter((s) => !s.gym).map((s) => s.start));
        for (const gym of new Set(fresh.flatMap((s) => (s.gym ? [s.gym] : [])))) this.store.markNotified(fresh.filter((s) => s.gym === gym).map((s) => s.start), gym);
        push = alert ? 'ok' : 'held';
      } catch (e) { // still new next check
        console.warn(`could not send the alert to LINE: ${e}`);
        push = 'failed';
      }
    }
    this.lastCheck = now;
    if (!asked || errors.length < asked) [this.open, this.openAt] = [open, now];
    this.record({ t: now, by: alert ? 'alarm' : 'tap', ...(peek ? { web: true as const } : {}), ms: Date.now() - now, ...(idle ? { idle: true } : { r }),
      open: open.length, fresh: fresh.length, push });
    console.log(`check: ${open.length} open, ${fresh.length} new, ${errors.length} errors (through ${lastDay})${chunks.length ? ` lessons ${chunks.map(([g, f, t]) => `${g} ${f}..${t}`).join(',')}` : ''}`);
    if (errors.length) throw new CheckFailed(errors, open, errors.length === asked);
    return open;
  }

  /** Keep a check for /status (the last CHECKS_MS's, the newest CHECKS_KEPT). */
  private record(check: Check): void {
    this.checks = [check, ...this.checks.filter((c) => c.t > check.t - CHECKS_MS)].slice(0, CHECKS_KEPT);
  }

  /** Spaces out the gym requests (a method so the tests can skip the wait). */
  sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Send to the group. A retry of the same text keeps its retry key, so LINE drops it if an earlier try did arrive
   *  (e.g. it timed out). */
  async push(lines: string[]): Promise<void> {
    const text = lines.join('\n');
    if (!this.retry || this.retry[0] !== text) this.retry = [text, crypto.randomUUID()];
    try {
      await this.line.push(this.groupId, lines, this.retry[1]);
    } catch (e) {
      this.lastError = { t: Date.now(), code: 'push_failed' };
      this.count('pushFail');
      throw e;
    }
    this.count('push');
    this.retry = null;
    this.pushed = true;
  }

  /** Read LINE's quota and webhook for /status. A failure keeps the old values. */
  private async refreshLine(): Promise<void> {
    this.pushed = false;
    try {
      const [limit, used, webhook] = await Promise.all([this.line.quota(), this.line.quotaUsed(), this.line.webhook()]);
      const webhookOk = webhook.active && webhook.endpoint === `${this.env.URL}/line/webhook`;
      this.lineFacts = { used, limit, webhookOk, asOf: Date.now() };
    } catch (e) {
      console.warn(`could not read LINE's quota and webhook: ${e}`);
    }
  }

  /** Push a notice; true if it went out. Failures are only logged. */
  async notify(text: string): Promise<boolean> {
    try {
      await this.push([text]);
      return true;
    } catch (e) {
      console.warn(`could not send a notice to LINE: ${e}`);
      return false;
    }
  }

  // --- polling ---

  /** One automatic check, then the next alarm. Nothing (and no next alarm) unless MODE is 'bot' (MODE 'off' is the
   *  stop switch). */
  async alarm(): Promise<void> {
    if (this.env.MODE !== 'bot') return console.log(`alarm ignored (MODE ${this.env.MODE})`);
    if (this.store.paused) return;
    // `polling` stays set until the next alarm is: until then the alarm reads as unset, and a tap, the cron or
    // /status would otherwise take that for a broken chain (and a settings change for "no alarm: check now")
    this.polling = true;
    this.woken = false;
    try {
      let delay: number;
      try {
        delay = await this.pollOnce();
      } catch (e) { // never let the checks stop
        console.error('unexpected error in poll loop', e);
        delay = this.store.intervalMinutes * 60_000;
      }
      // after a push (pushes only happen in the alarm), or hourly (e.g. the month's reset)
      const asOf = this.lineFacts.asOf;
      if (this.pushed || asOf === null || Date.now() - asOf > LINE_FACTS_MS) await this.refreshLine();
      await this.save();
      if (this.store.paused) return;
      const now = Date.now();
      // the interval changed during the check: count the new one from the last check
      const next = this.woken ? (this.lastCheck ?? now) + this.store.intervalMinutes * 60_000 : now + delay;
      await this.ctx.storage.setAlarm(Math.max(now, next));
    } finally {
      this.polling = false;
    }
  }

  /** Run one check; return ms until the next one. */
  async pollOnce(): Promise<number> {
    const interval = this.store.intervalMinutes * 60_000;
    let delay = interval * (0.85 + Math.random() * 0.3);
    const now = Date.now();
    if (!this.store.windows(now).size) { // nothing to check: says nothing about the site
      this.record({ t: now, by: 'alarm', ms: 0, idle: true, open: 0, fresh: 0, push: 'none' });
      return delay;
    }
    try {
      await this.runCheck(true);
    } catch (e) {
      if (!(e instanceof CheckFailed)) throw e;
      console.warn(`check failed: ${e.message}`);
      if (e.allFailed) { // the gym site is failing: back off, and warn the group once if it keeps failing
        this.failures++;
        const cap = MAX_BACKOFF_MINUTES * 60_000;
        const backoff = Math.min(interval * 2 ** (this.failures - 1), cap);
        const retryAfters = e.errors.map((x) => (x instanceof RateLimited && x.retryAfter ? x.retryAfter * 1000 : 0));
        delay = Math.max(delay, backoff, ...retryAfters);
        if (this.failures >= FAILURES_BEFORE_WARNING && !this.siteDownSent) { // retried if it fails
          this.siteDownSent = await this.notify(messages.SITE_DOWN);
        }
        return Math.min(delay, cap);
      }
    }
    // The site answered (perhaps for one program only)
    this.failures = 0;
    if (this.siteDownSent) this.siteDownSent = !(await this.notify(messages.SITE_BACK)); // retried next check if it fails
    return delay;
  }
}
