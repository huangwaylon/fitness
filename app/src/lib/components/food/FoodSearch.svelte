<script lang="ts">
  // ごはん's search (a level over the day, for one meal): a 16px search field (focused by the ＋ that opened it, in the
  // tap: Food's openSearch), then さいきん (my latest entry of each food, as I last had it, its portion with it) until
  // something is typed, or the catalog's best matches (each: its category's tile (FoodThumb), the name, a product's
  // brand (a chain menu's shop, after a storefront mark, then 販売終了かも if Kalori says it may be gone; its picture Kalori's, hotlinked), its everyday name (glossOf; a food in its states: then its states after a wide space), a food in its states once (its name without the state, the state shown filled
  // and the others after it: 「(生) 焼き ゆで」, past four 「ほか N」), its default portion's kcal, ✓n when n independent sources agree on it; one row per name and kcal: search.ts, a brand's copy of another's too). The
  // catalog not loading (offline): もういちど, and さいきん still under it (they need no catalog). Japanese IME-safe: half-composed text (「なt」) is
  // never searched; the search runs on each committed change. A row opens the amount. From a meal's ＋, マイレシピ
  // too (everyone's recipes: all of them after さいきん, the matching ones before the catalog's); a recipe opens its own.
  // マイ食品 (everyone's custom foods) likewise from both a meal and a recipe's ingredient: all of them after さいきん, the
  // matching ones above the catalog's (a product mine was made from by 直す: its row gone, mine there instead); one opens its amount. Under the field, side by side: ＋ レシピを つくる (a meal's
  // search: the recipe editor) and ＋ 食品を つくる (the custom food editor, the typed text its name); nothing matching,
  // a card says so, with じぶんで つくる (the same editor). From a meal's ＋ (`onquick`), each food row has a ＋ of its
  // own beside it: one tap logs it as it comes (its default portion; a recent one as I had it), the field cleared and
  // focused for the next; the foods added on this trip (`added`) are listed under the field, each with ✕, with おわり
  // (back to the day), each's amount a ▾ to switch in place (`onamount`). Nothing found, a meal's search offers カロリーだけ記録 (`onquicknew`: クイック, the query its name), and a
  // kcal typed (「650」) offers itself as a quick entry above the catalog's rows (its row the form, its ＋ logged at once).
  // In a meal's search (`inline`) a food row (さいきん's, マイ食品's, the catalog's) opens in place instead (FoodOpen: the
  // food's line, the amount's controls, its nutrients, くわしく › and 追加; the row's own states and amount hidden meanwhile, its kcal
  // the live one): one at a time, kept in
  // view (scrolled under the field when it would run past the screen; a row closed above it never shifts it), closed by
  // its row again, Esc, or a new query; its 追加 logs it and clears and focuses the field, as the amount's does.
  // Its くわしく › opens the amount level; ‹ from there (or from any level over the search) finds it as it was left: the
  // query, the row open at what it was set to, every row drawn and the scroll (`keep`, on the search's level: Levels
  // restores the scroll, so the rows are drawn in the first frame, from the catalog already held). A meal's search has
  // バーコードで探す at the field's right end (`onscan`: the scanner level, FoodScan).
  import type { Who } from '#lib/types.ts';
  import type { FoodCustom, FoodEntry, FoodSnap } from '#lib/contract/food.ts';
  import type { Recipe } from '#lib/model/food.ts';
  import { entryKcal, findFoods, itemById, nearFoods, variantsOf, verifyOf, type FoodDb, type Item } from '#lib/food/index.ts';
  import { searchKey } from '#lib/food/text.ts';
  import { formatNum, t } from '#lib/i18n/index.ts';
  import { kcalText } from '../kiroku/fmt.ts';
  import { imgOf, kaloriImg } from '#lib/food/images.ts';
  import { flushSync, untrack, type Snippet } from 'svelte';
  import FoodThumb from './FoodThumb.svelte';
  import ShopMark from './ShopMark.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import FoodOpen, { type Set } from './FoodOpen.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import Icon from '../ui/Icon.svelte';
  import Chip from '../ui/Chip.svelte';
  import ChipRow from '../ui/ChipRow.svelte';
  import { catOf, keptRows, nothingFound, searchComing, recentShops, shopChips, stemName, glossOf, itemOf, snapGloss, plateOf, recipeOfEntry } from './foodUi.ts';
  import { amountSteps, amountText, defaultPortion } from './portions.ts';
  import Pick from '../health/Pick.svelte';
  import { customItem, janOf, servingText, typedKcal } from './drafts.ts';
  import { foodDb, held as kept, wantImages } from './dbHold.svelte.ts';
  import type { Kept } from './levels.ts';
  import { warmScanner } from './scanner.ts';
  import { count } from '#lib/sync/log.ts';

  interface Props {
    /** My recent entries (recentOf). */
    recent: FoodEntry[];
    /** All my entries, newest first, and the day 30 days back: よく行く店 (recentShops). */
    mine?: readonly FoodEntry[];
    since?: string;
    /** A food picked: a catalog item, or a recent one with the grams I had last. */
    onpick: (item: Item, g?: number, u?: string, f?: FoodEntry['f']) => void;
    /** Everyone's マイレシピ (offered with `onrecipe`; else only for さいきん's pictures of the ones logged), and who set each. */
    recipes?: readonly Recipe[];
    names?: Record<Who, string>;
    onrecipe?: (r: Recipe) => void;
    /** レシピを つくる: a new recipe (a meal's search only). */
    onnewrecipe?: () => void;
    /** マイ食品 to offer (everyone's), one picked, and じぶんで つくる (the name typed so far). */
    customs?: readonly FoodCustom[];
    /** My マイ食品 made from a product (表示値を確認's 直す), by its barcode (Food's byJan): that product's row gives way
     *  to it (the マイ食品 rows, above the catalog's, whatever its name). */
    linked?: ReadonlyMap<string, FoodCustom>;
    oncustom?: (c: FoodCustom) => void;
    oncreate?: (name: string) => void;
    /** One tap, no amount (a meal's search): a food logged as it comes (a recent one as I had it), a custom food by
     *  its serving. */
    onquick?: (item: Item, g?: number, u?: string, f?: FoodEntry['f']) => void;
    oncustomquick?: (c: FoodCustom) => void;
    /** What this trip added (oldest first: a meal's entries, a recipe's ingredients), each taken back by ✕ (`onunadd`);
     *  完了 (`onfinish`) ends the trip; `addedHead` its heading's string (追加したもの（n）, 追加した材料（n）). */
    added?: readonly { id: string; g: number; f: FoodSnap }[];
    onunadd?: (id: string) => void;
    /** One of them switched to another amount in place (a meal's: its 「1個 ▾」, portions.ts amountSteps); none: its
     *  amount in words only. */
    onamount?: (id: string, g: number, u: string | null) => void;
    addedHead?: string;
    onfinish?: () => void;
    /** クイック: the quick entry's form (`k`: a kcal typed), or one logged at once with that kcal (`onquicklog`). */
    onquicknew?: (k?: number, name?: string) => void;
    onquicklog?: (k: number) => void;
    /** A food row opened in place (a meal's search; none: a row opens its amount): what it logs as (`of`: Food's
     *  pickOf), its 追加 (`add`, in the search's meal) and 栄養成分 › (`more`: the amount level at what was set). */
    inline?: {
      of: (item: Item, f?: FoodEntry['f']) => { item: Item; serving: boolean; swap: boolean };
      add: (item: Item, f: FoodEntry['f'] | undefined, v: Set) => void;
      more: (item: Item, f: FoodEntry['f'] | undefined, v: Set) => void;
    };
    /** The search's state on its level (levels.ts Kept): read as it mounts, written as it changes. */
    keep?: Kept;
    /** バーコードで探す (a meal's search: the scanner level, FoodScan); none: no button. */
    onscan?: () => void;
  }
  /** A food row (`row`): its key (`r:` さいきん's, `c:` マイ食品's, `f:` the catalog's, then its id), its data-
   *  attributes, the food it opens as (`item`, read when it opens) and as it was logged (`f`, `g0`, `u0`), its tap and ＋. */
  type Row = {
    key: string; data: Record<string, string | number>; name: string; item: () => Item; f?: FoodEntry['f']; g0?: number; u0?: string;
    pick: () => void; quick?: (() => void) | undefined;
  };
  let {
    recent, mine = [], since = '', onpick, recipes = [], names, onrecipe, onnewrecipe, customs = [], linked, oncustom, oncreate, onquick, oncustomquick, added = [], onunadd, onamount, addedHead = 'food.addedHead',
    onfinish, onquicknew, onquicklog, inline, keep, onscan
  }: Props = $props();

  /** Come back to (‹ from a level over it): as it was left, no field focused for it. */
  const back = untrack(() => !!keep && (!!keep.q || !!keep.open));
  /** The catalog: the one held, at once (a search come back to draws its rows in its first frame). */
  let db = $state.raw<FoodDb | null>(kept.db);
  let failed = $state(false);
  /** Bumped when a dataset comes in after the load (the products, one fetched again): search again. */
  let more = $state(0);
  /** This search's lazy datasets all in, or given up on (wantMore settled). */
  let settled = $state(false);
  let text = $state(untrack(() => keep?.q ?? ''));
  /** The committed query (never mid-composition). */
  let q = $state(untrack(() => keep?.q ?? ''));
  let input: HTMLInputElement | undefined = $state();

  /** Bumped by もういちど: load again. */
  let tries = $state(0);
  $effect(() => {
    void tries;
    let live = true, stop = () => {};
    failed = false;
    foodDb().then((d) => {
      if (!live) return;
      db = d;
      // (search again as each dataset comes in, or a chain menu's id shard: さいきん's rows again)
      stop = d.onAdd(() => more++);
    }, () => live && (failed = true));
    return () => {
      live = false;
      stop();
    };
  });
  // (さいきん's and よく行く店's chain menus by their id shards, as they come (the record's rows may be after the catalog):
  // their pictures, shops and sizes)
  $effect(() => {
    const ids = [...recent, ...mine].map((e) => e.f.id).filter((id) => id.startsWith('kal:'));
    if (db && ids.length) void db.wantIds(ids);
  });
  /** さいきん's catalog items, read again as a dataset or a shard comes in (`more`). */
  const recentItems = $derived.by(() => {
    void more;
    return new Map(recent.map((e) => [e.f.id, itemById(db, e.f.id)]));
  });
  // (the products and the chain menus, 2 MB: at the first thing typed (a kana mid-composition too), never for a pick
  // from さいきん or いつもの)
  let wanted: FoodDb | null = null;
  $effect(() => {
    const d = db;
    if (!d || !text.trim() || wanted === d) return;
    wanted = d;
    void d.wantMore().then(() => d === db && (settled = true, more++));
  });
  $effect(() => {
    if (!back && matchMedia('(hover: hover)').matches) input?.focus();
  });
  /** The pictures (a food without one: its category's tile). */
  const imgs = $derived(kept.images);
  // (a product's picture, with one among the rows: さいきん's, the results')
  $effect(() => wantImages([...recent.map((e) => e.f.id), ...results.map((it) => it.id)]));

  /** A kcal typed, offered as a quick entry. */
  const kcalTyped = $derived(onquicknew ? typedKcal(q) : null);
  /** A dataset coming in (the products, the chain menus) never reshuffles the rows already shown for this query: those
   *  still in the catalog keep their order (the query unchanged, they still match, if past findFoods' 80 now: 30k
   *  products hold ラテ), the new ones go under them (`shown`: this query's, as listed). */
  let shown: { q: string; items: Item[] } = untrack(() => ({
    q: keep?.ids ? keep.q.trim() : '', items: (keep?.ids ?? []).map((id) => itemById(db, id)).filter((it): it is Item => !!it)
  }));
  /** A keystroke's one pass over the catalog: the foods and the shops they're on (findFoods: the chips, `shops`). */
  const found = $derived.by(() => {
    void more;
    const query = q.trim(), again = shown.q === query && shown.items.length > 0;
    return { query, again, ...(db && query ? findFoods(db, q, again ? 80 : 40) : { items: [], shops: [] }) };
  });
  const ranked = $derived.by(() => {
    const { query, again, items } = found;
    if (!again) return (shown = { q: query, items }).items;
    return (shown.items = keptRows(shown.items, items, db));
  });
  /** The barcodes of the products found that a マイ食品 of mine was made from (`linked`): those rows give way to it. */
  const mineFor = $derived(linked?.size ? new Set(ranked.map((it) => janOf(it)).filter((j): j is string => !!j && linked.has(j))) : null);
  const results = $derived(mineFor?.size ? ranked.filter((it) => !mineFor.has(janOf(it) ?? '')) : ranked);
  // (as listed, on the level: come back to, the rows are where they were)
  $effect(() => {
    const ids = results.map((it) => it.id);
    untrack(() => keep && (keep.ids = ids));
  });
  /** The lazy datasets still coming (searchComing: not yet in for this search, or fetched again): no 見つかりませんでした
   *  yet. (db.pending alone was false in the frames before the search first asked for them, and stayed so till one came
   *  in: 見つかりませんでした over a product found a second later.) */
  const pending = $derived.by(() => {
    void more;
    return searchComing(settled, db?.pending ?? false);
  });
  /** 近いもの for a query nothing holds whole (food/search.ts nearby: a full pass, ~30 ms on a Mac), once typing
   *  pauses. */
  let near = $state.raw<Item[]>([]);
  $effect(() => {
    const query = q.trim();
    near = [];
    if (!db || !query || results.length) return;
    const d = db;
    const id = setTimeout(() => (near = nearFoods(d, query)), 250);
    return () => clearTimeout(id);
  });
  /** The rows drawn: the first FIRST of a new query (a keystroke's frame, about six over the keyboard), the rest once the
   *  list's end nears the screen (`more`'s sentinel: `rest`). */
  const FIRST = 24;
  let drawn = $derived.by(() => {
    void results;
    return keep?.all ? Infinity : FIRST;
  });
  /** The list's end within 400 px of the screen: every row. */
  function rest(node: HTMLElement) {
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      drawn = Infinity;
      if (keep) keep.all = true;
    }, { root: node.closest('[data-food-sheet]'), rootMargin: '400px 0px' }); // the sheet scrolls (the margin is its)
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
  /** The shop chips under the field: typing, the results' shops (found's: two or more, none named, shopChips) with
   *  their counts; nothing typed, よく行く店. None without the chain menus (not in yet). */
  const shops = $derived.by((): { shop: string; name: string; n?: number }[] => {
    void more;
    if (!db) return [];
    return q.trim() ? shopChips(found.shops) : recentShops(mine, db, since);
  });
  /** The shop chips' line held for the query (`slot`: as typed, trimmed) while the chain menus are still to come, so
   *  their chips land in it and never push the rows down (a press under way lifted over another row, or nothing, its
   *  tap lost: food.spec); kept, empty, till the next query if none came. Nothing typed: only if I've logged a chain
   *  menu lately (よく行く店's). */
  const often = $derived(mine.some((e) => e.d >= since && e.f.id.startsWith('kal:')));
  const slotOf = (v: string) => !db?.shopKeys.size && !settled && (v.trim() || often) ? v.trim() : null;
  let slot = $state<string | null>(untrack(() => slotOf(q)));
  /** A shop chip's tap: its name written into the query, before what's typed (no filter kept anywhere else: ✕ clears
   *  it), the field kept focused (the keyboard stays up). */
  function toShop(name: string) {
    setQ((text = q.trim() ? `${name} ${q.trim()}` : `${name} `));
    input?.focus();
  }
  /** The recipes and custom foods whose names hold every word typed (all of them with nothing typed). */
  const words = $derived(q.trim().split(/[\s　]+/).map(searchKey).filter(Boolean));
  const hits = (n: string) => words.every((w) => searchKey(n).includes(w));
  const recipeById = $derived(new Map(recipes.map((r) => [r.id, r])));
  const myRecipes = $derived(onrecipe ? recipes.filter((r) => hits(r.n)) : []);
  const myFoods = $derived(oncustom ? customs.filter((c) => hits(c.n) || (!!c.jan && !!mineFor?.has(c.jan) && linked?.get(c.jan) === c)) : []);
  /** 見つかりませんでした shown: the log's `act:food.search.none` once a query, once typing has paused (never the query). */
  const nothing = $derived(nothingFound({ held: !!db, query: q, results: results.length, ours: myRecipes.length + myFoods.length, coming: pending }));
  const told = new Set<string>();
  $effect(() => {
    const query = q.trim();
    if (!nothing || told.has(query)) return;
    const id = setTimeout(() => (told.add(query), count('act:food.search.none')), 1500);
    return () => clearTimeout(id);
  });

  /** A new query: searched, the row open in place closed, and a row's ＋ no longer held (`quick`). */
  function setQ(v: string) {
    if (v === q) return;
    q = v;
    slot = slotOf(v);
    if (keep) Object.assign(keep, { q: v, all: false });
    open = null;
    closing = false;
    held = 0;
  }
  function onInput(e: Event) {
    if (!(e as InputEvent).isComposing) setQ(text);
  }
  function clear() {
    setQ((text = ''));
    input?.focus();
  }
  /** The row open in place (`r:` さいきん's, `c:` マイ食品's, `f:` the catalog's, then its id), and it closing. */
  let open = $state<string | null>(untrack(() => keep?.open?.key ?? null));
  let closing = $state(false);
  // (kept on the level as it opens and closes; what it was set to, once くわしく is tapped)
  $effect(() => {
    const key = open;
    untrack(() => keep && keep.open?.key !== (key ?? undefined) && (keep.open = key ? { key } : null));
  });
  let box: HTMLFormElement | undefined = $state();
  /** The open row's kcal at what it is set to (FoodOpen's), on the row in its own kcal's place. */
  let liveKcal = $state<number | null>(null);
  /** A row's tap: it opened in place (another closed at once), the field blurred (the keyboard down: room), kept in
   *  view: a row closed above it is made up for, and when it would run past the screen it goes under the field. */
  function toggle(e: MouseEvent, key: string) {
    if (open === key) return shut();
    const li = (e.currentTarget as HTMLElement).closest('li')!;
    const sc = li.closest<HTMLElement>('[data-food-sheet]');
    const y0 = li.getBoundingClientRect().top;
    input?.blur();
    closing = false;
    liveKcal = null;
    open = key;
    flushSync();
    if (!sc) return;
    sc.scrollTop += li.getBoundingClientRect().top - y0;
    const r = li.getBoundingClientRect();
    const full = (li.querySelector<HTMLElement>('.it')?.offsetHeight ?? 0) + 8 + (li.querySelector<HTMLElement>('.ex > *')?.scrollHeight ?? 0);
    const top = (box?.getBoundingClientRect().bottom ?? sc.getBoundingClientRect().top) + 8;
    const bottom = Math.min(sc.getBoundingClientRect().bottom, window.visualViewport?.height ?? Infinity);
    if (r.top < top || r.top + full > bottom) sc.scrollBy({ top: r.top - top, behavior: 'smooth' });
  }
  function shut() {
    if (!open) return;
    closing = true;
  }
  function onEsc(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault(); // (the sheet stays: Esc closes the row)
    shut();
  }
  /** A row's tap: open in place (a meal's search), else its amount. */
  const tap = (key: string, pick: () => void) => (e: MouseEvent) => (inline ? toggle(e, key) : pick());

  /** A row's ＋: logged at once, the field cleared and focused in the same tap (the keyboard stays up for the next).
   *  A second tap within QUICK_HOLD_MS with nothing typed meanwhile is the same finger: さいきん, swapped in by the
   *  clear, has the food just added first, its own ＋ under it (two fast taps are two clicks: touch-action). */
  const QUICK_HOLD_MS = 350;
  let held = 0;
  function quick(run: () => void) {
    if (performance.now() < held) return;
    run();
    clear();
    held = performance.now() + QUICK_HOLD_MS;
  }
</script>

{#snippet customRows()}
  {#if myFoods.length}
    <h3 class="lh">{t('food.my.head')}</h3>
    <ul class="list" data-food-customs>
      {#each myFoods as c (c.id)}
        {#snippet cells()}
          <FoodThumb img={imgOf(imgs, `custom:${c.id}`, 48)} />
          <span class="nm"><Phrases text={c.n} name /></span>
          <small class="meta">{names?.[c.who] ?? c.who}</small>
          <span class="kc"><b class="money">{kcalText(c.k)}</b><small>{servingText(c)}</small></span>
        {/snippet}
        {@render row({ key: `c:${c.id}`, data: { 'data-custom': c.id }, name: c.n, item: () => customItem(c), pick: () => oncustom?.(c),
          quick: oncustomquick && (() => oncustomquick(c)) }, cells)}
      {/each}
    </ul>
  {/if}
{/snippet}

<!-- a food row (さいきん's, マイ食品's, the catalog's): its tap (open in place, or `pick`), its own ＋ (`quick`), and the
     row opened under it; `cells` what it shows -->
{#snippet row(r: Row, cells: Snippet)}
  <li class:rw={!!r.quick}><button type="button" class="card it tt" data-sfx="page" {...r.data} aria-expanded={inline ? open === r.key : undefined}
    aria-controls={inline && open === r.key ? `fo-${r.key}` : undefined} onclick={tap(r.key, r.pick)}>{@render cells()}{#if inline && open === r.key && liveKcal !== null}<b class="kc lk money" data-food-open-row-kcal>{kcalText(liveKcal)}</b>{/if}</button>{#if r.quick}{@render qa(r.name, r.quick, r.key)}{/if}{@render opened(r)}</li>
{/snippet}

<!-- a row opened in place, under it -->
{#snippet opened({ key, item: of, f, g0, u0 }: Row)}
  {#if inline && open === key}
    {@const item = of()}
    {@const p = inline.of(item, f)}
    <!-- (come back to from くわしく: at the state and amount it was set to, already open) -->
    {@const was = keep?.open?.key === key && keep.open.g !== undefined ? keep.open : null}
    {@const at = (was?.id && was.id !== p.item.id && itemById(db, was.id)) || p.item}
    <FoodOpen id="fo-{key}" item={at} g0={was ? was.g : g0} u0={was ? (was.u ?? undefined) : u0} serving={p.serving} swap={p.swap} {closing} still={!!was}
      bind:kcal={liveKcal}
      onadd={(v) => quick(() => { inline.add(item, f, v); open = null; })}
      onmore={(v) => { if (keep) keep.open = { key, id: v.item.id, g: v.g, u: v.u }; inline.more(item, f, v); }}
      onclosed={() => { open = null; closing = false; }} />
  {/if}
{/snippet}

{#snippet plus()}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5 V19 M5 12 H19" /></svg>{/snippet}

{#snippet bolt()}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3 L6 13 H11 L10 21 L18 10 H13 Z" /></svg>{/snippet}

<!-- a row's own ＋: logged as it comes, in one tap; hidden while its row is open (one add there: FoodOpen's 追加) -->
{#snippet qa(name: string, run: () => void, key?: string)}
  <button type="button" class="qa" class:off={!!inline && key !== undefined && open === key} data-sfx="confirm" data-quick aria-label={t('food.quickAdd', { name })} onclick={() => quick(run)}>{@render plus()}</button>
{/snippet}

{#snippet recipeRows()}
  {#if onrecipe && myRecipes.length}
    <h3 class="lh">{t('food.rcp.mine')}</h3>
    <ul class="list" data-food-recipes>
      {#each myRecipes as r (r.id)}
        <li><button type="button" class="card it tt" data-sfx="page" data-recipe={r.id} onclick={() => onrecipe(r)}>
          <FoodThumb cat="レシピ" plate={plateOf(r, imgs, db, 48)} />
          <span class="nm"><Phrases text={r.n} name /></span>
          <small class="meta">{names?.[r.who] ?? r.who} · {t('food.rcp.servings', { n: r.sv })}</small>
          <span class="kc"><b class="money">{kcalText(r.per.kcal)}</b><small>{t('food.rcp.one')}</small></span>
        </button></li>
      {/each}
    </ul>
  {/if}
{/snippet}

<svelte:window onkeydown={onEsc} />

<div class="search">
  <form class="box input-box" bind:this={box} role="search" onsubmit={(e) => { e.preventDefault(); input?.blur(); }}>
    <svg class="glass" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15 L20 20" /></svg>
    <input bind:this={input} bind:value={text} type="search" data-sfx="none" data-food-q enterkeyhint="search" autocomplete="off"
      autocapitalize="off" spellcheck="false" aria-label={t('food.search')} placeholder={t('food.searchHint')}
      oninput={onInput} oncompositionend={() => setQ(text)} />
    <!-- one slot: the field's clear once typed (a small field button, never the bar's ✕ disc), else the barcode (the
         scanner and its decoder fetched on the press, before the tap opens it) -->
    {#if text}<span class="x"><button type="button" class="fb clr" aria-label={t('food.clear')} data-sfx="tick" data-food-clear onclick={clear}><Icon name="close" size={14} stroke={3} /></button></span>
    {:else if onscan}<span class="x" onpointerdown={warmScanner} role="presentation"><NavButton kind="tool" icon="barcode" label={t('food.scan.open')} sfx="open" data-food-scan onclick={onscan} /></span>{/if}
  </form>

  {#if shops.length}
    <!-- (a press keeps the field's focus: the keyboard never drops between the tap and the query) -->
    <div class="shops" data-food-shops={q.trim() ? 'in' : 'often'} role="presentation" onmousedown={(e) => e.preventDefault()}>
      <ChipRow label={t(q.trim() ? 'food.shops.in' : 'food.shops.often')}>
        {#if !q.trim()}<span class="sl" aria-hidden="true">{t('food.shops.often')}</span>{/if}
        {#each shops as s (s.shop)}
          <Chip label={s.name} count={s.n} data-shop-chip={s.shop} onclick={() => toShop(s.name)} />
        {/each}
      </ChipRow>
    </div>
  {:else if slot === q.trim()}
    <div class="shops slot" aria-hidden="true"></div>
  {/if}

  {#if onfinish && added.length}
    <section class="card added" data-food-added aria-labelledby="fs-added">
      <header>
        <h3 id="fs-added">{t(addedHead, { n: added.length })}</h3>
        <button type="button" class="btn small" data-sfx="confirm" data-food-finish onclick={onfinish}>{t('food.finish')}</button>
      </header>
      <ul>
        {#each added as e (e.id)}
          <li data-added={e.id}>
            <span class="nm"><Phrases text={e.f.n} name /></span>
            {#if onamount && !e.f.id.startsWith('quick:')}
              {@const steps = amountSteps(e)}
              {@const at = steps.findIndex((x) => x.g === e.g && x.u === (e.f.u ?? null))}
              <span class="meta pk" data-trip-amount={e.id}><Pick kind="amount" value={String(at)} options={steps.map((x, i) => ({ id: String(i), label: x.text }))}
                label={t('food.trip.amount', { name: e.f.n })} onpick={(i) => onamount(e.id, steps[+i].g, steps[+i].u)} compact /></span>
            {:else}
              <small class="meta">{amountText(e)}</small>
            {/if}
            <b class="kc money">{kcalText(entryKcal(e))}</b>
            <span class="un"><button type="button" class="fb" aria-label={t('food.unadd', { name: e.f.n })} data-sfx="undo" data-unadd={e.id} onclick={() => onunadd?.(e.id)}><Icon name="close" size={18} /></button></span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if !q.trim()}
    {@render recentRows()}
    {@render recipeRows()}
    {@render customRows()}
  {:else}
    {#if kcalTyped !== null}
      <ul class="list" data-food-quick>
        <li class:rw={!!onquicklog}><button type="button" class="card it" data-sfx="page" data-quick-row onclick={() => onquicknew?.(kcalTyped!)}>
          <span class="nm">{t('food.quick.make')}</span>
          <b class="kc money">{kcalText(kcalTyped)}</b>
        </button>{#if onquicklog}{@render qa(t('food.quick.of', { k: formatNum(kcalTyped) }), () => onquicklog(kcalTyped!))}{/if}</li>
      </ul>
    {/if}
    {@render recipeRows()}
    {@render customRows()}
    {@render catalog()}
  {/if}
</div>

{#snippet recentRows()}
  <!-- 最近's heading, the つくる chips at its right end (one short row: さいきん, the 1-tap path, stays high over the
       keyboard); hidden while typing (nothing found: its card's 自分で作る) -->
  <div class="rh">
    <h3 class="lh">{t('food.recent')}</h3>
    {#if (onnewrecipe || oncreate) && !text}
      <div class="new">
        {#if onnewrecipe}<button type="button" class="chip make" data-sfx="page" data-recipe-new aria-label={t('food.rcp.make')} onclick={onnewrecipe}>{@render plus()}{t('food.new.recipe')}</button>{/if}
        {#if oncreate}<button type="button" class="chip make" data-sfx="page" data-custom-new aria-label={t('food.my.new')} onclick={() => oncreate(q.trim())}>{@render plus()}{t('food.new.custom')}</button>{/if}
      </div>
    {/if}
  </div>
  {#if recent.length}
    <ul class="list" data-food-recent>
      {#each recent as e (e.id)}
        {#snippet cells()}
          {@const gl = snapGloss(db, e.f)}
          {@const r = recipeOfEntry(recipeById, e)}
          {@const ci = recentItems.get(e.f.id)}
          {@const shop = ci?.shop && ci.brand}
          <FoodThumb cat={ci?.cat ?? catOf(db, e.f.id)} img={imgOf(imgs, e.f.id, 48)} src={kaloriImg(ci, 48)} plate={r ? plateOf(r, imgs, db, 48) : null} />
          <span class="nm"><Phrases text={e.f.n} name /></span>
          <small class="meta"><span class="as">{amountText(e)}{#if gl || shop}{' · '}{/if}</span>{#if shop}<span class="sr-only">{t('food.shop')}</span><ShopMark /><span class="br" data-brand>{shop}</span>{:else if gl}<span class="gl" data-gloss>{gl}</span>{/if}</small>
          <b class="kc money">{kcalText(entryKcal(e))}</b>
        {/snippet}
        {@const item = () => itemOf(e.f, db, e.g)}
        {@render row({ key: `r:${e.id}`, data: { 'data-item': e.f.id }, name: e.f.n, item, f: e.f, g0: e.g, u0: e.f.u, pick: () => onpick(item(), e.g, e.f.u, e.f),
          quick: onquick && (() => onquick(item(), e.g, e.f.u, e.f)) }, cells)}
      {/each}
    </ul>
  {:else}
    <p class="note"><Phrases text={t('food.recentEmpty')} /></p>
  {/if}
{/snippet}

<!-- a food's states on its row in process order (生 ゆで 焼き), the one its kcal is for on a small yuzu chip, the others
     soft; past four: that one and ほか N (the chips themselves are the amount's) -->
{#snippet states(it: Item, vs: Item[])}
  <span class="sts" data-states={vs.length}>{#if vs.length > 4}<b data-state={it.st}>{it.st}</b><span class="st">{t('food.st.more', { n: vs.length - 1 })}</span>
    {:else}{#each vs as x (x.id)}{#if x === it}<b data-state={it.st}>{x.st}</b>{:else}<span class="st">{x.st}</span>{/if}{/each}{/if}</span>
{/snippet}

<!-- n independent sources agree on its kcal: in words on a free second line, else a ✓ beside the name (its words its label) -->
{#snippet verified(n: number, short = false)}<i class="ok" class:short role="img" data-verified={n} aria-label={t('food.verified', { n })}>{short ? '✓' : t('food.verifiedBadge', { n })}</i>{/snippet}

{#snippet food(it: Item)}
  {@const p = defaultPortion(it)}
  {@const v = verifyOf(db!, it.id)}
  {@const gl = glossOf(it, it.name)}
  {@const vs = variantsOf(db, it)}
  <!-- ✓n beside the name, or on the second line when that would be empty: a row two lines, never three -->
  {@const solo = !it.brand && !it.ended && !gl && !vs.length}
  {@const ok = v && v.n >= 2 ? v.n : 0}
  {#snippet cells()}
    <FoodThumb cat={it.cat} img={imgOf(imgs, it.id, 48)} src={kaloriImg(it, 48)} />
    <span class="nm"><Phrases text={vs.length ? stemName(it) : it.name} name />{#if ok && !solo}{@render verified(ok, true)}{/if}</span>
    <small class="meta">{#if it.brand}{#if it.shop}<span class="sr-only">{t('food.shop')}</span><ShopMark />{/if}<span class="br" data-brand>{it.brand}</span>{#if it.ended || gl}{' · '}{/if}{/if}{#if it.ended}<span data-food-ended>{t('food.kal.ended')}</span>{#if gl}{' · '}{/if}{/if}{#if gl}<span class="gl" data-gloss>{gl}</span>{/if}{#if vs.length}{#if gl || it.brand || it.ended}{'\u3000'}{/if}{@render states(it, vs)}{:else if solo}{#if ok}{@render verified(ok)}{:else}{'\u00a0'}{/if}{/if}</small>
    <span class="kc"><b class="money">{kcalText(p.kcal)}</b><small>{p.label}</small></span>
  {/snippet}
  {@render row({ key: `f:${it.id}`, data: { 'data-item': it.id, 'data-per100': it.kcal }, name: it.name, item: () => it, pick: () => onpick(it),
    quick: onquick && (() => onquick(it)) }, cells)}
{/snippet}

{#snippet catalog()}
  {#if failed}
    <LoadError offline={!navigator.onLine} onretry={() => tries++} data-food-fail />
    {@render recentRows()}
  {:else if !db}
    <p class="note" role="status"><Phrases text={t('food.loading')} /></p>
  {:else if !results.length}
    {#if pending}
      <p class="note" role="status" data-food-pending><Phrases text={t('food.pending')} /></p>
    {:else if nothing}
      <section class="card none" data-food-none>
        <p class="note" role="status"><Phrases text={t(oncreate ? 'food.noneMake' : 'food.none', { q: q.trim() })} /></p>
        {#if oncreate}
          <button type="button" class="btn small make" data-sfx="page" data-custom-make onclick={() => oncreate(q.trim())}>{@render plus()}{t('food.my.make')}</button>
        {/if}
        <!-- (eating out, the kcal all that's known: カロリーだけ記録, the query its name) -->
        {#if onquicknew}<button type="button" class="btn paper small make" data-sfx="page" data-quick-new onclick={() => onquicknew(undefined, q.trim())}>{@render bolt()}{t('food.quick.make')}</button>{/if}
      </section>
      {#if near.length}
        <h3 class="lh">{t('food.near')}</h3>
        <ul class="list" data-food-near>{#each near as it (it.id)}{@render food(it)}{/each}</ul>
      {/if}
    {/if}
  {:else}
    <!-- (under マイレシピ / マイ食品: its own heading, so the catalog's rows don't read as more of mine) -->
    {#if myRecipes.length || myFoods.length}<h3 class="lh" data-food-found>{t('food.found')}</h3>{/if}
    <ul class="list" data-food-results>
      {#each results.slice(0, drawn) as it (it.id)}
        {@render food(it)}
      {/each}
    </ul>
    {#if results.length > drawn}<div class="more" use:rest aria-hidden="true"></div>{/if}
    {#if pending}<p class="note" role="status" data-food-pending><Phrases text={t('food.pendingMore')} /></p>{/if}
  {/if}
{/snippet}

<style>
  /* one column no wider than the sheet: WebKit's text field is ~20 characters wide by itself (its min-content), which
     an auto track would grow to, pushing the box and the rows off the right edge */
  .search { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding-bottom: 8px; }
  .box {
    position: sticky; top: -6px; z-index: 2; display: flex; align-items: center; gap: 6px; margin: 0; min-height: var(--hit);
    padding: 0 6px 0 12px; border-radius: var(--r-pill); background: var(--ctl); box-shadow: var(--sh-ctl);
  }
  .glass { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--text-soft); stroke-width: 2.6; stroke-linecap: round; }
  input {
    flex: 1; min-width: 0; height: var(--hit); border: 0; padding: 0; background: transparent; color: var(--text);
    font: 700 var(--fs-input)/1 var(--font-ui); outline: none; appearance: none; -webkit-appearance: none;
  }
  input::-webkit-search-cancel-button { display: none; }
  input::placeholder { color: color-mix(in srgb, var(--text-soft) 70%, transparent); font-weight: 500; }
  /* the field's clear or the barcode (the app's NavButton tool) inside the pill's right end, 4px clear of the field's
     outline (and its focus ring) */
  .x { display: flex; margin-right: -2px; }
  /* the shop chips: ChipRow's line, its sides at the field's */
  .shops { margin: -6px -12px; min-width: 0; }
  .slot { height: var(--hit); }
  .sl { flex: none; margin-right: 2px; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); }
  .lh { margin: 4px 2px 0; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .it {
    appearance: none; border: 0; cursor: pointer; width: 100%; text-align: left; font: inherit; color: var(--text);
    display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: 'nm kc' 'meta kc'; align-items: center;
    column-gap: 10px; row-gap: 3px; padding: 10px 14px; min-height: var(--row-obj);
  }
  /* with a thumbnail: it spans both lines at the left, 4px into the padding above and below (the row as tall) */
  .it.tt { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'th nm kc' 'th meta kc'; padding-left: 10px; }
  .tt .nm { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; } /* the whole name on its amount (three lines: a name breaks only at its brackets, Phrases) */
  .tt > :global([data-thumb]) { grid-area: th; margin: -4px 2px -4px 0; }
  .it:active { transform: translateY(2px); }
  .nm { grid-area: nm; font-weight: 700; font-size: var(--fs-body); overflow-wrap: anywhere; }
  .ok {
    display: inline-block; margin-left: 6px; padding: 2px 6px; border-radius: var(--r-pill); vertical-align: 1px;
    font: 700 var(--fs-xs)/1.1 var(--font-num); font-style: normal; color: var(--c-ink); background: color-mix(in srgb, var(--c-mint) 70%, var(--c-cream));
  }
  .meta .ok { margin-left: 0; }
  .ok.short { padding: 2px 5px; }
  .meta { grid-area: meta; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); overflow-wrap: anywhere; }
  .br, .meta > :global([data-shop]) { color: var(--text); }
  /* the shown state a chip within the line (inline padding: the row no taller), the others faded */
  .sts { white-space: nowrap; }
  .sts > * + * { margin-left: 6px; }
  .sts b { padding: 1px 7px; border-radius: var(--r-pill); color: var(--c-ink); background: color-mix(in srgb, var(--c-yuzu) 75%, var(--c-cream)); }
  .sts .st { font-weight: 500; opacity: .8; }
  /* the everyday name: one line, cut short (the row keeps its two lines) */
  .meta:has(.gl) { display: flex; min-width: 0; white-space: pre; }
  .gl, .meta:has(.gl) .br { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta:has(.gl) > :not(.gl, .br) { flex: none; }
  .kc { grid-area: kc; display: grid; justify-items: end; gap: 3px; font-size: var(--fs-body); white-space: nowrap; }
  .kc small { font-size: var(--fs-xs); font-weight: 700; color: var(--text-soft); max-width: 12em; overflow: hidden; text-overflow: ellipsis; }
  /* 最近's heading and the つくる chips on one line (theme.css .chip: 36 px drawn, 44 px to tap) */
  .rh { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; margin-bottom: -2px; }
  .rh .lh { margin: 0 2px; }
  .new { display: flex; gap: 6px; }
  .make { margin: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
  .new .make { gap: 3px; padding: 0 10px; white-space: nowrap; }
  .make svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
  .new .make svg { width: 14px; height: 14px; }
  /* a row with its own ＋ beside it (FoodMeal's ＋ object) */
  .rw { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
  /* a row opened in place: its card under the row and its ＋, the row's width; the row says so (its edge) */
  li > :global(.ex) { grid-column: 1 / -1; margin-top: 8px; }
  .rw > :global(.ex) { margin-top: 0; }
  .it[aria-expanded='true'] { box-shadow: inset 0 0 0 2px var(--c-edge), var(--sh-lip); }
  /* open, the controls under it say the state, amount and kcal: the row's own (its default, as I had it) step aside */
  .it[aria-expanded='true'] .sts { visibility: hidden; }
  .it[aria-expanded='true'] > .kc:not(.lk) { display: none; }
  .it[aria-expanded='true'] .as { display: none; }
  .qa {
    appearance: none; border: 0; cursor: pointer; width: var(--hit); height: var(--hit); border-radius: var(--r-btn); flex: none;
    display: grid; place-items: center; background: var(--c-card); color: var(--c-ink); box-shadow: var(--sh-obj); margin-bottom: var(--lip-h);
  }
  /* (its room kept: the row doesn't widen under the finger) */
  .qa.off { visibility: hidden; }
  .qa:active { transform: translateY(2px); box-shadow: var(--sh-obj-press); }
  .qa svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; }
  /* this trip's foods: a meal card's rows, each with ✕; おわり at the header's end */
  .added { display: grid; gap: 2px; padding: 8px 14px; }
  .added header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: var(--hit); }
  .added h3 { margin: 0; font-size: var(--fs-body); font-weight: 700; }
  .added header .btn { margin: 0 0 var(--lip-h); }
  .added ul { list-style: none; margin: 0; padding: 0; }
  .added li {
    display: grid; grid-template-columns: minmax(0, 1fr) auto auto; grid-template-areas: 'nm kc un' 'meta kc un'; align-items: center;
    column-gap: 10px; min-height: var(--row-obj); padding: 4px 0 4px 2px;
  }
  .added li + li { border-top: 1.5px dashed var(--stitch); }
  .added .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* its amount a small dropdown (Pick's compact: 34 px drawn in the 44 px hit), at the line's start, iOS's own picker */
  .added .pk { display: flex; min-width: 0; margin: -4px 0 -6px -6px; color: var(--text); }
  .un { grid-area: un; display: flex; margin-right: -10px; }
  /* a field's own small button (clear the field, take one of this trip's back): the glyph alone in its 44px target,
     soft ink; the field's clear a small soft disc, as iOS's (never the title bar's ✕ disc: that closes the sheet) */
  .fb {
    appearance: none; border: 0; background: none; cursor: pointer; width: var(--hit); height: var(--hit); flex: none;
    display: grid; place-items: center; color: var(--text-soft); border-radius: var(--r-pill); -webkit-tap-highlight-color: transparent;
  }
  .fb:active { color: var(--text); }
  .fb:focus-visible { outline: 3px solid var(--focus); outline-offset: -6px; }
  .fb.clr :global(svg) { width: 22px; height: 22px; padding: 4px; box-sizing: border-box; border-radius: 50%; color: var(--surface); background: var(--text-soft); }
  .none { display: grid; gap: 8px; padding: 12px 14px; }
  .none .note { margin: 0 2px; }
  .more { height: 1px; }
  .note { margin: 4px 2px; font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); line-height: var(--lh); }
</style>
