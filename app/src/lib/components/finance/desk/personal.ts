// The desk's Personal tab (PersonalPanel.svelte; docs/finance.md "The desktop"): a member's own bank lines decided
// personal, their monthly totals by category beside the member's share of the shared expenses, and a line switched
// between personal and shared, each switch one group (the entry it creates or deletes and the line). Pure.
import type { FinBank } from '#lib/contract/finBank.ts';
import { FIN_CAT, finSplit, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import type { PersonId } from '#lib/types.ts';
import type { Batch } from './batches.ts';

type Data = Record<string, unknown>;

export interface PersonalMonth {
  month: string;
  /** Personal spending (money out less personal refunds), and by category (largest first; '' uncategorized). */
  personal: number;
  byCat: [string, number][];
  /** The member's own part of the month's shared expenses (refunds less), whoever paid. */
  shared: number;
}

/** Each month's personal total by category and the member's share of the shared, newest month first. */
export function personalMonths(bank: Iterable<FinBank>, entries: readonly FinEntry[], me: PersonId): PersonalMonth[] {
  const m = new Map<string, { personal: number; cats: Map<string, number>; shared: number }>();
  const at = (month: string) => m.get(month) ?? (m.set(month, { personal: 0, cats: new Map(), shared: 0 }), m.get(month)!);
  for (const b of bank) {
    if (b.v !== 'p' || b.gone !== undefined) continue;
    const r = at(b.d.slice(0, 7)), cat = b.cat ?? '';
    r.personal -= b.yen;
    r.cats.set(cat, (r.cats.get(cat) ?? 0) - b.yen);
  }
  for (const e of entries) {
    if (e.del !== undefined || e.k !== 'x') continue;
    const { payerYen, otherYen } = finSplit(e.amt, e.ps);
    at(e.d.slice(0, 7)).shared += e.payer === me ? payerYen : otherYen;
  }
  return [...m].sort(([a], [b]) => (a < b ? 1 : -1)).map(([month, r]) => ({ month, personal: r.personal, shared: r.shared, byCat: [...r.cats].sort((a, b) => b[1] - a[1]) }));
}

const facts = (b: FinBank): Data => {
  const { x: _x, v: _v, cat: _c, ...f } = b;
  return f;
};

/** A personal line made shared: a new expense (a refund for money in) at the member's default split, and the line
 *  linked to it: one group. */
export function toShared(b: FinBank, me: PersonId, config: Pick<FinConfig, 'split'>, id: string): Batch['ops'] {
  const e: FinEntry = { id, k: 'x', d: b.d, amt: -b.yen, payer: me, ps: defaultSplitFor(config, me), desc: b.memo, cat: b.cat ?? '' };
  return [{ type: 'fin_e', before: null, after: e as unknown as Data }, { type: 'fin_b', before: { ...b }, after: { ...facts(b), x: id } }];
}

/** A shared line made personal: its entry deleted and the line personal (the entry's category kept): one group. */
export function toPersonal(b: FinBank, e: FinEntry, now: number): Batch['ops'] {
  return [
    { type: 'fin_e', before: { ...e }, after: { ...e, del: now } as unknown as Data },
    { type: 'fin_b', before: { ...b }, after: { ...facts(b), v: 'p', ...(e.cat ? { cat: e.cat } : {}) } }
  ];
}

/** A personal line's category changed ('' none). */
export function withCat(b: FinBank, cat: string): Batch['ops'] {
  const c = cleanLine(cat, FIN_CAT);
  const { cat: _c, ...rest } = b;
  return [{ type: 'fin_b', before: { ...b }, after: { ...rest, ...(c ? { cat: c } : {}) } }];
}
