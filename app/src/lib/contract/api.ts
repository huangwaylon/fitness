// The record's tables and API shapes (docs/backend.md#tables, #api). Shared by the record (relay/src/store.ts), the
// model and the client: row tuples, reply shapes and the validation regexes both sides apply. Pure (guards.ts its one
// value import; types from ledger.ts and types.ts).
import type { FieldWire, Ledgers } from './ledger.ts';
import type { PersonId, Who } from '../types.ts';
import { isRec } from './guards.ts';

/** The people (types.ts), for the relay: it imports only contract/ (deps.test). @public (relay/) */
export type { PersonId, Who };

/** The event types the server accepts and the model reads (anything else is refused with `bad_request`). Every
 *  finance type starts with `fin_` (contract/finance.ts FIN_TYPES; members only: contract/guest.ts keys on the prefix). */
export const EVENT_TYPES = ['spend', 'spend_void', 'harvest', 'pref', 'find', 'tally', 'island', 'decor', 'board', 'food', 'food_repeat', 'food_recipe', 'food_custom', 'sell', 'buy', 'tally_back', 'listen', 'pack', 'pack_chk', 'pack_reset', 'trip_note', 'wtask', 'wdone', 'wconf', 'wnote', 'farm', 'buy_starts', 'wet', 'farm_water', 'room_save', 'eflag', 'eflag_done', 'sg_reward', 'shop_adjust', 'check', 'inbody', 'todo', 'hike', 'hike_trk', 'hike_start', 'hike_pic', 'hike_cover', 'fin_e', 'fin_t', 'fin_c', 'fin_b', 'fin_r', 'snowboy'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/**
 * A `find` (docs/backend.md#events): the island's scenery, a catch or a pick-up for the shared ずかん. It never earns
 * or costs ベル. `kind` is one of these (`item` / `recipe`: what a balloon's present held); `id` a catalog id (the
 * client's lists may grow without a redeploy).
 */
const FIND_KINDS = ['fish', 'bug', 'sea', 'fossil', 'shell', 'fragment', 'item', 'recipe'] as const;
export type FindKind = (typeof FIND_KINDS)[number];
/** A catalog id: lowercase letters, digits and dashes, starting with a letter, at most 48 characters. */
const FIND_ID_RE = /^[a-z][a-z0-9-]{0,47}$/;
const isFindKind = (v: unknown): v is FindKind => (FIND_KINDS as readonly unknown[]).includes(v);
/** A catalog id (a find's, a tally's goods'). */
export const isFindId = (v: unknown): v is string => typeof v === 'string' && FIND_ID_RE.test(v);
/** A `find`'s data: a known kind and a well-formed id. Shared by the record and the model. */
export const isFind = (d: Record<string, unknown>): boolean => isFindKind(d.kind) && isFindId(d.id);

/**
 * The activity metrics: they earn ベル, and a day's value is its latest row (Apple Health's current total; a re-sync
 * may lower it).
 * `move_kcal`: the Move ring's active energy (the Shortcut's `calories`); `stand_min`: Health Stand Time in minutes
 * (the Shortcut's `stand_minutes`).
 */
export type ActivityMetric = 'steps' | 'exercise_min' | 'move_kcal' | 'stand_min';
/**
 * The body metrics besides weight, from Apple Health's body measurements (the Shortcut's `body_fat_percentage`,
 * `body_mass_index`, `lean_body_mass`), each with one decimal: `body_fat_pct` Body Fat Percentage in %, `bmi` Body Mass Index (no unit),
 * `lean_kg` Lean Body Mass in kg. Trends only, like weight: they never earn ベル; a day's value is its latest row.
 */
export type BodyMetric = 'body_fat_pct' | 'bmi' | 'lean_kg';
/**
 * `weight`: body weight in kg with one decimal. A trend only: it never earns ベル; a day's value is its latest row,
 * like the activity metrics. @public (relay/src/parse.ts)
 */
export type MetricKey = ActivityMetric | 'weight' | BodyMetric;
export const isActivityMetric = (v: unknown): v is ActivityMetric => v === 'steps' || v === 'exercise_min' || v === 'move_kcal' || v === 'stand_min';
export const isBodyMetric = (v: unknown): v is BodyMetric => v === 'body_fat_pct' || v === 'bmi' || v === 'lean_kg';
/** @public (relay/src/store.ts) */
export const isMetricKey = (v: unknown): v is MetricKey => v === 'weight' || isActivityMetric(v) || isBodyMetric(v);

/**
 * Every goal's `pref` key (contract/goals.ts GOALS, the registry, holds each one's rules; written out here so this file
 * stays dependency-free: goals.test.ts checks they agree). Either person may set these for either person
 * (`data.person`); the other prefs are the sender's own.
 */
export const GOAL_PREF_KEYS: readonly string[] = [
  'stepsGoal', 'moveGoal', 'exerciseGoal', 'standGoal', 'goalWeight', 'goalBodyFat', 'goalBmi', 'goalLean', 'goalMuscle', 'goalSmm', 'kcalGoal', 'proteinGoal', 'fatGoal', 'carbsGoal', 'saltGoal',
  'fibreGoal'
];

/**
 * The `pref` keys the model reads (any other key is refused): the sender's `locale`, `villagerName`, `villager`, `look`
 * and `savedLooks` (contract/look.ts: the look worn and the コーデ), `tentFavs` (contract/tent.ts: もようがえ's favourites), every
 * goal (contract/goals.ts GOALS: the activity, body and meal-log goals, each its own key), the profile (`sex`, `birth`:
 * the rows kept, locked, PROFILE_PREF_KEYS), `goalWeightFrom` (the day a member's goal weight was first
 * set: GOAL_FROM_KEY), the island's `weatherMode` (WEATHER_MODES) and its `seasonLook` (isSeasonLook): both
 * island-wide, anyone's, the guest's too.
 */
export const PREF_KEYS: readonly string[] = [
  'locale', 'villagerName', 'villager', 'stepsGoal', 'moveGoal', 'exerciseGoal', 'standGoal', 'goalWeight', 'goalBodyFat', 'goalBmi', 'goalLean', 'goalMuscle', 'goalSmm', 'kcalGoal',
  'proteinGoal', 'fatGoal', 'carbsGoal', 'saltGoal', 'fibreGoal', 'weatherMode', 'sex', 'birth', 'look', 'savedLooks', 'seasonLook', 'tentFavs',
  'goalWeightFrom'
];

/** The profile's `pref` keys (contract/profile.ts PROFILE_KEYS, written out here as GOAL_PREF_KEYS are): locked, the
 *  record refuses them from anyone (`forbidden`, `profile locked`); the rows kept keep their subject (`data.person`:
 *  eventSubject) and reach all three phones (contract/guest.ts rowsFor). */
export const PROFILE_PREF_KEYS: readonly string[] = ['sex', 'birth'];

/** The day a member's goal weight was first set (`pref goalWeightFrom`, a date or null; model/pace.ts's start): its own
 *  slot, the latest kept, written once by the phones (store/actions.ts setGoal, goalStartBackfill), cleared with the
 *  goal; a からだ pref, so never the guest's (contract/guest.ts). Set for either member, as the goal is (`person`). */
export const GOAL_FROM_KEY = 'goalWeightFrom';

/** The island's weather (`pref weatherMode`, docs/design.md "Weather"): Tokyo's real sky by the hour (`real`, the
 *  default) or the game's seeded one. One for the whole island (no `person`; the last one set wins), so both phones
 *  agree on the rain-only critters; a member sets it, the guest's phone only shows it. */
const WEATHER_MODES = ['real', 'game'] as const;
export type WeatherMode = (typeof WEATHER_MODES)[number];
export const isWeatherMode = (v: unknown): v is WeatherMode => v === 'real' || v === 'game';

/** The island's look (`pref seasonLook`, 設定 → 季節, docs/design.md "Seasonal look"): an event, a season, a weather and
 *  a time of day the whole island shows instead of the real day's, each null for the real one; `null` is 自動 (the
 *  real date and Tokyo's weather). One for the island (no `person`; the last one set wins). Its fields' names are
 *  checked here, their values by the phones (ui-state/preview.ts lookFrom: a value a phone doesn't know is the real
 *  day's there), so a later build's event still replaces the slot on an older one. */
const SEASON_LOOK_KEYS = ['event', 'season', 'weather', 'tod'] as const;
export type SeasonLook = Partial<Record<(typeof SEASON_LOOK_KEYS)[number], string | null>>;
export const isSeasonLook = (v: unknown): v is SeasonLook | null =>
  v === null || (isRec(v) && Object.entries(v).every(([k, x]) => (SEASON_LOOK_KEYS as readonly string[]).includes(k) && (x === null || (typeof x === 'string' && /^[a-z0-9-]{1,24}$/.test(x)))));


export const isPersonId = (v: unknown): v is PersonId => v === 'A' || v === 'B';
/** A member or the guest (`G`): who sent a row. */
export const isWho = (v: unknown): v is Who => v === 'A' || v === 'B' || v === 'G';

/**
 * Whose data an event changes: `data.person` when present (only on a goal or profile `pref`, and it must be `A` or `B`), else the
 * sender. Null for a `person` that is invalid or on an event that doesn't take one (the record refuses it; the model
 * ignores the event). Shared by the record and the model.
 */
export function eventSubject(type: string, d: Record<string, unknown>, sender: Who): Who | null {
  if (d.person === undefined) return sender;
  if (!isPersonId(d.person)) return null;
  if (type !== 'pref' || !(GOAL_PREF_KEYS.includes(d.key as string) || PROFILE_PREF_KEYS.includes(d.key as string) || d.key === GOAL_FROM_KEY)) return null;
  return d.person;
}

/** A local date `YYYY-MM-DD`. */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date `YYYY-MM-DD` (not 2026-02-30). */
export function isLocalDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  // Arithmetic, not Date (the meal log checks one per row it reads): the proleptic Gregorian calendar, as Date's.
  const y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8, 10);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return m >= 1 && m <= 12 && d >= 1 && d <= (m === 2 ? (leap ? 29 : 28) : m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31);
}

/** An event or spend id: a non-empty string of at most 128 characters. */
export const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;


/** Whether `d` has exactly these keys (an event's data: nothing more, nothing missing). */
export const keysAre = (d: Record<string, unknown>, keys: readonly string[]): boolean => {
  const k = Object.keys(d);
  return k.length === keys.length && keys.every((x) => Object.hasOwn(d, x));
};

/** Ingest's upper bounds for the activity metrics (inclusive): a higher value is skipped. @public (relay/src/parse.ts) */
export const METRIC_BOUNDS = { steps: 100_000, exercise_min: 1_440, move_kcal: 10_000, stand_min: 1_440 } as const;
/** A plausible body weight in kg (inclusive): ingest skips anything else (a goal's range: contract/goals.ts). */
export const WEIGHT_KG = { min: 20, max: 300 } as const;

/** A plausible value of each body metric (inclusive): ingest skips anything else, the model ignores it. */
export const BODY_BOUNDS: Record<BodyMetric, { min: number; max: number }> = {
  body_fat_pct: { min: 2, max: 70 },
  bmi: { min: 10, max: 60 },
  lean_kg: { min: 10, max: 150 }
};

/** kg to one decimal (how weights are stored; the body metrics too). */
export const roundKg = (v: number): number => Math.round(v * 10) / 10;

/** `snapshot` rows: compact arrays in tab column order. `at` is ISO 8601 UTC with milliseconds (`…T…:…:….sssZ`). */
export type MetricRow = [at: string, person: PersonId, date: string, metric: MetricKey, value: number];
/** `data` is the JSON text exactly as stored in the cell. `person` the sender: a member, or the guest (`G`: anything but
 *  the ベル and a からだ goal, contract/guest.ts). */
export type EventRow = [at: string, person: Who, id: string, type: EventType, data: string];

export interface SnapshotRows { metrics: MetricRow[]; events: EventRow[] }

/** `forbidden`: what the key may never write (the guest's ingest, a buy, a からだ goal: contract/guest.ts; a locked profile; another's room look).
 *  `budget`: an optional read refused over the day's read budget (the money's history feed: relay/src/finance.ts). @public (relay/src/store.ts) */
export type ApiError = 'unauthorized' | 'forbidden' | 'bad_request' | 'too_large' | 'busy' | 'unavailable' | 'budget';
/** @public (relay/src/store.ts) */
export type Fail = { ok: false; error: ApiError; detail?: string };

/**
 * `rev` is the data revision (docs/backend.md#revision): when it differs from the one the client cached with, it
 * is another epoch (the record was rebuilt, or another backend answered), so drop the cache and fetch everything (no `since`).
 */
export type SnapshotReply = { ok: true; me: Who; now: string; rev: string; rows: SnapshotRows; next?: string; ledgers?: Ledgers; field?: FieldWire } | Fail;

/** Whether a phone's event may move a person's かいがら, so its ack carries their ledger part `hp`: a tally, a give-back, the field's, the
 *  shop's and 英語すごろく's reward (contract/shop.ts). @public (relay/src/store.ts) */
export const movesWallet = (type: string): boolean => (['tally', 'tally_back', 'farm', 'sell', 'buy', 'buy_starts', 'sg_reward'] as readonly string[]).includes(type);

/** A paged `snapshot` (docs/backend.md#api): `page` rows at most a reply, the next page asked for with the
 *  reply's `next` as `after` (the same `since`) until a reply has none. A request without `page` gets one page of
 *  SNAPSHOT_PAGE_MAX. @public (relay/src/store.ts, sync/cache.ts) */
export const SNAPSHOT_PAGE = 4000;
/** The most rows a page may ask for. @public (relay/src/store.ts) */
export const SNAPSHOT_PAGE_MAX = 10_000;
/** A page's cursor (`next`, `after`): the last row's `at`, its table (`m` metrics, `e` events) and its `seq`.
 *  @public (relay/src/store.ts) */
export const CURSOR_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([me])\|(\d{1,15})$/;
const ISO_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** A row's `at` (the record's clock, ISO with ms). @public (relay/src: the backup's loaders) */
export const isIsoAt = (v: unknown): v is string => typeof v === 'string' && ISO_AT.test(v);
/** The record's caps on one `/api` request: its body's characters, and an `events` batch's events. The phones' queue
 *  (sync/queue.ts) sends under them; never lower them below what a build in use sends. @public (relay/src/store.ts) */
export const MAX_BODY_CHARS = 1_000_000;
/** @public (relay/src/store.ts) */
export const EVENTS_MAX = 50;
/** A money edit's base (an `event`'s, or one of `events`', beside its `data`): the entry's or recurring cost's data the
 *  edit was made over (`fin_e`, `fin_t`); the record refuses it `stale` when its slot holds other data now (never a
 *  silent revert of the other phone's change). None: taken as before (an older app). @public (relay/src/store.ts, the money's senders) */
export const FIN_BASE_KEY = 'base';
/** The `detail` of a money edit refused for its base (contract/finance.ts finBaseStale; a `bad_request`, never the
 *  acknowledgement StoreBase.stale gives other books' beaten ops): the phone reads the record again. @public (relay/src/store.ts) */
export const FIN_STALE = 'stale';
/** The `detail` of a money op refused for a category Settings doesn't have (contract/finCats.ts unknownCat: a new row of
 *  it, or a change to it): /money opens the add's form again to pick one. @public (relay/src/store.ts) */
export const FIN_NOT_CAT = 'not a category';
/** The `detail` of an entry edit refused as a live bank line links it and the change breaks their agreement (payer,
 *  sign: contract/finBank.ts linkAgrees): the phone can't see another member's lines, so it only says why.
 *  @public (relay/src/store.ts) */
export const FIN_LINKED = 'link disagrees';
/** A batch that is one `group` alone may hold this many (a room's whole change at once, all or none: up to TENT_MAX
 *  removals, TENT_MAX placements, the wallpaper, the floor and the size, 243 at TENT_MAX 120).
 *  @public (relay/src/store.ts) */
export const GROUP_MAX = 256;
/** `build`: the deployed relay's commit (relay/scripts/deploy.sh COMMIT; `dev` unstamped), as `/health`'s `sha`. `me`: `G` for the
 *  guest's key. */
export type WhoamiReply = { ok: true; me: Who; build: string } | Fail;

/** The account's rows written today (UTC) against the Free plan's `cap`; past `shedPct` of it a bulk write (an `events`
 *  batch of more than EVENTS_MAX: one group) is refused `budget` (relay/src/store.ts). A keyed `health` says it. */
export interface RowsToday { n: number; cap: number; shedPct: number }
/** The rows one op of a bulk write costs at most (the event, its indexes, the ledger and fin_log rows): an estimate. */
const ROWS_PER_OP = 12;
/** Whether `ops` more would take the day past the bulk guard (null: not known, never a warning). */
export const bulkOver = (r: RowsToday | null | undefined, ops: number): boolean => !!r && r.n + ops * ROWS_PER_OP >= (r.cap * r.shedPct) / 100;
