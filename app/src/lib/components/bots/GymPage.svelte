<script lang="ts">
  // ボット's ジム tab on BotPage (docs/bots.md): the head and ⋯, いま空いている枠, the day calendar (GymCalendar,
  // GymDayEditor). Every change applies at once (POST /gym/act, one at a time) with 取り消す for UNDO_MS; the guest's
  // phone reads it all and changes nothing (POST /gym/act is the members').
  import { tick, untrack } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { cue } from '#lib/sound/cues.ts';
  import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
  import { reasonLines, verdictView, type GymStatus } from '#lib/gym/status.ts';
  import { driver } from '#lib/gym/bot.ts';
  import { checkRan, fetchConfig, openAt, postAct, settle, type GymConfig } from '#lib/gym/config.ts';
  import { linkKey } from '#lib/gym/linkKey.ts';
  import { bulkAct, pinBases, unpin, changeLine, fromWords, gymAct, gymWhat, longRange, laterNote, monthCells, movedDays, pickSlot, slotCount, undoActs, pickedDays, type SlotPick } from '#lib/gym/calendar.ts';
  import { twoMonths } from '#lib/time/dates.ts';
  import { monthLabel } from '#lib/i18n/month.ts';
  import { GYMS, GYM_IDS, HOME_GYM, at, type ActInput, type Clock, type Day, type DayAct, type GymId, type OpenSlot } from '#lib/gym/contract.ts';
  import { shortDay, timeOf } from '#lib/i18n/when.ts';
  import Sheet from '../ui/Sheet.svelte';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import Icon from '../ui/Icon.svelte';
  import BotPage from './BotPage.svelte';
  import GymCalendar from './GymCalendar.svelte';
  import MonthSwitch from './MonthSwitch.svelte';
  import { monthPick } from './monthPick.svelte.ts';
  import GymDayEditor from './GymDayEditor.svelte';
  import GymSlots from './GymSlots.svelte';
  import { useBot } from './useBot.svelte.ts';
  import { acts, attach, send as sendAct, shownConfig } from './gymActs.svelte.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  /** `onlink`: the Worker refused the LINE link's key (an old card's, rotated: config.ts `link`), the kept settings
   *  dropped; the route says what to do (routes/gym). `viewOnly`: the guest's phone, shown, never changed (BotsSheet's
   *  week.guest; /gym's stored pairing: no store here, so the bare page's first load holds no week). `onjobs`: the
   *  dot's tap (BotsSheet: Jobs, this bot's row). */
  let { onlink, onjobs, viewOnly = false }: { onlink?: () => void; onjobs?: () => void; viewOnly?: boolean } = $props();

  /** アプリで変更: the newest this many. */
  const CHANGES_SHOWN = 6;
  /** The settings shown: the last answer (gymActs.svelte.ts: it outlives the page) with the acts still queued predicted
   *  on it. */
  const cfg = $derived(shownConfig());
  let cfgState = $state<'hidden' | 'ok' | 'failed'>(acts.confirmed ? 'ok' : 'hidden');
  let cfgLoading = $state(false);
  let cfgCtl: AbortController | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(flashTimer));
  /** The last act's refusal or failure (coral), with もう一度; `stale`: someone else changed the day. */
  let note = $state<{ text: string; retry?: () => void } | null>(null);
  /** 今すぐ確認's answer (one line: the slots are いま空いている枠's, from its config), or its refusal. */
  let result = $state<{ text: string; bad: boolean } | null>(null);
  let checking = $state(false);
  /** When 今すぐ確認 is ready again, on this phone's clock (the Worker's cooldown, shifted). */
  let readyAt = $state(0);
  let tickNow = $state(Date.now());
  /** The Worker's clock less this phone's, at the last answer. */
  let skew = $state(0);
  let flash = $state<ReadonlySet<Day>>(new Set());
  let editDay = $state<Day | null>(null);
  let editOpen = $state(false);
  let selecting = $state(false);
  let selected = $state<ReadonlySet<Day>>(new Set());
  let askStop = $state(false);
  let menuOpen = $state(false);
  let intervalOpen = $state(false);
  let askBulkReset = $state(false);
  let bulkRangeOpen = $state(false);
  let bulkPick = $state<SlotPick>({ range: ['12:00', '13:00'], open: false });
  let lastCell: Day | null = null;

  /** A read let go for an act's answer: read again once the queue is empty. */
  let reread = $state(false);
  $effect(() => {
    if (!reread || acts.queue.length) return;
    reread = false;
    untrack(() => void loadConfig());
  });

  async function loadConfig() {
    cfgCtl?.abort();
    const c = (cfgCtl = new AbortController());
    const signal = AbortSignal.any([c.signal, poll.life]);
    const seen = acts.answered;
    cfgLoading = true;
    const r = await fetchConfig(signal);
    if (cfgCtl === c) cfgLoading = false;
    if (signal.aborted) return;
    if (!r.ok && r.why === 'link') return void ((acts.confirmed = null), onlink?.());
    // an act answered (or is on its way) since: which of its config and this read's is newer can't be told (a LINE tap
    // between them), so read again once the acts are all answered (else a change made elsewhere waited for the next poll)
    if (acts.queue.length || seen !== acts.answered) return void (reread = true);
    const was = acts.confirmed;
    const s = settle(was, r);
    [acts.confirmed, cfgState] = [s.cfg, s.state];
    if (was && s.cfg && was !== s.cfg) light(movedDays(was.rows, s.cfg.rows));
    if (s.cfg) take(s.cfg);
  }

  /** A config's 🔎 cooldown on this phone's clock. */
  function take(c: GymConfig) {
    readyAt = c.checkReadyAt === null ? 0 : Date.now() + (c.checkReadyAt - c.now);
    skew = c.now - Date.now();
  }

  /** Days a poll saw change: flashed a moment. */
  function light(days: Day[]) {
    if (!days.length) return;
    flash = new Set(days);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash = new Set()), 1600);
  }

  const bot = useBot<GymStatus>('gym', driver, { onRead: () => void loadConfig() });
  const poll = bot.poll;
  const data = $derived(bot.data);

  // 今すぐ確認's countdown: a tick a second while it runs (none while the phone is put away: the clock catches up)
  $effect(() => {
    if (readyAt <= tickNow) return;
    const id = setInterval(() => (document.hidden ? undefined : (tickNow = Date.now())), 1000);
    return () => clearInterval(id);
  });

  const nowMs = $derived(minuteNow().getTime());
  /** The editor's now: the Worker's clock, a minute ahead (the tick is up to a minute old), so a ⏳ time isn't
   *  offered in its last minute, when the bot would refuse it as passed. */
  const pickNow = $derived(minuteNow().getTime() + skew + 60_000);
  /** The verdict; 停止中 points to the page's own 再開 while it serves the settings (else to LINE's). */
  const verdict = $derived(data && { ...driver.verdict(data, Date.now()), sentence: verdictView(data, cfgState === 'ok').sentence });
  const reasons = $derived(data ? reasonLines(data) : []);
  /** The calendar: this month or next (the Worker's today's), its days. */
  const cal = monthPick(() => twoMonths(cfg?.rows[0]?.day ?? dayKey(minuteNow())));
  const cells = $derived(cfg ? monthCells(cfg.rows, cal.value) : []);
  const later = $derived(cfg && laterNote(cfg.rows, cal.value));
  const editRow = $derived(cfg && editDay ? (cfg.rows.find((r) => r.day === editDay) ?? null) : null);
  // the day passed while its editor was open (the rows start at the new today): nothing left to set
  $effect(() => {
    if (editOpen && cfg && editDay && !editRow) editOpen = false;
  });
  const usualDay = $derived(!!cfg && !!editDay && cfg.rows.findIndex((r) => r.day === editDay) < cfg.defaultDays);
  const wait = $derived(Math.max(0, Math.ceil((readyAt - tickNow) / 1000)));
  const checkOff = $derived(!cfg || cfg.paused || cfg.checking || checking || wait > 0);
  /** The picks the rows still have (pickedDays): what a bulk act sends and the bar counts. */
  const picked = $derived(cfg ? pickedDays(cfg.rows, selected) : []);
  /** いま空いている枠: the slots not started by this minute. */
  const open = $derived(cfg ? openAt(cfg, nowMs) : []);
  /** いま空いている枠 a day at a time (a trip's 8 or so a day: a heading each, the list never cut short). */
  const openDays = $derived.by(() => {
    const by = new Map<Day, OpenSlot[]>();
    for (const s of open) by.set(s.day, [...(by.get(s.day) ?? []), s]);
    return [...by];
  });
  /** The gyms いま空いている枠 spans, in order (home first): one 予約ページ each. */
  const openGyms = $derived([...new Set(open.map((s) => s.gym ?? HOME_GYM))].sort((a, b) => (a === HOME_GYM ? -1 : b === HOME_GYM ? 1 : 0)));
  /** A slot's small line: what it is (the away gym's lesson kind, else the home gym's programs), and where when away. */
  const slotWhat = (s: OpenSlot): string => {
    const what = s.kind ? t(`gym.lesson.${s.kind}`) : s.programs.map((p) => t(`gym.prog.${p}`)).join(' · ');
    return s.gym && s.gym !== HOME_GYM ? `${what} · ${t('gym.open.where', { gym: GYMS[s.gym].label })}` : what;
  };
  const bookLabel = (g: GymId): string => (openGyms.length > 1 ? t('gym.open.bookAt', { gym: GYMS[g].label }) : t('gym.open.book'));
  const selAnnounced = $derived(cfg ? cfg.rows.filter((r) => selected.has(r.day)).reduce((n, r) => n + r.announced.length, 0) : 0);
  const intervals = $derived((cfg?.intervals ?? []).map((m) => ({ id: String(m), label: t('gym.ctl.every', { n: m }) })));

  /** What an act did, for its banner: `11/14（金） 終日`, `3日を オフ`, `30分ごと`. */
  function whatOf(input: ActInput, filled: readonly Day[] = []): string {
    if (input.a === 'interval') return t('gym.ctl.every', { n: input.m });
    if (input.a === 'pause' || input.a === 'resume' || input.a === 'check') return input.a === 'check' ? '' : t(`gym.ch.${input.a}`);
    const what = input.a === 'gym' ? gymWhat(input.gym, filled.length > 0) : input.a === 'range' ? longRange([input.s, input.e])
      : input.a === 'from' ? t('gym.cell.from', { time: fromWords(input.d, typeof input.at === 'number' ? input.at : at(input.d, input.at)) }) : t(`gym.ch.${input.a}`);
    return 'days' in input ? what : `${shortDay(input.d)} ${what}`;
  }

  /** The act undoing a check setting. */
  function undoSetting(input: ActInput, was: GymConfig): ActInput | null {
    if (input.a === 'interval') return { a: 'interval', m: was.intervalMin };
    if (input.a === 'pause' || input.a === 'resume') return { a: was.paused ? 'pause' : 'resume' };
    return null;
  }

  /** What undoes a gym act: each day back to the gym it had, and the days its fill set to 終日 (the answer's `filled`)
   *  back to no saved rule (`unset`: their ⏳ and announced times untouched). */
  function undoGym(input: Extract<ActInput, { a: 'gym' }>, was: GymConfig, filled: readonly Day[]): ActInput[] {
    const days = 'days' in input ? input.days.map((x) => x.d) : [input.d];
    const back = new Map<GymId, Day[]>();
    for (const d of days) {
      const g = was.rows.find((r) => r.day === d)?.gym ?? HOME_GYM;
      if (g !== input.gym) back.set(g, [...(back.get(g) ?? []), d]);
    }
    // the gym back first: a refusal after it leaves a day at home with 終日 (still checked), never at 名古屋 unchecked
    return [
      ...[...back].map(([gym, ds]): ActInput => ({ a: 'gym', gym, days: ds.map((d) => ({ d })) })),
      ...(filled.length ? [{ a: 'unset' as const, days: filled.map((d) => ({ d })) }] : [])
    ];
  }

  /** One change: shown at once, then sent after the ones before it (gymActs.svelte.ts: never cut off by a close).
   *  Resolves when it is answered: true when applied. */
  function send(input: ActInput, undoable = true): Promise<boolean> {
    if (viewOnly) {
      cue('boop');
      return Promise.resolve(false);
    }
    note = null;
    return sendAct(input, undoable);
  }

  // each answer while shown: 取り消す on its banner; a refusal or failure puts back only its own days (the bot's
  // refusal in its words; a stale day as it is now), with もう一度 for a failure
  $effect(() => attach((q, r, was) => {
    if (r.ok) {
      take(r.config);
      if (r.changed && q.undoable) offerUndo(q.input, was, r.config, r.filled ?? []);
      return;
    }
    if (r.http === 401 && linkKey()) return void ((acts.confirmed = null), onlink?.());
    cue('boop');
    if (r.err === 'stale') {
      note = { text: t('gym.err.stale') };
      if (r.config) light(movedDays(was.rows, r.config.rows));
    } else {
      const own = r.hint && r.http !== null && r.http < 500 && r.http !== 401 && r.http !== 403;
      note = own ? { text: r.hint! } : { text: t('gym.err.failed'), retry: () => void send(q.input, q.undoable) };
    }
  }));

  function offerUndo(input: ActInput, was: GymConfig, now: GymConfig, filled: readonly Day[]) {
    const n = 'days' in input ? input.days.length : 1;
    let text = n > 1 ? t('gym.toast.changedN', { n, what: whatOf(input, filled) }) : t('gym.toast.changed', { what: whatOf(input, filled) });
    // a 🔔 / ⏰ that left a ⏳ no slot: the bot cleared it (store.setRule), and says so
    if (input.a === 'any' || input.a === 'range') {
      if (was.rows.some((b) => b.from !== null && now.rows.find((a) => a.day === b.day)?.from === null)) text += t('gym.toast.fromDropped');
    }
    const setting = undoSetting(input, was);
    // pinned to this answer's bases: the other member's change since makes the undo a 409, not a silent clear of theirs
    const plan = setting ? [setting] : pinBases(input.a === 'gym' ? undoGym(input, was, filled) : undoActs(was.rows, now.rows, now.defaultDays), now.rows);
    toasts.show(text, UNDO_MS, { action: { label: t('common.undo'), run: () => void undo(plan) } });
  }

  async function undo(plan: ActInput[]) {
    for (const [i, p] of plan.entries()) {
      if (await send(p, false)) continue;
      if (i === 0) return void toasts.show(t('gym.toast.undoFailed'));
      // half done (the gym back, its 終日 refused): the refusal's note gets もう一度 for the rest, and the settings are read
      // again (what the day is now, not what the page guessed)
      note = { text: note?.text ?? t('gym.err.failed'), retry: () => void undo(plan.slice(i).map(unpin)) };
      return void loadConfig();
    }
    toasts.show(t('gym.toast.undone'));
  }

  async function check() {
    if (checkOff || viewOnly) return;
    checking = true;
    result = null;
    const before = acts.confirmed;
    const r = await postAct({ a: 'check' }, poll.life);
    acts.answered++; // a settings read begun before it is older than its config: read again instead (loadConfig)
    // no word from the bot (a timeout, the network): the check may have run all the same, so the settings are read again
    // before 失敗 is said
    const ran = !r.ok && !r.hint ? await lostCheck(before) : null;
    checking = false;
    if (poll.life.aborted) return;
    const config = ran ?? r.config;
    if (config) {
      acts.confirmed = config;
      take(config);
    }
    if (r.ok || ran) {
      const n = r.ok ? (r.slots?.length ?? 0) : openAt(ran!, Date.now()).length;
      const what = [n ? t('gym.result.open', { n }) : t('gym.result.none'), ...(r.ok && r.partial ? [t('gym.key.partial')] : [])].join(' · ');
      result = { text: t('gym.result.line', { time: timeOf(Date.now(), Date.now()), what }), bad: false };
    } else {
      if (r.err === 'cooldown' && r.retryAfter) readyAt = Date.now() + r.retryAfter * 1000;
      result = { text: r.hint ?? t('gym.err.failed'), bad: true };
    }
    tickNow = Date.now();
  }

  /** The settings after a 今すぐ確認 whose answer was lost, when they show it ran (config.ts checkRan), read again a few
   *  times while it still runs; else null (失敗). */
  async function lostCheck(before: GymConfig | null): Promise<GymConfig | null> {
    for (let i = 0; i < 4; i++) {
      const c = await fetchConfig(poll.life);
      if (!c.ok || poll.life.aborted) return null;
      if (!c.config.checking) return checkRan(before, c.config) ? c.config : null;
      await new Promise((ok) => setTimeout(ok, 5_000));
    }
    return null;
  }

  /** ⋯'s rows: 今すぐ確認 (its cooldown, 確認中… while it runs; off while stopped), 確認を停止 or 確認を再開 (first while
   *  stopped), 確認の間隔 ›. */
  const checkLabel = $derived(checking || cfg?.checking ? t('gym.ctl.running') : wait > 0 ? t('gym.menu.checkWait', { s: wait }) : t('gym.ctl.check'));
  const menu = $derived.by(() => {
    if (!cfg) return [];
    const off = viewOnly;
    const check = { id: 'check', label: checkLabel, off: checkOff || off };
    const every = { id: 'interval', label: t('gym.menu.interval', { n: cfg.intervalMin }), off };
    return cfg.paused ? [[{ id: 'resume', label: t('gym.menu.resume'), off }, check, every]] : [[check, { id: 'stop', label: t('gym.menu.stop'), off }, every]];
  });

  /** A row of ⋯ picked (its sheet closed first; a question or the interval opens after it). */
  function pickMenu(id: string) {
    if (id === 'check') void check();
    else if (id === 'resume') void send({ a: 'resume' });
    else if (id === 'stop') void tick().then(() => (askStop = true));
    else if (id === 'interval') void tick().then(() => (intervalOpen = true));
  }

  // ---- the calendar ----

  function openDay(day: Day) {
    if (selecting) return toggle([day]);
    lastCell = day;
    note = null;
    editDay = day;
    editOpen = true;
  }

  function toggle(days: Day[]) {
    const next = new Set(selected);
    const all = days.every((d) => next.has(d));
    for (const d of days) if (all) next.delete(d); else next.add(d);
    selected = next;
  }

  function weekday(col: number) {
    toggle(cells.flatMap((w) => (w[col]?.live ? [w[col].date] : [])));
  }

  function startSelect(day?: Day) {
    selecting = true;
    selected = new Set(day ? [day] : []);
    cue('toggle-on');
  }

  function endSelect() {
    selecting = false;
    selected = new Set();
  }

  async function bulk(kind: DayAct | 'range', range?: readonly [Clock, Clock]) {
    if (!cfg || !picked.length) return void cue('boop');
    await send(bulkAct(kind, picked, range));
  }

  function bulkReset() {
    if (selAnnounced) askBulkReset = true;
    else void bulk('reset');
  }

  function openBulkRange() {
    if (!picked.length) return void cue('boop');
    bulkPick = { range: ['12:00', '13:00'], open: false };
    bulkRangeOpen = true;
  }
  /** The range sheet's verb: its slots on every day picked. */
  function applyBulkRange() {
    const r = bulkPick.range;
    bulkRangeOpen = false;
    if (r) void bulk('range', r);
  }

  // the editor closed: its note goes, and focus back on the day (the keyboard stays where it was)
  let wasOpen = false;
  $effect(() => {
    const o = editOpen;
    if (wasOpen && !o) note = null; // its note was the day's
    if (wasOpen && !o && lastCell) {
      const d = lastCell;
      void tick().then(() => document.querySelector<HTMLElement>(`[data-gym-day="${d}"]`)?.focus());
    }
    wasOpen = o;
  });
</script>

{#snippet noteRow()}
  {#if note}
    <LoadError tone="bad" role="alert" data-gym-note text={note.text} onretry={note.retry} />
  {/if}
{/snippet}

<!-- under the head: 確認中…, 今すぐ確認's answer with the cooldown's tail (gone when it ends), an act's
     failure (the editor's own while it's open) -->
{#snippet answer()}
  {#if checking || cfg?.checking}
    <p class="rline" role="status" data-gym-result>{t('gym.ctl.running')}</p>
  {:else if result}
    <p class="rline" class:bad={result.bad} role="status" data-gym-result>{result.text}{#if wait > 0 && !result.bad}<span data-gym-wait> · {t('gym.result.next', { s: wait })}</span>{/if}</p>
  {/if}
  {#if !editOpen}{@render noteRow()}{/if}
{/snippet}

<!-- アプリで変更: the last ones, one a day, at the bottom of くわしく -->
{#snippet changesRow()}
  <ul class="rows">
    {#each (cfg?.changes ?? []).slice(0, CHANGES_SHOWN) as c (`${c.t}-${c.d}-${c.a}`)}
      <li data-gym-change><span class="txt"><b>{changeLine(c)}</b><small>{t('gym.changes.by', { who: c.who, time: timeOf(c.t, nowMs) })}</small></span></li>
    {/each}
  </ul>
{/snippet}

<BotPage attr="gym" busy={poll.loading} {bot} onretry={() => void poll.refresh()} {verdict} vid={data?.verdict}
  head={{ title: t('gym.head'), bot: t('bots.gym'), jump: onjobs }}
  rootAttr={{ 'data-config': cfgLoading ? 'loading' : cfgState }} menu={cfg ? { label: t('gym.menu.label'), onopen: () => (menuOpen = true) } : null}
  note={result || checking || cfg?.checking || (note && !editOpen) ? answer : undefined}
  attention={reasons.length ? { lines: reasons } : null}
  more={cfg?.changes.length ? [{ id: 'changes', label: t('gym.changes.title'), n: Math.min(cfg.changes.length, CHANGES_SHOWN), body: changesRow }] : []}>
  {#if cfg && open.length}
    <section class="sec" aria-labelledby="gym-open" data-gym-open>
      <h3 id="gym-open" class="sec-label">{t('gym.open.title')}</h3>
      <div class="card pad open">
        {#each openDays as [day, slots] (day)}
          <div class="oday" data-gym-open-day={day}>
            <h4 class="dlabel">{shortDay(day)}</h4>
            <ul class="rows">
              {#each slots as s (`${s.start} ${s.gym ?? HOME_GYM}`)}
                <li data-gym-open-slot data-gym={s.gym ?? HOME_GYM}><span class="txt"><b>{s.start}〜{s.end}</b><small>{slotWhat(s)}</small></span></li>
              {/each}
            </ul>
          </div>
        {/each}
        {#each openGyms as g (g)}
          <a class="btn small" href={GYMS[g].book} target="_blank" rel="noopener noreferrer" data-sfx="open" data-gym-book data-gym={g}><Icon name="arrow-up-right" size={18} />{bookLabel(g)}</a>
        {/each}
        {#if cfg.openAt}<p class="hint at"><Phrases text={t('gym.open.at', { time: timeOf(cfg.openAt, nowMs) })} /></p>{/if}
      </div>
    </section>
  {/if}

  {#if cfgState !== 'hidden'}
    <section class="sec" aria-labelledby="gym-config" data-gym-config>
      <MonthSwitch id="gym-config" title={t('gym.config')} months={cfg ? cal.months : []} bind:value={cal.value} attr="gym-month">
        <!-- 選択 (完了) before the months, at their size (the kit's .chip.s: 32px drawn in a 44px hit); 完了 on (yuzu), so
             the select mode shows; 12px before 11月, not a third month -->
        {#if cfg && selecting}<button type="button" class="chip s sel" aria-pressed="true" data-gym-bulk-done data-sfx="tick" onclick={endSelect}>{t('gym.cal.done')}</button>
        {:else if cfg}<button type="button" class="chip s sel" data-gym-select data-sfx="self" aria-disabled={viewOnly} onclick={() => startSelect()}>{t('gym.cal.select')}</button>{/if}
      </MonthSwitch>
      <!-- (the status read failed too, offline most often: the page's one note says it, the kept settings under it) -->
      {#if cfgState === 'failed' && !bot.failed}
        <LoadError text={t('gym.configFailed')} busy={cfgLoading} onretry={() => void loadConfig()} data-gym-config-error />
      {/if}
      {#if cfg}
        <GymCalendar {cells} label={t('gym.cal.label', { month: monthLabel(cal.value) })} {selecting} {selected} {flash} onpick={openDay} onweekday={weekday} onlongpress={viewOnly ? () => {} : startSelect} />
        {#if later}<p class="hint later" data-gym-later>{later}</p>{/if}
        <p class="hint" data-gym-cal-note><Phrases text={t('gym.cal.note')} /></p>
        {#if viewOnly}<p class="hint" data-gym-view-only><Phrases text={t('bots.viewOnly')} /></p>{/if}

        {#if selecting}
          <div class="bulkbar" data-gym-bulk role="toolbar" aria-label={t('gym.cal.selected', { n: picked.length })}>
            <span class="count">{picked.length ? t('gym.cal.selected', { n: picked.length }) : t('gym.cal.pickDays')}</span>
            <div class="acts">
              <button type="button" class="btn small paper" data-gym-bulk-act="any" data-sfx="tick" aria-disabled={!picked.length} onclick={() => void bulk('any')}>{t('gym.kind.any')}</button>
              <button type="button" class="btn small paper" data-gym-bulk-act="range" data-sfx="tick" aria-disabled={!picked.length} aria-haspopup="dialog" onclick={openBulkRange}>{t('gym.kind.range')}</button>
              <button type="button" class="btn small paper" data-gym-bulk-act="skip" data-sfx="tick" aria-disabled={!picked.length} onclick={() => void bulk('skip')}>{t('gym.kind.off')}</button>
              <button type="button" class="btn small paper" data-gym-bulk-act="reset" data-sfx="tick" aria-disabled={!picked.length} onclick={bulkReset}>{t('gym.editor.reset')}</button>
            </div>
            <!-- the gym of the days picked (名古屋 also sets 終日 on a day with no rule: gymAct's fill) -->
            <div class="gyms">
              <span class="sec-label">{t('gym.day.gym')}</span>
              {#each GYM_IDS as g (g)}
                <button type="button" class="chip s" data-gym-bulk-gym={g} data-sfx="tick" aria-disabled={!picked.length}
                  onclick={() => (picked.length ? void send(gymAct(picked, g)) : cue('boop'))}>{t('gym.bulk.toGym', { gym: GYMS[g].short })}</button>
              {/each}
            </div>
          </div>
        {/if}
      {/if}
    </section>

  {/if}
</BotPage>


<GymDayEditor bind:open={editOpen} row={editRow} {usualDay} {viewOnly} now={pickNow} note={editOpen ? note : null} onact={(a) => void send(a)} />

<ActionSheet name="gym.menu" bind:open={menuOpen} title={t('gym.menu.label')} note={viewOnly ? t('bots.viewOnly') : undefined} groups={menu} onpick={pickMenu} />

<Sheet bind:open={intervalOpen} title={t('gym.ctl.interval')} name="gym.interval">
  <div class="isheet" data-gym-interval>
    {#if cfg}
      <Segmented items={intervals} value={String(cfg.intervalMin)} label={t('gym.ctl.interval')} attr="gym-interval"
        onpick={(id) => { intervalOpen = false; void send({ a: 'interval', m: Number(id) }); }} />
    {/if}
    <p class="hint"><Phrases text={t('gym.ctl.intervalNote')} /></p>
  </div>
</Sheet>

<!-- the asks: ConfirmSheets (no ✕, キャンセル + the verb; docs/design.md "Forms and confirms") -->
<ConfirmSheet name="gym.stop" bind:open={askStop} title={t('gym.ctl.stopAsk')} verb={t('gym.ctl.stop')} danger sfx="toggle-off" onyes={() => ((askStop = false), void send({ a: 'pause' }))}>
  <p class="ask"><Phrases text={t('gym.ctl.stopNote')} /></p>
</ConfirmSheet>

<ConfirmSheet name="gym.reset" bind:open={askBulkReset} title={t('gym.bulk.resetAsk', { n: picked.length })} verb={t('gym.bulk.resetYes')} danger onyes={() => ((askBulkReset = false), void bulk('reset'))}>
  <p class="ask"><Phrases text={t('gym.bulk.resetNote', { n: selAnnounced })} /></p>
</ConfirmSheet>

<Sheet bind:open={bulkRangeOpen} title={t('gym.bulk.rangeTitle', { n: picked.length })} name="gym.bulk"
  verb={{ label: t('gym.bulk.apply', { n: picked.length }), disabled: !bulkPick.range, hook: 'gym-bulk-range-apply', sfx: 'tick', onclick: applyBulkRange }}>
  <div class="isheet" data-gym-bulk-range>
    <GymSlots range={bulkPick.range} onpick={(s) => (bulkPick = pickSlot(bulkPick, s))} />
    {#if bulkPick.range}<p class="line">{t('gym.editor.slots', { range: longRange(bulkPick.range), n: slotCount(bulkPick.range) })}</p>{/if}
    <p class="hint">{bulkPick.open ? t('gym.editor.slotsEnd') : t('gym.editor.slotsHint')}</p>
  </div>
</Sheet>

<style>
  /* a confirm's note under its question */
  .ask { margin: 0; text-align: center; font-size: var(--fs-s); line-height: var(--lh); color: var(--text-soft); }

  /* 今すぐ確認's line under the head */
  .rline { margin: 0; font-size: var(--fs-s); font-weight: 700; line-height: var(--lh); font-variant-numeric: tabular-nums; }
  .rline.bad { color: var(--coral-text); }

  /* 選択 (完了): in MonthSwitch's slot, before 11月 · 12月, 12px from them (the slot's 8 + 4) */
  .sel { margin: 0 4px 0 0; }
  .later { margin-bottom: 0; }

  /* the select mode's bar: stuck to the scroller's foot */
  .bulkbar {
    position: sticky; bottom: 0; z-index: 2; display: grid; gap: 6px; margin: 0 -4px; padding: 10px; border-radius: var(--r-card);
    background: var(--surface); box-shadow: var(--sh-float);
  }
  .bulkbar .count { font: 700 var(--fs-s)/1.2 var(--font-ui); margin: 0 4px; }
  .bulkbar .acts { display: flex; gap: 6px; }
  .bulkbar .btn { margin: 0; padding: 0 6px; flex: 1 1 0; min-width: 0; }
  .bulkbar .gyms { display: flex; align-items: center; gap: 6px; }
  .bulkbar .gyms .sec-label { margin: 0 4px; }
  .bulkbar .gyms .chip { flex: 1 1 0; min-width: 0; }

  .rows { list-style: none; display: grid; gap: 8px; margin: 0; padding: 0; }
  .rows > li + li { padding-top: 8px; border-top: 1px dashed color-mix(in srgb, var(--text-soft) 40%, transparent); }
  .txt { font-size: var(--fs-body); }
  .txt b { display: block; line-height: 1.3; }
  .txt small { display: block; margin-top: 2px; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); }

  .open { display: grid; gap: 10px; }
  .oday { display: grid; gap: 6px; }
  .oday + .oday { padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--text-soft) 30%, transparent); }
  .dlabel { margin: 0; font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .open .btn { margin: 0; }
  .open .at { margin: 0 2px; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); }

  .isheet { display: grid; gap: 10px; padding-bottom: 12px; }
  .isheet .hint { margin: 0 4px; font-size: var(--fs-s); font-weight: 700; line-height: var(--lh); color: var(--text-soft); }
  .line { margin: 0 4px; font: 700 var(--fs-body)/1.3 var(--font-ui); }
</style>
