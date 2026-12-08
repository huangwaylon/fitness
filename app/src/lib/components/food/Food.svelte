<script lang="ts">
  // ごはん (the meal log, docs/design.md "Gohan"): the HUD bowl's popup. Whose day (this phone's person first; the
  // partner, and the guest once it has logged or on its own phone: everyone sees everyone's meals), ‹ the day ›
  // and きょう (› to tomorrow too when a いつもの fills it: shown only), the summary card, then the four meals. On my own
  // day ＋ per meal → the search (its field focused in the tap: the iPhone's keyboard up) → the amount → ついか; an
  // entry → its amount at once (from its snapshot; the catalog's portions swapped in when they come) → ほぞん / けす
  // (けす with とりけす in its banner; a いつもの's entry: the day leaves the repeat only then, detachDay, so ‹ changes
  // nothing); the kcal goal at the summary's upper right (GoalEdit, in place); a meal's 🔁 → いつもの (its repeat, or a new one from the day's entries). Those push a
  // level (HealthSheet's title bar: its ‹; back where it was scrolled, the focus on what opened it, as けんこう's).
  // A form changed (マイレシピ, マイ食品, クイック, an amount, いつもの's weekdays): its ‹ and the sheet's ✕ and Esc ask first (ui/discard).
  // A meal's search's バーコードで探す → the scanner (FoodScan, a level in its own chunk, fetched on the press; a code's
  // food → the amount in its place).
  // Anyone else's day is read-only. データの出典 at the foot. Whose day sits in the title bar (`lead`, HealthSheet's
  // NavBar; one pick with 健康's, kept for the session: whose.svelte.ts); under it the tabs (TABS, けんこう's group switch): きろく (the day,
  // on each opening) and グラフ (FoodChart: the kcal over a period, its range row with けんこう's period dropdown beside
  // きょう, and its Move card; switching whose keeps the tab, the period and the range). A meal's search offers everyone's
  // recipes (マイレシピ) and custom foods (マイ食品), and under its field レシピを つくる (FoodRecipe, the editor) and 食品を
  // つくる (FoodCustom, whose ほぞん goes on to the amount for the new food); a recipe's or custom food's amount opens it
  // (mine to edit, anyone else's to copy), as does my entry of a recipe's amount (レシピを見る); on anyone else's day an
  // entry of a recipe still there opens it read-only (its ingredients; コピーして編集 only, no ついか there). A recipe's
  // ingredient search offers the custom foods and 食品を つくる too.
  // Several foods a trip: a new entry logged from a meal's search (its amount's ついか, a row's own ＋, a recipe's or a
  // custom food's) comes back to that search, listed at its top (each with ✕), its field focused; おわり ends the trip.
  // クイック (見つかりませんでした's カロリーだけ記録, the query its name, or a kcal typed): kcal and what else is known as one entry (FoodCustom `quick`), no food saved.
  // Here the levels' router; the stack is ui-state/levels.svelte.ts NavLevels (its push and pop motion, ‹ and Esc one
  // level back, a changed form's ask, the scroll and focus kept), the levels' kinds levels.ts, the recipe and custom
  // food editors' drafts and buttons recipeFlow / customFlow.svelte.ts. Each level its own title (search 「朝ごはん」,
  // amount 「量」, a recipe's 「レシピの量」…), so ‹ says where it goes.
  // Kept mounted between openings (HealthSheet's ごはん tab, Sheet's `keep`): `open` false (closed, or 健康's tab shown) resets what an opening resets (reset()).
  import '#lib/i18n/food.ts'; // the meal log's strings, loaded with it
  import '#lib/i18n/kenkou.ts'; // けんこう's: the period dropdown
  import { flushSync, untrack, type Snippet } from 'svelte';
  import type { LocalDate, Who } from '#lib/types.ts';
  import { customSnap, MEALS, newFoodId, RECIPE, WEEKDAYS, withHalf, type FoodEntry, type FoodRepeat as Repeat, type FoodSnap, type Meal, type RepeatItem } from '#lib/contract/food.ts';
  import { copySources, customs, foodDay, foodEntries, foodGoals, pfcTintGoals, recipes, recipeView, repeatOn, repeats, uncounted, type CopySource } from '#lib/model/food.ts';
  import { lowKcal, mealProteinTarget } from '#lib/model/profile.ts';
  import {
    copyMeal, detachDay, editFood, logCustom, logFood, refreshFood, refreshRepeat, removeFood, resumeRepeat, startRepeat, stopRepeat, updateRepeat
  } from '#lib/store/meals.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
  import { addDays } from '#lib/time/dates.ts';
  import { count } from '#lib/sync/log.ts';
  import { formatNum, t } from '#lib/i18n/index.ts';
  import { PERIODS, type Period } from '#lib/model/health.ts';
  import Segmented from '../ui/Segmented.svelte';
  import RangeNav from '../health/RangeNav.svelte';
  import Pick from '../health/Pick.svelte';
  import FoodChart from './FoodChart.svelte';
  import { cue } from '#lib/sound/cues.ts';
  import { itemById, itemsKcal, portionsOf, toSnap, type FoodDb, type Item } from '#lib/food/index.ts';
  import { freshChange, latestFood, pastFresh, repeatPlan, resolveItems, shardsFor, type Fresh, type FreshChange, type Stamp } from './fresh.ts';
  import { autoNote, dismissNote, noteAuto } from './repNote.ts';
  import { shortDay } from '#lib/i18n/when.ts';
  import FoodSummary from './FoodSummary.svelte';
  import { kcalWarn, saveGoal } from '../health/goals.ts';
  import FoodMeal from './FoodMeal.svelte';
  import FoodSearch from './FoodSearch.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import { scanner } from './scanner.ts';
  import FoodAmount from './FoodAmount.svelte';
  import FoodCredits from './FoodCredits.svelte';
  import FoodRepeat from './FoodRepeat.svelte';
  import FoodRecipe from './FoodRecipe.svelte';
  import FoodCustom from './FoodCustom.svelte';
  import { askDiscard, guardForm } from '../ui/discard.svelte.ts';
  import { pickWhose, whose } from '../health/whose.svelte.ts';
  import { QUICK_GENERIC, QUICK_KINDS, quickKinds, usualOf, type QuickKind } from '#lib/food/quick.ts';
  import { inState, itemOf, loggedCat, recentOf, recipeItem, recipeOfEntry, recipeServing, recipeStart, sameItems } from './foodUi.ts';
  import { portionLabel, servingOnly } from './portions.ts';
  import { byJan, customErrors, customItem, customOf, draftOf, janOf, quickDraft, quickSnap, type CustomDraft } from './drafts.ts';
  import { foodDb, foodDbSoon, held, holdFoodDb, letGoFoodDb } from './dbHold.svelte.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import { isK, newKept, type Level, type LevelOf, type Picked } from './levels.ts';
  import { addedTo, mealName, RecipeFlow, type FoodFlowEnv } from './recipeFlow.svelte.ts';
  import { CustomFlow } from './customFlow.svelte.ts';
  import { drainPhotos, setCustomPics } from './customPics.svelte.ts';

  let { title = $bindable(''), under = $bindable(), back = $bindable(null), lead = $bindable(null), open = true }: {
    title?: string; under?: string; back?: (() => void) | null; lead?: Snippet | null; open?: boolean
  } = $props();

  const m = $derived(week.model);
  const view = $derived(week.view);
  /** This phone's person: a member, or the guest. */
  const me = $derived<Who>(view?.viewer ?? 'A');
  const order = $derived.by<Who[]>(() => {
    if (!view || !m) return [me];
    const all: Who[] = [view.me, view.partner];
    if (me === 'G' || foodEntries(m.state, 'G').length || repeats(m.state, 'G').length) all.push('G');
    return [me, ...all.filter((w) => w !== me)];
  });
  const names = $derived<Record<Who, string>>({
    A: view?.people.A.villagerName ?? 'A', B: view?.people.B.villagerName ?? 'B', G: view?.guest.villagerName ?? 'G'
  });
  const villagerOf = (w: Who) => (w === 'G' ? (view?.guest.villager ?? null) : (view?.people[w].villager ?? null));

  /** ごはん's tabs, in order (a new one: its id here, its string, its art and its branch below). */
  const TABS = ['log', 'chart'] as const;
  /** The switch's emoji (docs/design.md "Icons"): 記録 the memo, グラフ the bar chart. */
  const TAB_EMOJI = { log: '📝', chart: '📊' } as const;
  type Tab = (typeof TABS)[number];
  let tab = $state<Tab>('log');
  function pickTab(id: Tab) {
    if (id === 'chart' && tab !== 'chart') count('act:food.tab.chart');
    tab = id;
  }
  /** グラフ's period (1週 on each opening, as けんこう's). */
  let period = $state<Period>('week');
  function setPeriod(p: Period) {
    if (p === period || !PERIODS.includes(p)) return;
    cue('tick');
    period = p;
  }

  const who = $derived<Who>(whose.who && order.includes(whose.who) ? whose.who : me);
  /** The day shown (null: today, following the clock). */
  let picked_d = $state<LocalDate | null>(null);
  const today = $derived(view?.today ?? '');
  /** Today as it was when a level opened over the day (a meal's search, its amount, an editor): what it logs stays on
   *  that day when midnight passes meanwhile (as quickAdd's day at its tap). Null on the day itself. */
  let heldDay = $state<LocalDate | null>(null);
  const date = $derived(picked_d ?? heldDay ?? today);
  /** My own day, up to today: ＋ and the entries take taps (tomorrow's いつもの is only shown). */
  const mine = $derived(who === me && date <= today);
  /** A past day of mine I've added to or changed this opening (a meal's ＋, an entry's amount): it is being logged, so
   *  its meals' one-tap adds show (quickOf), as today's do; looked back at only, they don't. */
  let logging = $state<LocalDate | null>(null);
  /** › goes on past today only to tomorrow, and only when a いつもの fills it (a look at what comes). */
  const canOn = $derived(date < today || (!!m && date === today && foodDay(m.state, who, addDays(today, 1)).entries.some((e) => e.rep)));

  const day = $derived(m && date ? foodDay(m.state, who, date) : null);
  /** Whose goals, kcal and each nutrient (protein's default included). */
  const goals = $derived(foodGoals(m, who));
  /** A meal's protein to aim for: a third of the day's (profile.ts mealProteinTarget). */
  const ptarget = $derived(mealProteinTarget(goals.p));
  /** What each row's P · F · C is tinted against: the goals as set, else a kcal goal's (or 2,000 kcal's) split. */
  const pgoals = $derived(pfcTintGoals(m?.state ?? null, who));
  const byMeal = (k: Meal) => day?.entries.filter((e) => e.m === k) ?? [];
  const myEntries = $derived(m ? foodEntries(m.state, me) : []);
  /** My own past whole day under my resting energy (profile.ts lowKcal: the low-goal note's line): its summary asks
   *  softly after the usual missing things (drinks, snacks, cooking oil); never on anyone else's day. */
  const lowDay = $derived(!!m && !!day && mine && date < today && day.entries.length > 0 && !uncounted(day.entries) && lowKcal(m.state, me, m.now, day.kcal) !== null);
  const recent = $derived(recentOf(myEntries));
  /** よく行く店's window: my last 30 days. */
  const since = $derived(today ? addDays(today, -30) : '');
  /** My repeat of a meal still going (the one to manage; an ended one only fills its days). */
  const liveRepeat = (k: Meal) => (m ? (repeats(m.state, me).find((r) => r.m === k && (!r.to || r.to > today)) ?? null) : null);

  let root: HTMLElement | undefined = $state();
  let scroller: Element | null = null;
  /** Each level's own title (the bar's; ‹'s name for the one below: 「朝ごはんに戻る」). */
  function titleOf(l: Level | null): string {
    if (!l) return t('island.food');
    switch (l.k) {
      case 'search': return mealName(l.meal);
      case 'amount': return t('food.amt.title');
      case 'rlog': return t('food.rlog.title');
      case 'repeat': return t('food.rep.title', { meal: mealName(l.meal) });
      case 'recipe': return t(l.id ? 'food.rcp.title' : 'food.rcp.new');
      case 'rsearch': return t('food.rcp.addItem');
      case 'ritem': return t('food.rcp.item');
      case 'custom': return t(l.id ? 'food.my.head' : 'food.my.newTitle');
      case 'quick': return t('food.quick.title');
      case 'scan': return t('food.scan.title');
    }
  }
  /** The shown amount's or いつもの's form changed (FoodAmount's, FoodRepeat's `changed`): its ‹ asks first. */
  let formChanged = $state(false);
  // (the sheet's title bar's ‹ and ✕ are outside this component: the opener selectors and the heading are the dialog's)
  const levels: NavLevels<Level> = new NavLevels<Level>({
    scroller: () => (scroller ??= root?.closest('[data-food-sheet]') ?? null), root: () => root?.closest('dialog') ?? root, leave, title: titleOf,
    dirty: (l): boolean => (l.k === 'recipe' || l.k === 'custom' || l.k === 'quick' ? changed(l.k) : formChanged), ask: (run) => ask(run)
  });
  $effect.pre(() => {
    const over = levels.stack.length > 0;
    untrack(() => (heldDay = over ? (heldDay ?? today) : null));
  });
  const top = $derived(levels.top);
  // (a new level shown: its form, if any, says so as it mounts)
  $effect.pre(() => {
    void levels.top;
    untrack(() => (formChanged = false));
  });
  const findK = <K extends Level['k']>(k: K) => levels.find(isK(k)) as LevelOf<K> | undefined;
  /** A meal's search's さいきん: that meal's foods first (recentOf). */
  const mealRecent = $derived(top?.k === 'search' ? recentOf(myEntries, 20, top.meal) : recent);
  $effect(() => {
    title = top ? levels.title : '';
    under = levels.under;
    back = top ? up : null;
    lead = !top ? whoPill : null;
  });
  // (unmounted, its sheet let go: HealthSheet's bound ‹ and lead let go of too, else they hold this component, its
  // catalog among it)
  $effect(() => () => void ((back = null), (lead = null), (under = undefined)));
  const go = (l: Level, focus: string | null = null) => levels.go(l, focus);
  /** A level left by hand: its banner goes with it (its とりけす would undo what is no longer on screen). One shown by
   *  what moved the level (追加しました, then back to the search) stays. */
  function leave() {
    if (toasts.current && !toasts.current.code) toasts.dismiss();
  }
  /** ‹: one level back (a changed form asks first: NavLevels `dirty`). */
  function up() {
    cue('back');
    levels.back();
  }
  const home = () => levels.backTo(0);
  /** データの出典 opened (closed at each opening). */
  let credits = $state(false);
  /** The sheet closed (this kept mounted, not drawn): the next opening as a fresh one, on きろく, today, the day (no
   *  level, so no search, amount or editor), 1週 for グラフ, データの出典 closed; whose day and くわしく are the session's. */
  function reset() {
    tab = 'log';
    period = 'week';
    picked_d = null;
    logging = null;
    levels.reset();
    credits = false;
  }
  $effect.pre(() => {
    if (!open) untrack(reset);
  });

  function setWho(w: Who) {
    if (w === who || !order.includes(w)) return;
    cue('tick');
    pickWhose(w);
  }
  function shift(dir: -1 | 1) {
    if (dir > 0 && !canOn) return;
    const next = addDays(date, dir);
    picked_d = next === today ? null : next;
  }
  /** ＋: the search, its field focused in this same tap (iOS raises the keyboard only for a focus inside the gesture). */
  function openSearch(meal: Meal) {
    logging = date;
    go({ k: 'search', meal, added: [], s: newKept() }, `[data-add="${meal}"]`);
    focusQ();
  }
  const focusQ = () => {
    flushSync();
    root?.querySelector<HTMLInputElement>('[data-food-q]')?.focus({ preventScroll: true });
  };
  /** A new entry logged from a meal's search (`id`; none: it failed): back to that search, the entry listed at its top
   *  and its field focused in the same tap (the keyboard up for the next food); from anywhere else, the day. */
  function logged(id: string | undefined) {
    const i = levels.stack.findIndex((l) => l.k === 'search');
    const l = levels.stack[i];
    if (!l || l.k !== 'search') return home();
    if (id) l.added = [...l.added, id];
    l.s = newKept();
    levels.backTo(i + 1, false);
    focusQ();
  }
  /** The scanner's 名前で探す: back to its search, the field focused in the tap (the keyboard up). */
  function byName() {
    levels.backTo(levels.stack.findIndex((l) => l.k === 'search') + 1, false);
    focusQ();
  }
  /** The scanner's この商品を登録: a new マイ食品 keeping the code, in the scanner's place, its name field focused in the
   *  tap (the keyboard up); its 保存して追加 logs it and comes back to the search, as 食品を作る's. */
  function scanCreate(code: string, meal: Meal) {
    count('act:scan.create');
    cf.openScanned(code, { meal });
    flushSync();
    root?.querySelector<HTMLInputElement>('[data-custom-n]')?.focus({ preventScroll: true });
  }
  /** This trip's entries, in the order added (one taken back is gone). */
  function addedOf(ids: readonly string[]): FoodEntry[] {
    const mine = m ? foodEntries(m.state, me) : [];
    return ids.map((id) => mine.find((e) => e.id === id)).filter((e): e is FoodEntry => !!e);
  }
  /** A row's own ＋ (one tap, no amount): its default portion, or a recent one's amount as I had it (さいきん's: `f`). */
  function quick(item: Item, meal: Meal, g?: number, u?: string, f?: FoodSnap) {
    const { p, gg, uu } = asItComes(item, g, u, f);
    tripLog(p, meal, gg, uu, f ? 'recent' : 'row');
  }
  /** How a new entry came (the log's `act:food.add.<how>`, never what): a custom food's or else by the way it was
   *  picked: a catalog row's ＋ (`row`), opened in place (`open`), the amount level (`amount`), さいきん's (`recent`). */
  const addedVia = (p: Picked, how: 'row' | 'open' | 'amount' | 'recent') => count(`act:food.add.${p.cid ? 'custom' : how}`);
  /** A picked food logged as a new entry of mine (a custom food still there afresh, by logCustom). */
  const logPicked = (p: Picked, meal: Meal, g: number, u: string | null, half = false) =>
    p.cid ? logCustom({ customId: p.cid, d: date, m: meal, g, u: u ?? undefined, half }) : logFood({ d: date, m: meal, g, f: withHalf(snapOf(p, u), half) });
  /** Logged from the search itself (a row's ＋, a row opened in place): its banner, and on this trip's list. */
  function tripLog(p: Picked, meal: Meal, g: number, u: string | null, how: 'row' | 'open' | 'recent') {
    const r = logPicked(p, meal, g, u);
    if (r.ok && r.id) {
      addedVia(p, how);
      said(...addedTo(meal));
      const l = top;
      if (l?.k === 'search') l.added = [...l.added, r.id];
    }
  }
  /** A food row of a meal's search opened in place (FoodOpen): what it logs as, its 追加 (the state set kept: `v.item`),
   *  and くわしく (the amount level at what was set). */
  const inlineOf = (meal: Meal) => ({
    of: (item: Item, f?: FoodSnap) => {
      const p = pickOf(item, f);
      return { item: p.item, serving: !!p.sv, swap: !(p.cid || p.snap) };
    },
    add: (item: Item, f: FoodSnap | undefined, v: { item: Item; g: number; u: string | null }) => tripLog({ ...pickOf(item, f), item: v.item }, meal, v.g, v.u, f ? 'recent' : 'open'),
    more: (item: Item, f: FoodSnap | undefined, v: { item: Item; g: number; u: string | null }) =>
      go({ k: 'amount', meal, ...pickOf(item, f), item: v.item, g0: v.g, u0: v.u ?? undefined }, '[data-food-open-more]')
  });
  /** A food as a row's ＋ takes it: its default portion (a serving's for one with no weight), or a recent one's amount. */
  function asItComes(item: Item, g?: number, u?: string, f?: FoodSnap) {
    const p = pickOf(item, f);
    const d = g === undefined ? portionsOf(p.item)[0] : null;
    return { p, gg: d ? d.g : g!, uu: d ? portionLabel(d, 1) : (u ?? null) };
  }
  // ---- クイック: one entry of kcal (and what else is known), no food saved (drafts.ts quickSnap: an `sv` snapshot)
  let qdraft = $state<CustomDraft>(quickDraft());
  /** The quick form as it opened; each editor's draft changed, leaving it (its ‹, the sheet's ✕, backdrop or Esc) asks
   *  first. */
  let qstarted = '';
  const changed = (k: 'recipe' | 'custom' | 'quick'): boolean =>
    k === 'recipe' ? rf.changed : k === 'custom' ? cf.changed : levels.has(isK('quick')) && JSON.stringify(qdraft) !== qstarted;
  guardForm(() => changed('recipe') || changed('custom') || changed('quick'));
  const ask = askDiscard();
  /** The quick form, its kcal field focused in the tap (`k`: a kcal typed in the search; `name`: a query nothing
   *  matched, its カロリーだけ記録). */
  function openQuick(meal: Meal, k?: number, name = '') {
    qdraft = quickDraft(k === undefined ? '' : String(k), name);
    qstarted = JSON.stringify(qdraft);
    go({ k: 'quick', meal }, k === undefined ? '[data-quick-new]' : '[data-quick-row]');
    flushSync();
    root?.querySelector<HTMLInputElement>('[data-custom-k]')?.focus({ preventScroll: true });
  }
  const logQuick = (meal: Meal, d: CustomDraft) => logFood({ d: date, m: meal, g: 100, f: quickSnap(d, newFoodId(Date.now(), 'q')) });
  function quickDone(l: Extract<Level, { k: 'quick' }>) {
    const r = logQuick(l.meal, qdraft);
    if (r.ok) said(...addedTo(l.meal)), count('act:food.add.quick');
    logged(r.id);
  }
  /** A kcal typed, its ＋: logged at once as クイック. */
  function quickNow(meal: Meal, k: number) {
    const r = logQuick(meal, quickDraft(String(k)));
    if (r.ok && r.id) {
      count('act:food.add.quick');
      said(...addedTo(meal));
      if (top?.k === 'search') top.added = [...top.added, r.id];
    }
  }
  /** One of this trip's switched to another amount in place (its 「1個 ▾」): the ＋ took the default, this fixes it. */
  function reamount(id: string, g: number, u: string | null) {
    if (editFood(id, { g, u }).ok) cue('tick'), count('act:food.trip.amount');
  }
  /** ✕ on one of this trip's: removed (it was only just logged; no とりけす). */
  function unadd(id: string) {
    if (removeFood(id).ok) cue('undo'), count('act:food.unadd');
  }

  function add(item: Item, meal: Meal, g0?: number, u0?: string, f?: FoodSnap) {
    go({ k: 'amount', meal, ...pickOf(item, f), g0, u0 });
  }
  /** A food picked (a catalog item, a recent entry's food `f`, a custom food as customItem): a custom food still there
   *  as it is now, logged by logCustom; else an `sv` snapshot kept as logged (its values per serving); a catalog item by
   *  the serving (`sv`: a chain menu's) as one. */
  function pickOf(item: Item, f?: FoodSnap): Picked {
    const c = item.id.startsWith('custom:') ? allCustoms.find((x) => `custom:${x.id}` === item.id) : undefined;
    if (c) return { item: customItem(c), cid: c.id, sv: c.g === undefined };
    if (f && servingOnly(f)) return { item, sv: true, snap: f };
    const it = inState(held.db, item);
    return { item: it, sv: !!it.sv };
  }
  /** A snapshot as logged, picked by another portion (`u`). */
  function withU(f: FoodSnap, u: string | null): FoodSnap {
    const { u: _, ...rest } = f;
    return u ? { ...rest, u } : rest;
  }
  /** What a picked food logs as (portion label `u`): its custom food's snapshot now, its own, or the catalog item's. */
  function snapOf(l: Picked, u: string | null): FoodSnap {
    const c = l.cid ? allCustoms.find((x) => x.id === l.cid) : undefined;
    return c ? customSnap(c, u ?? undefined) : l.snap ? withU(l.snap, u) : toSnap(l.item, u ?? undefined);
  }
  /** A confirmation inside the sheet: short, docked low (never over the level it lands on). */
  const said = (key: string, vars: Record<string, string> = {}, sad = false) => toasts.show(t(key, vars), 2200, { low: true, ...(sad ? {} : { reaction: 'pleased' }) });
  /** An entry of mine → its amount at once, from its snapshot (its own portion); the catalog's portions swapped in
   *  when it comes. A いつもの's entry stays the repeat's until ほぞん / けす (real()). */
  function edit(e: FoodEntry) {
    if (mine) logging = date;
    openSnap({ k: 'amount', meal: e.m, item: itemOf(e.f, held.db, e.g), sv: servingOnly(e.f), g0: e.g, u0: e.f.u, entry: e }, e, `[data-entry="${e.id}"]`);
  }
  /** An amount level for a logged snapshot, open at once; the catalog's item put in when it is in (if still open). */
  function openSnap(l: Extract<Level, { item: Item }>, x: { g: number; f: FoodSnap }, focus: string) {
    go(l, focus);
    if (held.db) return;
    const lv = levels.top;
    foodDb().then((db) => {
      if (lv && 'item' in lv && levels.stack.includes(lv)) lv.item = itemOf(x.f, db, x.g);
    }, () => {});
  }
  /** The entry to change: a いつもの's leaves the repeat now (the day's items its own, in one go), the real one. */
  function real(v: FoodEntry): FoodEntry | null {
    if (!v.rep) return v;
    const id = detachDay(v.rep, date)?.[v.id];
    return (id && m && foodEntries(m.state, me).find((e) => e.id === id)) || null;
  }
  function done(l: Extract<Level, { k: 'amount' }>, v: { m: Meal; g: number; u: string | null; half: boolean }) {
    const e = l.entry && real(l.entry);
    if (l.entry) {
      // another state of it picked (じょうたい): its food too
      const f = e && l.item.id !== e.f.id ? snapOf(l, v.u) : undefined;
      if (e && editFood(e.id, { m: v.m, g: v.g, u: v.u, half: v.half, ...(f ? { f } : {}) }).ok) said('food.saved'), count('act:food.edit');
      return home();
    }
    const r = logPicked(l, v.m, v.g, v.u, v.half);
    if (r.ok) said(...addedTo(v.m)), addedVia(l, 'amount');
    logged(r.id);
  }
  /** My meal's copies (きのうと おなじ, 〇〇と おなじ: model/food.ts copySources), on my day while it is empty. */
  function copiesOf(meal: Meal) {
    if (!mine || !m || byMeal(meal).length) return [];
    return copySources(m.state, me, order, date, meal).map((src) => ({
      key: src.who === me ? 'prev' : src.who,
      label: src.who !== me ? t('food.copy.of', { name: names[src.who] }) : t(date === today ? 'food.copy.yesterday' : 'food.copy.prev'),
      meta: t('food.copy.meta', { n: src.items.length, k: formatNum(itemsKcal(src.items)) }),
      run: () => copy(src, meal)
    }));
  }
  /** One tap: the meal's items new entries of mine, its banner's とりけす removing them again. */
  function copy(src: CopySource, meal: Meal) {
    const r = copyMeal({ who: src.who, d: src.date, m: meal }, { d: date, m: meal });
    if (!r.ok) return;
    count('act:food.add.copy');
    toasts.show(t('food.copied', { meal: mealName(meal), n: r.ids.length }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => r.ids.forEach((id) => removeFood(id)) }
    });
  }
  // ---- one tap (lib/food/quick.ts): a meal's 「＋飲み物」 etc. on my day, my usual of the kind (else its generic)
  /** A food's category as known now: the catalog's, else as this phone remembers it (by its name when neither). */
  const catKnown = (id: string) => loggedCat(held.db, id);
  /** My usual of each kind (null: none, the generic's). */
  const usuals = $derived(Object.fromEntries(QUICK_KINDS.map((k) => [k, today ? usualOf(myEntries, k, catKnown, today) : null])) as Record<QuickKind, ReturnType<typeof usualOf>>);
  /** A meal's one-tap adds, on my day while I log it (today; a past day once I've added to or changed it: `logging`;
   *  never a day only looked back at, nor anyone else's): a meal with entries (what goes with it: on its protein chip's
   *  line), and おやつ always (its 間食; empty, a row at its foot: the last card, so no meal's ＋ moves down, food.spec's
   *  every ＋ on screen), less a kind the meal already holds (a drink logged: no 「＋飲み物」). The chip a short word
   *  (「油」), its label the kind in full and what a tap logs. */
  function quickOf(meal: Meal) {
    if (!mine || !today || (date !== today && logging !== date) || (meal !== 's' && !byMeal(meal).length)) return [];
    return quickKinds(meal, myEntries, catKnown, today, byMeal(meal)).map((kind) => {
      const aria = t('food.oneTap.aria', { kind: t(`food.oneTap.kind.${kind}`), name: usuals[kind]?.f.n ?? QUICK_GENERIC[kind].n });
      return { kind, word: t(`food.oneTap.chip.${kind}`), aria, run: () => void quickAdd(meal, kind) };
    });
  }
  /** The kind's generic as a new entry would log it (the catalog's item, at its portion). */
  async function genericOf(kind: QuickKind): Promise<{ f: FoodSnap; g: number } | null> {
    const q = QUICK_GENERIC[kind];
    const it = itemById(held.db ?? (await foodDb().catch(() => null)), q.id);
    return it ? { f: toSnap(it, q.u), g: it.portions?.find((p) => p.label === q.u)?.g ?? q.g } : null;
  }
  /** The one-tap adds waiting for the catalog (`meal:kind`): a second tap meanwhile logs nothing more. */
  const quickBusy = new Set<string>();
  /** One tap: a new entry of mine, its banner's 取り消す removing it again. On the day shown at the tap (a cold catalog
   *  is awaited: the day may change meanwhile). */
  async function quickAdd(meal: Meal, kind: QuickKind) {
    const d = date, busy = `${meal}:${kind}`;
    if (quickBusy.has(busy)) return;
    quickBusy.add(busy);
    const u = await Promise.resolve(usuals[kind] ?? genericOf(kind)).finally(() => quickBusy.delete(busy));
    const r = u ? logFood({ d, m: meal, g: u.g, f: u.f }) : null;
    if (!u || !r?.ok || !r.id) return;
    const id = r.id;
    count('act:food.add.tap');
    toasts.show(t('food.oneTap.added', { name: u.f.n, meal: mealName(meal) }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => void removeFood(id) }
    });
  }
  /** けす, one tap: its banner's とりけす logs it again (a removal is final: the same food, day, meal and grams). */
  function remove(v: FoodEntry) {
    const e = real(v);
    if (e && removeFood(e.id).ok) {
      cue('undo');
      count('act:food.remove');
      toasts.show(t('food.removed', { name: e.f.n }), UNDO_MS, {
        action: { label: t('common.undo'), run: () => void logFood({ d: e.d, m: e.m, g: e.g, f: e.f }) }
      });
    }
    home();
  }
  function repStart(meal: Meal, w: number) {
    if (startRepeat({ meal, date, w }).ok) said('food.rep.started', { meal: mealName(meal) });
    home();
  }
  function repDays(id: string, w: number) {
    if (updateRepeat(id, { w }).ok) said('food.rep.daysSaved');
    home();
  }
  function repFromDay(id: string) {
    if (updateRepeat(id, { itemsFromDate: date }).ok) said('food.rep.fromDaySaved');
    home();
  }
  /** いつものをやめる, at once: its banner's 取り消す starts it again from tomorrow, as it was (resumeRepeat). */
  function repStop(r: Repeat) {
    if (stopRepeat(r.id).ok) {
      count('act:food.rep.stop');
      undoable('food.rep.stopped', { meal: mealName(r.m) }, () => void resumeRepeat(r));
    }
    home();
  }
  /** A removal's banner (low, as the sheet's others), its 取り消す running `run`. */
  function undoable(key: string, vars: Record<string, string>, run: () => void) {
    cue('undo');
    toasts.show(t(key, vars), UNDO_MS, { low: true, action: { label: t('common.undo'), run } });
  }

  // ---- マイレシピ and マイ食品: each editor's draft and what its buttons do (recipeFlow, customFlow)
  /** The recipes as kept (their ingredients as last saved); as shown and logged: allRecipes, below. */
  const keptRecipes = $derived(m ? recipes(m.state) : []);
  const allCustoms = $derived(m ? customs(m.state) : []);
  // (their pictures for imgOf: customPics.svelte.ts; none until the record is in)
  $effect(() => {
    if (m) setCustomPics(allCustoms);
  });
  // (a photo still waiting for the relay: tried again as ごはん opens and when the phone is back online)
  $effect(() => {
    if (!m) return;
    void drainPhotos();
    const on = () => void drainPhotos();
    addEventListener('online', on);
    return () => removeEventListener('online', on);
  });
  /** My custom foods made from a product (表示値を確認's 直す), by its barcode: my scan and search offer them first. */
  const myJans = $derived(byJan(allCustoms, me));
  const ownerOf = (who: Who) => ({ who, name: names[who], villager: villagerOf(who) });
  const env: FoodFlowEnv = {
    levels, me: () => me, date: () => date, recipes: () => allRecipes, kept: (id) => keptRecipes.find((r) => r.id === id), custom: (id) => allCustoms.find((c) => c.id === id),
    resolveForLog, said: (k, v, sad) => void said(k, v, sad), undoable, logged, focusQ, snapOf, asItComes, openSnap
  };
  const rf = new RecipeFlow(env), cf = new CustomFlow(env);

  // ---- 最新の値にする (fresh.ts): my own day's entries (not a いつもの's) whose food has changed since they were logged
  // (the data fixed, the recipe or custom food edited). The catalogue comes once a day with an entry of it shows, at
  // idle after the open (dbHold.svelte.ts foodDbSoon: never on the open's path; it is the search's data too, and the rows'
  // tiles); the products when they come (only with a product logged that day, or a search). A logged entry is never
  // updated by itself (the day's one link, below); a いつもの is, from today on (its own update, below).
  const catalog = $derived(held.db);
  $effect(() => (open ? holdFoodDb() : undefined));
  $effect(() => letGoFoodDb);
  let catalogRev = $state(0);
  $effect(() => {
    const db = catalog;
    if (db) return db.onAdd(() => db === held.db && catalogRev++);
  });
  // (a day's products and chain menus, never for the open: the products' file, a chain menu's id shard)
  $effect(() => {
    const ids = day?.entries.map((e) => e.f.id) ?? [];
    if (catalog) void catalog.wantIds(ids);
  });
  // (a barcode-only product logged (its shard's, not in products.json): its shard too, once the products are in)
  $effect(() => {
    const db = catalog;
    const ids = mine ? (day?.entries.map((e) => e.f.id) ?? []) : []; // (a いつもの's items too: いつものを更新)
    if (!db || !ids.some((id) => id.startsWith('off:'))) return;
    let live = true;
    void shardsFor(db, ids).then((got) => void (live && got && db === held.db && catalogRev++));
    return () => void (live = false);
  });
  // ---- A recipe's ingredients resolved at use (fresh.ts resolveItems): shown and logged with their foods as they are
  // now (the data fixed, a マイ食品 edited), the user's grams kept; the record's recipe op never rewritten for it. As
  // kept while the catalogue isn't in, or a food is gone; a change too big to take unasked stays as kept, offered in
  // the editor (anyone's: 材料を最新の値にする, a recipe edit).
  const recipeSrc = $derived.by(() => (void catalogRev, { db: catalog, recipes: [], customs: allCustoms }));
  const resolved = $derived(new Map(keptRecipes.map((r) => [r.id, resolveItems(r.it, recipeSrc)])));
  const allRecipes = $derived(keptRecipes.map((r) => {
    const x = resolved.get(r.id);
    return x?.auto ? recipeView(r, x.it) : r;
  }));
  const recipeById = $derived(new Map(allRecipes.map((r) => [r.id, r])));
  /** Where recipes are shown (a meal's search, a recipe's amount or editor): the catalogue, and the ingredients' chain
   *  menus, products and barcode-only products (their shards). */
  const recipesShown = $derived(!!top && (top.k === 'search' || top.k === 'rlog' || top.k === 'recipe' || top.k === 'rsearch'));
  $effect(() => {
    if (!open || !recipesShown || !keptRecipes.length) return;
    const db = catalog;
    if (!db) return foodDbSoon();
    const ids = keptRecipes.flatMap((r) => r.it.map((x) => x.f.id));
    void db.wantIds(ids);
    if (!ids.some((id) => id.startsWith('off:'))) return;
    let live = true;
    void shardsFor(db, ids).then((got) => void (live && got && db === held.db && catalogRev++));
    return () => void (live = false);
  });
  /** A recipe's ingredients as it is logged now: the catalogue and what they need fetched first (so both phones log the
   *  same values), then resolved; as kept when it won't load. */
  async function resolveForLog(id: string): Promise<RepeatItem[] | undefined> {
    const r = keptRecipes.find((x) => x.id === id);
    if (!r) return undefined;
    const ids = r.it.map((x) => x.f.id);
    const db = needsCatalog(ids) ? await foodDb().catch(() => null) : held.db;
    if (db) await Promise.all([db.wantIds(ids).catch(() => {}), shardsFor(db, ids).catch(() => false)]);
    return resolveItems(r.it, { db: db ?? null, recipes: [], customs: allCustoms }).it;
  }
  const needsCatalog = (ids: string[]) => ids.some((id) => !id.startsWith('custom:'));
  /** The open editor's: its recipe's ingredients taken as they are now (`auto`), those too changed to take unasked. */
  const rcpFresh = $derived.by(() => {
    if (top?.k !== 'recipe') return null;
    const auto = !!top.id && (resolved.get(top.id)?.auto ?? 0) > 0;
    const big = resolveItems(rf.draft.it, recipeSrc).big;
    const id = top.id;
    if (!big.some(Boolean)) return auto ? { auto, change: null, run: null } : null;
    const was = rf.draft.it, now = was.map((x, i) => big[i] ?? x);
    return { auto, change: freshChange(was, now), run: !rcpGone(id) ? () => rf.refresh(id, big) : null };
  });
  const rcpGone = (id: string | null) => !!id && !recipeById.has(id);
  // (the editor opened before the catalogue came in: its untouched draft takes the ingredients as they are now)
  $effect(() => {
    if (top?.k !== 'recipe' || !top.id) return;
    const r = recipeById.get(top.id);
    if (r) rf.sync(r);
  });
  // (only while open: a quick close cancels it, as an unmount did; the next opening asks again until it is in)
  $effect(() => {
    if (!open || catalog || !day?.entries.some((e) => !/^(recipe|custom):/.test(e.f.id))) return;
    return foodDbSoon();
  });
  /** My day's real entries whose food changed since they were logged (a いつもの's: its repeat's, below), each with its
   *  food as it is now (and its grams): the day's one 「この日の記録を最新の値にする（n件）」. */
  const dayFresh = $derived.by(() => {
    void catalogRev;
    if (!mine || !day) return [];
    const src = { db: catalog, recipes: allRecipes, customs: allCustoms };
    return day.entries.flatMap((e) => {
      const x = e.rep ? null : latestFood(e, src);
      return x ? [{ e, x }] : [];
    });
  });
  /** Entries re-snapshotted (store/meals.ts refreshFood, an ordinary edit of mine each), one banner saying how many,
   *  its 取り消す putting each back as it was. */
  function applyFresh(list: readonly { e: FoodEntry; x: Fresh }[], key: string, act: string) {
    const was = list.map(({ e }) => ({ id: e.id, f: e.f, g: e.g }));
    const n = list.filter(({ e, x }) => refreshFood(e.id, x.f, x.g).ok).length;
    if (!n) return;
    count(act);
    toasts.show(t(key, { n: String(n) }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => was.forEach((w) => refreshFood(w.id, w.f, w.g)) }
    });
  }

  // ---- 以前の記録にも反映する: saving a マイ食品 or recipe (anyone's: everyone edits them), its switch (off each time) re-snapshots my entries of it
  // whose values the edit changes (fresh.ts pastFresh), all days.
  /** The editor (a saved one, anyone's; the entries it changes are mine alone) the switch is on for, `custom:<id>` / `recipe:<id>`; null: off. */
  let pastFor = $state<string | null>(null);
  const editing = $derived.by(() => {
    const c = findK('custom'), r = findK('recipe');
    const l = c ?? r;
    return l?.id ? `${c ? 'custom' : 'recipe'}:${l.id}` : null;
  });
  $effect(() => {
    const k = editing;
    untrack(() => void (pastFor !== k && (pastFor = null)));
  });
  /** My entries the editor's draft, saved, would change. */
  const pastOf = $derived.by(() => {
    void catalogRev;
    if (!editing || !m || (top?.k !== 'custom' && top?.k !== 'recipe')) return [];
    const mineReal = foodEntries(m.state, me);
    const id = editing.slice(editing.indexOf(':') + 1);
    if (top.k === 'custom') {
      if (cf.clean || customErrors(cf.draft).size) return [];
      const c = { ...customOf(cf.draft), id, at: 0, who: me };
      return pastFresh(mineReal, editing, { db: catalog, recipes: [], customs: [c] });
    }
    const d = rf.draft;
    if (rf.clean || !d.n.trim() || !d.it.length) return [];
    const r = { id, n: d.n.trim(), sv: d.sv, it: resolveItems(d.it, recipeSrc).it, cw: d.cw };
    return pastFresh(mineReal, editing, { db: catalog, recipes: [r], customs: allCustoms });
  });
  const pastBox = $derived(pastOf.length && editing ? { n: pastOf.length, on: pastFor === editing, toggle: () => (pastFor = pastFor === editing ? null : editing) } : null);
  /** An editor's 保存 (`save`: true when saved), then, the switch on, my entries of it as saved. */
  function saveWithPast(save: () => boolean) {
    const list = pastFor && pastFor === editing ? pastOf : [];
    if (save() && list.length) applyFresh(list, 'food.fresh.pastDone', 'act:food.fresh.past');
    pastFor = null;
  }

  // ---- いつもの's own update (fresh.ts repeatPlan; the user and the team, 2026-11-20): on its owner's phone (a repeat
  // is its owner's: mine, the guest's on its own), ごはん open and the rows the record's (week.current, online), each
  // live repeat of mine is looked at once its foods are in (the catalogue's, a chain menu's id shard, a barcode-only
  // product's shard; a recipe's ingredients too): the changes known to be newer than its snapshot, none too big, are
  // taken from today on (store/meals.ts refreshRepeat), said once on its row (repNote.ts). Once a session a repeat; a
  // change left (too big, of unknown time, a food not in) is the link's (repFresh), offered only once it was looked at.
  /** When each food of an id took its values (fresh.ts Stamp): the catalogue's shipping (index.json `at`) for its
   *  items, a custom food's last edit, a recipe's latest of its own and its ingredients'. */
  function stampOf(db: FoodDb | null): Stamp {
    const one = (id: string, inRecipe: boolean): number | null => {
      if (id.startsWith('custom:')) return allCustoms.find((c) => `custom:${c.id}` === id)?.at ?? null;
      if (id.startsWith('recipe:')) {
        const r = inRecipe ? undefined : keptRecipes.find((x) => `recipe:${x.id}` === id);
        if (!r) return null;
        let at = r.at;
        for (const x of r.it) {
          const s = one(x.f.id, true);
          if (s === null) return null;
          at = Math.max(at, s);
        }
        return at;
      }
      return db?.at !== undefined && itemById(db, id) ? db.at : null;
    };
    return (id) => one(id, false);
  }
  /** The foods a repeat's items need in (catalogue ids: theirs, a recipe's ingredients'). */
  function repeatIds(r: Repeat): string[] {
    return r.it.flatMap((x) => {
      const rc = x.f.id.startsWith('recipe:') ? keptRecipes.find((y) => `recipe:${y.id}` === x.f.id) : undefined;
      return rc ? rc.it.map((y) => y.f.id) : [x.f.id];
    }).filter((id) => !/^(recipe|custom):/.test(id));
  }
  /** The repeats looked at this session (their link waits for it). */
  let repLooked = $state.raw<ReadonlySet<string>>(new Set());
  /** (a note made or tapped away: the rows read repNote.ts again) */
  let noteRev = $state(0);
  $effect(() => {
    if (!open || !m || !week.current || week.offline || !today) return;
    const live = MEALS.map(liveRepeat).filter((r): r is Repeat => !!r && !repLooked.has(r.id));
    if (!live.length) return;
    const ids = live.flatMap(repeatIds);
    const db = catalog;
    if (ids.length && !db) return foodDbSoon();
    let alive = true;
    void (async () => {
      if (db && ids.length) await Promise.all([db.wantIds(ids).catch(() => {}), shardsFor(db, ids).catch(() => false)]);
      if (alive && db === held.db) untrack(() => live.forEach((r) => lookAt(r, db)));
    })();
    return () => void (alive = false);
  });
  function lookAt(r: Repeat, db: FoodDb | null) {
    repLooked = new Set([...repLooked, r.id]);
    const src = { db, recipes: keptRecipes.map((x) => recipeNow(x, db)), customs: allCustoms };
    const plan = repeatPlan(r, src, stampOf(db));
    if (!plan.auto) return;
    const res = refreshRepeat(r.id, plan.auto, plan.id);
    if (!res.ok || !res.id || !res.from) return;
    noteAuto(res.id, today, res.from);
    noteRev++;
    count('act:food.rep.auto');
  }
  /** A recipe as it is used now (resolveItems), by catalogue `db`. */
  function recipeNow(r: (typeof keptRecipes)[number], db: FoodDb | null) {
    const x = resolveItems(r.it, { db, recipes: [], customs: allCustoms });
    return x.auto ? recipeView(r, x.it) : r;
  }
  /** On my day from today on, a meal's live いつもの with changes not taken by itself (too big: a data fix gone wrong;
   *  of unknown time; a food not in): its link's words (by the first changed item's kind), what changes most
   *  (freshChange), and the update by hand (it ends yesterday and starts again today: store/meals.ts refreshRepeat). */
  const repFresh = $derived.by(() => {
    void catalogRev;
    const out = new Map<Meal, { key: string; change: FreshChange | null; run: () => void }>();
    if (!mine || !m || date < today) return out;
    const src = { db: catalog, recipes: allRecipes, customs: allCustoms };
    const stamp = stampOf(catalog);
    for (const k of MEALS) {
      const r = liveRepeat(k);
      const it = r && repLooked.has(r.id) ? repeatPlan(r, src, stamp).ask : null;
      if (!r || !it) continue;
      const first = r.it.find((x, i) => it[i] !== x) ?? r.it[0];
      const key = first.f.id.startsWith('recipe:') ? 'food.fresh.repRecipe' : first.f.id.startsWith('custom:') ? 'food.fresh.repCustom' : 'food.fresh.rep';
      out.set(k, {
        key, change: freshChange(r.it, it),
        run: () => void (refreshRepeat(r.id, it).ok && said('food.fresh.repDone', { meal: mealName(k) }))
      });
    }
    return out;
  });
  /** A meal's いつもの updated by itself today on this phone: its row's 「11/20から新しい値で記録します」, a tap its end. */
  function repNoteOf(k: Meal) {
    void noteRev;
    const r = mine && date >= today ? liveRepeat(k) : null;
    const from = r ? autoNote(r.id, today) : null;
    return r && from ? { from, dismiss: () => void (dismissNote(r.id, today), noteRev++) } : null;
  }
</script>

{#snippet whoPill()}
  <!-- whose day, in the title bar (NavBar's lead) -->
  <Pick kind="who" value={who} options={order.map((id) => ({ id, label: names[id] }))} label={t('food.who')} onpick={setWho}
    person={{ p: who, villager: villagerOf(who) }} compact />
{/snippet}

<div class="food" bind:this={root}>
  {#if m && view && day}
    <!-- a pushed level slides in (NavLevels' levelMotion); a pop is at once (no out: the level left never lingers beside
         the one below, its fields and rows twice in the sheet), the day back as it was -->
    {#key levels.stack.length}<div class="lv" in:levelMotion={levels}>
    {#if top?.k === 'search'}
      {@const meal = top.meal}
      <FoodSearch recent={mealRecent} mine={myEntries} {since} onpick={(item, g, u, f) => add(item, meal, g, u, f)} recipes={allRecipes} {names} onrecipe={(r) => go({ k: 'rlog', r, meal })}
        onnewrecipe={() => rf.open(null)} customs={allCustoms} linked={myJans} oncustom={(c) => go({ k: 'amount', meal, ...pickOf(customItem(c)) })}
        oncreate={(n) => cf.open(null, { meal }, '[data-custom-new]', n)} onquick={(item, g, u, f) => quick(item, meal, g, u, f)}
        oncustomquick={(c) => quick(customItem(c), meal)} added={addedOf(top.added)} onunadd={unadd} onamount={reamount} onfinish={home}
        onquicknew={(k, n) => openQuick(meal, k, n)} onquicklog={(k) => quickNow(meal, k)} inline={inlineOf(meal)} keep={top.s}
        onscan={() => go({ k: 'scan', meal }, '[data-food-scan]')} />
    {:else if top?.k === 'scan'}
      {@const meal = top.meal}
      <!-- (a code's food: the amount in this level's place, so its ‹ goes back to the search) -->
      <Lazy load={scanner}>{#snippet children(FoodScan)}
        <FoodScan onfound={(item) => levels.swap({ k: 'amount', meal, ...pickOf(item) })} onbyname={byName} oncreate={(code) => scanCreate(code, meal)} mine={(code) => { const c = myJans.get(code); return c && customItem(c); }} />
      {/snippet}</Lazy>
    {:else if top?.k === 'quick'}
      {@const l = top}
      <FoodCustom bind:draft={qdraft} quick onsave={() => quickDone(l)} />
    {:else if top?.k === 'amount'}
      {@const l = top}
      {#key l}
        {@const c = !l.entry && l.cid ? allCustoms.find((x) => x.id === l.cid) : undefined}
        {@const r = l.entry && recipeOfEntry(recipeById, l.entry)}
        <FoodAmount bind:changed={formChanged} item={l.item} meal={l.meal} g0={l.g0} u0={l.u0} serving={!!l.sv} editing={!!l.entry} once={!!l.entry?.rep} half0={!!l.entry?.f.hs} ondone={(v) => done(l, v)} onremove={() => l.entry && remove(l.entry)}
          onitem={l.cid || l.snap ? undefined : (it) => (l.item = it)} onfix={l.entry ? undefined : (g, u) => cf.openDraft(draftOf(l.item, g, u), { meal: l.meal }, '[data-food-fix]', janOf(l.item))}
          open={c ? { label: t('food.my.open'), run: () => cf.open(c, null, '[data-amount-open]') } : r ? { label: t('food.rcp.open'), run: () => rf.open(r) } : null} />
      {/key}
    {:else if top?.k === 'recipe'}
      <!-- (whose and whether it's still there from what opened it: one deleted meanwhile stays read-only, never an editor) -->
      {@const id = top.id}
      {@const theirs = !!top.who && top.who !== me}
      {@const gone = !!id && !recipeById.has(id)}
      {#key id}
        <FoodRecipe bind:draft={rf.draft} owner={theirs ? ownerOf(top.who!) : null} saved={!!id && !theirs && !gone} {gone} clean={rf.clean} onadd={() => rf.addItem()}
          andLog={!!rf.madeFor(id)} onitem={(i) => rf.editItem(i)} onweigh={(i, g) => rf.weigh(i, g)} oncw={(cw) => rf.setCw(cw)} fresh={rcpFresh} onsave={() => saveWithPast(() => rf.save(id))} past={pastBox} onremove={() => id && rf.remove(id)} oncopy={() => rf.copy()}
          onlog={levels.stack.at(-2)?.k === 'rlog' ? up : undefined} />
      {/key}
    {:else if top?.k === 'rsearch'}
      {@const room = rf.draft.it.length < RECIPE.items}
      <FoodSearch {recent} onpick={(item, g, u, f) => go({ k: 'ritem', ...pickOf(item, f), g0: g, u0: u }, `[data-item="${CSS.escape(item.id)}"]`)} {names} recipes={allRecipes} customs={allCustoms} linked={myJans}
        oncustom={(c) => go({ k: 'ritem', ...pickOf(customItem(c)) })} oncreate={(n) => cf.open(null, { ingredient: true }, '[data-custom-new]', n)}
        onquick={room ? (item, g, u, f) => rf.itemNow(item, g, u, f) : undefined} oncustomquick={room ? (c) => rf.itemNow(customItem(c)) : undefined}
        added={rf.tripOf(top.from)} onunadd={(id) => rf.untrip(id)} addedHead="food.rcp.addedHead" onfinish={() => rf.toRecipe()} keep={top.s} />
    {:else if top?.k === 'custom'}
      {@const l = top}
      {@const theirs = !!l.who && l.who !== me}
      {@const gone = !!l.id && !allCustoms.some((x) => x.id === l.id)}
      {#key l.id}
        <FoodCustom bind:draft={cf.draft} photo={cf.photo} onphoto={(p) => cf.setPhoto(p)} owner={theirs ? ownerOf(l.who!) : null} saved={!!l.id && !theirs && !gone} {gone} clean={cf.clean} onsave={() => saveWithPast(() => cf.save(l))} past={pastBox} jan={l.id ? undefined : cf.jan}
          andLog={!l.id && !!l.then && 'meal' in l.then}
          onremove={() => l.id && cf.remove(l.id)} oncopy={() => cf.copy(l)}
          onlog={up} />
      {/key}
    {:else if top?.k === 'ritem'}
      {@const l = top}
      {#key l}
        <FoodAmount bind:changed={formChanged} item={l.item} meal="b" g0={l.g0} u0={l.u0} serving={!!l.sv} editing={l.i !== undefined} pick ondone={(v) => rf.itemDone(l, v)}
          onitem={l.cid || l.snap ? undefined : (it) => (l.item = it)}
          onfix={l.i !== undefined ? undefined : (g, u) => cf.openDraft(draftOf(l.item, g, u), { ingredient: true }, '[data-food-fix]', janOf(l.item))}
          onremove={() => l.i !== undefined && rf.itemRemove(l.i)} />
      {/key}
    {:else if top?.k === 'rlog'}
      {@const l = top}
      {#key l}
        {@const lr = recipeById.get(l.r.id) ?? l.r}
        {@const st = recipeStart(lr, myEntries)}
        <FoodAmount bind:changed={formChanged} item={recipeItem(lr)} meal={l.meal} serving={recipeServing(lr)} g0={st?.g0} u0={st?.u0} ondone={(v) => rf.log(l, v)}
          open={{ label: t('food.rcp.open'), run: () => rf.open(allRecipes.find((x) => x.id === l.r.id) ?? l.r) }} />
      {/key}
    {:else if top?.k === 'repeat'}
      {@const meal = top.meal}
      {@const r = liveRepeat(meal)}
      {@const shown = byMeal(meal)}
      {#key r?.id}
        {#if r}
          <FoodRepeat bind:changed={formChanged} {meal} items={r.it} w0={r.w} live fromDay={shown.length > 0 && !sameItems(shown, r.it)}
            onsavedays={(w) => repDays(r.id, w)} onfromday={() => repFromDay(r.id)} onstop={() => repStop(r)} />
        {:else}
          <FoodRepeat bind:changed={formChanged} {meal} items={shown} w0={WEEKDAYS.all} live={false} onstart={(w) => repStart(meal, w)} />
        {/if}
      {/key}
    {:else}
      <div class="sel"><Segmented items={TABS.map((id) => ({ id, label: t(`food.tab.${id}`), emoji: TAB_EMOJI[id] }))} value={tab} label={t('food.tabs')} attr="tab" onpick={pickTab} /></div>
      {#if tab === 'chart'}
        <FoodChart {who} name={names[who]} {period} onperiod={setPeriod} />
      {:else}
        <RangeNav earlier={t('food.earlier')} later={t('food.later')} today={t('food.today')} {canOn} atToday={picked_d === null}
          onback={() => shift(-1)} onon={() => shift(1)} ontoday={() => (picked_d = null)}>
          <b class="rl money" aria-live="polite" data-food-date={date}>{shortDay(date)}</b>
        </RangeNav>

        <FoodSummary {day} {who} {goals} when={date < today ? 'past' : date > today ? 'next' : 'today'} onsavegoal={mine ? (v) => saveGoal('k', me, v) : null}
          warngoal={mine && m ? kcalWarn(m.state, me, m.now) : null} low={lowDay} />
        {#if dayFresh.length}
          <p class="dayfresh" data-day-fresh={dayFresh.length}>
            <button type="button" class="text-link" data-sfx="confirm" data-day-fresh-go onclick={() => applyFresh(dayFresh, 'food.fresh.dayDone', 'act:food.fresh.day')}>{t('food.fresh.day', { n: String(dayFresh.length) })}</button>
          </p>
        {/if}
        {#each MEALS as k (k)}
          <!-- the 🔁 chip: on my day my repeat still going (a tap manages it), else the one filling the day (shown only);
               none: いつものに する on my today only (from a past day it would fill every day since, today's doubled) -->
          {@const live = mine ? liveRepeat(k) : null}
          {@const r = live ?? repeatOn(m.state, who, k, date)}
          <FoodMeal meal={k} entries={byMeal(k)} {mine} {open} days={r?.w ?? null} onadd={() => openSearch(k)} copies={copiesOf(k)} quick={quickOf(k)}
            onrepeat={mine && (live || (!r && date === today)) ? () => go({ k: 'repeat', meal: k }, `[data-repeat="${k}"], [data-repeat-new="${k}"]`) : null} onpick={edit} {ptarget} {pgoals}
            repfresh={repFresh.get(k) ?? null} repnote={repNoteOf(k)} recipes={recipeById} onrecipe={mine ? undefined : (r, e) => rf.open(r, `[data-entry="${e.id}"]`)} />
        {/each}
        <FoodCredits bind:open={credits} />
      {/if}
    {/if}
    </div>{/key}
  {/if}
</div>

<style>
  /* the sheet's height, so a level can put its actions at the screen's foot (the amount: .lv:has(> .amt) stretches it) */
  .food { padding-bottom: 8px; display: flex; flex-direction: column; min-height: 100%; }
  .lv { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--kk-gap); }
  /* きろく · グラフ: the row as tall as 健康's (its period pill 44), so both tabs' range rows sit at one height */
  .sel { display: grid; align-items: center; min-height: var(--kk-row); }
  .lv:has(> :global(.amt)) { align-content: stretch; }
  .rl { flex: 1; min-width: 0; text-align: center; font-size: var(--fs-talk); white-space: nowrap; }
  /* この日の記録を最新の値にする: one quiet link under the summary (FoodMeal's いつものを更新's look), its 44px target inline */
  .dayfresh { margin: -4px 4px 0; font: 700 var(--fs-s)/1.6 var(--font-ui); }
  .dayfresh .text-link { display: inline; min-height: 0; margin: 0; padding: 12px 0; font: inherit; word-break: keep-all; overflow-wrap: anywhere; }
</style>
