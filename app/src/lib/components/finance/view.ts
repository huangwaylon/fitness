// お金's screens' pure logic (the island's sheet, the /money app, parts of the desk): people, titles, dates, the cost
// form, the donut. The money itself is lib/finance/'s. i18n keys come back with their params. Pure.
import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import { parseDay } from '#lib/finance/money.ts';
import { defaultSplitFor, percentOf, shareFor } from '#lib/finance/split.ts';
import { draftYen, EVEN, savedShare, toSplit, type Split } from './entryDraft.ts';
import type { PersonId } from '#lib/types.ts';

/** The two people's names (their villagers'). */
export type Names = Record<PersonId, string>;
export const PEOPLE_AB: readonly PersonId[] = ['A', 'B'];
export const otherOf = (p: PersonId): PersonId => (p === 'A' ? 'B' : 'A');
/** Each person's mark, by slot (A's the panda, on both phones). */
export const PERSON_MARK: Record<PersonId, string> = { A: '🐼', B: '🐻' };

/** The people as named for the viewer: 「あなた」 for me, else the name; its possessive and the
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

/** Which field a template submit refuses, in the form's order: a blank amount is
 *  VALID (a variable cost); a typed one must be whole yen. */
export function templateProblem(d: Pick<TplDraft, 'desc' | 'amt' | 'day'>): 'desc' | 'amt' | 'day' | null {
  if (!d.desc.trim()) return 'desc';
  if (d.amt.trim() && draftYen(d.amt) === null) return 'amt';
  if (parseDay(d.day) === null) return 'day';
  return null;
}
/** The template a checked draft saves (the scheduling fields ride along untouched). */
export const templateOf = (t: FinTemplate, d: TplDraft): FinTemplate =>
  ({ ...t, desc: d.desc.trim(), amt: d.amt.trim() ? draftYen(d.amt) : null, cat: d.cat, payer: d.payer, day: parseDay(d.day) ?? t.day, ps: savedShare(d.held) });

/** The donut's slices (SummaryCard): the month's categories with a spend, biggest first as given, at
 *  most `max`; past it, the tail folded into one 「その他」 (`other`). A category itself named so joins the fold, so
 *  the legend never lists that name twice. `uncategorized` names the blank category. */
export function donutSlices(byCat: readonly { cat: string; amt: number }[], other: string, uncategorized: string, max = 6): { key: string; label: string; amt: number }[] {
  const list = byCat.filter((c) => c.amt > 0).map((c) => ({ key: c.cat, label: c.cat || uncategorized, amt: c.amt }));
  if (list.length <= max) return list;
  const own = list.filter((s) => s.label !== other);
  const tail = [...own.slice(max - 1), ...list.filter((s) => s.label === other)];
  return [...own.slice(0, max - 1), { key: '\u0000other', label: other, amt: tail.reduce((n, c) => n + c.amt, 0) }];
}

/** Two flat records the same, key by key (an entry: strings, numbers and flags). */
const sameFlat = (a: object, b: object): boolean => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
};
/** A keeper of entries' identity across folds: each call's entries, the previous call's object for each one unchanged
 *  (by id, field by field), so a keyed list re-renders only the rows that changed. */
export function entryKeeper(): (list: readonly FinEntry[]) => FinEntry[] {
  let last = new Map<string, FinEntry>();
  return (list) => {
    const next = new Map<string, FinEntry>();
    const out = list.map((e) => {
      const was = last.get(e.id);
      const kept = was && was !== e && sameFlat(was, e) ? was : e;
      next.set(e.id, kept);
      return kept;
    });
    last = next;
    return out;
  };
}
