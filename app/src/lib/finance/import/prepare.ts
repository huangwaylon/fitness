// The import's stage, step 1 (docs/finance.md "The desk's import"): a statement's lines (contract/statement.ts: oldest
// first, the readable ones keyed) put against the member's stored lines once per file and record read: each line's
// state, the balance chain (contract/chain.ts), the missing lines, and each step's candidates (suggest.ts PRECEDENCE:
// the entries a settlement, a recurring month or a look-alike may be, a transfer, the debit a refund is of, the rule,
// the merchant's past and its last category). The work is here; apply.ts is cheap per edit. Pure.
import { memoDesc, memoParts, type MemoParts } from '../../contract/bankMemo.ts';
import { chainOf } from '../../contract/chain.ts';
import { linkAgrees, type FinBank } from '../../contract/finBank.ts';
import { ruleFor } from '../../contract/finRules.ts';
import { FIN_DESC, type FinEntry } from '../../contract/finance.ts';
import { fold } from '../../contract/fold.ts';
import type { StatementLine } from '../../contract/statement.ts';
import { cleanLine } from '../../contract/text.ts';
import { dayNum } from '../../contract/tokyo.ts';
import { shiftMonth } from '../dates.ts';
import { instanceOf } from '../recurring.ts';
import { recurringNear } from '../recurringNear.ts';
import { partnerOf } from '#lib/types.ts';
import { WINDOWS } from './suggest.ts';
import type { Act, LineState, MonthCover, Prep, Prepared, StageCtx, StagedLine } from './types.ts';

const push = <K, V>(m: Map<K, V[]>, k: K, v: V): void => void (m.get(k) ?? m.set(k, []).get(k)!).push(v);
export const reviewable = (s: LineState): boolean => s === 'new' || s === 'pending' || s === 'differs';

/** A stored line's memo read once (the stored rows are the record read's own objects: kept across prepares). */
const storedParts = new WeakMap<FinBank, MemoParts>();
const partsOf = (b: FinBank): MemoParts => storedParts.get(b) ?? storedParts.set(b, memoParts(b.memo)).get(b)!;

/** A line as the refund matcher reads it: its key, day, yen, memo's parts, and the stored line it is (null: the file's). */
interface Flow { key: string; d: string; yen: number; p: Pick<MemoParts, 'ref' | 'merchant'>; held: FinBank | null }
/**
 * THE refund matcher: money in is a refund of the LATEST debit before it (by Visa approval number or merchant, the
 * approval number's on a tie) within WINDOWS.refund days with yen still to refund, each refund's yen counted against
 * its debit's (a running total: partial refunds). The account's stored lines not in the file and the file's are read as
 * one history, oldest first (a day's stored lines before the file's): a stored debit is found by its approval number as
 * the file's are (an earlier statement's), and a stored refund counts against its debit before the file's do. The
 * file's money in answered, by key.
 */
function refundsOf(stored: readonly FinBank[], file: readonly Flow[]): Map<string, NonNullable<Prepared['refund']>> {
  const refunded = new Map<string, number>(), byApv = new Map<string, Flow[]>(), byMk = new Map<string, Flow[]>();
  const fits = (x: Flow, d: string, yen: number) => -x.yen - (refunded.get(x.key) ?? 0) >= yen && d >= x.d && dayNum(d) - dayNum(x.d) <= WINDOWS.refund;
  const latest = (xs: Flow[] | undefined, d: string, yen: number): Flow | undefined => {
    let best: Flow | undefined;
    for (const x of xs ?? []) if (fits(x, d, yen) && (!best || x.d >= best.d)) best = x;
    return best;
  };
  const kept = stored.map((b): Flow => ({ key: b.id, d: b.d, yen: b.yen, p: partsOf(b), held: b }));
  const order = [...kept, ...file].map((f, i) => ({ f, i, s: f.held ? 0 : 1 })).sort((a, b) => (a.f.d < b.f.d ? -1 : a.f.d > b.f.d ? 1 : a.s - b.s || a.i - b.i));
  const out = new Map<string, NonNullable<Prepared['refund']>>();
  for (const { f } of order) {
    if (f.yen < 0) {
      if (f.p.ref) push(byApv, f.p.ref, f);
      push(byMk, f.p.merchant, f);
      continue;
    }
    const a = f.p.ref ? latest(byApv.get(f.p.ref), f.d, f.yen) : undefined, m = latest(byMk.get(f.p.merchant), f.d, f.yen);
    const of = a && m ? (a.d >= m.d ? a : m) : (a ?? m);
    if (!of) continue;
    refunded.set(of.key, (refunded.get(of.key) ?? 0) + f.yen);
    if (!f.held) out.set(f.key, of.held ? { held: of.held } : { key: of.key, d: of.d });
  }
  return out;
}

/** Whether a memo is a transfer naming the other member: a 振込 / 振替 memo with their name a word of its own (never a
 *  shop's part, ウメヤ, nor a shop's Visa line, ウメ ダイニング). @internal (exported for the tests) */
export function namesMember(memo: string, name: string): boolean {
  if (!name || !/振込|振替/.test(memo.normalize('NFKC'))) return false;
  return fold(memo).split(/[\s・()（）,、.]+/u).includes(name);
}

const blank = (o: Pick<StagedLine, 'key' | 'row' | 'd' | 'yen' | 'bal' | 'memo' | 'label' | 'approval' | 'held' | 'state' | 'entry' | 'offAs' | 'why'>): StagedLine =>
  ({ ...o, included: false, act: { k: 'new' }, suggestion: null, rule: null, rename: null, renameOn: false, old: null, delOld: false, unresolved: false, keep: false });
const none = (base: StagedLine): Prepared => ({ base, settle: [], recurLink: [], recurRecord: [], lookAlike: [], transfer: false, refund: null, past: null, hint: '', rule: null, same: false });

/**
 * Every line of the file (oldest first, keyed: contract/statement.ts) and every missing one staged against the record,
 * each step's candidates found: once per file and record read (`prepared` keeps it).
 */
export function prepare(lines: readonly StatementLine[], ctx: StageCtx): Prep {
  const { me, acct } = ctx;
  const ok = lines.filter((l): l is StatementLine & { key: string; d: string; yen: number } => l.key !== null);
  const fileKeys = new Set(ok.map((l) => l.key));
  const dates = ok.map((l) => l.d);
  const [lo, hi] = [dates.reduce((a, b) => (b < a ? b : a), dates[0] ?? ''), dates.reduce((a, b) => (b > a ? b : a), dates[0] ?? '')];
  const mine = [...ctx.bank.values()].filter((b) => b.acct === acct && b.gone === undefined);
  const stored = mine.filter((b) => !fileKeys.has(b.id));

  const { chain, at: brk, why: chainWhy } = chainOf(ok, stored, ctx.src);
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
  for (const b of mine) if (b.x && ctx.all.get(b.x)?.k === 's') settledVia.add(`${Math.sign(b.yen)}|${partsOf(b).merchant}`);
  const otherName = fold(ctx.names[partnerOf(me)]);
  // the latest decided line of each merchant and sign, and its latest category (a personal line's, a linked expense's)
  const past = new Map<string, FinBank>(), lastCat = new Map<string, string>();
  for (const b of [...mine].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))) {
    if (!b.x && !b.v) continue;
    const k = `${partsOf(b).merchant}|${Math.sign(b.yen)}`, e = b.x ? ctx.all.get(b.x) : undefined;
    past.set(k, b);
    const cat = b.v === 'p' ? b.cat : e?.k === 'x' && e.del === undefined ? e.cat : undefined;
    if (cat) lastCat.set(k, cat);
  }
  const flows = new Map(ok.map((l) => [l.key, { key: l.key, d: l.d, yen: l.yen, p: memoParts(l.memo), held: null }]));
  const refunds = refundsOf(stored, [...flows.values()]);

  const out: Prepared[] = [];
  for (const l of lines) {
    const parts = l.key === null ? memoParts(l.memo) : flows.get(l.key)!.p, memo = cleanLine(l.memo, FIN_DESC), label = memoDesc(memo);
    if (l.key === null) {
      out.push(none(blank({ key: `bad-${l.row}`, row: l.row, d: l.d ?? '', yen: l.yen ?? 0, bal: l.bal, memo, label, approval: parts.ref, held: null, state: 'bad', entry: { desc: '', cat: '', ps: ctx.share }, offAs: 'p', why: l.bad.join(' / ') || 'Unreadable' })));
      continue;
    }
    const key = l.key, d = l.d!, yen = l.yen!, held = ctx.bank.get(key) ?? null, mk = parts.merchant;
    let state: LineState = !held ? 'new' : held.x || held.v ? 'decided' : 'pending';
    let why = '', old: FinEntry | null = null;
    const was = held?.x ? ctx.all.get(held.x) : undefined;
    if (held?.x && (!was || was.del !== undefined)) (state = 'differs'), (why = 'Its entry was deleted');
    else if (held?.x && Math.abs(was!.amt) !== Math.abs(yen)) (state = 'differs'), (why = `Its entry is ${Math.abs(was!.amt).toLocaleString('en-US')} yen now`), (old = was!);
    else if (held && held.bal !== null && l.bal !== null && held.bal !== l.bal && Math.max(groupN.get(`${d}|${yen}`)!, storedN.get(`${d}|${yen}`) ?? 0) > 1)
      (state = 'differs'), (why = 'Another line has the same day and yen, and this one’s balance moved: check which is which'), (old = was ?? null);
    if (brokenAt.has(l as (typeof ok)[number])) (state = 'bad'), (why = chainWhy);
    const line = blank({ key, row: l.row, d, yen, bal: l.bal, memo, label, approval: parts.ref, held, state, entry: { desc: label, cat: '', ps: ctx.share }, offAs: yen < 0 ? 'p' : 'n', why });
    line.old = old;
    // (the bank renamed the shop, and the entry still bears the old name: never a desc a person wrote)
    if (state === 'decided' && held?.x && was && was.del === undefined && held.memo !== memo) {
      const from = memoDesc(held.memo);
      if (from !== label && was.desc === from) Object.assign(line, { rename: { e: was, desc: label }, renameOn: true, why: `Renamed by the bank: ${from} → ${label}` });
    }
    // (a differs line keeps its decision till a person changes it: its entry relinked, personal as it was, or linked to
    // its deleted entry: nothing written for it)
    if (state === 'differs' && old) Object.assign(line, { act: { k: 'link', id: old.id } satisfies Act, included: true });
    else if (state === 'differs' && held?.v) Object.assign(line, { offAs: held.v, entry: { ...line.entry, cat: held.cat ?? '' } });
    else if (state === 'differs' && held?.x) line.keep = true;
    const p = past.get(`${mk}|${Math.sign(yen)}`);
    const pl: Prepared = {
      ...none(line), past: p && p.id !== key ? p : null, hint: lastCat.get(`${mk}|${Math.sign(yen)}`) ?? '',
      rule: state === 'new' || state === 'pending' ? ruleFor(ctx.rules, { shop: parts.shop, yen, acct }) : null,
      transfer: settledVia.has(`${Math.sign(yen)}|${mk}`) || namesMember(l.memo, otherName),
      same: !!held && held.gone === undefined && held.memo === memo && held.bal === l.bal
    };
    if (reviewable(state) && !old && !(state === 'differs' && held?.v)) {
      pl.settle = near(d, yen, WINDOWS.settle, (e) => e.k === 's');
      if (yen < 0) {
        pl.recurLink = near(d, yen, WINDOWS.recur, (e) => instanceOf(e.id) !== null);
        pl.recurRecord = recurringNear(ctx.templates, ctx.all, d, WINDOWS.recur, -yen).filter((r) => r.template.payer === me);
      }
      pl.lookAlike = near(d, yen, WINDOWS.lookAlike, (e) => e.k === 'x');
    }
    if (yen > 0) pl.refund = refunds.get(key) ?? null;
    out.push(pl);
  }
  // the stored lines of the file's days (both ends when the format holds whole days) that it doesn't have: gone. None
  // for an account whose statements aren't complete, nor across a break.
  if (ctx.complete && (chain === 'ok' || chain === 'none') && ok.length)
    for (const b of stored) {
      if (!(ctx.src.wholeDays ? b.d >= lo && b.d <= hi : b.d > lo && b.d < hi)) continue;
      const label = memoDesc(b.memo);
      out.push(none(blank({ key: b.id, row: null, d: b.d, yen: b.yen, bal: b.bal, memo: b.memo, label, approval: null, held: b, state: 'missing', entry: { desc: label, cat: '', ps: ctx.share }, offAs: 'p', why: 'Not in this statement any more: marked gone' })));
    }
  return { ctx, lines: out, chain, chainWhy, count: lines.length, lo, hi, months: monthsOf(ok, mine, ctx.bank) };
}

/** The account's months from its first line (stored or in the file) to its last, each with what it holds. */
function monthsOf(ok: readonly { d: string; key: string }[], mine: readonly FinBank[], bank: ReadonlyMap<string, FinBank>): MonthCover[] {
  const by = new Map<string, MonthCover>();
  const at = (m: string) => by.get(m) ?? by.set(m, { m, file: 0, fresh: 0, stored: 0 }).get(m)!;
  for (const l of ok) {
    const c = at(l.d.slice(0, 7));
    c.file++;
    if (!bank.has(l.key)) c.fresh++;
  }
  for (const b of mine) at(b.d.slice(0, 7)).stored++;
  const ms = [...by.keys()].sort();
  const out: MonthCover[] = [];
  for (let m = ms[0]; m && m <= ms.at(-1)!; m = shiftMonth(m, 1)) out.push(by.get(m) ?? { m, file: 0, fresh: 0, stored: 0 });
  return out;
}

/** A context's parts that the preparation reads (any other change, a new one). */
const PREP_KEYS = ['me', 'acct', 'names', 'share', 'bank', 'all', 'templates', 'config', 'src', 'complete', 'rules'] as const;
const kept = new WeakMap<object, WeakMap<readonly StatementLine[], Prep>>();
/** `prepare`, kept per record read (`owner`: the ledger) and file: a tab switched back, or a re-render, prepares
 *  nothing again. */
export function prepared(owner: object, lines: readonly StatementLine[], ctx: StageCtx): Prep {
  const byFile = kept.get(owner) ?? kept.set(owner, new WeakMap()).get(owner)!;
  const p = byFile.get(lines);
  if (p && PREP_KEYS.every((k) => p.ctx[k] === ctx[k])) return p;
  const next = prepare(lines, ctx);
  byFile.set(lines, next);
  return next;
}
