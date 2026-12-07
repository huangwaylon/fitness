// The desk's Bank tab (BankPanel.svelte; docs/finance.md "The desktop"): the member's own statement, every line kept,
// each with its status (shared: linked to a live entry, with that entry's split; personal; not spending; pending), the
// filters (status, months, words), each month's totals by status and by category beside the member's share of the
// shared, and a past decision changed: a line (or many) included as shared, made personal, not spending or pending
// again, each change one group (the entries it creates, deletes or relinks with the lines). The owner's alone: the
// record never sends another's lines (contract/finSlot.ts FIN_AUDIENCE). Pure.
import { memoDesc } from '#lib/contract/bankMemo.ts';
import { bankMeaning, linkAgrees, type BankMeaning, type FinBank } from '#lib/contract/finBank.ts';
import { FIN_CAT, finSplit, splitText, type FinEntry } from '#lib/contract/finance.ts';
import { fold } from '#lib/contract/fold.ts';
import { cleanLine } from '#lib/contract/text.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, type Batch, type Op } from './batches.ts';

type Data = Record<string, unknown>;

/** A line's status: linked to a live entry (shared, a refund or a settlement), personal, not spending, or none. */
export type BankStatus = 'shared' | 'personal' | 'notspend' | 'pending';
/** The Status filter: excluded (personal and not spending: the default), every line, one status, or the lines an
 *  import just left out (`run`). */
export type StatusFilter = 'excluded' | 'all' | BankStatus | 'run';

export interface BankRow {
  b: FinBank;
  /** Its live entry (none: not linked, or its entry deleted). */
  e: FinEntry | undefined;
  status: BankStatus;
  /** What it is (its entry's kind told), or `deleted`: linked to an entry since deleted (pending again). */
  what: BankMeaning | 'deleted';
  /** The memo as shown (bankMemo.ts memoDesc) and folded for the search. */
  label: string;
  hay: string;
  /** The category: a personal line's own, a linked one's entry's. */
  cat: string;
  /** An entry this line's inclusion may bring back: its own deleted entry, or a deleted expense of its day, yen and
   *  sign no other line links (a past decision undone). */
  past: FinEntry | null;
}

const statusOf = (m: BankMeaning): BankStatus => (m === 'personal' || m === 'notspend' || m === 'pending' ? m : 'shared');

/** Every line kept (gone ones out), newest first, with its status, entry and relink candidate. */
export function bankRows(bank: Iterable<FinBank>, all: ReadonlyMap<string, FinEntry>, me: PersonId): BankRow[] {
  const lines = [...bank].filter((b) => b.gone === undefined);
  const named = new Set(lines.filter((b) => b.x).map((b) => b.x!));
  const deleted = new Map<string, FinEntry[]>();
  for (const e of all.values()) {
    if (e.del === undefined || e.k !== 'x' || named.has(e.id)) continue;
    const k = `${e.d}|${Math.abs(e.amt)}`;
    (deleted.get(k) ?? deleted.set(k, []).get(k)!).push(e);
  }
  return newestFirst(lines)
    .map((b) => {
      const x = b.x ? all.get(b.x) : undefined, e = x && x.del === undefined ? x : undefined;
      const gone = !!b.x && !e;
      const m = bankMeaning(gone ? {} : b, e);
      const past = !e ? (gone && x ? x : (deleted.get(`${b.d}|${Math.abs(b.yen)}`)?.find((d) => linkAgrees(me, b.yen, d)) ?? null)) : null;
      const { label, hay } = lineText(b), cat = b.v === 'p' ? (b.cat ?? '') : (e?.cat ?? '');
      return { b, e, status: statusOf(m), what: gone ? 'deleted' : m, label, hay: e ? `${hay} ${entryHay(e)}` : hay, cat, past };
    });
}

// (a line's memo as shown and its folded words kept per line, by the line's object: a ledger change redraws the tab with
// the lines the same objects (deskStore bankOf keeps them by their rows, replaced, never changed in place), so 12k
// lines aren't parsed and folded again; an entry's words by their text, the ledger's entries being new each time)
const lineTexts = new WeakMap<FinBank, { label: string; hay: string }>();
const entryHays = new Map<string, string>();
/** The entries' words kept at most (a desk open for months: dropped and folded again). */
const ENTRY_HAYS_MAX = 50_000;
/** A line's memo as shown (bankMemo.ts memoDesc) and its own words folded for the search (with a personal line's
 *  category). @internal (exported for the tests) */
export function lineText(b: FinBank): { label: string; hay: string } {
  let t = lineTexts.get(b);
  if (!t) {
    const label = memoDesc(b.memo);
    t = { label, hay: fold(`${label} ${b.memo} ${b.v === 'p' ? (b.cat ?? '') : ''} ${b.d} ${Math.abs(b.yen)}`) };
    lineTexts.set(b, t);
  }
  return t;
}
/** A linked entry's words folded (its category and memo). */
function entryHay(e: FinEntry): string {
  const k = `${e.cat} ${e.desc}`;
  let h = entryHays.get(k);
  if (h === undefined) {
    if (entryHays.size >= ENTRY_HAYS_MAX) entryHays.clear();
    entryHays.set(k, (h = fold(k)));
  }
  return h;
}

/** Lines newest first: by day, and within a day by the balances' chain (the last line the one no other follows on
 *  from); a day whose balances don't chain, by key. */
function newestFirst(lines: FinBank[]): FinBank[] {
  const days = new Map<string, FinBank[]>();
  for (const b of lines) (days.get(b.d) ?? days.set(b.d, []).get(b.d)!).push(b);
  return [...days.keys()].sort().reverse().flatMap((d) => {
    const day = days.get(d)!.sort((a, b) => (a.id < b.id ? 1 : -1));
    if (day.length < 2 || day.some((b) => b.bal === null)) return day;
    const after = (b: FinBank) => day.find((o) => o !== b && o.bal! - o.yen === b.bal);
    let cur = day.find((b) => !day.some((o) => o !== b && o.bal === b.bal! - b.yen));
    const out: FinBank[] = [];
    while (cur && out.length < day.length && !out.includes(cur)) (out.push(cur), (cur = after(cur)));
    return out.length === day.length ? out.reverse() : day;
  });
}

export interface BankFilter {
  status: StatusFilter;
  /** Months YYYY-MM, either end open (''). */
  from: string;
  to: string;
  q: string;
  /** The lines of `run` (an import's left out). */
  keys?: ReadonlySet<string>;
}
/** The rows a filter shows. */
export function filterRows(rows: readonly BankRow[], f: BankFilter): BankRow[] {
  const words = fold(f.q).split(' ').filter(Boolean);
  return rows.filter((r) => {
    const st = f.status;
    if (st === 'run' ? !f.keys?.has(r.b.id) : st === 'excluded' ? r.status !== 'personal' && r.status !== 'notspend' : st !== 'all' && r.status !== st) return false;
    const m = r.b.d.slice(0, 7);
    if ((f.from && m < f.from) || (f.to && m > f.to)) return false;
    return words.every((w) => r.hay.includes(w));
  });
}

export interface BankMonth {
  month: string;
  /** Each status's lines: count and yen (money out less money in). */
  by: Record<BankStatus, { n: number; yen: number }>;
  /** Personal spending (money out less personal refunds), and by category (largest first; '' uncategorized). */
  personal: number;
  byCat: [string, number][];
  /** The shared lines' yen by their entries' category. */
  sharedByCat: [string, number][];
  /** The member's own part of the month's shared expenses (refunds less), whoever paid. */
  shared: number;
}

/** Each month's totals by status and category, and the member's share of the shared, newest month first. */
export function bankMonths(rows: readonly BankRow[], entries: readonly FinEntry[], me: PersonId): BankMonth[] {
  const z = () => ({ n: 0, yen: 0 });
  const m = new Map<string, { by: BankMonth['by']; cats: Map<string, number>; scats: Map<string, number>; shared: number }>();
  const at = (month: string) => m.get(month) ?? m.set(month, { by: { shared: z(), personal: z(), notspend: z(), pending: z() }, cats: new Map(), scats: new Map(), shared: 0 }).get(month)!;
  for (const r of rows) {
    const t = at(r.b.d.slice(0, 7)), s = t.by[r.status];
    s.n++;
    s.yen -= r.b.yen;
    if (r.status === 'personal') t.cats.set(r.cat, (t.cats.get(r.cat) ?? 0) - r.b.yen);
    else if (r.status === 'shared' && r.e?.k === 'x') t.scats.set(r.cat, (t.scats.get(r.cat) ?? 0) - r.b.yen);
  }
  for (const e of entries) {
    if (e.del !== undefined || e.k !== 'x') continue;
    const { payerYen, otherYen } = finSplit(e.amt, e.ps);
    at(e.d.slice(0, 7)).shared += e.payer === me ? payerYen : otherYen;
  }
  const sorted = (c: Map<string, number>) => [...c].sort((a, b) => b[1] - a[1]);
  return [...m].sort(([a], [b]) => (a < b ? 1 : -1)).map(([month, r]) => ({ month, by: r.by, personal: r.by.personal.yen, byCat: sorted(r.cats), sharedByCat: sorted(r.scats), shared: r.shared }));
}

/** What a line becomes: shared at a split (a new entry, or its entry's split changed), its deleted entry back
 *  (`relink`), personal (a category, or the one it has), not spending, or pending. */
export type BankSet = { k: 'shared'; ps: number; relink?: boolean } | { k: 'personal'; cat?: string } | { k: 'notspend' } | { k: 'pending' };

/** Each status as the tab names it. */
export const STATUS_WORD: Readonly<Record<BankStatus, string>> = { shared: 'Shared', personal: 'Personal', notspend: 'Not spending', pending: 'Pending' };
/** A change's label (its group's in the history and ⌘Z's). */
export const DONE: Readonly<Record<BankSet['k'], string>> = { shared: 'Included as shared', personal: 'Made personal', notspend: 'Made not spending', pending: 'Made pending' };

/** A line's Status cell: a settlement; shared (or a refund) with its entry's split; a line whose entry was deleted;
 *  else its status's word. */
export function statusText(r: BankRow): string {
  if (r.what === 'settle') return 'Settlement';
  if (r.status === 'shared') return `${r.what === 'refund' ? 'Refund' : 'Shared'} ${r.e ? splitText(r.e.ps) : ''}`;
  return r.what === 'deleted' ? 'Pending (entry deleted)' : STATUS_WORD[r.status];
}

/** A line's Change to… choice as the change it makes: `relink` (its past entry back, at that entry's split), `s:<bp>`
 *  shared at a split, `p` personal, `n` not spending, `pending`; `custom` asks for another split; anything else (a
 *  relink with no past entry) nothing. */
export function pick(r: BankRow, v: string): BankSet | 'custom' | null {
  if (v === 'custom') return 'custom';
  if (v === 'relink') return r.past ? { k: 'shared', ps: r.past.ps, relink: true } : null;
  if (v.startsWith('s:')) {
    const ps = Number(v.slice(2));
    return Number.isInteger(ps) ? { k: 'shared', ps } : null;
  }
  return v === 'p' ? { k: 'personal' } : v === 'n' ? { k: 'notspend' } : v === 'pending' ? { k: 'pending' } : null;
}

const facts = (b: FinBank): Data => {
  const { x: _x, v: _v, cat: _c, ...f } = b;
  return f;
};
const del = (e: FinEntry, now: number): Op => ({ type: 'fin_e', before: { ...e }, after: { ...e, del: now } as unknown as Data });
const line = (b: FinBank, after: Data): Op => ({ type: 'fin_b', before: { ...b }, after });

/** One line's ops for a change (none when it is so already). Shared: its own live expense's split changed; else its
 *  entry gone (a settlement's deleted) and a new expense (a refund for money in) of the shop's name linked, or with
 *  `relink` its past entry brought back. Personal, not spending, pending: its entry deleted (a personal line keeps
 *  the entry's category). @internal (exported for the tests) */
export function lineSet(r: BankRow, to: BankSet, me: PersonId, now: number, newId: () => string): Op[] {
  const { b, e } = r;
  const mine = e && e.k === 'x' && e.payer === me;
  if (to.k === 'shared') {
    if (mine) return e.ps === to.ps ? [] : [{ type: 'fin_e', before: { ...e }, after: { ...e, ps: to.ps } as unknown as Data }];
    const ops: Op[] = e ? [del(e, now)] : [];
    if (to.relink && r.past && !e) {
      const { del: _d, ...back } = r.past;
      return [{ type: 'fin_e', before: { ...r.past }, after: back as unknown as Data }, line(b, { ...facts(b), x: r.past.id })];
    }
    const id = newId();
    const n: FinEntry = { id, k: 'x', d: b.d, amt: -b.yen, payer: me, ps: to.ps, desc: r.label, cat: r.cat };
    return [...ops, { type: 'fin_e', before: null, after: n as unknown as Data }, line(b, { ...facts(b), x: id })];
  }
  const ops: Op[] = e ? [del(e, now)] : [];
  if (to.k === 'personal') {
    const cat = cleanLine(to.cat ?? r.cat, FIN_CAT);
    if (b.v === 'p' && (b.cat ?? '') === cat) return [];
    return [...ops, line(b, { ...facts(b), v: 'p', ...(cat ? { cat } : {}) })];
  }
  if (to.k === 'notspend') return b.v === 'n' ? [] : [...ops, line(b, { ...facts(b), v: 'n' })];
  return !b.x && !b.v ? [] : [...ops, line(b, facts(b))];
}

/** Many lines' change as batches (`id()` each a batch id): a line's ops never split, at most BATCH_MAX a batch. */
export function linesSet(rows: readonly BankRow[], to: BankSet, me: PersonId, now: number, newId: () => string, id: () => string, label: string): Batch[] {
  const groups: Op[][] = [[]];
  for (const r of rows) {
    const ops = lineSet(r, to, me, now, newId);
    if (!ops.length) continue;
    if (groups.at(-1)!.length + ops.length > BATCH_MAX) groups.push([]);
    groups.at(-1)!.push(...ops);
  }
  return groups.filter((g) => g.length).map((ops) => ({ id: id(), label, ops }));
}
