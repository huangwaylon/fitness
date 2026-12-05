// The desk table's view of the entries (DeskApp.svelte, docs/finance.md "The desktop"): the filters and the sort as
// the URL keeps them (a reload or a shared tab opens the same view), each row's running balance (all time, from A's
// side, as of that entry: the filters never change it) and the filtered set's totals. Pure.
import { finOwed, isMonthKey, type FinEntry } from '#lib/contract/finance.ts';
import type { PersonId } from '#lib/types.ts';

export interface DeskFilter {
  /** Months `YYYY-MM`, inclusive; null: open. */
  from: string | null;
  to: string | null;
  payer: PersonId | null;
  /** A category; '' the entries with none; null all. */
  cat: string | null;
  kind: 'x' | 's' | null;
  /** The search box ("/"): every word found in the description, category, date or amount. */
  q: string;
  /** Deleted entries shown too. */
  del: boolean;
  /** Only the entries a bank line is linked to (the desk's bank lines: deskStore linked). */
  bank: boolean;
}

export type SortKey = 'd' | 'desc' | 'cat' | 'payer' | 'ps' | 'amt' | 'del' | 'bal' | 'id';
export interface DeskSort {
  key: SortKey;
  dir: 1 | -1;
}

export const NO_FILTER: Readonly<DeskFilter> = Object.freeze({ from: null, to: null, payer: null, cat: null, kind: null, q: '', del: false, bank: false });
const DEFAULT_SORT: Readonly<DeskSort> = Object.freeze({ key: 'd', dir: -1 });
const SORT_KEYS: readonly SortKey[] = ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'del', 'bal'];

/** The view from a URL's query (unknown or malformed params ignored: an old link's `sort=k`; `sort=del` with the deleted
 *  rows hidden). */
export function viewFromParams(p: URLSearchParams): { filter: DeskFilter; sort: DeskSort } {
  const month = (k: string) => (isMonthKey(p.get(k)) ? p.get(k) : null);
  const payer = p.get('payer');
  const kind = p.get('kind');
  const [sk, sd] = (p.get('sort') ?? '').split('.');
  const del = p.get('del') === '1';
  return {
    filter: {
      from: month('from'),
      to: month('to'),
      payer: payer === 'A' || payer === 'B' ? payer : null,
      cat: p.has('cat') ? (p.get('cat') ?? '') : null,
      kind: kind === 'x' || kind === 's' ? kind : null,
      q: p.get('q') ?? '',
      del,
      bank: p.get('bank') === '1'
    },
    sort: (SORT_KEYS as readonly string[]).includes(sk) && (sk !== 'del' || del) ? { key: sk as SortKey, dir: sd === 'asc' ? 1 : -1 } : { ...DEFAULT_SORT }
  };
}

/** The view as query params over `base` (the page's other params kept), defaults left out. */
export function viewToParams(f: DeskFilter, s: DeskSort, base = new URLSearchParams()): URLSearchParams {
  const p = new URLSearchParams(base);
  const set = (k: string, v: string | null) => (v === null ? p.delete(k) : p.set(k, v));
  set('from', f.from);
  set('to', f.to);
  set('payer', f.payer);
  set('cat', f.cat);
  set('kind', f.kind);
  set('q', f.q.trim() ? f.q : null);
  set('del', f.del ? '1' : null);
  set('bank', f.bank ? '1' : null);
  set('sort', s.key === DEFAULT_SORT.key && s.dir === DEFAULT_SORT.dir ? null : `${s.key}.${s.dir === 1 ? 'asc' : 'desc'}`);
  return p;
}

/** Width, case and kana folded (katakana as hiragana), commas and the yen sign dropped: what the search compares. */
function searchFold(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[,¥￥]/g, '');
}

/** A query's words, folded (once a view, not once an entry: 4.4 ms a keystroke at 5k entries). */
const wordsOf = (q: string): string[] => searchFold(q).split(/[\s　]+/).filter(Boolean);
/** Each entry's folded text (an entry object is never changed: a ledger's new data is a new object), made at the first
 *  search that needs it. */
const hays = new WeakMap<FinEntry, string>();
function hayOf(e: FinEntry): string {
  let h = hays.get(e);
  if (h === undefined) hays.set(e, (h = searchFold(`${e.desc} ${e.cat} ${e.d} ${e.amt}`)));
  return h;
}

/** The entries a bank line links (deskStore linked: entry → line key). */
type Linked = ReadonlyMap<string, string>;
const NONE: Linked = new Map();

/** Whether an entry is in the view (`words`: the query's, wordsOf). */
function entryInView(e: FinEntry, f: DeskFilter, words: readonly string[], linked: Linked): boolean {
  if (!f.del && e.del !== undefined) return false;
  const m = e.d.slice(0, 7);
  if ((f.from && m < f.from) || (f.to && m > f.to)) return false;
  if ((f.payer && e.payer !== f.payer) || (f.kind && e.k !== f.kind) || (f.cat !== null && e.cat !== f.cat) || (f.bank && !linked.has(e.id))) return false;
  if (!words.length) return true;
  const hay = hayOf(e);
  return words.every((w) => hay.includes(w));
}

/** Whether an entry is in the view. */
export const matches = (e: FinEntry, f: DeskFilter, linked: Linked = NONE): boolean => entryInView(e, f, wordsOf(f.q), linked);

/** What an entry moves the balance by, from A's side (positive: B owes A more); 0 when deleted. */
const netOf = (e: Pick<FinEntry, 'amt' | 'ps' | 'payer' | 'del'>): number => (e.del !== undefined ? 0 : e.payer === 'A' ? finOwed(e) : -finOwed(e));

/** Code-point order (never localeCompare: two browsers would disagree). */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** The ledger's own order: by date, then id (oldest first). */
const chrono = (a: FinEntry, b: FinEntry): number => cmp(a.d, b.d) || cmp(a.id, b.id);

/** Each live entry's running balance (A's side) once it's counted, in the ledger's order; deleted entries none. */
export function runningBalances(entries: readonly FinEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  let net = 0;
  for (const e of [...entries].sort(chrono)) {
    if (e.del !== undefined) continue;
    net += netOf(e);
    out.set(e.id, net);
  }
  return out;
}

/** The sort a view uses: by 状態 only while deleted rows are shown (else the default). */
export const sortFor = (f: Pick<DeskFilter, 'del'>, s: DeskSort): DeskSort => (s.key === 'del' && !f.del ? { ...DEFAULT_SORT } : s);

/** The rows in view, sorted (ties by date then id, newest first, whatever the key). */
export function viewRows(entries: readonly FinEntry[], f: DeskFilter, sort: DeskSort, bal: ReadonlyMap<string, number>, linked: Linked = NONE): FinEntry[] {
  const s = sortFor(f, sort);
  const key = (e: FinEntry): string | number => {
    switch (s.key) {
      case 'd': return e.d;
      case 'desc': return e.desc;
      case 'cat': return e.cat;
      case 'payer': return e.payer;
      // (the payer's share, as the cell shows it)
      case 'ps': return e.ps;
      case 'amt': return e.amt;
      case 'del': return e.del ?? 0;
      case 'bal': return bal.get(e.id) ?? Number.NEGATIVE_INFINITY;
      case 'id': return e.id;
    }
  };
  const words = wordsOf(f.q);
  return entries
    .filter((e) => entryInView(e, f, words, linked))
    .map((e) => ({ e, k: key(e) }))
    .sort((a, b) => {
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : cmp(String(a.k), String(b.k));
      return c * s.dir || -chrono(a.e, b.e);
    })
    .map((x) => x.e);
}

export interface Totals {
  rows: number;
  /** Expenses, live (yen). */
  spend: number;
  /** Settlements, live (yen). */
  settled: number;
  /** What the rows move the balance by, A's side. */
  net: number;
  deleted: number;
}

/** The totals row of a view. */
export function totalsOf(rows: readonly FinEntry[]): Totals {
  const t: Totals = { rows: rows.length, spend: 0, settled: 0, net: 0, deleted: 0 };
  for (const e of rows) {
    if (e.del !== undefined) {
      t.deleted++;
      continue;
    }
    if (e.k === 'x') t.spend += e.amt;
    else t.settled += e.amt;
    t.net += netOf(e);
  }
  return t;
}
