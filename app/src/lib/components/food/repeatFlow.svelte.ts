// いつもの and 最新の値 (Food.svelte's repeat level and the day's links, fresh.ts): a meal's repeat started, changed or
// stopped; a recipe's ingredients as it logs now; my entries re-snapshotted (the day's 「最新の値にする」, an editor's
// 以前の記録にも反映する); each live いつもの of mine updated by itself once its foods are in, or offered by hand.
import { untrack } from 'svelte';
import { MEALS, type FoodCustom, type FoodEntry, type FoodRepeat as Repeat, type Meal, type RepeatItem } from '#lib/contract/food.ts';
import { itemById, type FoodDb } from '#lib/food/index.ts';
import { foodEntries, recipeView, repeats, type FoodDay, type Recipe } from '#lib/model/food.ts';
import { refreshFood, refreshRepeat, resumeRepeat, startRepeat, stopRepeat, updateRepeat } from '#lib/store/meals.ts';
import { week } from '#lib/store/week.svelte.ts';
import { count } from '#lib/sync/log.ts';
import { t } from '#lib/i18n/index.ts';
import type { LocalDate, Who } from '#lib/types.ts';
import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
import { foodDb, foodDbSoon, held } from './dbHold.svelte.ts';
import { customErrors, customOf } from './drafts.ts';
import { freshChange, latestFood, pastFresh, repeatPlan, resolveItems, shardsFor, type Fresh, type FreshChange, type Stamp } from './fresh.ts';
import { isK, type FoodLevels, type LevelOf } from './levels.ts';
import { mealName, said, undoable } from './logFlow.svelte.ts';
import type { CustomFlow } from './customFlow.svelte.ts';
import type { RecipeFlow } from './recipeFlow.svelte.ts';
import { autoNote, dismissNote, noteAuto } from './repNote.ts';

/** What いつもの and 最新の値 need of the meal log (Food.svelte). */
export interface RepeatEnv {
  levels: FoodLevels;
  /** The sheet open (kept mounted between openings). */
  open(): boolean;
  me(): Who;
  date(): LocalDate;
  today(): LocalDate;
  /** My own day, up to today. */
  mine(): boolean;
  /** The day shown, whoever's. */
  day(): FoodDay | null;
  /** Bumped as the catalogue takes more in (its products, a shard): what reads it reads this too. */
  rev(): number;
  /** The recipes as kept (their ingredients as last saved), and as shown and logged (resolved). */
  kept(): readonly Recipe[];
  recipes(): readonly Recipe[];
  customs(): readonly FoodCustom[];
  /** The recipe and custom food editors (the past switch reads their drafts). */
  rf(): RecipeFlow;
  cf(): CustomFlow;
}

export class RepeatFlow {
  readonly #e: RepeatEnv;
  /** The repeats looked at this session (their link waits for it). */
  #looked = $state.raw<ReadonlySet<string>>(new Set());
  /** (a note made or tapped away: the rows read repNote.ts again) */
  #noteRev = $state(0);
  /** The editor (a saved one, anyone's; the entries it changes are mine alone) the past switch is on for,
   *  `custom:<id>` / `recipe:<id>`; null: off. */
  #pastFor = $state<string | null>(null);

  constructor(env: RepeatEnv) {
    this.#e = env;
    $effect(() => {
      const k = this.#editing;
      untrack(() => void (this.#pastFor !== k && (this.#pastFor = null)));
    });
    // ---- いつもの's own update (fresh.ts repeatPlan; the user and the team, 2026-11-20): on its owner's phone (a repeat
    // is its owner's: mine, the guest's on its own), ごはん open and the rows the record's (week.current, online), each
    // live repeat of mine is looked at once its foods are in (the catalogue's, a chain menu's id shard, a barcode-only
    // product's shard; a recipe's ingredients too): the changes known to be newer than its snapshot, none too big, are
    // taken from today on (store/meals.ts refreshRepeat), said once on its row (repNote.ts). Once a session a repeat; a
    // change left (too big, of unknown time, a food not in) is the link's (repFresh), offered only once it was looked at.
    $effect(() => {
      if (!env.open() || !week.model || !week.current || week.offline || !env.today()) return;
      const live = MEALS.map((k) => this.liveRepeat(k)).filter((r): r is Repeat => !!r && !this.#looked.has(r.id));
      if (!live.length) return;
      const ids = live.flatMap((r) => this.#repeatIds(r));
      const db = held.db;
      if (ids.length && !db) return foodDbSoon();
      let alive = true;
      void (async () => {
        if (db && ids.length) await Promise.all([db.wantIds(ids).catch(() => {}), shardsFor(db, ids).catch(() => false)]);
        if (alive && db === held.db) untrack(() => live.forEach((r) => this.#lookAt(r, db)));
      })();
      return () => void (alive = false);
    });
  }

  /** My repeat of a meal still going (the one to manage; an ended one only fills its days). */
  liveRepeat(k: Meal): Repeat | null {
    const m = week.model, today = this.#e.today();
    return m ? (repeats(m.state, this.#e.me()).find((r) => r.m === k && (!r.to || r.to > today)) ?? null) : null;
  }
  #home(): void {
    this.#e.levels.backTo(0);
  }
  start(meal: Meal, w: number): void {
    if (startRepeat({ meal, date: this.#e.date(), w }).ok) said('food.rep.started', { meal: mealName(meal) });
    this.#home();
  }
  days(id: string, w: number): void {
    if (updateRepeat(id, { w }).ok) said('food.rep.daysSaved');
    this.#home();
  }
  fromDay(id: string): void {
    if (updateRepeat(id, { itemsFromDate: this.#e.date() }).ok) said('food.rep.fromDaySaved');
    this.#home();
  }
  /** いつものをやめる, at once: its banner's 取り消す starts it again from tomorrow, as it was (resumeRepeat). */
  stop(r: Repeat): void {
    if (stopRepeat(r.id).ok) {
      count('act:food.rep.stop');
      undoable('food.rep.stopped', { meal: mealName(r.m) }, () => void resumeRepeat(r));
    }
    this.#home();
  }

  /** A recipe's ingredients as it is logged now: the catalogue and what they need fetched first (so both phones log the
   *  same values), then resolved; as kept when it won't load. */
  async resolveForLog(id: string): Promise<RepeatItem[] | undefined> {
    const r = this.#e.kept().find((x) => x.id === id);
    if (!r) return undefined;
    const ids = r.it.map((x) => x.f.id);
    const db = ids.some((id) => !id.startsWith('custom:')) ? await foodDb().catch(() => null) : held.db;
    if (db) await Promise.all([db.wantIds(ids).catch(() => {}), shardsFor(db, ids).catch(() => false)]);
    return resolveItems(r.it, { db: db ?? null, recipes: [], customs: this.#e.customs() }).it;
  }

  /** My day's real entries whose food changed since they were logged (a いつもの's: its repeat's, below), each with its
   *  food as it is now (and its grams): the day's one 「この日の記録を最新の値にする（n件）」. */
  readonly dayFresh = $derived.by(() => {
    const e = this.#e;
    void e.rev();
    const day = e.day();
    if (!e.mine() || !day) return [];
    const src = { db: held.db, recipes: e.recipes(), customs: e.customs() };
    return day.entries.flatMap((x) => {
      const f = x.rep ? null : latestFood(x, src);
      return f ? [{ e: x, x: f }] : [];
    });
  });
  /** The day's link: its entries as they are now. */
  freshDay(): void {
    this.#apply(this.dayFresh, 'food.fresh.dayDone', 'act:food.fresh.day');
  }
  /** Entries re-snapshotted (store/meals.ts refreshFood, an ordinary edit of mine each), one banner saying how many,
   *  its 取り消す putting each back as it was. */
  #apply(list: readonly { e: FoodEntry; x: Fresh }[], key: string, act: string): void {
    const was = list.map(({ e }) => ({ id: e.id, f: e.f, g: e.g }));
    const n = list.filter(({ e, x }) => refreshFood(e.id, x.f, x.g).ok).length;
    if (!n) return;
    count(act);
    toasts.show(t(key, { n: String(n) }), UNDO_MS, {
      low: true, reaction: 'pleased', action: { label: t('common.undo'), run: () => was.forEach((w) => refreshFood(w.id, w.f, w.g)) }
    });
  }

  // ---- 以前の記録にも反映する: saving a マイ食品 or recipe (anyone's: everyone edits them), its switch (off each time)
  // re-snapshots my entries of it whose values the edit changes (fresh.ts pastFresh), all days.
  readonly #editing = $derived.by(() => {
    const lv = this.#e.levels;
    const c = lv.find(isK('custom')) as LevelOf<'custom'> | undefined, r = lv.find(isK('recipe')) as LevelOf<'recipe'> | undefined;
    const l = c ?? r;
    return l?.id ? `${c ? 'custom' : 'recipe'}:${l.id}` : null;
  });
  /** My entries the editor's draft, saved, would change. */
  readonly #pastOf = $derived.by(() => {
    const e = this.#e, editing = this.#editing, m = week.model, top = e.levels.top;
    void e.rev();
    if (!editing || !m || (top?.k !== 'custom' && top?.k !== 'recipe')) return [];
    const me = e.me(), mineReal = foodEntries(m.state, me), db = held.db;
    const id = editing.slice(editing.indexOf(':') + 1);
    if (top.k === 'custom') {
      const cf = e.cf();
      if (cf.clean || customErrors(cf.draft).size) return [];
      const c = { ...customOf(cf.draft), id, at: 0, who: me };
      return pastFresh(mineReal, editing, { db, recipes: [], customs: [c] });
    }
    const rf = e.rf(), d = rf.draft;
    if (rf.clean || !d.n.trim() || !d.it.length) return [];
    const r = { id, n: d.n.trim(), sv: d.sv, it: resolveItems(d.it, { db, recipes: [], customs: e.customs() }).it, cw: d.cw };
    return pastFresh(mineReal, editing, { db, recipes: [r], customs: e.customs() });
  });
  /** The editor's switch: how many entries, whether on, and its toggle (null: none it would change). */
  readonly pastBox = $derived.by(() => {
    const editing = this.#editing, n = this.#pastOf.length;
    return n && editing ? { n, on: this.#pastFor === editing, toggle: () => (this.#pastFor = this.#pastFor === editing ? null : editing) } : null;
  });
  /** An editor's 保存 (`save`: true when saved), then, the switch on, my entries of it as saved. */
  saveWithPast(save: () => boolean): void {
    const list = this.#pastFor && this.#pastFor === this.#editing ? this.#pastOf : [];
    if (save() && list.length) this.#apply(list, 'food.fresh.pastDone', 'act:food.fresh.past');
    this.#pastFor = null;
  }

  /** When each food of an id took its values (fresh.ts Stamp): the catalogue's shipping (index.json `at`) for its
   *  items, a custom food's last edit, a recipe's latest of its own and its ingredients'. */
  #stampOf(db: FoodDb | null): Stamp {
    const kept = this.#e.kept(), customs = this.#e.customs();
    const one = (id: string, inRecipe: boolean): number | null => {
      if (id.startsWith('custom:')) return customs.find((c) => `custom:${c.id}` === id)?.at ?? null;
      if (id.startsWith('recipe:')) {
        const r = inRecipe ? undefined : kept.find((x) => `recipe:${x.id}` === id);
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
  #repeatIds(r: Repeat): string[] {
    const kept = this.#e.kept();
    return r.it.flatMap((x) => {
      const rc = x.f.id.startsWith('recipe:') ? kept.find((y) => `recipe:${y.id}` === x.f.id) : undefined;
      return rc ? rc.it.map((y) => y.f.id) : [x.f.id];
    }).filter((id) => !/^(recipe|custom):/.test(id));
  }
  #lookAt(r: Repeat, db: FoodDb | null): void {
    this.#looked = new Set([...this.#looked, r.id]);
    const src = { db, recipes: this.#e.kept().map((x) => this.#recipeNow(x, db)), customs: this.#e.customs() };
    const plan = repeatPlan(r, src, this.#stampOf(db));
    if (!plan.auto) return;
    const res = refreshRepeat(r.id, plan.auto, plan.id);
    if (!res.ok || !res.id || !res.from) return;
    noteAuto(res.id, this.#e.today(), res.from);
    this.#noteRev++;
    count('act:food.rep.auto');
  }
  /** A recipe as it is used now (resolveItems), by catalogue `db`. */
  #recipeNow(r: Recipe, db: FoodDb | null): Recipe {
    const x = resolveItems(r.it, { db, recipes: [], customs: this.#e.customs() });
    return x.auto ? recipeView(r, x.it) : r;
  }
  /** On my day from today on, a meal's live いつもの with changes not taken by itself (too big: a data fix gone wrong;
   *  of unknown time; a food not in): its link's words (by the first changed item's kind), what changes most
   *  (freshChange), and the update by hand (it ends yesterday and starts again today: store/meals.ts refreshRepeat). */
  readonly repFresh = $derived.by(() => {
    const e = this.#e;
    void e.rev();
    const out = new Map<Meal, { key: string; change: FreshChange | null; run: () => void }>();
    if (!e.mine() || !week.model || e.date() < e.today()) return out;
    const src = { db: held.db, recipes: e.recipes(), customs: e.customs() };
    const stamp = this.#stampOf(held.db);
    for (const k of MEALS) {
      const r = this.liveRepeat(k);
      const it = r && this.#looked.has(r.id) ? repeatPlan(r, src, stamp).ask : null;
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
  noteOf(k: Meal) {
    void this.#noteRev;
    const today = this.#e.today();
    const r = this.#e.mine() && this.#e.date() >= today ? this.liveRepeat(k) : null;
    const from = r ? autoNote(r.id, today) : null;
    return r && from ? { from, dismiss: () => void (dismissNote(r.id, today), this.#noteRev++) } : null;
  }
}
