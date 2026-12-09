// A recurring cost's form, the phone's (TemplateForm, SettingsSheet) and the desk's (desk/RecurPanel): the draft as
// typed, what a save refuses, and the fin_t it saves. Apart from view.ts, which /money's first load carries. Pure.
import { FIN_DESC, type FinConfig, type FinTemplate } from '#lib/contract/finance.ts';
import { parseDay } from '#lib/finance/money.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import { draftYen, savedShare, splitOfText, toSplit, type Split } from './entryDraft.ts';
import type { PersonId } from '#lib/types.ts';

/** The template form as typed, the phone's (TemplateForm) and the desk's (desk/RecurPanel): `held` the phone's split
 *  control (the desk's form has none: its percent box goes through heldOfShare at save); `months`, `from` and `to`
 *  (blank: keeps going) the desk's (the phone's form carries them untouched). */
export interface TplDraft {
  desc: string;
  amt: string;
  cat: string;
  payer: PersonId;
  day: string;
  held: Split;
  months: number[];
  from: string;
  to: string;
}
export const tplDraftOf = (t: FinTemplate, config: Pick<FinConfig, 'split'>): TplDraft => ({
  desc: t.desc, amt: t.amt === null ? '' : String(t.amt), cat: t.cat, payer: t.payer, day: String(t.day), held: toSplit(t.ps, defaultSplitFor(config, t.payer)),
  months: [...t.months], from: t.from, to: t.to ?? ''
});
/** The desk's percent box as the split: blank follows the payer's default (`configured`), else the payer's share as
 *  typed (`60`, `33.33`, `60%`); null for junk. */
export const heldOfShare = (text: string, configured: number): Split | null =>
  text.trim() ? splitOfText(text) : toSplit(null, configured);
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
/** The template a checked draft saves: its note trimmed and capped (FIN_DESC), a blank amount null (it varies), its
 *  months in order, a blank end null. */
export const templateOf = (t: FinTemplate, d: TplDraft): FinTemplate => ({
  ...t, desc: d.desc.trim().slice(0, FIN_DESC), amt: d.amt.trim() ? draftYen(d.amt) : null, cat: d.cat, payer: d.payer, day: parseDay(d.day) ?? t.day, ps: savedShare(d.held),
  months: [...d.months].sort((x, y) => x - y), from: d.from, to: d.to || null
});
