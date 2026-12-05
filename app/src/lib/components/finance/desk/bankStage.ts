// The desk's 取り込み of a bank statement (BankImport.svelte; docs/finance.md "The desk's import"): each line keyed
// (contract/bankKey.ts), chained, put in a state against the member's stored lines, given a suggestion, staged with
// Include (on: shared or linked; off: personal, or not spending for money in) and turned into the commit's groups:
// per line its fin_b (and the fin_e it creates), never split, at most BATCH_MAX ops a group, ids `run-<ts>-<i>`.
// A line already decided and unchanged sends nothing. Pure.
import { chainBreak, keyLines, type AcctId } from '#lib/contract/bankKey.ts';
import { memoParts, merchantKey } from '#lib/contract/bankMemo.ts';
import { fold } from '#lib/contract/fold.ts';
import type { SourceLine } from '#lib/contract/sources/source.ts';
import { linkAgrees, type FinBank } from '#lib/contract/finBank.ts';
import { FIN_CAT, FIN_DESC, finNet, finSplit, type FinConfig, type FinEntry, type FinTemplate, type FinType } from '#lib/contract/finance.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { dayNum } from '#lib/contract/tokyo.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, undone, type Batch } from './batches.ts';

type Data = Record<string, unknown>;

/** A line's state against the record: `decided` (its decision stands), `new` (not stored), `pending` (stored, no
 *  decision), `differs` (its entry deleted, or of other yen), `missing` (stored inside the file's dates, not in the
 *  file: gone on commit), `bad` (unreadable, or past a break in the balance chain: never committed). */
type LineState = 'decided' | 'new' | 'pending' | 'differs' | 'missing' | 'bad';
/** What Include does for a line: a new entry (a refund when money in), an entry linked, B's settlement recorded, a
 *  recurring cost's month recorded (each with the link). */
type Act = { k: 'new' } | { k: 'link'; id: string } | { k: 'settle' } | { k: 'recur'; tpl: string; month: string };
/** A person's changes to a line. */
export interface LineEdit { inc?: boolean; act?: Act; ps?: number; cat?: string; desc?: string }

export interface StagedLine {
  /** Its key (the record's id): edits are kept under it. */
  key: string;
  /** The file's row (null: a missing line). */
  n: number | null;
  d: string;
  yen: number;
  bal: number | null;
  memo: string;
  /** The Visa approval number (the file's; never stored). */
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
  /** Whether a suggestion set this line's defaults. */
  suggested: boolean;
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
}

/** The days either side a suggestion looks: a settlement or a look-alike, a recurring month, a refund after its debit. */
const SETTLE_DAYS = 3, RECUR_DAYS = 5, REFUND_DAYS = 60;

const reviewable = (s: LineState): boolean => s === 'new' || s === 'pending' || s === 'differs';
export const isReviewable = (l: Pick<StagedLine, 'state'>): boolean => reviewable(l.state);
const days = (a: string, b: string): number => Math.abs(dayNum(a) - dayNum(b));
const other = (p: PersonId): PersonId => (p === 'A' ? 'B' : 'A');
const clean = (v: string, max: number) => cleanLine(v, max);

/** Every line of the file (and every missing one) staged against the record. */
export function stageLines(lines: readonly SourceLine[], ctx: StageCtx, edits: ReadonlyMap<string, LineEdit>): StagedLine[] {
  const ok = lines.filter((l) => !l.bad.length && l.d && l.yen);
  const good = new Set(ok);
  const keyed = keyLines(ctx.me, ctx.acct, ok.map((l) => ({ d: l.d!, yen: l.yen! })));
  const keyOf = new Map(ok.map((l, i) => [l, keyed[i]]));
  const fileKeys = new Set(keyed);
  // the chain: from the first line that doesn't follow, nothing is committed (stored lines of the dates before)
  const stored = [...ctx.bank.values()].filter((b) => b.acct === ctx.acct && b.gone === undefined && !fileKeys.has(b.id));
  const brk = chainBreak(ok.map((l) => ({ d: l.d!, yen: l.yen!, bal: l.bal })), stored);
  const brokenFrom = brk >= 0 ? ok[brk] : null;
  const place = new Map(ok.map((l, i) => [l, i]));
  const dates = ok.map((l) => l.d!).sort();
  const [lo, hi] = [dates[0] ?? '', dates.at(-1) ?? ''];

  // the entries free to suggest: live, linked by no stored line; each taken once in this staging
  const linked = new Set([...ctx.bank.values()].filter((b) => b.x && b.gone === undefined).map((b) => b.x!));
  const taken = new Set<string>();
  for (const e of edits.values()) if (e.act?.k === 'link') taken.add(e.act.id);
  const free = new Map<number, FinEntry[]>();
  for (const e of ctx.all.values()) if (e.del === undefined && !linked.has(e.id)) (free.get(Math.abs(e.amt)) ?? free.set(Math.abs(e.amt), []).get(Math.abs(e.amt))!).push(e);
  // (each free entry's day number read once: a line looks through every free entry of its yen)
  const eDay = new Map<FinEntry, number>();
  const nearest = (d: string, yen: number, max: number, ok2: (e: FinEntry) => boolean): FinEntry | null => {
    let best: FinEntry | null = null, bestN = Infinity;
    const at = dayNum(d);
    for (const e of free.get(Math.abs(yen)) ?? []) {
      const n = Math.abs((eDay.get(e) ?? eDay.set(e, dayNum(e.d)).get(e)!) - at);
      if (n > max || n > bestN || taken.has(e.id) || !linkAgrees(ctx.me, yen, e) || !ok2(e)) continue;
      if (n < bestN || e.id < best!.id) (best = e), (bestN = n);
    }
    return best;
  };
  // the other member's transfers: a memo naming them, or one a stored line from them was linked to a settlement
  const fromOther = new Set<string>();
  for (const b of ctx.bank.values()) {
    const e = b.x ? ctx.all.get(b.x) : undefined;
    if (e?.k === 's') fromOther.add(merchantKey(b.memo));
  }
  const otherName = fold(ctx.names[other(ctx.me)]);
  const isTransfer = (memo: string, mk: string): boolean => fromOther.has(mk) || (!!otherName && fold(memo).includes(otherName));
  // the latest decided line of each merchant and sign (the suggestion from past decisions); the stored debits by
  // merchant, newest first (a refund's)
  const past = new Map<string, FinBank>(), storedDebits = new Map<string, FinBank[]>();
  for (const b of [...ctx.bank.values()].sort((a, b) => (a.d < b.d ? -1 : 1))) {
    const mk = merchantKey(b.memo);
    if (b.x || b.v) past.set(`${mk}|${Math.sign(b.yen)}`, b);
    if (b.yen < 0) (storedDebits.get(mk) ?? storedDebits.set(mk, []).get(mk)!).unshift(b);
  }

  const out: StagedLine[] = [];
  // this file's debits so far, by Visa approval number and by merchant key (a refund's), each with its place
  const debitsByApv = new Map<string, [number, StagedLine][]>(), debitsByMerchant = new Map<string, [number, StagedLine][]>();
  const mkOf = new Map<StagedLine, string>();
  let nDebits = 0;
  for (const l of lines) {
    const base = { n: l.row, memo: clean(l.memo, FIN_DESC), apv: memoParts(l.memo).ref, suggested: false };
    if (!good.has(l)) {
      out.push({ ...base, key: `bad-${l.row}`, d: l.d ?? '', yen: l.yen ?? 0, bal: l.bal, held: null, state: 'bad', inc: false, act: { k: 'new' }, e: { desc: '', cat: '', ps: ctx.share }, off: 'p', why: l.bad.join(' / ') || 'Unreadable' });
      continue;
    }
    const key = keyOf.get(l)!, d = l.d!, yen = l.yen!, held = ctx.bank.get(key) ?? null;
    const broken = brk >= 0 && place.get(l)! >= brk;
    let state: LineState = !held ? 'new' : held.v ? 'decided' : !held.x ? 'pending' : 'decided';
    let why = '';
    const linkedTo = held?.x ? ctx.all.get(held.x) : undefined;
    if (held?.x && (!linkedTo || linkedTo.del !== undefined || Math.abs(linkedTo.amt) !== Math.abs(yen))) {
      state = 'differs';
      why = !linkedTo || linkedTo.del !== undefined ? 'Its entry was deleted' : `Its entry is ${Math.abs(linkedTo.amt).toLocaleString('en-US')} yen now`;
    }
    if (broken) (state = 'bad'), (why = `The balance doesn’t follow on from the line before (row ${brokenFrom!.row}): a line missing or changed. Nothing from here is imported.`);
    const line: StagedLine = { ...base, key, d, yen, bal: l.bal, held, state, inc: false, act: { k: 'new' }, e: { desc: clean(memoParts(base.memo).shop, FIN_DESC), cat: '', ps: ctx.share }, off: yen < 0 ? 'p' : 'n', why };
    mkOf.set(line, merchantKey(line.memo));
    // (a line whose act a person chose takes no suggestion: nor does it hold one back from another line)
    if (reviewable(state) && !edits.get(key)?.act) suggest(line);
    const ed = edits.get(key);
    if (ed && reviewable(state)) {
      if (ed.act) line.act = ed.act;
      if (ed.inc !== undefined) line.inc = ed.inc;
      if (ed.ps !== undefined) line.e = { ...line.e, ps: ed.ps };
      if (ed.cat !== undefined) line.e = { ...line.e, cat: clean(ed.cat, FIN_CAT) };
      if (ed.desc !== undefined) line.e = { ...line.e, desc: clean(ed.desc, FIN_DESC) };
    }
    if (line.inc && line.act.k === 'link') taken.add(line.act.id);
    if (yen < 0) {
      const at: [number, StagedLine] = [nDebits++, line];
      if (line.apv) (debitsByApv.get(line.apv) ?? debitsByApv.set(line.apv, []).get(line.apv)!).push(at);
      const mk = mkOf.get(line)!;
      (debitsByMerchant.get(mk) ?? debitsByMerchant.set(mk, []).get(mk)!).push(at);
    }
    out.push(line);
  }
  // the stored lines strictly inside the file's dates that it doesn't have: gone
  for (const b of stored) if (b.d > lo && b.d < hi) out.push({ key: b.id, n: null, d: b.d, yen: b.yen, bal: b.bal, memo: b.memo, apv: null, held: b, state: 'missing', inc: false, act: { k: 'new' }, e: { desc: b.memo, cat: '', ps: ctx.share }, off: 'p', why: 'Not in this statement any more: marked gone', suggested: false });
  return out;

  /** A reviewable line's suggestion, in order: a settlement, B's transfer to record, a recurring month (linked or to
   *  record), a look-alike, a refund of an earlier debit, the merchant's last decision. */
  function suggest(line: StagedLine): void {
    const { d, yen, apv } = line;
    const mk = mkOf.get(line)!;
    const set = (act: Act, inc: boolean, why: string, e?: Partial<StagedLine['e']>) => {
      Object.assign(line, { act, inc, why: line.why ? `${line.why} · ${why}` : why, suggested: true, e: { ...line.e, ...e } });
      if (act.k === 'link') taken.add(act.id);
    };
    const s = nearest(d, yen, SETTLE_DAYS, (e) => e.k === 's');
    if (s) return set({ k: 'link', id: s.id }, true, `Settlement ${s.d}`);
    if (yen > 0 && isTransfer(line.memo, mk)) return set({ k: 'settle' }, true, `Record settlement from ${ctx.names[other(ctx.me)]}`);
    if (yen < 0) {
      const r = nearest(d, yen, RECUR_DAYS, (e) => e.id.includes('#') && e.payer === ctx.me);
      if (r) return set({ k: 'link', id: r.id }, true, `Recurring ${r.id.split('#')[1]}: ${r.desc}`);
      for (const t of ctx.templates) {
        if (t.payer !== ctx.me || t.amt !== -yen) continue;
        const month = d.slice(0, 7), id = `${t.id}#${month}`;
        const due = `${month}-${String(Math.min(t.day, 28)).padStart(2, '0')}`;
        if (ctx.all.has(id) || month < t.from || (t.to !== null && month > t.to) || (t.months.length && !t.months.includes(+month.slice(5))) || days(due, d) > RECUR_DAYS) continue;
        return set({ k: 'recur', tpl: t.id, month }, true, `Record ${t.desc} for ${month}`, { desc: t.desc, cat: t.cat, ps: t.ps ?? defaultSplitFor(ctx.config, ctx.me) });
      }
    }
    const look = nearest(d, yen, SETTLE_DAYS, (e) => e.k === 'x' && e.payer === ctx.me);
    if (look) return set({ k: 'link', id: look.id }, true, `Looks like ${look.d} ${look.desc || '(no memo)'}`);
    if (yen > 0) {
      const refundOf = (x: { yen: number; d: string }) => -x.yen >= yen && dayNum(d) >= dayNum(x.d) && dayNum(d) - dayNum(x.d) <= REFUND_DAYS;
      // (the latest debit of this file before it, of its approval number or its merchant)
      const lastOf = (xs: [number, StagedLine][] | undefined) => {
        for (let k = (xs?.length ?? 0) - 1; k >= 0; k--) if (refundOf(xs![k][1])) return xs![k];
        return undefined;
      };
      const [byApv, byMk] = [apv ? lastOf(debitsByApv.get(apv)) : undefined, lastOf(debitsByMerchant.get(mk))];
      const ofDebit = (byApv && byMk ? (byApv[0] > byMk[0] ? byApv : byMk) : byApv ?? byMk)?.[1];
      const storedDebit = ofDebit ? null : storedDebits.get(mk)?.find(refundOf);
      const shared = ofDebit ? (ofDebit.inc && ofDebit.act.k !== 'settle' ? (ofDebit.act.k === 'link' ? ctx.all.get(ofDebit.act.id) : { ...ofDebit.e }) : null) : storedDebit?.x ? ctx.all.get(storedDebit.x) : null;
      if (ofDebit || storedDebit) {
        const was = ofDebit?.d ?? storedDebit!.d;
        if (shared) return set({ k: 'new' }, true, `Refund of ${was}`, { desc: shared.desc, cat: shared.cat, ps: shared.ps });
        return Object.assign(line, { off: 'p', why: `Refund of ${was} (personal)`, suggested: true }), undefined;
      }
    }
    const p0 = past.get(`${mk}|${Math.sign(yen)}`), p = p0?.id === line.key ? undefined : p0;
    if (p?.v) return Object.assign(line, { off: p.v, why: `Like ${p.d}`, suggested: true, e: { ...line.e, cat: p.cat ?? '' } }), undefined;
    const pe = p?.x ? ctx.all.get(p.x) : undefined;
    if (pe && pe.k === 'x' && pe.payer === ctx.me) set({ k: 'new' }, true, `Like ${p!.d}`, { desc: pe.desc, cat: pe.cat, ps: pe.ps });
  }
}

/** Whether a line goes in shared (Include on). */
export const isIncluded = (l: Pick<StagedLine, 'state' | 'inc'>): boolean => reviewable(l.state) && l.inc;

/** The entry a line's act writes (null: it links one, or it's off). `newId` an entry id for a new one. */
function entryOf(l: StagedLine, me: PersonId, newId: () => string): FinEntry | null {
  if (!isIncluded(l) || l.act.k === 'link') return null;
  if (l.act.k === 'settle') return { id: newId(), k: 's', d: l.d, amt: l.yen, payer: other(me), ps: 0, desc: 'Settlement', cat: '' };
  const id = l.act.k === 'recur' ? `${l.act.tpl}#${l.act.month}` : newId();
  return { id, k: 'x', d: l.d, amt: -l.yen, payer: me, ps: l.e.ps, desc: l.e.desc, cat: l.e.cat };
}

const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => (v as Data)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Data)[k])}`).join(',')}}` : JSON.stringify(v);

/** A line's ops: its fin_e (if its act writes one) then its fin_b; none for a line unchanged (a decided line's memo or
 *  balance moved: the line alone, its decision kept). `now` a missing line's `gone`. */
export function lineOps(l: StagedLine, acct: AcctId, me: PersonId, now: number, newId: () => string): Batch['ops'] {
  if (l.state === 'bad') return [];
  const h = l.held;
  const facts: FinBank = { id: l.key, acct, d: l.d, yen: l.yen, bal: l.bal, memo: l.memo, ...(h?.note !== undefined && { note: h.note }) };
  let after: FinBank;
  const ops: Batch['ops'] = [];
  if (l.state === 'missing') {
    if (!h || h.gone !== undefined) return [];
    after = { ...h, gone: now };
  } else if (l.state === 'decided') after = { ...h!, memo: l.memo, bal: l.bal, gone: undefined };
  else if (!l.inc) after = { ...facts, v: l.off, ...(l.off === 'p' && l.e.cat ? { cat: l.e.cat } : {}) };
  else {
    const e = entryOf(l, me, newId);
    if (e) ops.push({ type: 'fin_e', before: null, after: e as unknown as Data });
    after = { ...facts, x: l.act.k === 'link' ? l.act.id : e!.id };
  }
  if (h && canon(h) === canon(after)) return ops;
  const clean2 = Object.fromEntries(Object.entries(after).filter(([, v]) => v !== undefined));
  ops.push({ type: 'fin_b', before: h ? { ...h } : null, after: clean2 });
  return ops;
}

/** The commit: each line's ops, a line never split, packed into groups of at most BATCH_MAX ops, ids `<run>-<i>`
 *  (`run` = `run-<ts>`: History's one import, its undo reads them back). */
export function importRun(lines: readonly StagedLine[], acct: AcctId, me: PersonId, now: number, newId: () => string, run: string): Batch[] {
  const groups: Batch['ops'][] = [[]];
  for (const l of lines) {
    const ops = lineOps(l, acct, me, now, newId);
    if (!ops.length) continue;
    if (groups.at(-1)!.length + ops.length > BATCH_MAX) groups.push([]);
    groups.at(-1)!.push(...ops);
  }
  const parts = groups.filter((g) => g.length);
  return parts.map((ops, i) => ({ id: `${run}-${i}`, label: parts.length > 1 ? `Import ${i + 1}/${parts.length}` : 'Import', ops }));
}

export interface LineSums {
  /** Included (shared or linked), off as personal, off as not spending, decided lines updated, missing lines gone,
   *  lines that can't go in (bad). */
  inc: { n: number; yen: number }; personal: { n: number; yen: number }; notSpend: { n: number; yen: number };
  updated: number; gone: number; bad: number;
  /** The new entries' split: `me`'s part and the other's. */
  mine: number; theirs: number;
  netNow: number; netAfter: number;
}

/** The staging's sums (the footer, the confirm). */
export function lineSums(lines: readonly StagedLine[], record: readonly FinEntry[], acct: AcctId, me: PersonId): LineSums {
  const t = () => ({ n: 0, yen: 0 });
  const r = { inc: t(), personal: t(), notSpend: t(), updated: 0, gone: 0, bad: 0, mine: 0, theirs: 0 };
  const add: FinEntry[] = [];
  let k = 0;
  for (const l of lines) {
    if (l.state === 'bad') r.bad++;
    else if (l.state === 'missing') r.gone += lineOps(l, acct, me, 1, () => '').length ? 1 : 0;
    else if (l.state === 'decided') r.updated += lineOps(l, acct, me, 1, () => '').length ? 1 : 0;
    else {
      const b = l.inc ? r.inc : l.off === 'p' ? r.personal : r.notSpend;
      b.n++;
      b.yen += Math.abs(l.yen);
      const e = entryOf(l, me, () => `s${k++}`);
      if (e) {
        add.push(e);
        const { payerYen, otherYen } = finSplit(e.amt, e.ps);
        r.mine += e.payer === me ? payerYen : otherYen;
        r.theirs += e.payer === me ? otherYen : payerYen;
      }
    }
  }
  const netNow = finNet(record);
  return { ...r, netNow, netAfter: netNow + finNet(add) };
}

/** The lines' views: to review, included, off, decided, missing, can't go in. */
export type LineView = 'new' | 'in' | 'off' | 'done' | 'missing' | 'bad';
export function inLineView(l: StagedLine, v: LineView): boolean {
  switch (v) {
    case 'new': return reviewable(l.state);
    case 'in': return isIncluded(l);
    case 'off': return reviewable(l.state) && !l.inc;
    case 'done': return l.state === 'decided';
    case 'missing': return l.state === 'missing';
    case 'bad': return l.state === 'bad';
  }
}

/** A run's inverse (Undo import): from its fin_log rows (`finlog {run}`, newest first or not), each slot it changed
 *  put back as it was before the run when it still holds what the run wrote (changed since: skipped): an entry it
 *  created deleted, a line it created back to its facts alone (pending: a line is never removed). */
export function runInverse(rows: readonly { type: string; id: string; before: string | null; after: string; seq: number }[], current: (type: string, id: string) => Data | null, now: number): { ops: Batch['ops']; skipped: number } {
  const first = new Map<string, { before: string | null; type: string; id: string }>(), last = new Map<string, string>();
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    const slot = `${r.type}|${r.id}`;
    if (!first.has(slot)) first.set(slot, { before: r.before, type: r.type, id: r.id });
    last.set(slot, r.after);
  }
  const ops: Batch['ops'] = [];
  let skipped = 0;
  for (const [slot, f] of first) {
    const cur = current(f.type, f.id), wrote = JSON.parse(last.get(slot)!) as Data;
    if (!cur || canon(cur) !== canon(wrote)) {
      skipped++;
      continue;
    }
    const back = f.before ? (JSON.parse(f.before) as Data) : undone(f.type as FinType, wrote, now);
    ops.push({ type: f.type as FinType, before: cur, after: back });
  }
  return { ops, skipped };
}

