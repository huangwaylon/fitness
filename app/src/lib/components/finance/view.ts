// お金's screens' pure logic (the island's sheet and the /money app share it, components/finance), the old shared-expense
// app's (sharedfinances: identity.js PERSON_MARK, split.js toSplit / nextSplit / splitAtPercent, dates.js dayLabel /
// monthLabel, recurring.js templateFormProblem, i18n usePeopleLabels / useEntryTitle) on fitness's data model (basis
// points, A / B, contract/finance.ts). The money itself is lib/finance/'s. i18n keys come back with their params. Pure.
import { FIN_BP, isFinYen, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { parseYen } from '#lib/finance/money.ts';
import { defaultSplitFor, percentOf, shareFor } from '#lib/finance/split.ts';
import type { FinDraft } from '#lib/finance/recurring.ts';
import type { PersonId } from '#lib/types.ts';

/** The two people's names (their villagers'). */
export type Names = Record<PersonId, string>;
export const PEOPLE_AB: readonly PersonId[] = ['A', 'B'];
export const otherOf = (p: PersonId): PersonId => (p === 'A' ? 'B' : 'A');
/** Each person's mark (the old app's, by slot: A is the Sheet's p1, so the panda on both phones). */
export const PERSON_MARK: Record<PersonId, string> = { A: '🐼', B: '🐻' };
/** The even share: a row's meta line names no percentage at it. */
const EVEN = FIN_BP / 2;

/** The people as the old app names them for the viewer: 「あなた」 for me, else the name; its possessive and the
 *  phrase-ending form (English inflects). `t` is the caller's. */
export interface People {
  name: (p: PersonId) => string;
  label: (p: PersonId) => string;
  possessive: (p: PersonId) => string;
  independent: (p: PersonId) => string;
}
type T = (key: string, params?: Record<string, string | number>) => string;
export function peopleOf(names: Names, me: PersonId, t: T): People {
  return {
    name: (p) => names[p],
    label: (p) => (p === me ? t('fin.you') : names[p]),
    possessive: (p) => (p === me ? t('fin.yourPossessive') : t('fin.namePossessive', { name: names[p] })),
    independent: (p) => (p === me ? t('fin.yourIndependent') : t('fin.nameIndependent', { name: names[p] }))
  };
}

/** An entry's title: a settlement's 「精算」, else its note, else its category, else 「支出」. */
export const titleOf = (e: Pick<FinEntry, 'k' | 'desc' | 'cat'>, t: T): string =>
  e.k === 's' ? t('fin.entry.settled') : e.desc || e.cat || t('fin.entry.expense');

/** A row's second line, its parts: the category when the title is the note, and the viewer's share when it isn't the
 *  even one (a settlement: its direction instead). */
export function metaOf(e: Pick<FinEntry, 'k' | 'desc' | 'cat' | 'payer' | 'ps'>, me: PersonId): { settlement: boolean; category: string; percent: number | null } {
  if (e.k === 's') return { settlement: true, category: '', percent: null };
  return { settlement: false, category: e.desc ? e.cat : '', percent: e.ps === EVEN ? null : percentOf(shareFor(e, me)) };
}

const fmt = new Map<string, Intl.DateTimeFormat>();
/** A formatter on UTC (the dates are plain `YYYY-MM-DD`: never the device's zone). */
function dtf(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${locale}|${JSON.stringify(o)}`;
  let f = fmt.get(k);
  if (!f) fmt.set(k, (f = new Intl.DateTimeFormat(locale, { ...o, timeZone: 'UTC' })));
  return f;
}
const utc = (d: string): Date => new Date(`${d}T00:00:00Z`);

/** A month `YYYY-MM` as its heading: 「11月」, with the year when it isn't `thisMonth`'s (「2025年11月」). */
export const monthLabel = (month: string, thisMonth: string, locale = 'ja'): string =>
  dtf(locale, month.slice(0, 4) === thisMonth.slice(0, 4) ? { month: 'long' } : { year: 'numeric', month: 'long' }).format(utc(`${month}-01`));

/** A day's heading: 今日, 昨日, else 「8月5日(水)」 (the year too when it isn't today's). */
export function dayLabel(d: string, today: string, labels: { today: string; yesterday: string }, locale = 'ja'): string {
  if (d === today) return labels.today;
  const y = new Date(utc(today).getTime() - 86_400_000).toISOString().slice(0, 10);
  if (d === y) return labels.yesterday;
  const o: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
  return dtf(locale, d.slice(0, 4) === today.slice(0, 4) ? o : { ...o, year: 'numeric' }).format(utc(d));
}

/** The split control's state (split.js): `default` follows the payer's configured share (a template's only), `even`
 *  half, `custom` a percentage of the PAYER's share (`ps`: its basis points, exact: an imported 33.3 % stays so until
 *  the slider moves). */
export interface Split {
  mode: 'default' | 'even' | 'custom';
  pct: number;
  ps: number | null;
}
/** A stored share as the control: null → default, half → even, else custom. */
export function toSplit(ps: number | null, configured = EVEN): Split {
  if (ps === null) return { mode: 'default', pct: percentOf(configured), ps: null };
  return { mode: ps === EVEN ? 'even' : 'custom', pct: percentOf(ps), ps };
}
/** A mode picked: custom starts on the configured share (custom at exactly half still reads custom). */
export function nextSplit(mode: Split['mode'], configured: number): Split {
  if (mode === 'default') return toSplit(null, configured);
  if (mode === 'even') return toSplit(EVEN);
  return { mode: 'custom', pct: percentOf(configured), ps: configured };
}
/** The slider or a preset: custom at a whole percent. */
export const splitAtPercent = (pct: number): Split => ({ mode: 'custom', pct, ps: pct * 100 });
/** The control as shown: what was set (`held`), else the payer's configured share (an entry's null: following it, so a
 *  payer switch re-derives it). */
export const shownSplit = (held: Split | null, configured: number): Split => held ?? toSplit(configured);
/** The share a split saves: even's half, custom's own, default's null (a template's blank: it keeps following). */
export const savedShare = (s: Split): number | null => (s.mode === 'even' ? EVEN : s.ps);

/** The entry form as typed (EntryFormSheet's fields): `held` the split control's own state, null while an entry
 *  follows the payer's default. */
export interface Draft {
  k: 'x' | 's';
  amt: string;
  desc: string;
  cat: string;
  payer: PersonId;
  d: string;
  held: Split | null;
}

/** A new expense: paid by me, on `day`, the first category, following the payer's default split. */
export const newDraft = (me: PersonId, day: string, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: 'x', amt: '', desc: '', cat: config.cats[0] ?? '', payer: me, d: day, held: null });

/** An entry's draft (編集): its share as stored, pinned. */
export const draftOf = (e: FinEntry, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: e.k, amt: String(e.amt), desc: e.desc, cat: e.cat || (e.k === 's' ? '' : config.cats[0] ?? ''), payer: e.payer, d: e.d, held: e.k === 's' ? null : toSplit(e.ps) });

/** A recurring month as an ADD (a variable amount opens empty; a blank share follows the payer's default). */
export const draftOfRecurring = (r: FinDraft, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: 'x', amt: r.amt ? String(r.amt) : '', desc: r.desc, cat: r.cat || (config.cats[0] ?? ''), payer: r.payer, d: r.d, held: r.ps === null ? null : toSplit(r.ps) });

/** The amount a draft says, or null when it can't be saved (whole yen, 1…100,000,000). */
export function draftYen(amt: string): number | null {
  const y = parseYen(amt);
  return y !== null && isFinYen(y) ? y : null;
}

/** The entry a draft saves under `id` (null: the amount is refused). An edit clears a delete and never carries the
 *  import's mark. */
export function entryOf(d: Draft, id: string, config: Pick<FinConfig, 'split'>): FinEntry | null {
  const amt = draftYen(d.amt);
  if (amt === null) return null;
  const ps = d.k === 's' ? 0 : (savedShare(shownSplit(d.held, defaultSplitFor(config, d.payer))) ?? defaultSplitFor(config, d.payer));
  return { id, k: d.k, d: d.d, amt, payer: d.payer, ps, desc: d.k === 's' ? d.desc : d.desc.trim(), cat: d.k === 's' ? '' : d.cat };
}

/** The template form as typed. */
export interface TplDraft {
  desc: string;
  amt: string;
  cat: string;
  payer: PersonId;
  day: string;
  held: Split;
}
export const tplDraftOf = (t: FinTemplate, config: Pick<FinConfig, 'split'>): TplDraft =>
  ({ desc: t.desc, amt: t.amt === null ? '' : String(t.amt), cat: t.cat, payer: t.payer, day: String(t.day), held: toSplit(t.ps, defaultSplitFor(config, t.payer)) });
/** A new cost: mine, from this month, every month, on the 1st, following the default split. */
export const newTemplate = (id: string, me: PersonId, month: string, config: Pick<FinConfig, 'cats'>): FinTemplate =>
  ({ id, desc: '', cat: config.cats[0] ?? '', payer: me, amt: null, ps: null, months: [], day: 1, from: month, to: null });

/** Which field a template submit refuses, in the form's order (recurring.js templateFormProblem): a blank amount is
 *  VALID (a variable cost); a typed one must be whole yen. */
export function templateProblem(d: Pick<TplDraft, 'desc' | 'amt' | 'day'>): 'desc' | 'amt' | 'day' | null {
  if (!d.desc.trim()) return 'desc';
  if (d.amt.trim() && draftYen(d.amt) === null) return 'amt';
  const n = Number(d.day);
  if (!/^\d{1,2}$/.test(d.day.trim()) || n < 1 || n > 31) return 'day';
  return null;
}
/** The template a checked draft saves (the scheduling fields ride along untouched). */
export const templateOf = (t: FinTemplate, d: TplDraft): FinTemplate =>
  ({ ...t, desc: d.desc.trim(), amt: d.amt.trim() ? draftYen(d.amt) : null, cat: d.cat, payer: d.payer, day: Number(d.day), ps: savedShare(d.held) });

/** The donut's slices (SummaryCard, DonutChart.jsx): the month's categories with a spend, biggest first as given, at
 *  most `max`; past it, the tail folded into one 「その他」 (`other`). A category itself named so joins the fold, so
 *  the legend never lists that name twice. `uncategorized` names the blank category. */
export function donutSlices(byCat: readonly { cat: string; amt: number }[], other: string, uncategorized: string, max = 6): { key: string; label: string; amt: number }[] {
  const list = byCat.filter((c) => c.amt > 0).map((c) => ({ key: c.cat, label: c.cat || uncategorized, amt: c.amt }));
  if (list.length <= max) return list;
  const own = list.filter((s) => s.label !== other);
  const tail = [...own.slice(max - 1), ...list.filter((s) => s.label === other)];
  return [...own.slice(0, max - 1), { key: '\u0000other', label: other, amt: tail.reduce((n, c) => n + c.amt, 0) }];
}
