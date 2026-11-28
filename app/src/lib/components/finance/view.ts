// お金's screens' pure logic (the phone's sheet and the /money app share it, components/finance/*): the balance in words,
// the months and days as labels, the entry form's draft (read from an entry, checked, written back as the contract's
// entry: lib/contract/finance.ts), the split's presets and their breakdown, each recurring cost's state in a month.
// The money itself is lib/finance/'s (finSplit, the balance, the recurring months); i18n keys are returned with their
// params, the component says them. Pure.
import { FIN_BP, finSplit, isFinYen, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { parseYen } from '#lib/finance/money.ts';
import { defaultSplitFor, percentOf, shareFor } from '#lib/finance/split.ts';
import { recurringRows, recordableEntry, type FinDraft } from '#lib/finance/recurring.ts';
import type { Balance } from '#lib/finance/balance.ts';
import type { PersonId } from '#lib/types.ts';

/** The two people's names as the screen says them (their villagers'). */
export type Names = Record<PersonId, string>;
/** A key and its params, for t(). */
export interface Words { key: string; params?: Record<string, string | number> }

export const otherOf = (p: PersonId): PersonId => (p === 'A' ? 'B' : 'A');

/** The balance as words: the line under the figure and the sentence a screen reader hears (the figure's aria-label:
 *  the amount said in it, never only drawn), `amt` the figure (0 settled) and whose colour it wears (null settled). */
export function balanceWords(b: Balance, names: Names, yen: (n: number) => string): { line: Words; say: Words; amt: number; who: PersonId | null } {
  if (!b.debtor || !b.creditor) return { line: { key: 'fin.settled' }, say: { key: 'fin.settledSay' }, amt: 0, who: null };
  const params = { debtor: names[b.debtor], creditor: names[b.creditor] };
  return { line: { key: 'fin.owes', params }, say: { key: 'fin.owesSay', params: { ...params, amt: yen(b.amt) } }, amt: b.amt, who: b.debtor };
}

const fmt = new Map<string, Intl.DateTimeFormat>();
/** A formatter on UTC (the dates are plain `YYYY-MM-DD`: never the device's zone, which shifts a day west of UTC). */
function dtf(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${locale}|${JSON.stringify(o)}`;
  let f = fmt.get(k);
  if (!f) fmt.set(k, (f = new Intl.DateTimeFormat(locale, { ...o, timeZone: 'UTC' })));
  return f;
}
const utc = (d: string): Date => new Date(`${d}T00:00:00Z`);

/** A month `YYYY-MM` as a label: 「11月」, its year too when it isn't `thisMonth`'s (「2025年11月」). */
export const monthLabel = (month: string, thisMonth: string, locale = 'ja'): string =>
  dtf(locale, month.slice(0, 4) === thisMonth.slice(0, 4) ? { month: 'long' } : { year: 'numeric', month: 'long' }).format(utc(`${month}-01`));

/** A day `YYYY-MM-DD` as a section's label: 「11/28(土)」. */
export const dayLabel = (d: string, locale = 'ja'): string => dtf(locale, { month: 'numeric', day: 'numeric', weekday: 'short' }).format(utc(d));

/** The months the switcher steps through: from the oldest with data (or `current`) up to `current`, never past it. */
export function monthRange(present: readonly string[], current: string): { first: string; last: string } {
  const oldest = present.length ? present[present.length - 1] : current;
  return { first: oldest < current ? oldest : current, last: current };
}

/** The entry form as typed: `amt` the field's text, `ps` the payer's share or null for the payer's default
 *  (resolved on save: a config edit later changes no entry, forward only), `k` 's' a settlement (its share 0). */
export interface Draft {
  k: 'x' | 's';
  amt: string;
  desc: string;
  cat: string;
  payer: PersonId;
  d: string;
  ps: number | null;
}

/** A new expense's draft: paid by me, today, the payer's default split. */
export const newDraft = (me: PersonId, today: string): Draft => ({ k: 'x', amt: '', desc: '', cat: '', payer: me, d: today, ps: null });

/** A settlement's draft: what squares the balance (the debtor pays it), or one from me with no amount when settled. */
export function settleDraft(b: Balance, me: PersonId, today: string): Draft {
  return { k: 's', amt: b.amt ? String(b.amt) : '', desc: '', cat: '', payer: b.debtor ?? me, d: today, ps: 0 };
}

/** An entry's draft (編集), its share as stored. */
export const draftOf = (e: FinEntry): Draft => ({ k: e.k, amt: String(e.amt), desc: e.desc, cat: e.cat, payer: e.payer, d: e.d, ps: e.ps });

/** A recurring cost's month as a draft (a variable amount opens empty). */
export const draftOfRecurring = (r: FinDraft): Draft => ({ k: 'x', amt: r.amt ? String(r.amt) : '', desc: r.desc, cat: r.cat, payer: r.payer, d: r.d, ps: r.ps });

/** What's missing (each said at its field): an amount (whole yen, 1…100,000,000), a category on an expense. */
export function draftErrors(d: Draft): { amt: boolean; cat: boolean } {
  const amt = parseYen(d.amt);
  return { amt: amt === null || !isFinYen(amt), cat: d.k === 'x' && !d.cat };
}

/** The share the draft saves: a settlement's 0, else its own or the payer's default now. */
export const draftShare = (d: Draft, config: Pick<FinConfig, 'split'>): number => (d.k === 's' ? 0 : (d.ps ?? defaultSplitFor(config, d.payer)));

/** The entry a checked draft saves under `id` (null while it has errors). An edit clears a delete (a live entry is
 *  edited) and never carries the import's mark (the record's alone to set). */
export function entryOf(d: Draft, id: string, config: Pick<FinConfig, 'split'>): FinEntry | null {
  const e = draftErrors(d);
  if (e.amt || e.cat) return null;
  return { id, k: d.k, d: d.d, amt: parseYen(d.amt)!, payer: d.payer, ps: draftShare(d, config), desc: d.desc.trim(), cat: d.k === 's' ? '' : d.cat };
}

/** The split's presets for a payer, as the form offers them: いつもの (null: the payer's default), 半分, 全部 the payer,
 *  全部 the other; and the draft's own share when it is none of those (an imported 70 %), so it stays picked. */
export type SplitPick = 'def' | 'half' | 'payer' | 'other' | 'own';
export function splitPresets(ps: number | null): { id: SplitPick; ps: number | null }[] {
  const out: { id: SplitPick; ps: number | null }[] = [{ id: 'def', ps: null }, { id: 'half', ps: FIN_BP / 2 }, { id: 'payer', ps: FIN_BP }, { id: 'other', ps: 0 }];
  if (ps !== null && !out.some((p) => p.ps === ps)) out.push({ id: 'own', ps });
  return out;
}
/** The preset a draft's share is (null: いつもの). */
export const splitPickOf = (ps: number | null): SplitPick => splitPresets(ps).find((p) => p.ps === ps)!.id;

/** What each person bears of `amt` yen at the payer's share `ps` (finSplit: the two add back to it). */
export function breakdown(amt: number, ps: number, payer: PersonId): Record<PersonId, number> {
  const { payerYen, otherYen } = finSplit(amt, ps);
  return payer === 'A' ? { A: payerYen, B: otherYen } : { A: otherYen, B: payerYen };
}

/** The share of an entry `me` bears, as a whole percent (a row's meta line: the viewer's side). */
export const myPercent = (e: Pick<FinEntry, 'payer' | 'ps'>, me: PersonId): number => percentOf(shareFor(e, me));

/** A recurring cost's state in a month, for its row: recorded, still to record (`entry`: what one tap writes; null: the
 *  form opens, a variable amount), not this month (out of its months), stopped (retired before it). */
type RecurState = 'recorded' | 'due' | 'off' | 'stopped';
export interface RecurRow { t: FinTemplate; state: RecurState; draft: FinDraft | null; entry: FinEntry | null }
export function recurRows(templates: readonly FinTemplate[], ids: { has(id: string): boolean }, month: string, config: Pick<FinConfig, 'split'>): RecurRow[] {
  return recurringRows(templates, ids, month).map(({ template: t, scheduled, recorded, draft }) => {
    const state: RecurState = recorded ? 'recorded' : scheduled ? 'due' : t.to !== null && month > t.to ? 'stopped' : 'off';
    return { t, state, draft, entry: draft ? recordableEntry(draft, config) : null };
  });
}

/** The chart's categories: the biggest few, the rest summed as one (`rest`), each with its share of the month. */
export function chartBars(byCat: readonly { cat: string; amt: number }[], most = 6): { cat: string | null; amt: number; frac: number }[] {
  const top = byCat.slice(0, byCat.length > most ? most - 1 : most);
  const rest = byCat.slice(top.length).reduce((n, c) => n + c.amt, 0);
  const max = Math.max(1, ...top.map((c) => c.amt), rest);
  return [...top.map((c) => ({ cat: c.cat, amt: c.amt, frac: c.amt / max })), ...(rest ? [{ cat: null, amt: rest, frac: rest / max }] : [])];
}
