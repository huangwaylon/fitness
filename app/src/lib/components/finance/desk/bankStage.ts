// The desk's 取り込み of a bank statement (BankImport.svelte; docs/finance.md "The desk's import"), in two steps:
// `prepare` (once per file and record read: each line keyed (contract/bankKey.ts), chained, put in a state against
// the member's stored lines, its suggestions' candidates found) and `apply` (each edit: the suggestions taken in the
// file's order, a person's edits over them, the sums). Include on: shared or linked; off: personal (not spending for
// money in). A suggestion (a settlement, a recurring month, a look-alike, a refund, a past decision) only readies the
// line's act, one click or key away; a member's rule (contract/finRules.ts), after the specific links and before a past
// decision, IS the default: included at its split, or left out. Neither ever sets the memo: a new entry's is the
// line's (memoDesc), a person's edit aside. A decided line whose
// entry still bears the bank's old wording of its shop (romanized, then rewritten) offers the new (`rename`).
// `importRun` turns the staging into the commit's groups: per line its fin_b (and the entries it writes),
// never split, at most BATCH_MAX ops a group, ids `<run>-<i>`. A line decided and unchanged sends nothing. Pure.
import { keyLines, parseBankKey, type Account, type AcctId } from '#lib/contract/bankKey.ts';
import { memoDesc, memoParts } from '#lib/contract/bankMemo.ts';
import { fold } from '#lib/contract/fold.ts';
import type { Source, SourceLine } from '#lib/contract/sources/source.ts';
import { linkAgrees, type FinBank } from '#lib/contract/finBank.ts';
import { ruleFor, type FinRules, type RuleHit } from '#lib/contract/finRules.ts';
import { FIN_CAT, FIN_DESC, finNet, finSplit, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { dayNum } from '#lib/contract/tokyo.ts';
import { shiftMonth } from '#lib/finance/dates.ts';
import { instanceOf } from '#lib/finance/recurring.ts';
import { recurringNear, type RecurringDue } from '#lib/finance/recurringNear.ts';
import { sameData } from '#lib/finance/sameData.ts';
import { defaultSplitFor, otherOf } from '#lib/finance/split.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, type Batch, type Op } from './batches.ts';
import { splitText } from './labels.ts';

type Data = Record<string, unknown>;

/** The import's default split (the payer's share; the presets labels.ts SPLIT_PRESETS, keys 1-3). */
export const IMPORT_SPLIT = 8000;
/** The accounts' and formats' names (the desk's words). */
export const ACCT_NAME: Readonly<Record<AcctId, string>> = { sony: 'Sony Bank' };
export const FORMAT_NAME: Readonly<Record<Account['fmt'], string>> = { 'sony-futsu': 'Sony Bank 普通預金 (FutsuRireki.csv)' };

/** A line's state against the record: `decided` (its decision stands), `new` (not stored), `pending` (stored, no
 *  decision), `differs` (its entry deleted or of other yen, or its balance moved inside a group of the same day and
 *  yen), `missing` (stored inside the file's days, not in the file: gone on commit), `bad` (unreadable, or past a break
 *  in the balance chain: never committed). */
type LineState = 'decided' | 'new' | 'pending' | 'differs' | 'missing' | 'bad';
/** What Include does for a line: a new entry (a refund when money in), an entry linked, a settlement recorded (from
 *  the other member for money in, to them for money out), a recurring cost's month recorded (each with the link). */
type Act = { k: 'new' } | { k: 'link'; id: string } | { k: 'settle' } | { k: 'recur'; tpl: string; month: string };
/** A person's changes to a line (`old: 'del'`: a differs line's old entry deleted, its new act writing another). */
export interface LineEdit { inc?: boolean; act?: Act; ps?: number; cat?: string; desc?: string; old?: 'del'; rename?: boolean }

export interface StagedLine {
  /** Its key (the record's id): edits are kept under it. */
  key: string;
  /** The file's row (null: a missing line). */
  n: number | null;
  d: string;
  yen: number;
  bal: number | null;
  /** As stored (contract/bankMemo.ts bankMemo), and as shown (memoDesc: the shop, its 参考情報). */
  memo: string;
  label: string;
  /** The Visa approval number (memoParts; never stored). */
  apv: string | null;
  held: FinBank | null;
  state: LineState;
  /** Include (a reviewable line's: new, pending, differs). */
  inc: boolean;
  act: Act;
  /** The entry a new / settle / recur act writes: its memo, category and the payer's share. */
  e: { desc: string; cat: string; ps: number };
  /** Off: personal (`p`) or not spending (`n`). */
  off: 'p' | 'n';
  /** What to say: the state's or the suggestion's words. */
  why: string;
  /** Whether a suggestion set this line's defaults; `offer` whether it readies an include (a link, a settlement, a
   *  recurring month, a new entry like a past one): the line stays off till a person includes it. */
  suggested: boolean;
  offer: boolean;
  /** The rule that decided it (`Rule: <pattern>`, kept as the line's note), till a person changes its decision. */
  rule: string | null;
  /** A decided line's entry still named by the bank's old wording (its desc the shop of the memo stored): the new
   *  wording, and whether it's taken (on unless a person keeps the old). */
  rename: { e: FinEntry; desc: string } | null;
  renameOn: boolean;
  /** A differs line's entry, still live: an act writing another has it relinked or deleted (never both counted). */
  old: FinEntry | null;
  /** Its old entry deleted on commit. */
  delOld: boolean;
  /** Included as another entry while its old one stays: Import waits till it's relinked or deleted. */
  unresolved: boolean;
}

export interface StageCtx {
  me: PersonId;
  acct: AcctId;
  names: Record<PersonId, string>;
  /** The import's default split: the payer's share (basis points). */
  share: number;
  /** This member's stored lines, by key. */
  bank: ReadonlyMap<string, FinBank>;
  /** Every entry by id, deleted too. */
  all: ReadonlyMap<string, FinEntry>;
  templates: readonly FinTemplate[];
  /** The config's default shares (a recurring month's when its cost has none). */
  config: Pick<FinConfig, 'split'>;
  /** The file's format's traits (contract/sources/). */
  src: Pick<Source, 'order' | 'balance' | 'wholeDays'>;
  /** Whether the account's statements list every line (bankKey.ts ACCOUNTS `complete`): else nothing is missing. */
  complete: boolean;
  /** This member's import rules (none: null). */
  rules: FinRules | null;
}

/** The days either side a suggestion looks: a settlement or a look-alike, a recurring month, a refund after its debit. */
const SETTLE_DAYS = 3, RECUR_DAYS = 5, REFUND_DAYS = 60;

const reviewable = (s: LineState): boolean => s === 'new' || s === 'pending' || s === 'differs';
export const isReviewable = (l: Pick<StagedLine, 'state'>): boolean => reviewable(l.state);
/** Whether a line goes in shared (Include on). */
export const isIncluded = (l: Pick<StagedLine, 'state' | 'inc'>): boolean => reviewable(l.state) && l.inc;

/** The chain: `ok` (each balance follows, onto the stored line before and into the one after), `none` (no balances),
 *  `broken` (a line doesn't follow: nothing from it on), `tail` (the file's last balance doesn't lead into the next
 *  stored line: lines changed or never imported between). Missing lines are marked only when `ok` or `none`. */
type Chain = 'ok' | 'none' | 'broken' | 'tail';

/** A month of the account: the file's lines in it, those new, and the lines stored. */
interface MonthCover { m: string; file: number; fresh: number; stored: number }

/** A line as prepared: its defaults (no edit, no suggestion) and its suggestions' candidates, each nearest first. */
interface PLine {
  base: StagedLine;
  settle: FinEntry[];
  recE: FinEntry[];
  recT: RecurringDue[];
  look: FinEntry[];
  /** Money to or from the other member (their name in the memo, or a merchant they were settled through). */
  transfer: boolean;
  /** Money in: the debit it refunds (this file's line, by key; or a stored one), each refund's yen counted against
   *  its debit's (a running total: partial refunds). */
  refund: { key: string; d: string } | { held: FinBank } | null;
  /** The merchant's last decision (of the same sign). */
  past: FinBank | null;
  /** The member's rule for it (a new or pending line's alone). */
  rule: RuleHit | null;
  /** A stored line's facts as the file has them (memo, balance, not gone). */
  same: boolean;
}

export interface Prep {
  ctx: StageCtx;
  lines: PLine[];
  chain: Chain;
  /** The break's words ('' none). */
  chainWhy: string;
  /** The file's lines read, its first and last days. */
  count: number;
  lo: string;
  hi: string;
  months: MonthCover[];
}

const clean = (v: string, max: number) => cleanLine(v, max);
const push = <K, V>(m: Map<K, V[]>, k: K, v: V): void => void (m.get(k) ?? m.set(k, []).get(k)!).push(v);

/**
 * Every line of the file (and every missing one) staged against the record, its suggestions' candidates found: once
 * per file and record read (`prepared` keeps it). The file read oldest first (a newest-first format turned round), so
 * keys and the chain read the account's order. @internal (exported for the tests)
 */
export function prepare(lines: readonly SourceLine[], ctx: StageCtx): Prep {
  const { me, acct } = ctx;
  const file = ctx.src.order === 'desc' ? [...lines].reverse() : [...lines];
  const ok = file.filter((l) => !l.bad.length && l.d && l.yen);
  const good = new Set(ok);
  const keys = keyLines(me, acct, ok.map((l) => ({ d: l.d!, yen: l.yen! })));
  const keyOf = new Map(ok.map((l, i) => [l, keys[i]]));
  const fileKeys = new Set(keys);
  const dates = ok.map((l) => l.d!);
  const [lo, hi] = [dates.reduce((a, b) => (b < a ? b : a), dates[0] ?? ''), dates.reduce((a, b) => (b > a ? b : a), dates[0] ?? '')];
  const mine = [...ctx.bank.values()].filter((b) => b.acct === acct && b.gone === undefined);
  const stored = mine.filter((b) => !fileKeys.has(b.id));

  // ---- the chain ----
  let chain: Chain = 'ok', brk = -1, chainWhy = '';
  if (!ctx.src.balance || ok.every((l) => l.bal === null)) chain = 'none';
  else {
    for (let i = 0; i < ok.length && brk < 0; i++) {
      const c = ok[i], p = ok[i - 1];
      if (c.bal === null || (p && (p.bal === null || p.bal + c.yen! !== c.bal))) brk = i;
    }
    // the stored line just before the file (no day cap: a quiet fortnight is no break), and the one just after
    const first = ok[0], last = ok.at(-1)!;
    const before = edgeOf(stored.filter((s) => (ctx.src.wholeDays ? s.d < first.d! : s.d <= first.d!)), 'last');
    if (brk !== 0 && before.length && !before.some((s) => s.bal === null || s.bal + first.yen! === first.bal)) brk = 0;
    if (brk >= 0) {
      chain = 'broken';
      chainWhy = brk === 0 && ok[0].bal !== null
        ? `The first line’s balance doesn’t follow on from the stored line of ${before[0].d}: lines missing between, or changed. Nothing from here is imported.`
        : `The balance doesn’t follow on from the line before (row ${ok[brk].row}): a line missing or changed. Nothing from here is imported.`;
    } else {
      const after = edgeOf(stored.filter((s) => (ctx.src.wholeDays ? s.d > last.d! : s.d >= last.d!)), 'first');
      if (after.length && !after.some((s) => s.bal === null || last.bal! + s.yen === s.bal)) {
        chain = 'tail';
        chainWhy = `The last line’s balance doesn’t lead into the stored line of ${after[0].d}: lines changed or never imported between. Nothing is marked missing.`;
      }
    }
  }
  const brokenAt = new Set(brk >= 0 ? ok.slice(brk) : []);

  // ---- the same day and yen more than once (a balance tells them apart) ----
  const groupN = new Map<string, number>(), storedN = new Map<string, number>();
  for (const l of ok) groupN.set(`${l.d}|${l.yen}`, (groupN.get(`${l.d}|${l.yen}`) ?? 0) + 1);
  for (const b of mine) storedN.set(`${b.d}|${b.yen}`, (storedN.get(`${b.d}|${b.yen}`) ?? 0) + 1);

  // ---- the entries free to suggest: live, linked by no stored line, by yen ----
  const linked = new Set(mine.filter((b) => b.x).map((b) => b.x!));
  const free = new Map<number, { e: FinEntry; day: number }[]>();
  for (const e of ctx.all.values()) if (e.del === undefined && !linked.has(e.id)) push(free, Math.abs(e.amt), { e, day: dayNum(e.d) });
  const near = (d: string, yen: number, max: number, ok2: (e: FinEntry) => boolean): FinEntry[] => {
    const at = dayNum(d), out: [number, FinEntry][] = [];
    for (const { e, day } of free.get(Math.abs(yen)) ?? []) {
      const n = Math.abs(day - at);
      if (n <= max && linkAgrees(me, yen, e) && ok2(e)) out.push([n, e]);
    }
    return out.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1)).map(([, e]) => e);
  };
  // the other member's transfers: a memo naming them, or a merchant a stored line of that sign was settled through
  const settledVia = new Set<string>();
  for (const b of mine) if (b.x && ctx.all.get(b.x)?.k === 's') settledVia.add(`${Math.sign(b.yen)}|${memoParts(b.memo).merchant}`);
  const otherName = fold(ctx.names[otherOf(me)]);
  // the latest decided line of each merchant and sign; the stored debits by merchant, newest first (a refund's)
  const past = new Map<string, FinBank>(), storedDebits = new Map<string, FinBank[]>();
  for (const b of [...mine].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))) {
    const mk = memoParts(b.memo).merchant;
    if (b.x || b.v) past.set(`${mk}|${Math.sign(b.yen)}`, b);
    if (b.yen < 0 && !fileKeys.has(b.id)) push(storedDebits, mk, b);
  }
  for (const xs of storedDebits.values()) xs.reverse();
  // refunds: each debit's yen refunded so far (this file's in its order, then stored ones)
  const refunded = new Map<string, number>();
  const debitsByApv = new Map<string, { key: string; d: string; yen: number }[]>(), debitsByMk = new Map<string, { key: string; d: string; yen: number }[]>();
  const fits = (x: { key?: string; id?: string; d: string; yen: number }, d: string, yen: number) =>
    -x.yen - (refunded.get(x.key ?? x.id!) ?? 0) >= yen && d >= x.d && dayNum(d) - dayNum(x.d) <= REFUND_DAYS;

  const out: PLine[] = [];
  for (const l of file) {
    const parts = memoParts(l.memo), memo = clean(l.memo, FIN_DESC);
    const base = { n: l.row, memo, label: memoDesc(memo), apv: parts.ref, suggested: false, offer: false, rule: null, rename: null, renameOn: false, inc: false, act: { k: 'new' } as Act, old: null, delOld: false, unresolved: false };
    if (!good.has(l)) {
      out.push({ base: { ...base, key: `bad-${l.row}`, d: l.d ?? '', yen: l.yen ?? 0, bal: l.bal, held: null, state: 'bad', e: { desc: '', cat: '', ps: ctx.share }, off: 'p', why: l.bad.join(' / ') || 'Unreadable' }, settle: [], recE: [], recT: [], look: [], transfer: false, refund: null, past: null, rule: null, same: false });
      continue;
    }
    const key = keyOf.get(l)!, d = l.d!, yen = l.yen!, held = ctx.bank.get(key) ?? null, mk = parts.merchant;
    let state: LineState = !held ? 'new' : held.x || held.v ? 'decided' : 'pending';
    let why = '', old: FinEntry | null = null;
    const was = held?.x ? ctx.all.get(held.x) : undefined;
    if (held?.x && (!was || was.del !== undefined)) (state = 'differs'), (why = 'Its entry was deleted');
    else if (held?.x && Math.abs(was!.amt) !== Math.abs(yen)) (state = 'differs'), (why = `Its entry is ${Math.abs(was!.amt).toLocaleString('en-US')} yen now`), (old = was!);
    else if (held && held.bal !== null && l.bal !== null && held.bal !== l.bal && Math.max(groupN.get(`${d}|${yen}`)!, storedN.get(`${d}|${yen}`) ?? 0) > 1)
      (state = 'differs'), (why = 'Another line has the same day and yen, and this one’s balance moved: check which is which'), (old = was ?? null);
    if (brokenAt.has(l)) (state = 'bad'), (why = chainWhy);
    const line: StagedLine = { ...base, key, d, yen, bal: l.bal, held, state, e: { desc: base.label, cat: '', ps: ctx.share }, off: yen < 0 ? 'p' : 'n', why, old };
    // (the bank renamed the shop, and the entry still bears the old name: never a desc a person wrote)
    if (state === 'decided' && held?.x && was && was.del === undefined && held.memo !== memo) {
      const from = memoDesc(held.memo);
      if (from !== base.label && was.desc === from) Object.assign(line, { rename: { e: was, desc: base.label }, renameOn: true, why: `Renamed by the bank: ${from} → ${base.label}` });
    }
    // (a differs line keeps its decision till a person changes it: its entry relinked, or personal as it was)
    if (state === 'differs' && old) Object.assign(line, { act: { k: 'link', id: old.id }, inc: true });
    else if (state === 'differs' && held?.v) Object.assign(line, { off: held.v, e: { ...line.e, cat: held.cat ?? '' } });
    const p = past.get(`${mk}|${Math.sign(yen)}`);
    const pl: PLine = {
      base: line, settle: [], recE: [], recT: [], look: [], refund: null, past: p && p.id !== key ? p : null,
      rule: state === 'new' || state === 'pending' ? ruleFor(ctx.rules, { shop: parts.shop, yen }) : null,
      transfer: settledVia.has(`${Math.sign(yen)}|${mk}`) || (!!otherName && fold(l.memo).includes(otherName)),
      same: !!held && held.gone === undefined && held.memo === memo && held.bal === l.bal
    };
    if (reviewable(state) && !old && !(state === 'differs' && held?.v)) {
      pl.settle = near(d, yen, SETTLE_DAYS, (e) => e.k === 's');
      if (yen < 0) {
        pl.recE = near(d, yen, RECUR_DAYS, (e) => instanceOf(e.id) !== null);
        pl.recT = recurringNear(ctx.templates, ctx.all, d, RECUR_DAYS, -yen).filter((r) => r.template.payer === me);
      }
      pl.look = near(d, yen, SETTLE_DAYS, (e) => e.k === 'x');
    }
    if (yen < 0) {
      const x = { key, d, yen };
      if (parts.ref) push(debitsByApv, parts.ref, x);
      push(debitsByMk, mk, x);
    } else {
      // (the latest debit of this file before it with yen still to refund, by approval number or merchant; else stored)
      const lastOf = (xs: { key: string; d: string; yen: number }[] | undefined) => {
        for (let k = (xs?.length ?? 0) - 1; k >= 0; k--) if (fits(xs![k], d, yen)) return [k, xs![k]] as const;
        return undefined;
      };
      const byApv = parts.ref ? lastOf(debitsByApv.get(parts.ref)) : undefined, byMk = lastOf(debitsByMk.get(mk));
      const of = byApv && byMk ? (dayNum(byApv[1].d) >= dayNum(byMk[1].d) ? byApv : byMk)[1] : (byApv ?? byMk)?.[1];
      const st = of ? undefined : storedDebits.get(mk)?.find((b) => fits(b, d, yen));
      if (of) (pl.refund = { key: of.key, d: of.d }), refunded.set(of.key, (refunded.get(of.key) ?? 0) + yen);
      else if (st) (pl.refund = { held: st }), refunded.set(st.id, (refunded.get(st.id) ?? 0) + yen);
    }
    out.push(pl);
  }
  // the stored lines of the file's days (both ends when the format holds whole days) that it doesn't have: gone. None
  // for an account whose statements aren't complete, nor across a break; a line kept before the keys never.
  if (ctx.complete && (chain === 'ok' || chain === 'none') && ok.length)
    for (const b of stored) {
      if (!parseBankKey(b.id) || !(ctx.src.wholeDays ? b.d >= lo && b.d <= hi : b.d > lo && b.d < hi)) continue;
      out.push({ base: { key: b.id, n: null, d: b.d, yen: b.yen, bal: b.bal, memo: b.memo, label: memoDesc(b.memo), apv: null, held: b, state: 'missing', inc: false, act: { k: 'new' }, e: { desc: memoDesc(b.memo), cat: '', ps: ctx.share }, off: 'p', why: 'Not in this statement any more: marked gone', suggested: false, offer: false, rule: null, rename: null, renameOn: false, old: null, delOld: false, unresolved: false }, settle: [], recE: [], recT: [], look: [], transfer: false, refund: null, past: null, rule: null, same: false });
    }
  return { ctx, lines: out, chain, chainWhy, count: lines.length, lo, hi, months: monthsOf(ok, mine, keyOf, ctx.bank) };
}

/** The stored lines of the day nearest the file (`last`: the latest day before it; `first`: the earliest after), and
 *  of those the chain's end facing the file (a line the day's others don't follow on from, or onto): any of the day's
 *  when the balances don't tell. */
function edgeOf(xs: readonly FinBank[], side: 'first' | 'last'): FinBank[] {
  if (!xs.length) return [];
  const day = xs.reduce((a, b) => (side === 'last' ? (b.d > a ? b.d : a) : b.d < a ? b.d : a), xs[0].d);
  const same = xs.filter((s) => s.d === day);
  const end = same.filter((c) => !same.some((o) => o !== c && o.bal !== null && c.bal !== null && (side === 'last' ? c.bal + o.yen === o.bal : o.bal + c.yen === c.bal)));
  return end.length === 1 ? end : same;
}

/** The account's months from its first line (stored or in the file) to its last, each with what it holds. */
function monthsOf(ok: readonly SourceLine[], mine: readonly FinBank[], keyOf: ReadonlyMap<SourceLine, string>, bank: ReadonlyMap<string, FinBank>): MonthCover[] {
  const by = new Map<string, MonthCover>();
  const at = (m: string) => by.get(m) ?? by.set(m, { m, file: 0, fresh: 0, stored: 0 }).get(m)!;
  for (const l of ok) {
    const c = at(l.d!.slice(0, 7));
    c.file++;
    if (!bank.has(keyOf.get(l)!)) c.fresh++;
  }
  for (const b of mine) at(b.d.slice(0, 7)).stored++;
  const ms = [...by.keys()].sort();
  const out: MonthCover[] = [];
  for (let m = ms[0]; m && m <= ms.at(-1)!; m = shiftMonth(m, 1)) out.push(by.get(m) ?? { m, file: 0, fresh: 0, stored: 0 });
  return out;
}

/** A context's parts that the preparation reads (any other change, a new one). */
const PREP_KEYS = ['me', 'acct', 'names', 'share', 'bank', 'all', 'templates', 'config', 'src', 'complete', 'rules'] as const;
const kept = new WeakMap<object, WeakMap<readonly SourceLine[], Prep>>();
/** `prepare`, kept per record read (`owner`: the ledger) and file: a tab switched back, or a re-render, prepares
 *  nothing again. */
export function prepared(owner: object, lines: readonly SourceLine[], ctx: StageCtx): Prep {
  const byFile = kept.get(owner) ?? kept.set(owner, new WeakMap()).get(owner)!;
  const p = byFile.get(lines);
  if (p && PREP_KEYS.every((k) => p.ctx[k] === ctx[k])) return p;
  const next = prepare(lines, ctx);
  byFile.set(lines, next);
  return next;
}

export interface LineSums {
  /** Included (shared or linked), off as personal, off as not spending, decided lines updated, missing lines gone,
   *  lines that can't go in (bad), included lines waiting on their old entry (relink or delete). */
  inc: { n: number; yen: number }; personal: { n: number; yen: number }; notSpend: { n: number; yen: number };
  updated: number; gone: number; bad: number; unresolved: number;
  /** Decided lines whose entry takes the bank's new name of the shop. */
  renamed: number;
  /** The lines the commit writes (0: nothing to import). */
  writes: number;
  /** The new entries' split: `me`'s part and the other's. */
  mine: number; theirs: number;
  netNow: number; netAfter: number;
}

/** The entry a line's act writes (null: it links one, or it's off). `newId` an entry id for a new one. */
function lineEntry(l: StagedLine, me: PersonId, newId: () => string): FinEntry | null {
  if (!isIncluded(l) || l.act.k === 'link') return null;
  if (l.act.k === 'settle') return { id: newId(), k: 's', d: l.d, amt: Math.abs(l.yen), payer: l.yen > 0 ? otherOf(me) : me, ps: 0, desc: l.e.desc, cat: '' };
  const id = l.act.k === 'recur' ? `${l.act.tpl}#${l.act.month}` : newId();
  return { id, k: 'x', d: l.d, amt: -l.yen, payer: me, ps: l.e.ps, desc: l.e.desc, cat: l.e.cat };
}

/** The staging under a person's edits: the suggestions taken in the file's order (an entry each once; a line whose
 *  act a person chose takes none, nor holds one back), the edits over them, and the sums. Cheap: per line a few
 *  lookups (the work is `prepare`'s). */
export function apply(prep: Prep, edits: ReadonlyMap<string, LineEdit>, record: readonly FinEntry[] = []): { lines: StagedLine[]; sums: LineSums } {
  const { ctx } = prep, { me } = ctx;
  const taken = new Set<string>();
  for (const e of edits.values()) if (e.act?.k === 'link') taken.add(e.act.id);
  else if (e.act?.k === 'recur') taken.add(`${e.act.tpl}#${e.act.month}`);
  const byKey = new Map<string, StagedLine>();
  const t = () => ({ n: 0, yen: 0 });
  const r = { inc: t(), personal: t(), notSpend: t(), updated: 0, gone: 0, bad: 0, unresolved: 0, renamed: 0, writes: 0, mine: 0, theirs: 0 };
  const add: FinEntry[] = [], dropped: FinEntry[] = [];
  const lines = prep.lines.map((p) => {
    const l: StagedLine = { ...p.base };
    byKey.set(l.key, l);
    const ed = edits.get(l.key);
    if (l.rename && ed?.rename !== undefined) l.renameOn = ed.rename;
    if (reviewable(l.state)) {
      if (!ed?.act && !l.old && !(l.state === 'differs' && l.held?.v)) suggest(l, p);
      if (ed) {
        if (ed.act) l.act = ed.act;
        if (ed.inc !== undefined) l.inc = ed.inc;
        if (ed.ps !== undefined || ed.cat !== undefined || ed.desc !== undefined)
          l.e = { ps: ed.ps ?? l.e.ps, cat: ed.cat === undefined ? l.e.cat : clean(ed.cat, FIN_CAT), desc: ed.desc === undefined ? l.e.desc : clean(ed.desc, FIN_DESC) };
      }
      // (a person's decision other than the rule's: the line no longer the rule's)
      if (l.rule && p.rule && !('share' in p.rule.set ? l.inc && l.act.k === 'new' && l.e.ps === p.rule.set.share : !l.inc && l.off === p.rule.set.v)) l.rule = null;
      if (l.inc && l.act.k === 'link') taken.add(l.act.id);
      if (l.old && l.inc && !(l.act.k === 'link' && l.act.id === l.old.id)) {
        if (ed?.old === 'del') (l.delOld = true), dropped.push(l.old);
        else (l.unresolved = true), r.unresolved++;
      }
    }
    tally(l, p);
    return l;
  });
  const netNow = finNet(record);
  return { lines, sums: { ...r, netNow, netAfter: netNow + finNet(add) - finNet(dropped) } };

  function tally(l: StagedLine, p: PLine): void {
    if (l.state === 'bad') return void r.bad++;
    if (l.state === 'missing') return void (r.gone++, r.writes++);
    if (l.state === 'decided') {
      if (!p.same) r.updated++, r.writes++;
      if (l.rename && l.renameOn) r.renamed++;
      return;
    }
    const b = l.inc ? r.inc : l.off === 'p' ? r.personal : r.notSpend;
    b.n++;
    b.yen += Math.abs(l.yen);
    // (a line as it's stored writes nothing: its entry relinked, its facts the same)
    const h = l.held;
    if (!(p.same && h && (l.inc ? l.act.k === 'link' && h.x === l.act.id : h.v === l.off && (l.off !== 'p' || (h.cat ?? '') === l.e.cat)))) r.writes++;
    const e = lineEntry(l, me, () => `s${add.length}`);
    if (e) {
      add.push(e);
      const { payerYen, otherYen } = finSplit(e.amt, e.ps);
      r.mine += e.payer === me ? payerYen : otherYen;
      r.theirs += e.payer === me ? otherYen : payerYen;
    }
  }

  /** A reviewable line's suggestion, in order: a settlement, a transfer to record, a recurring month (linked or to
   *  record), a look-alike, a refund of an earlier debit; then the member's rule (a default: included at its split, or
   *  left out); else the merchant's last decision. Each sets the split, category and status, never the memo. */
  function suggest(line: StagedLine, p: PLine): void {
    const { yen } = line;
    // (an include readied, never ticked: nothing goes in shared unless a person includes it)
    const set = (act: Act, why: string, e?: Partial<StagedLine['e']>) => {
      Object.assign(line, { act, why: line.why ? `${line.why} · ${why}` : why, suggested: true, offer: true, e: { ...line.e, ...e } });
      if (act.k === 'link') taken.add(act.id);
      if (act.k === 'recur') taken.add(`${act.tpl}#${act.month}`);
    };
    const freeOf = (xs: FinEntry[]) => xs.find((e) => !taken.has(e.id));
    const s = freeOf(p.settle);
    if (s) return set({ k: 'link', id: s.id }, `Settlement ${s.d}`);
    const other = ctx.names[otherOf(me)];
    if (p.transfer) return set({ k: 'settle' }, yen > 0 ? `Record settlement from ${other}` : `Record settlement to ${other}`);
    if (yen < 0) {
      const re = freeOf(p.recE);
      if (re) return set({ k: 'link', id: re.id }, `Recurring ${instanceOf(re.id)!.month}: ${re.desc}`);
      const rt = p.recT.find((x) => !taken.has(x.draft.id));
      if (rt) return set({ k: 'recur', tpl: rt.template.id, month: rt.month }, `Record ${rt.template.desc} for ${rt.month}`, { cat: rt.template.cat, ps: rt.template.ps ?? defaultSplitFor(ctx.config, me) });
    }
    const look = freeOf(p.look);
    if (look) return set({ k: 'link', id: look.id }, `Looks like ${look.d} ${look.desc || '(no memo)'}`);
    if (p.refund) {
      let shared: FinEntry | { desc: string; cat: string; ps: number } | null | undefined, was: string;
      if ('key' in p.refund) {
        const deb = byKey.get(p.refund.key)!;
        was = p.refund.d;
        shared = reviewable(deb.state)
          ? (deb.inc ? (deb.act.k === 'link' ? ctx.all.get(deb.act.id) : deb.act.k === 'settle' ? null : deb.e) : null)
          : deb.held?.x ? ctx.all.get(deb.held.x) : null;
      } else (was = p.refund.held.d), (shared = p.refund.held.x ? ctx.all.get(p.refund.held.x) : null);
      if (shared && 'k' in shared && (shared.k !== 'x' || shared.del !== undefined)) shared = null;
      if (shared) return set({ k: 'new' }, `Refund of ${was}`, { cat: shared.cat, ps: shared.ps });
      return void Object.assign(line, { off: 'p', why: `Refund of ${was} (personal)`, suggested: true });
    }
    const rh = p.rule;
    if (rh) {
      const why = line.why ? `${line.why} · ${rh.why}` : rh.why;
      if ('share' in rh.set) return void Object.assign(line, { act: { k: 'new' }, inc: true, why, suggested: true, rule: rh.why, e: { ...line.e, ps: rh.set.share, cat: rh.cat } });
      return void Object.assign(line, { off: rh.set.v, inc: false, why, suggested: true, rule: rh.why, e: { ...line.e, cat: rh.cat } });
    }
    const pb = p.past;
    if (pb?.v) return void Object.assign(line, { off: pb.v, why: `Like ${pb.d} · ${pb.v === 'p' ? 'personal' : 'not spending'}`, suggested: true, e: { ...line.e, cat: pb.cat ?? '' } });
    const pe = pb?.x ? ctx.all.get(pb.x) : undefined;
    if (pe && pe.k === 'x' && pe.payer === me && pe.del === undefined) set({ k: 'new' }, `Like ${pb!.d} · shared ${splitText(pe.ps)}`, { cat: pe.cat, ps: pe.ps });
  }
}

/** A line's ops: a differs line's old entry deleted (when asked), its new entry (if its act writes one), then its
 *  fin_b; none for a line unchanged (a decided line's memo or balance moved: the line alone, its decision kept).
 *  `now` a missing line's `gone`, an old entry's `del`. @internal (exported for the tests) */
export function lineOps(l: StagedLine, acct: AcctId, me: PersonId, now: number, newId: () => string): Op[] {
  if (l.state === 'bad' || l.unresolved) return [];
  const h = l.held;
  // (a note kept; else a rule's decision says so)
  const note = h?.note ?? l.rule ?? undefined;
  const facts: FinBank = { id: l.key, acct, d: l.d, yen: l.yen, bal: l.bal, memo: l.memo, ...(note !== undefined && { note }) };
  let after: FinBank;
  const ops: Op[] = [];
  if (l.state === 'missing') {
    if (!h || h.gone !== undefined) return [];
    after = { ...h, gone: now };
  } else if (l.state === 'decided') {
    after = { ...h!, memo: l.memo, bal: l.bal, gone: undefined };
    if (l.rename && l.renameOn) ops.push({ type: 'fin_e', before: { ...l.rename.e }, after: { ...l.rename.e, desc: l.rename.desc } });
  }
  else if (!l.inc) after = { ...facts, v: l.off, ...(l.off === 'p' && l.e.cat ? { cat: l.e.cat } : {}) };
  else {
    if (l.delOld && l.old) ops.push({ type: 'fin_e', before: { ...l.old }, after: { ...l.old, del: now } });
    const e = lineEntry(l, me, newId);
    if (e) ops.push({ type: 'fin_e', before: null, after: e as unknown as Data });
    after = { ...facts, x: l.act.k === 'link' ? l.act.id : e!.id };
  }
  if (h && sameData(h, after)) return ops;
  ops.push({ type: 'fin_b', before: h ? { ...h } : null, after: Object.fromEntries(Object.entries(after).filter(([, v]) => v !== undefined)) });
  return ops;
}

/** The commit: each line's ops, a line never split, packed into groups of at most BATCH_MAX ops, ids `<run>-<i>`
 *  (`run` = batchKind.ts idFor('run'): History's one import, Undo import reads it back). */
export function importRun(lines: readonly StagedLine[], acct: AcctId, me: PersonId, now: number, newId: () => string, run: string): Batch[] {
  const groups: Op[][] = [[]];
  for (const l of lines) {
    const ops = lineOps(l, acct, me, now, newId);
    if (!ops.length) continue;
    if (groups.at(-1)!.length + ops.length > BATCH_MAX) groups.push([]);
    groups.at(-1)!.push(...ops);
  }
  const parts = groups.filter((g) => g.length);
  return parts.map((ops, i) => ({ id: `${run}-${i}`, label: parts.length > 1 ? `Import ${i + 1}/${parts.length}` : 'Import', ops }));
}

/** The lines' views: to review, included, off, decided, renamed by the bank, missing, can't go in. */
export type LineView = 'new' | 'in' | 'off' | 'done' | 'renamed' | 'missing' | 'bad';
export function inLineView(l: StagedLine, v: LineView): boolean {
  switch (v) {
    case 'new': return reviewable(l.state);
    case 'in': return isIncluded(l);
    case 'off': return reviewable(l.state) && !l.inc;
    case 'done': return l.state === 'decided';
    case 'renamed': return l.rename !== null;
    case 'missing': return l.state === 'missing';
    case 'bad': return l.state === 'bad';
  }
}
