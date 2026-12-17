// One entry as typed, the phone's form (EntryForm.svelte) and the desk's dialog (desk/EntryDialog.svelte) alike: its
// defaults on open, the share it follows (the payer's default until one is set; a set share is the PAYER's, basis
// points, and stays across a payer switch), the amount / date / share read from what's typed, what a save refuses, and
// the fin_e it saves. The split is the contract's (finSplit: payer's part = round(amt × ps / FIN_BP)). Pure, but for
// amountMessage's strings.
import { FIN_AMT_MAX, isFinYen, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
import { isLocalDate } from '#lib/contract/api.ts';
import { parseYen, percentBp } from '#lib/finance/money.ts';
import { defaultSplitFor, EVEN, percentOf } from '#lib/finance/split.ts';
import type { FinDraft } from '#lib/finance/recurring.ts';
import type { PersonId } from '#lib/types.ts';
import { t } from './lang.svelte.ts';

/** The split control's state: `default` follows the payer's configured share (a template's only), `even`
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

/** The amount typed, or null when it can't be saved (whole yen, 1…100,000,000; full-width digits, ￥ and ，as a
 *  Japanese keyboard types them). */
export function draftYen(amt: string): number | null {
  const y = parseYen(amt);
  return y !== null && isFinYen(y) ? y : null;
}

const GROUPED = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
/** An amount box off focus: a valid amount grouped (`7,300`), anything else as typed. */
export const groupedAmount = (amt: string): string => {
  const y = draftYen(amt);
  return y === null ? amt : GROUPED.format(y);
};
/** A valid amount's bare digits (`7,300` → `7300`), anything else as given. */
const bareAmount = (amt: string): string => {
  const y = draftYen(amt);
  return y === null ? amt : String(y);
};
/** An amount box as typed in: a grouped amount typed on (`7,3001`: no longer thousands, and parseYen would read its
 *  comma as a decimal point, ¥7) loses its commas (`73001`); anything else as typed. */
export function typedAmount(amt: string): string {
  if (!/[,，]/.test(amt) || /^[¥￥]?\s*\d{1,3}(,\d{3})+$/.test(amt.trim())) return amt;
  const bare = amt.replace(/[,，]/g, '');
  return draftYen(bare) === null ? amt : bare;
}
/** Why an amount typed can't be saved: `max` past the bound (1億), `bad` anything else; null: it can. */
function amountProblem(amt: string): 'max' | 'bad' | null {
  if (draftYen(amt) !== null) return null;
  return (parseYen(amt) ?? 0) > FIN_AMT_MAX ? 'max' : 'bad';
}
/** What an amount box that can't be saved says (every form's, phone and desk): past the bound (1億) the bound, else an
 *  example; `optional` a template's (blank: the amount varies). */
export const amountMessage = (amt: string, optional = false): string =>
  amountProblem(amt) === 'max' ? t('fin.form.amountMax') : optional ? t('fin.err.tplAmount') : t('fin.form.amountError', { example: '1250' });
/** Two forms' input the same, an amount's grouping aside (the discard question's measure). */
export const sameTyped = <D extends { amt: string }>(a: D, b: D): boolean =>
  JSON.stringify({ ...a, amt: bareAmount(a.amt) }) === JSON.stringify({ ...b, amt: bareAmount(b.amt) });

/** The entry form as typed: `held` the split control's own state, null while an entry
 *  follows the payer's default; `refund` an expense's negative amount (a refund the desk recorded from the bank): the
 *  amount typed is its size, the sign kept. */
export interface Draft {
  k: 'x' | 's';
  amt: string;
  refund?: true;
  desc: string;
  cat: string;
  payer: PersonId;
  d: string;
  held: Split | null;
}

/** A new expense: paid by me, on `day`, the first category, following the payer's default split. */
export const newDraft = (me: PersonId, day: string, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: 'x', amt: '', desc: '', cat: config.cats[0] ?? '', payer: me, d: day, held: null });

/** A new settlement (the desk's 精算): the one who owes paying back what's owed (`settle`; none: mine, blank), its
 *  note `desc` (the caller's word, 精算). */
export const settleDraft = (settle: { payer: PersonId; amt: number } | null, me: PersonId, day: string, desc: string): Draft =>
  ({ k: 's', amt: settle ? String(settle.amt) : '', desc, cat: '', payer: settle?.payer ?? me, d: day, held: null });

/** An entry's draft (編集): its share as stored, pinned; a refund's amount its size (`refund` keeps the sign). */
const draftFromEntry = (e: FinEntry, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: e.k, amt: String(Math.abs(e.amt)), ...(e.amt < 0 && { refund: true as const }), desc: e.desc, cat: e.cat || (e.k === 's' ? '' : config.cats[0] ?? ''), payer: e.payer, d: e.d, held: e.k === 's' ? null : toSplit(e.ps) });

/** A recurring month as an ADD (a variable amount opens empty; a blank share follows the payer's default), or an add the
 *  record refused for its category (/money, standalone.svelte.ts refusedAdd: a refund's size marked). A category
 *  Settings no longer has gives way to the first (a new entry of it is refused: contract/finCats.ts). */
const draftFromInstance = (r: FinDraft, config: Pick<FinConfig, 'cats'>): Draft =>
  ({ k: 'x', amt: r.amt ? String(Math.abs(r.amt)) : '', ...(r.amt < 0 && { refund: true as const }), desc: r.desc, cat: config.cats.includes(r.cat) ? r.cat : (config.cats[0] ?? ''), payer: r.payer, d: r.d, held: r.ps === null ? null : toSplit(r.ps) });

/** What the phone's form opens on (MoneyView: built without this module, which loads with the form). */
export type Opening = { from: 'new'; me: PersonId; day: string } | { from: 'entry'; e: FinEntry } | { from: 'instance'; d: FinDraft };
/** The form's starting draft for an opening. */
export const draftOf = (o: Opening, config: Pick<FinConfig, 'cats'>): Draft =>
  o.from === 'new' ? newDraft(o.me, o.day, config) : o.from === 'entry' ? draftFromEntry(o.e, config) : draftFromInstance(o.d, config);

/** The share the draft saves (the payer's, basis points): a settlement's 0, else what's set, else the payer's default. */
export function draftShare(d: Pick<Draft, 'k' | 'payer' | 'held'>, config: Pick<FinConfig, 'split'>): number {
  if (d.k === 's') return 0;
  const configured = defaultSplitFor(config, d.payer);
  return savedShare(shownSplit(d.held, configured)) ?? configured;
}

/** A share as a percent box shows it, exact to its basis points (8000 → `80`, 3333 → `33.33`). */
export const shareText = (bp: number): string => String(bp / 100);

/** The share typed as a percent (`60`, `60%`, or to two decimals, `33.33`) as the split control; null for junk. */
export function splitOfText(text: string): Split | null {
  const bp = percentBp(text);
  return bp === null ? null : toSplit(bp);
}
/** The share typed (splitOfText) set on the draft; null for junk. */
export function withShareText<D extends Pick<Draft, 'held'>>(d: D, text: string): D | null {
  const held = splitOfText(text);
  return held && { ...d, held };
}

/** The fields a save refuses, in the form's order: an amount not whole yen 1…1億, a date not on the calendar. */
export function draftProblems(d: Pick<Draft, 'amt' | 'd'>): ('amt' | 'd')[] {
  const out: ('amt' | 'd')[] = [];
  if (draftYen(d.amt) === null) out.push('amt');
  if (!isLocalDate(d.d)) out.push('d');
  return out;
}

/** The entry a draft saves under `id` (null: refused, draftProblems). An edit clears a delete; a settlement keeps its
 *  note as it is and no category; a refund's amount stays negative. */
export function entryFromDraft(d: Draft, id: string, config: Pick<FinConfig, 'split'>): FinEntry | null {
  const yen = draftYen(d.amt);
  if (yen === null || !isLocalDate(d.d)) return null;
  const amt = d.refund && d.k === 'x' ? -yen : yen;
  return { id, k: d.k, d: d.d, amt, payer: d.payer, ps: draftShare(d, config), desc: d.k === 's' ? d.desc : d.desc.trim(), cat: d.k === 's' ? '' : d.cat };
}
