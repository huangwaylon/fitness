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
  // NavBar; one pick with 健康's, kept for the session: health/session.svelte.ts); under it the tabs (TABS, けんこう's group switch): きろく (the day,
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
  // level back, a changed form's ask, the scroll and focus kept), the levels' kinds levels.ts; what their buttons do:
  // logging logFlow, いつもの and 最新の値 repeatFlow, the recipe and custom food editors' drafts recipeFlow /
  // customFlow.svelte.ts. Each level its own title (search 「朝ごはん」, amount 「量」, a recipe's 「レシピの量」…), so ‹
  // says where it goes.
  // Kept mounted between openings (HealthSheet's ごはん tab, Sheet's `keep`): `open` false (closed, or 健康's tab shown) resets what an opening resets (reset()).
  import '#lib/i18n/food.ts'; // the meal log's strings, loaded with it
  import '#lib/i18n/kenkou.ts'; // けんこう's: the period dropdown
  import { untrack, type Snippet } from 'svelte';
  import type { LocalDate, Who } from '#lib/types.ts';
  import { MEALS, RECIPE, WEEKDAYS, type Meal } from '#lib/contract/food.ts';
  import { customs, foodDay, foodEntries, foodGoals, pfcTintGoals, recipes, recipeView, repeatOn, repeats, uncounted } from '#lib/model/food.ts';
  import { lowKcal, mealProteinTarget } from '#lib/model/profile.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { addDays } from '#lib/time/dates.ts';
  import { count } from '#lib/sync/log.ts';
  import { t } from '#lib/i18n/index.ts';
  import { PERIODS, type Period } from '#lib/model/health.ts';
  import Segmented from '../ui/Segmented.svelte';
  import RangeNav from '../chart/RangeNav.svelte';
  import Pick from '../chart/Pick.svelte';
  import FoodChart from './FoodChart.svelte';
  import { cue } from '#lib/sound/cues.ts';
  import { freshChange, resolveItems, shardsFor } from './fresh.ts';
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
  import { pickWhose, whose } from '../health/session.svelte.ts';
  import { recentOf, recipeItem, recipeOfEntry, recipeServing, recipeStart, sameItems } from './foodUi.ts';
  import { byJan, customItem, draftOf, janOf } from './drafts.ts';
  import { foodDbSoon, held, holdFoodDb, letGoFoodDb } from './dbHold.svelte.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import type { Level } from './levels.ts';
  import { LogFlow, mealName } from './logFlow.svelte.ts';
  import { RepeatFlow } from './repeatFlow.svelte.ts';
  import { RecipeFlow, type FoodFlowEnv } from './recipeFlow.svelte.ts';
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
    lf.logging = null;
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
  /** The scanner's 名前で探す: back to its search, the field focused in the tap (the keyboard up). */
  function byName() {
    levels.backTo(levels.stack.findIndex((l) => l.k === 'search') + 1, false);
    lf.focusQ();
  }
  /** The scanner's この商品を登録: a new マイ食品 keeping the code, in the scanner's place, its name field focused in the
   *  tap (the keyboard up); its 保存して追加 logs it and comes back to the search, as 食品を作る's. */
  function scanCreate(code: string, meal: Meal) {
    count('act:scan.create');
    cf.openScanned(code, { meal });
    lf.focus('[data-custom-n]');
  }
  /** Each editor's draft changed: leaving it (its ‹, the sheet's ✕, backdrop or Esc) asks first. */
  const changed = (k: 'recipe' | 'custom' | 'quick'): boolean => (k === 'recipe' ? rf.changed : k === 'custom' ? cf.changed : lf.quickChanged);
  guardForm(() => changed('recipe') || changed('custom') || changed('quick'));
  const ask = askDiscard();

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
  const lf = new LogFlow({
    levels, me: () => me, date: () => date, today: () => today, mine: () => mine, order: () => order, names: () => names, entries: () => myEntries,
    meal: byMeal, customs: () => allCustoms, root: () => root
  });
  const env: FoodFlowEnv = {
    levels, me: () => me, date: () => date, recipes: () => allRecipes, kept: (id) => keptRecipes.find((r) => r.id === id), custom: (id) => allCustoms.find((c) => c.id === id),
    resolveForLog: (id) => rp.resolveForLog(id), log: lf
  };
  const rf = new RecipeFlow(env), cf = new CustomFlow(env);
  const rp = new RepeatFlow({
    levels, open: () => open, me: () => me, date: () => date, today: () => today, mine: () => mine, day: () => day, rev: () => catalogRev,
    kept: () => keptRecipes, recipes: () => allRecipes, customs: () => allCustoms, rf: () => rf, cf: () => cf
  });

  // ---- 最新の値にする (fresh.ts): my own day's entries (not a いつもの's) whose food has changed since they were logged
  // (the data fixed, the recipe or custom food edited). The catalogue comes once a day with an entry of it shows, at
  // idle after the open (dbHold.svelte.ts foodDbSoon: never on the open's path; it is the search's data too, and the rows'
  // tiles); the products when they come (only with a product logged that day, or a search). A logged entry is never
  // updated by itself (the day's one link: repeatFlow dayFresh); a いつもの is, from today on (its own update: repeatFlow).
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
</script>

{#snippet whoPill()}
  <!-- whose day, in the title bar (NavBar's lead) -->
  <Pick kind="who" value={who} options={order.map((id) => ({ id, label: names[id] }))} label={t('food.who')} onpick={setWho}
    person={{ p: who, villager: villagerOf(who) }} compact />
{/snippet}

<div class="food" bind:this={root}>
  {#if m && view && day}
    <!-- a pushed level slides in, a popped one out over the day (NavLevels' levelMotion: held out of the flow, inert) -->
    {#key levels.key}<div class="lv" in:levelMotion={levels} out:levelMotion={levels}>
    {#if top?.k === 'search'}
      {@const meal = top.meal}
      <FoodSearch recent={mealRecent} mine={myEntries} {since} onpick={(item, g, u, f) => lf.add(item, meal, g, u, f)} recipes={allRecipes} {names} onrecipe={(r) => go({ k: 'rlog', r, meal })}
        onnewrecipe={() => rf.open(null)} customs={allCustoms} linked={myJans} oncustom={(c) => go({ k: 'amount', meal, ...lf.pickOf(customItem(c)) })}
        oncreate={(n) => cf.open(null, { meal }, '[data-custom-new]', n)} onquick={(item, g, u, f) => lf.quick(item, meal, g, u, f)}
        oncustomquick={(c) => lf.quick(customItem(c), meal)} added={lf.addedOf(top.added)} onunadd={(id) => lf.unadd(id)} onamount={(id, g, u) => lf.reamount(id, g, u)} onfinish={home}
        onquicknew={(k, n) => lf.openQuick(meal, k, n)} onquicklog={(k) => lf.quickNow(meal, k)} inline={lf.inlineOf(meal)} keep={top.s}
        onscan={() => go({ k: 'scan', meal }, '[data-food-scan]')} />
    {:else if top?.k === 'scan'}
      {@const meal = top.meal}
      <!-- (a code's food: the amount in this level's place, so its ‹ goes back to the search) -->
      <Lazy load={scanner}>{#snippet children(FoodScan)}
        <FoodScan onfound={(item) => levels.swap({ k: 'amount', meal, ...lf.pickOf(item) })} onbyname={byName} oncreate={(code) => scanCreate(code, meal)} mine={(code) => { const c = myJans.get(code); return c && customItem(c); }} />
      {/snippet}</Lazy>
    {:else if top?.k === 'quick'}
      {@const l = top}
      <FoodCustom bind:draft={lf.qdraft} quick onsave={() => lf.quickDone(l)} />
    {:else if top?.k === 'amount'}
      {@const l = top}
      {#key l}
        {@const c = !l.entry && l.cid ? allCustoms.find((x) => x.id === l.cid) : undefined}
        {@const r = l.entry && recipeOfEntry(recipeById, l.entry)}
        <FoodAmount bind:changed={formChanged} item={l.item} meal={l.meal} g0={l.g0} u0={l.u0} serving={!!l.sv} editing={!!l.entry} once={!!l.entry?.rep} half0={!!l.entry?.f.hs} ondone={(v) => lf.done(l, v)} onremove={() => l.entry && lf.remove(l.entry)}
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
          andLog={!!rf.madeFor(id)} onitem={(i) => rf.editItem(i)} onweigh={(i, g) => rf.weigh(i, g)} oncw={(cw) => rf.setCw(cw)} fresh={rcpFresh} onsave={() => rp.saveWithPast(() => rf.save(id))} past={rp.pastBox} onremove={() => id && rf.remove(id)} oncopy={() => rf.copy()}
          onlog={levels.stack.at(-2)?.k === 'rlog' ? up : undefined} />
      {/key}
    {:else if top?.k === 'rsearch'}
      {@const room = rf.draft.it.length < RECIPE.items}
      <FoodSearch {recent} onpick={(item, g, u, f) => go({ k: 'ritem', ...lf.pickOf(item, f), g0: g, u0: u }, `[data-item="${CSS.escape(item.id)}"]`)} {names} recipes={allRecipes} customs={allCustoms} linked={myJans}
        oncustom={(c) => go({ k: 'ritem', ...lf.pickOf(customItem(c)) })} oncreate={(n) => cf.open(null, { ingredient: true }, '[data-custom-new]', n)}
        onquick={room ? (item, g, u, f) => rf.itemNow(item, g, u, f) : undefined} oncustomquick={room ? (c) => rf.itemNow(customItem(c)) : undefined}
        added={rf.tripOf(top.from)} onunadd={(id) => rf.untrip(id)} addedHead="food.rcp.addedHead" onfinish={() => rf.toRecipe()} keep={top.s} />
    {:else if top?.k === 'custom'}
      {@const l = top}
      {@const theirs = !!l.who && l.who !== me}
      {@const gone = !!l.id && !allCustoms.some((x) => x.id === l.id)}
      {#key l.id}
        <FoodCustom bind:draft={cf.draft} photo={cf.photo} onphoto={(p) => cf.setPhoto(p)} owner={theirs ? ownerOf(l.who!) : null} saved={!!l.id && !theirs && !gone} {gone} clean={cf.clean} onsave={() => rp.saveWithPast(() => cf.save(l))} past={rp.pastBox} jan={l.id ? undefined : cf.jan}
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
      {@const r = rp.liveRepeat(meal)}
      {@const shown = byMeal(meal)}
      {#key r?.id}
        {#if r}
          <FoodRepeat bind:changed={formChanged} {meal} items={r.it} w0={r.w} live fromDay={shown.length > 0 && !sameItems(shown, r.it)}
            onsavedays={(w) => rp.days(r.id, w)} onfromday={() => rp.fromDay(r.id)} onstop={() => rp.stop(r)} />
        {:else}
          <FoodRepeat bind:changed={formChanged} {meal} items={shown} w0={WEEKDAYS.all} live={false} onstart={(w) => rp.start(meal, w)} />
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
        {#if rp.dayFresh.length}
          <p class="dayfresh" data-day-fresh={rp.dayFresh.length}>
            <button type="button" class="text-link" data-sfx="confirm" data-day-fresh-go onclick={() => rp.freshDay()}>{t('food.fresh.day', { n: String(rp.dayFresh.length) })}</button>
          </p>
        {/if}
        {#each MEALS as k (k)}
          <!-- the 🔁 chip: on my day my repeat still going (a tap manages it), else the one filling the day (shown only);
               none: いつものに する on my today only (from a past day it would fill every day since, today's doubled) -->
          {@const live = mine ? rp.liveRepeat(k) : null}
          {@const r = live ?? repeatOn(m.state, who, k, date)}
          <FoodMeal meal={k} entries={byMeal(k)} {mine} {open} days={r?.w ?? null} onadd={() => lf.openSearch(k)} copies={lf.copiesOf(k)} quick={lf.quickOf(k)}
            onrepeat={mine && (live || (!r && date === today)) ? () => go({ k: 'repeat', meal: k }, `[data-repeat="${k}"], [data-repeat-new="${k}"]`) : null} onpick={(e) => lf.edit(e)} {ptarget} {pgoals}
            repfresh={rp.repFresh.get(k) ?? null} repnote={rp.noteOf(k)} recipes={recipeById} onrecipe={mine ? undefined : (r, e) => rf.open(r, `[data-entry="${e.id}"]`)} />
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
