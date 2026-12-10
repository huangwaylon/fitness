// The rules of the record shared by its writers (docs/backend.md#events): what an `event` must look like to be
// accepted (relay/src/store.ts checks it), and which events replace an earlier one (the
// store's slots: a tally and an island day per person and day, a cosmetic pref per person, a goal per person and
// Tokyo day, a board post, a meal entry, a repeat, a recipe and a custom food per id). Pure, over the contract only (relative imports), since the relay imports it from here (deps.test: the relay imports
// only contract/).
import { GOAL_FROM_KEY, isFind, isId, keysAre, isLocalDate, isSeasonLook, isWeatherMode, PREF_KEYS, type EventType } from './api.ts';
import { GOAL_IDS, GOALS, goalOfKey, goalPrefTaken } from './goals.ts';
import { isTally } from './tally.ts';
import { isIslandDay } from './island.ts';
import { decorOpOf } from './decor.ts';
import { tentFavsOk, tentOpOf } from './tent.ts';
import { layoutOpOf } from './layout.ts';
import { boardOpOf } from './board.ts';
import { isPackType, packOpOf, packSlot } from './pack.ts';
import { isWedType, wedOpOf, wedSlot } from './wedding.ts';
import { todoLegacy, todoOpOf, todoSlot } from './todo.ts';
import { hikeOpOf, hikeSlot, hikeTrkOf, hikeTrkSlot } from './hike.ts';
import { hikeStartOf, hikeStartSlot } from './hikeStart.ts';
import { hikeCoverOf, hikeCoverSlot, hikePicOf, hikePicSlot } from './hikePic.ts';
import { foodCustomOp, foodOp, foodRecipeOp, foodRepeatOp } from './food.ts';
import { rewardOf, shopRowOf } from './shop.ts';
import { AHEAD_MS } from './ops.ts';
import { listenOf } from './listen.ts';
import { eflagDoneOf, eflagOf } from './eflag.ts';
import { roomSaveOf, roomSaveSlot } from './roomSave.ts';
import { LIMITS, shopPrice } from './rules.ts';
import { isBirth, isSex } from './profile.ts';
import { lookPrefOk, lookPrefRead, savedLooksOk } from './look.ts';
import { menuHiddenOk, menuIdsOk, menuIdsRead } from './menu.ts';
import { localDateAt, nextDay } from './tokyo.ts';
import { farmOf } from './farm.ts';
import { CHECK_PAST_DAYS, checkOf, checkSlot } from './checks.ts';
import { finSlot, isFinType } from './finSlot.ts';
import type { LocalDate, ShopItemId, Who } from '../types.ts';

type Rec = Record<string, unknown>;

/**
 * Shape checks per event type: a spend as spendOf takes it (its price and `day` judged by the record's clock), a pref
 * value as the phones read it (prefTaken). Whether the wallet covers a spend stays the model's read-time rule
 * (`model/state.ts`), so the record stays a dumb log; a type without its case is refused.
 * `now`: the server's clock (a tally's or island day's date may not be after tomorrow). The record's whole check adds the
 * shop's prices and the shared money's ops: contract/shopCheck.ts validEvent.
 */
export function validEventData(type: string, d: Rec, now: number): boolean {
  // a trip's packing list, a person's tick or reset, a trip's private note (contract/pack.ts: its texts already clean,
  // its `at` not over a day past the record's)
  if (isPackType(type)) return packOpOf(type, d, now) !== null;
  // the wedding board (contract/wedding.ts: its texts already clean, its `at` not over a day past the record's, never
  // `imported` or a note's `was`: the admin's load's and the record's own)
  if (isWedType(type)) return wedOpOf(type, d, { now }) !== null;
  // やること's items (contract/todo.ts: its texts already clean, its `at` not over a day past the record's); an older
  // build's list op passes, to be acknowledged and dropped (todoLegacy: the record's book reads it as stale)
  if (type === 'todo') return todoOpOf(d, now) !== null || todoLegacy(d);
  // トレイル's own hikes and their tracks (contract/hike.ts: its texts already clean, its `at` not over a day past the
  // record's; a track's points in range)
  if (type === 'hike') return hikeOpOf(d, now) !== null;
  if (type === 'hike_trk') return hikeTrkOf(d) !== null;
  // a trail's start time moved, or back to its plan's (contract/hikeStart.ts)
  if (type === 'hike_start') return hikeStartOf(d) !== null;
  // a trail's photo added or taken away, its card's photo chosen (contract/hikePic.ts: its `at` not over a day past)
  if (type === 'hike_pic') return hikePicOf(d, now) !== null;
  if (type === 'hike_cover') return hikeCoverOf(d) !== null;
  // the shared money: the record's whole check's (contract/shopCheck.ts validEvent, finValid), so the money's rules
  // stay out of the phones' first load (this module is in it: eventSlot)
  if (isFinType(type)) return false;
  switch (type) {
    case 'spend':
      // (the four write-path shapes below: no other key, so nothing extra is kept for good)
      return keysAre(d, d.day === undefined ? ['spendId', 'item', 'bells'] : ['spendId', 'item', 'bells', 'day']) && spendOf(d, now) !== null;
    case 'pref':
      // a value the phones read (prefTaken: a stored one they don't would hold no slot and stay for good); the look's
      // whole check here (contract/look.ts: a whole look, at most 20 コーデ), the retired menu order and hidden pills too
      // (contract/menu.ts: known ids, each once; ベル never hidden); the profile's never come this far (locked:
      // relay/src/store.ts `profile locked`)
      // a goal a day keeps may say the phone's Tokyo day it was set on (`day`: goalDay)
      return (PREF_KEYS as readonly unknown[]).includes(d.key) && d.value !== undefined && prefTaken(d.key, d.value)
        && (d.day === undefined || (isDailyGoalKey(d.key) && isLocalDate(d.day)))
        && (d.key !== 'look' || lookPrefOk(d.value)) && (d.key !== 'savedLooks' || savedLooksOk(d.value))
        && (d.key !== 'menuOrder' || menuIdsOk(d.value)) && (d.key !== 'menuHidden' || menuHiddenOk(d.value));
    case 'harvest':
      return keysAre(d, ['week']) && isLocalDate(d.week);
    case 'spend_void':
      return keysAre(d, ['spendId']) && isId(d.spendId);
    case 'find':
      return keysAre(d, ['kind', 'id']) && isFind(d);
    case 'tally':
    // a day's catches given back (a claim race lost after its tally reached the record: contract/tally.ts), a tally's shape;
    // whether that day's tally covers them is the record's check (relay/src/store.ts)
    case 'tally_back':
      // (2026-11-08: dated at most TALLY_PAST_DAYS before the record's day: any key could mint pocket stock for an old
      // day and sell it; a phone offline for weeks still sends its catches)
      return isTally(d, localDateAt(now)) && (d.date as string) >= oldestDay(now);
    case 'island':
      return isIslandDay(d, localDateAt(now));
    case 'decor': {
      // the island's decorations, a home's room (`sc` t, u, v: contract/tent.ts) or the layout (o, c, r, h:
      // contract/layout.ts); its `at` not over a day past the record's (2026-11-08: a layout reset stamped far ahead
      // voided every later op for good, and the guest may send one), a light's switch too
      const op = decorOpOf(d) ?? tentOpOf(d) ?? layoutOpOf(d);
      return op !== null && atNear(op.at, now);
    }
    case 'board': {
      // a bulletin board post set or removed (contract/board.ts: its text already clean), its `at` as decor's
      const op = boardOpOf(d);
      return op !== null && atNear(op.at, now);
    }
    case 'food': {
      // a meal entry set or removed (contract/food.ts: already normalized), its day not after tomorrow
      const op = foodOp(d);
      return op !== null && atNear(op.at, now) && (op.rm === true || op.d <= nextDay(localDateAt(now)));
    }
    case 'food_repeat': {
      // a repeat set or removed (contract/food.ts: already normalized), its first day not after tomorrow
      const op = foodRepeatOp(d);
      return op !== null && atNear(op.at, now) && (op.rm === true || op.from <= nextDay(localDateAt(now)));
    }
    case 'food_recipe': {
      // a recipe set or removed (contract/food.ts: already normalized)
      const op = foodRecipeOp(d);
      return op !== null && atNear(op.at, now);
    }
    case 'food_custom': {
      // a custom food set or removed (contract/food.ts: already normalized)
      const op = foodCustomOp(d);
      return op !== null && atNear(op.at, now);
    }
    case 'sell':
    case 'buy':
    case 'buy_starts':
      // the shop (contract/shop.ts): its shape here; its price the record's (contract/shopCheck.ts validEvent, apart so
      // the phones never load the buy prices); whether the pocket or the かいがら cover it is the record's check against
      // the person's rows (shopRefusal)
      return shopRowOf(type, d) !== null;
    case 'sg_reward': {
      // 英語すごろく's かいがら for a game (contract/shop.ts rewardOf), its day the sender's, not after the record's and
      // at most TALLY_PAST_DAYS before it (2026-11-21: only yesterday's, a phone offline over two midnights lost it);
      // each recipient's once a game is the record's check against their ledgers (relay/src/store.ts)
      const r = rewardOf(d), today = localDateAt(now);
      return r !== null && r.d <= today && r.d >= oldestDay(now);
    }
    case 'farm':
      // the field (contract/farm.ts): well-formed ops (an older build's day ignored), each the record's to judge at the
      // row's `at` against the field and the sender's pocket (farmStep)
      return farmOf(d) !== null;
    case 'wet':
      // a wet day: the record's own (relay/src/store.ts wetTick), never a phone's
    case 'farm_water':
      // a plot's watering under the old daily rules: the record's own (retired 2026-11-25: old rows only), never a phone's
    case 'shop_adjust':
      // a correction of someone's かいがら (contract/shop.ts adjustOf): the admin's only (relay/src/store.ts adjust),
      // never any key's, the guest's included
    case 'inbody':
      // an InBody sheet (contract/bodyEst.ts): the admin's only (relay/src/store.ts inbody), as a correction
      return false;
    case 'room_save': {
      // a room's saved arrangement or its slot emptied (contract/roomSave.ts: its name already clean), its `at` as decor's
      const op = roomSaveOf(d);
      return op !== null && atNear(op.at, now);
    }
    case 'listen': {
      // an English Study row (contract/listen.ts), its day not after tomorrow
      const row = listenOf(d);
      return row !== null && row.d <= nextDay(localDateAt(now));
    }
    case 'eflag':
      // English Study's flag on a clip or a question (contract/eflag.ts)
      return eflagOf(d) !== null;
    case 'eflag_done':
      // the review's answer to a flag (contract/eflag.ts)
      return eflagDoneOf(d) !== null;
    case 'check': {
      // a member's own daily check on the tree's popup (contract/checks.ts), its day from CHECK_PAST_DAYS back to tomorrow
      const op = checkOf(d), today = localDateAt(now);
      return op !== null && op.d <= nextDay(today) && op.d >= localDateAt(now - CHECK_PAST_DAYS * 86_400_000);
    }
    default:
      // (every EVENT_TYPES member has its case: a type without one is refused)
      return false;
  }
}

/** How many days before the record's Tokyo day a buy may say it was for (`spend.day`). */
export const SPEND_PAST_DAYS = 14;

/**
 * A buy as the record takes it at `at` (the record's clock: now on write, the row's `at` on read), or null: one of the
 * two rewards (SHOP) at exactly its price at `at` (rules.ts shopPrice), and the Tokyo day it was for: its `day` when
 * given (a LocalDate from SPEND_PAST_DAYS before `at`'s Tokyo day to that day; any other `day` refuses the buy), else
 * `at`'s. @public (model/state.ts)
 */
export function spendOf(d: Rec, at: number): { spendId: string; item: ShopItemId; bells: number; day: LocalDate } | null {
  const bells = shopPrice(d.item, at), own = localDateAt(at);
  if (!isId(d.spendId) || bells === undefined || d.bells !== bells) return null;
  if (d.day === undefined) return { spendId: d.spendId, item: d.item as ShopItemId, bells, day: own };
  const day = d.day;
  if (!isLocalDate(day) || day > own || day < localDateAt(at - SPEND_PAST_DAYS * 86_400_000)) return null;
  return { spendId: d.spendId, item: d.item as ShopItemId, bells, day };
}

/** How many days before the record's a tally, a give-back or a reward may be dated: a phone offline that
 *  long still sends them. @public (relay/test/shop.test.ts) */
export const TALLY_PAST_DAYS = 35;
const oldestDay = (now: number) => localDateAt(now - TALLY_PAST_DAYS * 86_400_000);

/** An op's `at` (the sender's clock) at most AHEAD_MS past the record's (a meal's, a decor or board op's: an op no later
 *  than the one held is stale, so a clock far ahead would stamp ops no later edit could beat). */
const atNear = (at: number, now: number): boolean => at <= now + AHEAD_MS;

/** Whether `key` is a goal a day keeps (contract/goals.ts history `daily`). */
const isDailyGoalKey = (key: unknown): boolean => {
  const id = goalOfKey(key);
  return id !== null && GOALS[id].history === 'daily';
};

/**
 * The Tokyo day a goal a day keeps applies from: its `day` (2026-11-05: the phone's Tokyo day when it was set, so a
 * goal set at 23:59 that reaches the record after midnight is that day's) when it is within a day of the record's
 * Tokyo day of `at`, else that day (an older phone's, or one queued offline for longer). The record's slot
 * (eventSlot) and the model (model/state.ts dailyGoalOn) both read it. @public (model/state.ts)
 */
export function goalDay(d: Rec, at: number): LocalDate {
  const own = localDateAt(at);
  const day = d.day;
  return typeof day === 'string' && isLocalDate(day) && (day === own || nextDay(day) === own || day === nextDay(own)) ? day : own;
}

/** The prefs only the latest of counts (per person); the goals keep their history (`moveGoalOn` prices past days). */
const LATEST_PREFS: readonly unknown[] = ['locale', 'villagerName', 'villager', 'look', 'savedLooks', 'menuOrder', 'menuHidden', 'tentFavs', ...GOAL_IDS.filter((id) => GOALS[id].history === 'latest').map((id) => GOALS[id].key), 'sex', 'birth', GOAL_FROM_KEY];

/** Whether the model takes this pref's value (model/state.ts ON_EVENT.pref; anything else is ignored there). */
export function prefTaken(key: unknown, v: unknown): boolean {
  switch (key) {
    case 'locale': return v === 'ja' || v === 'en';
    case 'villagerName': return typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= LIMITS.villagerNameMaxChars;
    case 'villager': return typeof v === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(v);
    // (the look's whole check is the record's when it's set: validEventData; read part by part, contract/look.ts)
    case 'look': return lookPrefRead(v);
    case 'savedLooks': return Array.isArray(v);
    case 'menuOrder': case 'menuHidden': return menuIdsRead(v);
    case 'tentFavs': return tentFavsOk(v);
    case 'weatherMode': return isWeatherMode(v);
    case 'seasonLook': return isSeasonLook(v);
    case 'sex': return v === null || isSex(v);
    case 'birth': return v === null || isBirth(v);
    // the pace's start (api.ts GOAL_FROM_KEY): a day, or null / '' with the goal cleared
    case GOAL_FROM_KEY: return v === null || v === '' || isLocalDate(v);
    default: {
      // a goal (contract/goals.ts): in its range, on its grid; a clearable one null / '' too
      const id = goalOfKey(key);
      return id !== null && goalPrefTaken(id, v);
    }
  }
}

/**
 * The slot an event fills, or null: a later event of the same slot replaces it (the record keeps one row per slot).
 * - `tally`, `tally_back`, `island`: the sender's day (`date`);
 * - a cosmetic `pref` (`locale`, `villagerName`, `villager`, `look`, `savedLooks`, `menuOrder`, `menuHidden`, `tentFavs`), the profile (`sex`, `birth`), `goalWeightFrom` or a goal kept as its latest (contract/goals.ts history
 *   `latest`: the body and meal-log goals): its subject and key;
 * - a goal a day keeps (history `daily`: `stepsGoal`, `moveGoal`, `exerciseGoal`, `standGoal`): its subject, key and the Tokyo day it was made (goalDay: its `day`, else `at`'s), so the goal in
 *   force on each past day stays (a goal applies from the day it's made; the last of a day is the one that counts);
 * - the island's `weatherMode` and `seasonLook`: one each for the island, whoever set it (the last one wins);
 * - a `decor` op: its scope and item id (`decorAccept` / `tentAccept` decide whether it replaces), a room light's switch
 *   (`lt`) its own beside its piece's;
 * - a `board` op: its post's id (`boardAccept` decides whether it replaces);
 * - a `wet` day (the record's own): its date;
 * - a `pack` op: its trip and id, a `pack_chk` its trip, id and sender, a `pack_reset` its trip and sender, a
 *   `trip_note` its trip (contract/pack.ts PackBook decides whether it replaces);
 * - a `wtask` and a `wdone` op: its task's id, a `wconf` its key, the `wnote` one for the board (contract/wedding.ts
 *   WedBook decides whether it replaces);
 * - a `todo` op: its item's id (contract/todo.ts TodoBook decides whether it replaces);
 * - a `hike` op: its hike's id (contract/hike.ts HikeBook decides whether it replaces), a `hike_trk` its hike's (sent once),
 *   a `hike_start` its trail's slug (the latest to arrive wins, contract/hikeStart.ts);
 * - a `hike_pic` op: its photo's id (contract/hikePic.ts HikePicBook decides whether it replaces), a `hike_cover` its
 *   trail's slug (the latest to arrive wins);
 * - a `food` op: its entry's id, a `food_repeat` op its repeat's, a `food_recipe` op its recipe's, a `food_custom` op
 *   its custom food's (`foodAccept` decides whether it replaces);
 * - a `room_save`: its room and slot (the latest to arrive wins, contract/roomSave.ts);
 * - a `check`: its sender, day and check (contract/checks.ts: the latest wins);
 * - a `fin_e`, a `fin_t`: its id; the `fin_c` its one slot (contract/finance.ts finSlot: the latest to arrive wins; a
 *   delete is the payload's `del`, never a removal, so contract/tomb.ts never lets one go).
 * A pref the model would ignore takes no slot, so it never replaces one it takes. `subject`: `eventSubject`.
 */
export function eventSlot(type: EventType | string, sender: Who, subject: Who, d: Rec, at: number): string | null {
  if (isPackType(type)) return packSlot(type, sender, d);
  if (isWedType(type)) return wedSlot(type, d);
  if (type === 'todo') return todoSlot(d);
  if (type === 'hike') return hikeSlot(d);
  if (type === 'hike_trk') return hikeTrkSlot(d);
  if (type === 'hike_start') return hikeStartSlot(d);
  if (type === 'hike_pic') return hikePicSlot(d);
  if (type === 'hike_cover') return hikeCoverSlot(d);
  if (isFinType(type)) return finSlot(type, d);
  switch (type) {
    case 'tally':
    case 'tally_back':
    case 'island':
      return typeof d.date === 'string' ? `${type}|${sender}|${d.date}` : null;
    case 'decor':
      // (a light's switch alone, contract/tent.ts: its own slot beside its piece's)
      return typeof d.id === 'string' ? `decor|${typeof d.sc === 'string' ? d.sc : ''}|${d.id}${d.lt !== undefined ? '|l' : ''}` : null;
    case 'board':
      return typeof d.id === 'string' ? `board|${d.id}` : null;
    case 'wet':
      return typeof d.date === 'string' ? `wet|${d.date}` : null;
    case 'farm_water':
      // (old rows only, retired 2026-11-25: a plot's latest)
      return typeof d.p === 'string' ? `farm_water|${d.p}` : null;
    case 'room_save':
      return roomSaveSlot(d);
    case 'check':
      return checkSlot(sender, d);
    case 'inbody':
      // a sheet a day (the admin's again replaces it)
      return typeof d.date === 'string' ? `inbody|${sender}|${d.date}` : null;
    case 'food':
      return typeof d.id === 'string' ? `food|${d.id}` : null;
    case 'food_repeat':
    case 'food_recipe':
    case 'food_custom':
      return typeof d.id === 'string' ? `${type}|${d.id}` : null;
    case 'pref':
      if (!prefTaken(d.key, d.value)) return null;
      if (d.key === 'weatherMode' || d.key === 'seasonLook') return `pref|island|${d.key}`;
      return LATEST_PREFS.includes(d.key) ? `pref|${subject}|${d.key}` : `pref|${subject}|${d.key}|${goalDay(d, at)}`;
    default:
      return null;
  }
}
