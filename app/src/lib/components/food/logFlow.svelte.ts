// A meal's logging (Food.svelte's search, amount and quick levels, the day's entries): what a pick logs as, a trip's
// several foods from one search (each listed at its top), an entry's amount (ほぞん / けす), クイック, the meals' copies
// and one-tap adds; and the sheet's banners (said, undoable) every flow shows.
import { flushSync } from 'svelte';
import { customSnap, newFoodId, withHalf, type FoodCustom, type FoodEntry, type FoodSnap, type Meal } from '#lib/contract/food.ts';
import { itemById, itemsKcal, portionsOf, toSnap, type Item } from '#lib/food/index.ts';
import { QUICK_GENERIC, QUICK_KINDS, quickKinds, usualOf, type QuickKind } from '#lib/food/quick.ts';
import { formatNum, t } from '#lib/i18n/index.ts';
import { copySources, foodEntries, type CopySource } from '#lib/model/food.ts';
import { cue } from '#lib/sound/cues.ts';
import { copyMeal, detachDay, editFood, logCustom, logFood, removeFood } from '#lib/store/meals.ts';
import { week } from '#lib/store/week.svelte.ts';
import { count } from '#lib/sync/log.ts';
import type { LocalDate, Who } from '#lib/types.ts';
import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
import { foodDb, held } from './dbHold.svelte.ts';
import { quickDraft, quickSnap, customItem, type CustomDraft } from './drafts.ts';
import { inState, itemOf, loggedCat } from './foodUi.ts';
import { isK, newKept, type FoodLevels, type Level, type LevelOf, type Picked } from './levels.ts';
import { portionLabel, servingOnly } from './portions.ts';

export const mealName = (k: string): string => t(`food.meal.${k}`);
/** The banner's words for an entry added to a meal: `said(...addedTo(meal))`. */
export const addedTo = (meal: string): [string, Record<string, string>] => ['food.added', { meal: mealName(meal) }];
/** A confirmation inside the sheet: short, docked low (never over the level it lands on); `sad`: no pleased reaction. */
export const said = (key: string, vars: Record<string, string> = {}, sad = false): void =>
  toasts.show(t(key, vars), 2200, { low: true, ...(sad ? {} : { reaction: 'pleased' }) });
/** A removal's banner (low, as the sheet's others), its 取り消す running `run`. */
export function undoable(key: string, vars: Record<string, string>, run: () => void): void {
  cue('undo');
  toasts.show(t(key, vars), UNDO_MS, { low: true, action: { label: t('common.undo'), run } });
}

/** What logging needs of the meal log (Food.svelte). */
export interface LogEnv {
  levels: FoodLevels;
  /** This phone's person. */
  me(): Who;
  /** The day shown, and today. */
  date(): LocalDate;
  today(): LocalDate;
  /** My own day, up to today (＋ and the entries take taps). */
  mine(): boolean;
  /** Whose days show, me first (the copies' sources), and their names. */
  order(): readonly Who[];
  names(): Record<Who, string>;
  /** My entries, every day. */
  entries(): readonly FoodEntry[];
  /** The day's entries of a meal. */
  meal(k: Meal): FoodEntry[];
  customs(): readonly FoodCustom[];
  /** The levels' element (their fields focused in the tap). */
  root(): HTMLElement | undefined;
}

/** How a new entry came (the log's `act:food.add.<how>`, never what): a custom food's or else by the way it was
 *  picked: a catalog row's ＋ (`row`), opened in place (`open`), the amount level (`amount`), さいきん's (`recent`). */
const addedVia = (p: Picked, how: 'row' | 'open' | 'amount' | 'recent') => count(`act:food.add.${p.cid ? 'custom' : how}`);
/** A snapshot as logged, picked by another portion (`u`). */
function withU(f: FoodSnap, u: string | null): FoodSnap {
  const { u: _, ...rest } = f;
  return u ? { ...rest, u } : rest;
}

export class LogFlow {
  /** A past day of mine I've added to or changed this opening (a meal's ＋, an entry's amount): it is being logged, so
   *  its meals' one-tap adds show (quickOf), as today's do; looked back at only, they don't. */
  logging = $state<LocalDate | null>(null);
  // ---- クイック: one entry of kcal (and what else is known), no food saved (drafts.ts quickSnap: an `sv` snapshot)
  qdraft = $state<CustomDraft>(quickDraft());
  /** The quick form as it opened: changed, leaving it (its ‹, the sheet's ✕, backdrop or Esc) asks first. */
  #qstarted = '';
  readonly #e: LogEnv;
  /** My usual of each kind (null: none, the generic's): lib/food/quick.ts. */
  readonly usuals = $derived.by(() => {
    const today = this.#e.today(), mine = this.#e.entries();
    return Object.fromEntries(QUICK_KINDS.map((k) => [k, today ? usualOf(mine, k, this.#catKnown, today) : null])) as Record<QuickKind, ReturnType<typeof usualOf>>;
  });
  /** The one-tap adds waiting for the catalog (`meal:kind`): a second tap meanwhile logs nothing more. */
  readonly #quickBusy = new Set<string>();

  constructor(env: LogEnv) {
    this.#e = env;
  }

  get quickChanged(): boolean {
    return this.#e.levels.has(isK('quick')) && JSON.stringify(this.qdraft) !== this.#qstarted;
  }
  #home(): void {
    this.#e.levels.backTo(0);
  }
  /** A field of the level just shown focused in this same tap (iOS raises the keyboard only for a focus inside the gesture). */
  focus(sel: string): void {
    flushSync();
    this.#e.root()?.querySelector<HTMLInputElement>(sel)?.focus({ preventScroll: true });
  }
  /** The search's field focused in the tap. */
  focusQ(): void {
    this.focus('[data-food-q]');
  }
  /** ＋: the search, its field focused in this same tap. */
  openSearch(meal: Meal): void {
    this.logging = this.#e.date();
    this.#e.levels.go({ k: 'search', meal, added: [], s: newKept() }, `[data-add="${meal}"]`);
    this.focusQ();
  }
  /** A new entry logged from a meal's search (`id`; none: it failed): back to that search, the entry listed at its top
   *  and its field focused in the same tap (the keyboard up for the next food); from anywhere else, the day. */
  logged(id: string | undefined): void {
    const lv = this.#e.levels;
    const i = lv.stack.findIndex((l) => l.k === 'search');
    const l = lv.stack[i];
    if (!l || l.k !== 'search') return this.#home();
    if (id) l.added = [...l.added, id];
    l.s = newKept();
    lv.backTo(i + 1, false);
    this.focusQ();
  }
  /** This trip's entries, in the order added (one taken back is gone). */
  addedOf(ids: readonly string[]): FoodEntry[] {
    const mine = this.#e.entries();
    return ids.map((id) => mine.find((e) => e.id === id)).filter((e): e is FoodEntry => !!e);
  }
  /** A row's own ＋ (one tap, no amount): its default portion, or a recent one's amount as I had it (さいきん's: `f`). */
  quick(item: Item, meal: Meal, g?: number, u?: string, f?: FoodSnap): void {
    const { p, gg, uu } = this.asItComes(item, g, u, f);
    this.#tripLog(p, meal, gg, uu, f ? 'recent' : 'row');
  }
  /** A picked food logged as a new entry of mine (a custom food still there afresh, by logCustom). */
  #logPicked(p: Picked, meal: Meal, g: number, u: string | null, half = false) {
    const d = this.#e.date();
    return p.cid ? logCustom({ customId: p.cid, d, m: meal, g, u: u ?? undefined, half }) : logFood({ d, m: meal, g, f: withHalf(this.snapOf(p, u), half) });
  }
  /** Logged from the search itself (a row's ＋, a row opened in place): its banner, and on this trip's list. */
  #tripLog(p: Picked, meal: Meal, g: number, u: string | null, how: 'row' | 'open' | 'recent'): void {
    const r = this.#logPicked(p, meal, g, u);
    if (r.ok && r.id) {
      addedVia(p, how);
      said(...addedTo(meal));
      this.#onTrip(r.id);
    }
  }
  /** A new entry on the open search's trip list. */
  #onTrip(id: string): void {
    const l = this.#e.levels.top;
    if (l?.k === 'search') l.added = [...l.added, id];
  }
  /** A food row of a meal's search opened in place (FoodOpen): what it logs as, its 追加 (the state set kept: `v.item`),
   *  and くわしく (the amount level at what was set). */
  inlineOf(meal: Meal) {
    return {
      of: (item: Item, f?: FoodSnap) => {
        const p = this.pickOf(item, f);
        return { item: p.item, serving: !!p.sv, swap: !(p.cid || p.snap) };
      },
      add: (item: Item, f: FoodSnap | undefined, v: { item: Item; g: number; u: string | null }) =>
        this.#tripLog({ ...this.pickOf(item, f), item: v.item }, meal, v.g, v.u, f ? 'recent' : 'open'),
      more: (item: Item, f: FoodSnap | undefined, v: { item: Item; g: number; u: string | null }) =>
        this.#e.levels.go({ k: 'amount', meal, ...this.pickOf(item, f), item: v.item, g0: v.g, u0: v.u ?? undefined }, '[data-food-open-more]')
    };
  }
  /** A food as a row's ＋ takes it: its default portion (a serving's for one with no weight), or a recent one's amount. */
  asItComes(item: Item, g?: number, u?: string, f?: FoodSnap): { p: Picked; gg: number; uu: string | null } {
    const p = this.pickOf(item, f);
    const d = g === undefined ? portionsOf(p.item)[0] : null;
    return { p, gg: d ? d.g : g!, uu: d ? portionLabel(d, 1) : (u ?? null) };
  }
  /** The quick form, its kcal field focused in the tap (`k`: a kcal typed in the search; `name`: a query nothing
   *  matched, its カロリーだけ記録). */
  openQuick(meal: Meal, k?: number, name = ''): void {
    this.qdraft = quickDraft(k === undefined ? '' : String(k), name);
    this.#qstarted = JSON.stringify(this.qdraft);
    this.#e.levels.go({ k: 'quick', meal }, k === undefined ? '[data-quick-new]' : '[data-quick-row]');
    this.focus('[data-custom-k]');
  }
  #logQuick(meal: Meal, d: CustomDraft) {
    return logFood({ d: this.#e.date(), m: meal, g: 100, f: quickSnap(d, newFoodId(Date.now(), 'q')) });
  }
  quickDone(l: LevelOf<'quick'>): void {
    const r = this.#logQuick(l.meal, this.qdraft);
    if (r.ok) said(...addedTo(l.meal)), count('act:food.add.quick');
    this.logged(r.id);
  }
  /** A kcal typed, its ＋: logged at once as クイック. */
  quickNow(meal: Meal, k: number): void {
    const r = this.#logQuick(meal, quickDraft(String(k)));
    if (r.ok && r.id) {
      count('act:food.add.quick');
      said(...addedTo(meal));
      this.#onTrip(r.id);
    }
  }
  /** One of this trip's switched to another amount in place (its 「1個 ▾」): the ＋ took the default, this fixes it. */
  reamount(id: string, g: number, u: string | null): void {
    if (editFood(id, { g, u }).ok) cue('tick'), count('act:food.trip.amount');
  }
  /** ✕ on one of this trip's: removed (it was only just logged; no とりけす). */
  unadd(id: string): void {
    if (removeFood(id).ok) cue('undo'), count('act:food.unadd');
  }
  add(item: Item, meal: Meal, g0?: number, u0?: string, f?: FoodSnap): void {
    this.#e.levels.go({ k: 'amount', meal, ...this.pickOf(item, f), g0, u0 });
  }
  /** A food picked (a catalog item, a recent entry's food `f`, a custom food as customItem): a custom food still there
   *  as it is now, logged by logCustom; else an `sv` snapshot kept as logged (its values per serving); a catalog item by
   *  the serving (`sv`: a chain menu's) as one. */
  pickOf(item: Item, f?: FoodSnap): Picked {
    const c = item.id.startsWith('custom:') ? this.#e.customs().find((x) => `custom:${x.id}` === item.id) : undefined;
    if (c) return { item: customItem(c), cid: c.id, sv: c.g === undefined };
    if (f && servingOnly(f)) return { item, sv: true, snap: f };
    const it = inState(held.db, item);
    return { item: it, sv: !!it.sv };
  }
  /** What a picked food logs as (portion label `u`): its custom food's snapshot now, its own, or the catalog item's. */
  snapOf(l: Picked, u: string | null): FoodSnap {
    const c = l.cid ? this.#e.customs().find((x) => x.id === l.cid) : undefined;
    return c ? customSnap(c, u ?? undefined) : l.snap ? withU(l.snap, u) : toSnap(l.item, u ?? undefined);
  }
  /** An entry of mine → its amount at once, from its snapshot (its own portion); the catalog's portions swapped in
   *  when it comes. A いつもの's entry stays the repeat's until ほぞん / けす (real()). */
  edit(e: FoodEntry): void {
    if (this.#e.mine()) this.logging = this.#e.date();
    this.openSnap({ k: 'amount', meal: e.m, item: itemOf(e.f, held.db, e.g), sv: servingOnly(e.f), g0: e.g, u0: e.f.u, entry: e }, e, `[data-entry="${e.id}"]`);
  }
  /** An amount level for a logged snapshot, open at once; the catalog's item put in when it is in (if still open). */
  openSnap(l: Extract<Level, { item: Item }>, x: { g: number; f: FoodSnap }, focus: string): void {
    const levels = this.#e.levels;
    levels.go(l, focus);
    if (held.db) return;
    const lv = levels.top;
    foodDb().then((db) => {
      if (lv && 'item' in lv && levels.stack.includes(lv)) lv.item = itemOf(x.f, db, x.g);
    }, () => {});
  }
  /** The entry to change: a いつもの's leaves the repeat now (the day's items its own, in one go), the real one. */
  #real(v: FoodEntry): FoodEntry | null {
    if (!v.rep) return v;
    const id = detachDay(v.rep, this.#e.date())?.[v.id];
    const m = week.model;
    return (id && m && foodEntries(m.state, this.#e.me()).find((e) => e.id === id)) || null;
  }
  done(l: LevelOf<'amount'>, v: { m: Meal; g: number; u: string | null; half: boolean }): void {
    const e = l.entry && this.#real(l.entry);
    if (l.entry) {
      // another state of it picked (じょうたい): its food too
      const f = e && l.item.id !== e.f.id ? this.snapOf(l, v.u) : undefined;
      if (e && editFood(e.id, { m: v.m, g: v.g, u: v.u, half: v.half, ...(f ? { f } : {}) }).ok) said('food.saved'), count('act:food.edit');
      return this.#home();
    }
    const r = this.#logPicked(l, v.m, v.g, v.u, v.half);
    if (r.ok) said(...addedTo(v.m)), addedVia(l, 'amount');
    this.logged(r.id);
  }
  /** けす, one tap: its banner's とりけす logs it again (a removal is final: the same food, day, meal and grams). */
  remove(v: FoodEntry): void {
    const e = this.#real(v);
    if (e && removeFood(e.id).ok) {
      cue('undo');
      count('act:food.remove');
      toasts.show(t('food.removed', { name: e.f.n }), UNDO_MS, {
        action: { label: t('common.undo'), run: () => void logFood({ d: e.d, m: e.m, g: e.g, f: e.f }) }
      });
    }
    this.#home();
  }
  /** My meal's copies (きのうと おなじ, 〇〇と おなじ: model/food.ts copySources), on my day while it is empty. */
  copiesOf(meal: Meal) {
    const m = week.model, e = this.#e;
    if (!e.mine() || !m || e.meal(meal).length) return [];
    const me = e.me(), date = e.date(), names = e.names();
    return copySources(m.state, me, e.order(), date, meal).map((src) => ({
      key: src.who === me ? 'prev' : src.who,
      label: src.who !== me ? t('food.copy.of', { name: names[src.who] }) : t(date === e.today() ? 'food.copy.yesterday' : 'food.copy.prev'),
      meta: t('food.copy.meta', { n: src.items.length, k: formatNum(itemsKcal(src.items)) }),
      run: () => this.#copy(src, meal)
    }));
  }
  /** One tap: the meal's items new entries of mine, its banner's とりけす removing them again. */
  #copy(src: CopySource, meal: Meal): void {
    const r = copyMeal({ who: src.who, d: src.date, m: meal }, { d: this.#e.date(), m: meal });
    if (!r.ok) return;
    count('act:food.add.copy');
    toasts.show(t('food.copied', { meal: mealName(meal), n: r.ids.length }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => r.ids.forEach((id) => removeFood(id)) }
    });
  }
  // ---- one tap (lib/food/quick.ts): a meal's 「＋飲み物」 etc. on my day, my usual of the kind (else its generic)
  /** A food's category as known now: the catalog's, else as this phone remembers it (by its name when neither). */
  readonly #catKnown = (id: string) => loggedCat(held.db, id);
  /** A meal's one-tap adds, on my day while I log it (today; a past day once I've added to or changed it: `logging`;
   *  never a day only looked back at, nor anyone else's): a meal with entries (what goes with it: on its protein chip's
   *  line), and おやつ always (its 間食; empty, a row at its foot: the last card, so no meal's ＋ moves down, food.spec's
   *  every ＋ on screen), less a kind the meal already holds (a drink logged: no 「＋飲み物」). The chip a short word
   *  (「油」), its label the kind in full and what a tap logs. */
  quickOf(meal: Meal) {
    const e = this.#e, today = e.today(), date = e.date();
    if (!e.mine() || !today || (date !== today && this.logging !== date) || (meal !== 's' && !e.meal(meal).length)) return [];
    return quickKinds(meal, e.entries(), this.#catKnown, today, e.meal(meal)).map((kind) => {
      const aria = t('food.oneTap.aria', { kind: t(`food.oneTap.kind.${kind}`), name: this.usuals[kind]?.f.n ?? QUICK_GENERIC[kind].n });
      return { kind, word: t(`food.oneTap.chip.${kind}`), aria, run: () => void this.#quickAdd(meal, kind) };
    });
  }
  /** One tap: a new entry of mine, its banner's 取り消す removing it again. On the day shown at the tap (a cold catalog
   *  is awaited: the day may change meanwhile). */
  async #quickAdd(meal: Meal, kind: QuickKind): Promise<void> {
    const d = this.#e.date(), busy = `${meal}:${kind}`;
    if (this.#quickBusy.has(busy)) return;
    this.#quickBusy.add(busy);
    const u = await Promise.resolve(this.usuals[kind] ?? genericOf(kind)).finally(() => this.#quickBusy.delete(busy));
    const r = u ? logFood({ d, m: meal, g: u.g, f: u.f }) : null;
    if (!u || !r?.ok || !r.id) return;
    const id = r.id;
    count('act:food.add.tap');
    toasts.show(t('food.oneTap.added', { name: u.f.n, meal: mealName(meal) }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => void removeFood(id) }
    });
  }
}

/** The kind's generic as a new entry would log it (the catalog's item, at its portion). */
async function genericOf(kind: QuickKind): Promise<{ f: FoodSnap; g: number } | null> {
  const q = QUICK_GENERIC[kind];
  const it = itemById(held.db ?? (await foodDb().catch(() => null)), q.id);
  return it ? { f: toSnap(it, q.u), g: it.portions?.find((p) => p.label === q.u)?.g ?? q.g } : null;
}
