// The import's stage, step 1 (docs/finance.md "The desk's import"): a statement's lines (contract/statement.ts: oldest
// first, the readable ones keyed) put against the member's stored lines once per file and record read: each line's
// state, the balance chain (contract/chain.ts), the missing lines, and each step's candidates (suggest.ts PRECEDENCE:
// the entries a settlement, a recurring month or a look-alike may be, a transfer, the debit a refund is of, the rule,
// the merchant's past and its last category). The work is here; apply.ts is cheap per edit. Pure.
import { parseBankKey } from '../../contract/bankKey.ts';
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
import { otherOf } from '../split.ts';
import { WINDOWS } from './suggest.ts';
import type { Act, LineState, MonthCover, Prep, Prepared, StageCtx, StagedLine } from './types.ts';

const push = <K, V>(m: Map<K, V[]>, k: K, v: V): void => void (m.get(k) ?? m.set(k, []).get(k)!).push(v);
export const reviewable = (s: LineState): boolean => s === 'new' || s === 'pending' || s === 'differs';

/** A stored line's memo read once (the stored rows are the record read's own objects: kept across prepares). */
const storedParts = new WeakMap<FinBank, MemoParts>();
const partsOf = (b: FinBank): MemoParts => storedParts.get(b) ?? storedParts.set(b, memoParts(b.memo)).get(b)!;

/** A debit as the refund matcher holds it: its key (the line's id), day, yen (< 0) and memo's parts. */
interface Debit { key: string; d: string; yen: number }
/**
 * THE refund matcher: money in is a refund of the LATEST debit before it (by Visa approval number or merchant; this
 * file's first, then a stored one of the merchant) within WINDOWS.refund days with yen still to refund, each refund's
 * yen counted against its debit's (a running total: partial refunds). `stored`: the account's stored debits not in the
 * file. Feed the file's lines in order: `debit` for money out, `credit` for money in.
 */
function refundMatcher(stored: readonly FinBank[]) {
  const refunded = new Map<string, number>();
  const byApv = new Map<string, Debit[]>(), byMk = new Map<string, Debit[]>(), storedByMk = new Map<string, FinBank[]>();
  for (const b of [...stored].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))) if (b.yen < 0) push(storedByMk, partsOf(b).merchant, b);
  for (const xs of storedByMk.values()) xs.reverse();
  const fits = (key: string, x: { d: string; yen: number }, d: string, yen: number) =>
    -x.yen - (refunded.get(key) ?? 0) >= yen && d >= x.d && dayNum(d) - dayNum(x.d) <= WINDOWS.refund;
  const take = (key: string, yen: number) => refunded.set(key, (refunded.get(key) ?? 0) + yen);
  return {
    debit(key: string, d: string, yen: number, p: Pick<MemoParts, 'ref' | 'merchant'>): void {
      if (p.ref) push(byApv, p.ref, { key, d, yen });
      push(byMk, p.merchant, { key, d, yen });
    },
    credit(d: string, yen: number, p: Pick<MemoParts, 'ref' | 'merchant'>): { key: string; d: string } | { held: FinBank } | null {
      const lastOf = (xs: Debit[] | undefined) => {
        for (let k = (xs?.length ?? 0) - 1; k >= 0; k--) if (fits(xs![k].key, xs![k], d, yen)) return xs![k];
        return undefined;
      };
      const a = p.ref ? lastOf(byApv.get(p.ref)) : undefined, m = lastOf(byMk.get(p.merchant));
      const of = a && m ? (dayNum(a.d) >= dayNum(m.d) ? a : m) : (a ?? m);
      if (of) return take(of.key, yen), { key: of.key, d: of.d };
      const st = storedByMk.get(p.merchant)?.find((b) => fits(b.id, b, d, yen));
      return st ? (take(st.id, yen), { held: st }) : null;
    }
  };
}

const blank = (o: Pick<StagedLine, 'key' | 'row' | 'd' | 'yen' | 'bal' | 'memo' | 'label' | 'approval' | 'held' | 'state' | 'entry' | 'offAs' | 'why'>): StagedLine =>
  ({ ...o, included: false, act: { k: 'new' }, suggestion: null, rule: null, rename: null, renameOn: false, old: null, delOld: false, unresolved: false });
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
  const otherName = fold(ctx.names[otherOf(me)]);
  // the latest decided line of each merchant and sign, and its latest category (a personal line's, a linked expense's)
  const past = new Map<string, FinBank>(), lastCat = new Map<string, string>();
  for (const b of [...mine].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))) {
    if (!b.x && !b.v) continue;
    const k = `${partsOf(b).merchant}|${Math.sign(b.yen)}`, e = b.x ? ctx.all.get(b.x) : undefined;
    past.set(k, b);
    const cat = b.v === 'p' ? b.cat : e?.k === 'x' && e.del === undefined ? e.cat : undefined;
    if (cat) lastCat.set(k, cat);
  }
  const refunds = refundMatcher(stored);

  const out: Prepared[] = [];
  for (const l of lines) {
    const parts = memoParts(l.memo), memo = cleanLine(l.memo, FIN_DESC), label = memoDesc(memo);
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
    // (a differs line keeps its decision till a person changes it: its entry relinked, or personal as it was)
    if (state === 'differs' && old) Object.assign(line, { act: { k: 'link', id: old.id } satisfies Act, included: true });
    else if (state === 'differs' && held?.v) Object.assign(line, { offAs: held.v, entry: { ...line.entry, cat: held.cat ?? '' } });
    const p = past.get(`${mk}|${Math.sign(yen)}`);
    const pl: Prepared = {
      ...none(line), past: p && p.id !== key ? p : null, hint: lastCat.get(`${mk}|${Math.sign(yen)}`) ?? '',
      rule: state === 'new' || state === 'pending' ? ruleFor(ctx.rules, { shop: parts.shop, yen, acct }) : null,
      transfer: settledVia.has(`${Math.sign(yen)}|${mk}`) || (!!otherName && fold(l.memo).includes(otherName)),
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
    if (yen < 0) refunds.debit(key, d, yen, parts);
    else pl.refund = refunds.credit(d, yen, parts);
    out.push(pl);
  }
  // the stored lines of the file's days (both ends when the format holds whole days) that it doesn't have: gone. None
  // for an account whose statements aren't complete, nor across a break; a line kept before the keys never.
  if (ctx.complete && (chain === 'ok' || chain === 'none') && ok.length)
    for (const b of stored) {
      if (!parseBankKey(b.id) || !(ctx.src.wholeDays ? b.d >= lo && b.d <= hi : b.d > lo && b.d < hi)) continue;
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
