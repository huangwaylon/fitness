// ボット → 保養所's facilities (docs/bots.md): what can take a night (受付終了, seasons, 休館日, 掲載終了), each stay's row
// by why, the list (roster, seen and saved names merged by normName, in groups; 探す = the allow-list `search`), 施設's
// three parts and their summary, the 探す switches and the presets. Pure but for t().
import { AUTO_CONFIRM_MIN_DAYS, daysUntil, normName, type BookingEntry } from './contract.ts';
import type { Draft } from './draft.ts';
import { D10, D4, ROSTER, SEASONS, fiscalYear, type Region, type RosterHotel } from '#lib/its/roster.ts';
import { t } from '#lib/i18n/index.ts';
import '#lib/i18n/its.ts';
import { shortDay } from '#lib/i18n/when.ts';
import { addDays, isoWeekday } from '#lib/contract/tokyo.ts';
import { md } from '#lib/i18n/format.ts';

// ---- What can take a night ----
/** A searched facility on a night: searched for it (`check`), or why not (the page explains; the runner searches every
 *  facility in the allow-list and the site offers only what it can take): 受付終了 (under its cutoff, D4 for one the
 *  roster doesn't know), 季節外 (a 夏季 / 冬季 / 夏季・冬季 one outside its FY's seasons row), 休館日 (its 利用不可日),
 *  掲載終了 (on no roster any more). 受付終了 wins (under D4 days every facility is), then 掲載終了, 季節外, 休館日. */
type Why = 'check' | 'cutoff' | 'season' | 'closed' | 'gone';
/** The order the bar draws them in, and the expanded night lists them. */
const WHYS: readonly Why[] = ['check', 'cutoff', 'season', 'closed', 'gone'];


type Seasons = typeof SEASONS;
/** The season a 夏季 / 冬季 / 夏季・冬季 facility misses a night by, in words (夏季は9/30まで, 冬季は12/19〜3/31), or null:
 *  it takes it, it has no season (直営, 通年, new), or its fiscal year has no `seasons` row (unknown: never 季節外). */
export function seasonMiss(kind: RosterHotel['kind'] | undefined, date: string, seasons: Seasons = SEASONS): string | null {
  if (kind !== 'summer' && kind !== 'winter' && kind !== 'both') return null;
  const s = seasons[fiscalYear(date)];
  if (!s) return null;
  const [sa, sb] = s.summer, [wa, wb] = s.winter;
  const summer = date >= sa && date <= sb, winter = date >= wa && date <= wb;
  const beforeSummer = t('its.season.summerFrom', { d: md(sa) });
  if (kind === 'summer') return summer ? null : date < sa ? beforeSummer : t('its.season.summerUntil', { d: md(sb) });
  if (kind === 'winter') return winter ? null : t('its.season.winter', { a: md(wa), b: md(wb) });
  return summer || winter ? null : date < sa ? beforeSummer : t('its.season.winterFrom', { d: md(wa) });
}

/** A facility's 利用不可日 on a night, in words (NAGU 勝浦は火・水曜休み; 蓼科東急ホテルは休館日), or null. */
export function closedOn(r: RosterHotel | null, date: string): string | null {
  const c = r?.closed?.[fiscalYear(date)];
  if (!c) return null;
  if (c.dates?.includes(date)) return t('its.night.closedDay', { name: r!.name });
  if (c.weekdays?.includes(isoWeekday(date) % 7)) return t('its.night.closedWeekly', { name: r!.name, days: c.weekdays.map((n) => t(`weekday.${n || 7}`)).join(t('its.night.daySep')) });
  return null;
}

/** A searched facility on a night `days` away: `check` or why not, and the why's line (受付終了's 「10日前までの施設：
 *  11月2日で受付終了」, 季節外's 「冬季は12/19〜3/31」, 休館日's). */
export interface Night { why: Why; line: string | null }
export function nightOf(r: HotelRow, date: string, days: number, seasons: Seasons = SEASONS): Night {
  const cutoff = r.roster?.cutoff ?? D4;
  if (days < cutoff) return { why: 'cutoff', line: t('its.night.cutoff', { n: cutoff, date: md(addDays(date, -cutoff)) }) };
  if (r.roster && r.roster.kind === null) return { why: 'gone', line: null };
  const miss = seasonMiss(r.roster?.kind, date, seasons);
  if (miss) return { why: 'season', line: miss };
  const closed = closedOn(r.roster, date);
  return closed ? { why: 'closed', line: closed } : { why: 'check', line: null };
}

/** The list's order: 関東, 近郊, 遠方, 新しい施設, an area's rows together within each, the
 *  areas in the roster's order (its first row with it; an area it lacks after, as the rows have them), stable. */
const AREAS = new Map<string, number>();
for (const r of ROSTER) if (!AREAS.has(r.area)) AREAS.set(r.area, AREAS.size);
export function listOrder<T extends HotelRow>(rows: readonly T[]): T[] {
  const areas = new Map(AREAS);
  for (const r of rows) if (r.roster && !areas.has(r.roster.area)) areas.set(r.roster.area, areas.size);
  const rank = (r: HotelRow) => (r.roster ? areas.get(r.roster.area)! : Infinity);
  return [...rows].sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || rank(a) - rank(b) || 0);
}

/** A night's facilities by why: the names (in listOrder) and the distinct lines. */
interface NightPart { why: Why; names: string[]; lines: string[] }

/** A stay's note: 自動で確定 (on, and AUTO_CONFIRM_MIN_DAYS+ away), only the D4 facilities (under D10 days), past
 *  every cutoff (under D4), or none; 予約済み once one is 予約確定 (「探していません」 only when `stops`: the runner
 *  reporting is one that stops looking for it, stopsAtBooked). A stay already past in Tokyo isn't listed (保存 drops it:
 *  toInput). `parts`: the facilities searched (探す on) by why (nightOf), the empty ones left out, none for a booked
 *  night; `nights`: each one's, by key (hotelParts reads them); `able`: the ones searched for it; `aria`: the row for
 *  VoiceOver (「11月12日（木）、あと8日。30件中10件を探しています。受付終了で20件除外。」); `noSeason`: a seasonal facility
 *  counted in, its fiscal year unknown. */
type DateNote = 'auto' | 'd4' | 'late' | 'booked' | null;
export interface DateRow {
  date: string; label: string; days: number; note: DateNote; text: string; able: string[]; parts: NightPart[];
  nights: ReadonlyMap<string, Night>; aria: string; noSeason: boolean;
}
export function dateRows(d: Draft, now: number, hotels: readonly HotelRow[] = [], bookings: readonly BookingEntry[] = [], stops = true, seasons: Seasons = SEASONS): DateRow[] {
  const booked = new Set(bookings.filter((b) => b.kind === 'confirmed').map((b) => b.date));
  const searched = listOrder(hotels.filter((h) => h.search));
  return [...new Set(d.dates)].sort().map((date) => ({ date, days: daysUntil(date, now) })).filter((r) => r.days >= 0).map(({ date, days }) => {
    const note: DateNote = booked.has(date) ? 'booked' : days < D4 ? 'late' : days < D10 ? 'd4' : d.autoConfirm && days >= AUTO_CONFIRM_MIN_DAYS ? 'auto' : null;
    const left = days === 0 ? t('its.date.tonight') : t('its.date.left', { n: days });
    const said = note === 'booked' && !stops ? 'bookedOnly' : note;
    const label = shortDay(date);
    const head = [label, left, ...(said ? [t(`its.date.note.${said}`)] : [])].join('、');
    const base = { date, label, days, note, text: said ? `${left} · ${t(`its.date.note.${said}`)}` : left };
    if (note === 'booked') return { ...base, able: [], parts: [], nights: new Map(), aria: `${head}。`, noSeason: false };
    const by = new Map<Why, NightPart>();
    const nights = new Map<string, Night>();
    for (const h of searched) {
      const night = nightOf(h, date, days, seasons);
      const { why, line } = night;
      nights.set(h.key, night);
      let p = by.get(why);
      if (!p) by.set(why, (p = { why, names: [], lines: [] }));
      p.names.push(h.name);
      if (line && !p.lines.includes(line)) p.lines.push(line);
    }
    const parts = WHYS.flatMap((w) => by.get(w) ?? []);
    const able = by.get('check')?.names ?? [];
    const out = parts.filter((p) => p.why !== 'check').map((p) => t('its.night.ariaItem', { why: t(`its.why.${p.why}`), n: p.names.length }));
    const aria = [`${head}。`, t('its.night.aria', { total: searched.length, n: able.length }), out.length ? t('its.night.ariaOut', { list: out.join(t('its.night.ariaSep')) }) : ''].join('');
    const noSeason = !seasons[fiscalYear(date)] && searched.some((h) => ['summer', 'winter', 'both'].includes(h.roster?.kind ?? ''));
    return { ...base, able, parts, nights, aria, noSeason };
  });
}

// ---- The facilities ----
type Group = Region | 'new';
const GROUPS: readonly Group[] = ['kanto', 'near', 'far', 'new'];

export interface HotelRow {
  /** normName(name): the row's identity. */
  key: string;
  name: string;
  roster: RosterHotel | null;
  group: Group;
  /** Offered by the site but on no roster here (a new facility, or a spelling the roster doesn't have). */
  fresh: boolean;
  /** In the allow-list and not skipped: the runner may book it. */
  search: boolean;
  /** Neither searched nor skipped: offered since the allow-list was saved, nobody decided yet (新しい施設：○○). */
  undecided: boolean;
  /** The other spelling of what may be the same facility (an unverified roster name and a site name, one inside the
   *  other after normName): 探す on one doesn't cover the other (the lists match exactly). */
  similar: string | null;
}

/** Every facility the page lists, in the roster's order: the roster by group (関東, 近郊, 遠方), then 新しい施設: the
 *  seen names it doesn't have and any listed entry (the draft's, and the saved settings' so one let go in the draft
 *  stays listed) matching neither. An unverified roster name and a seen name, one inside the other, note each other
 *  (`similar`). */
export function hotelRows(d: Draft, seen: readonly string[], saved: Pick<Draft, 'skip'> & { search?: string[] } | null = null, roster: readonly RosterHotel[] = ROSTER): HotelRow[] {
  const skipped = new Set(d.skip.map(normName));
  const searched = new Set(d.search.map(normName));
  const rows = new Map<string, HotelRow>();
  const add = (name: string, r: RosterHotel | null, fresh: boolean) => {
    const key = normName(name);
    if (!key || rows.has(key)) return;
    const search = searched.has(key) && !skipped.has(key);
    rows.set(key, { key, name, roster: r, group: r?.region ?? 'new', fresh, search, undecided: !search && !skipped.has(key), similar: null });
  };
  for (const r of roster) add(r.name, r, false);
  for (const n of seen) add(n, null, true);
  for (const n of [...d.search, ...d.skip, ...(saved?.search ?? []), ...(saved?.skip ?? [])]) add(n, null, false);
  const all = [...rows.values()];
  const unverified = all.filter((r) => r.roster && !r.roster.verified);
  for (const r of all) {
    const u = r.fresh ? unverified.find((x) => !x.similar && (x.key.includes(r.key) || r.key.includes(x.key))) : undefined;
    if (u) [r.similar, u.similar] = [u.name, r.name];
  }
  return GROUPS.flatMap((g) => all.filter((r) => r.group === g));
}

/** A row of the list: its small line (area · kind · cutoff, and 「11/21のみ」 when it takes only some of the nights), or
 *  for one that takes none its reason in its place (季節外（冬季は12/19から） · 申込は10日前まで（11/12で受付終了） ·
 *  休館日 · 掲載終了; `fresh` false there: the line is the reason, not 新しい施設). */
export interface ListRow extends HotelRow { meta: string; label: string }
/** 施設's three parts: 探す (関東 / 近郊 / 遠方 / 新しい施設 by area), 日程に合わない (searched, but no night
 *  the stays list can take it: the bars' 受付終了 · 季節外 · 休館日 · 掲載終了 on every one), 除外 (not searched). The
 *  nights are the dates' rows (dateRows over the same rows: their `nights`) less the booked and those past every cutoff
 *  (none: every searched facility is in 探す). The counts agree with the bars: a facility the bars count as 探す on any
 *  night is in 探す, the rest searched in 日程に合わない. */
export interface HotelParts {
  search: ListRow[];
  regions: { id: Group; label: string; rows: ListRow[] }[];
  unfit: ListRow[];
  off: ListRow[];
}
/** A row closed by its application window: 「申込は10日前まで（11/12で受付終了）」, the date the last of those nights closed
 *  (the site's 「利用日のn日前まで」: the last day it takes an application for that night). */
function cutoffReason(n: number, nights: readonly string[]): string {
  const last = [...nights].sort().at(-1)!;
  return t('its.hotel.why.cutoff', { n, date: md(addDays(last, -n)) });
}

/** 「…のみ」 names at most ONLY_SHOWN nights, then 「ほかn日」. */
const ONLY_SHOWN = 3;
function onlyText(dates: readonly string[]): string {
  const shown = dates.slice(0, ONLY_SHOWN).map(md).join('・');
  return dates.length > ONLY_SHOWN ? t('its.hotel.onlyMore', { date: shown, n: dates.length - ONLY_SHOWN }) : t('its.hotel.only', { date: shown });
}

export function hotelParts(rows: readonly HotelRow[], dates: readonly DateRow[]): HotelParts {
  // a night past every cutoff (申込期限切れ) takes no facility: it would make every row 「…のみ」 and 受付終了, so it's
  // left out unless it's all there is (the bars still say it)
  const open = dates.filter((d) => d.note !== 'booked'), live = open.filter((d) => d.note !== 'late');
  const nights = live.length ? live : open;
  const search: ListRow[] = [], unfit: ListRow[] = [], off: ListRow[] = [];
  for (const r of listOrder(rows)) {
    const note = hotelNote(r);
    if (!r.search) {
      off.push({ ...r, meta: note, label: [r.name, t('its.hotel.offState')].join('、') });
      continue;
    }
    const each = nights.map((n) => ({ date: n.date, ...n.nights.get(r.key)! }));
    const takes = each.filter((x) => x.why === 'check');
    if (!nights.length || takes.length) {
      const only = takes.length < nights.length ? onlyText(takes.map((x) => x.date)) : null;
      search.push({ ...r, meta: [note, only].filter(Boolean).join(' · '), label: [r.name, t('its.hotel.onState'), only].filter(Boolean).join('、') });
      continue;
    }
    // 受付終了 named only when nothing else keeps it out (季節外 is why a 夏季 facility can't take November, not its
    // deadline)
    const all = WHYS.filter((w) => each.some((x) => x.why === w));
    const why = all.length > 1 ? all.filter((w) => w !== 'cutoff') : all;
    const reason = why.map((w) => w === 'season' ? t('its.hotel.why.season', { line: each.find((x) => x.why === w)!.line })
      : w === 'cutoff' ? cutoffReason(r.roster?.cutoff ?? D4, each.filter((x) => x.why === 'cutoff').map((x) => x.date))
        : t(`its.hotel.why.${w}`)).join('・');
    unfit.push({ ...r, meta: reason, fresh: false, label: [r.name, t('its.hotel.onState'), reason].join('、') });
  }
  const regions = GROUPS.map((id) => ({ id, label: t(`its.group.${id}`), rows: search.filter((r) => r.group === id) })).filter((g) => g.rows.length);
  return { search, regions, unfit, off };
}

/** 施設's fold: 「この日程で探す施設 30件」, 「関東 12・近郊 9・遠方 9」 and 「ほか10件は日程に合いません」 (null when none). */
export function hotelSummary(p: HotelParts): { title: string; line: string; more: string | null } {
  const counts = GROUPS.map((g) => ({ g, n: p.search.filter((r) => r.group === g).length })).filter((x) => x.n).map((x) => `${t(`its.group.${x.g}`)} ${x.n}`);
  return {
    title: t('its.hotel.sumSearch', { n: p.search.length }),
    line: counts.join('・'),
    more: p.unfit.length ? t('its.hotel.sumMore', { n: p.unfit.length }) : null
  };
}

/** Searched (on) or not (off), a facility at a time: off skips it; on lists it and un-skips it. */
export function setSearch(d: Draft, names_: readonly string[], on: boolean): Draft {
  const keys = new Set(names_.map(normName));
  const search = d.search.filter((s) => !keys.has(normName(s)));
  const skip = d.skip.filter((s) => !keys.has(normName(s)));
  return on
    ? { ...d, search: [...search, ...names_], skip }
    : { ...d, search, skip: [...skip, ...names_] };
}
export const toggleSearch = (d: Draft, r: Pick<HotelRow, 'name' | 'search'>): Draft => setSearch(d, [r.name], !r.search);

/** The presets: 関東だけ, 近郊まで (関東 and 近郊), 全部 (every row, the new ones too, never a delisted one). */
export type Preset = 'kanto' | 'near' | 'all';
export const PRESETS: readonly Preset[] = ['kanto', 'near', 'all'];
/** On no roster any more (スキージャム勝山: kept so a re-contract can't book it unseen): no preset turns it on, only its
 *  own switch. */
export const delisted = (r: HotelRow): boolean => !!r.roster && r.roster.kind === null;
const inPreset = (p: Preset, r: HotelRow): boolean =>
  !delisted(r) && (p === 'all' || (!!r.roster?.kind && (r.group === 'kanto' || (p === 'near' && r.group === 'near'))));

/** A preset applied: its facilities searched, every other listed one off. */
export function applyPreset(d: Draft, rows: readonly HotelRow[], p: Preset): Draft {
  return setSearch(setSearch(d, rows.filter((r) => !inPreset(p, r)).map((r) => r.name), false), rows.filter((r) => inPreset(p, r)).map((r) => r.name), true);
}
/** The preset the draft is now (exactly its facilities searched), or null. */
export const presetOf = (rows: readonly HotelRow[]): Preset | null => PRESETS.find((p) => rows.every((r) => r.search === inPreset(p, r))) ?? null;

/** A facility's small line: 箱根 · 直営 · 4日前まで, or 新しい施設. */
export function hotelNote(r: HotelRow): string {
  if (!r.roster) return r.fresh ? t('its.hotel.fresh') : '';
  return [r.roster.area, r.roster.kind && t(`its.kind.${r.roster.kind}`), r.roster.cutoff && t('its.cutoff', { n: r.roster.cutoff })].filter(Boolean).join(' · ');
}
