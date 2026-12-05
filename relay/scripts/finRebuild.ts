// The お金 v2 rebuild's plan (docs/finance.md "The rebuild"; the CLI: fin-rebuild.ts): from A's bank statement and the
// record's money, the ops that carry the record to v2, and the parity proof that gates them. Pure (test/finRebuild.test.ts).
// - confirm.json read first (readConfirm): anything missing, malformed or unknown blocks.
// - Entries carried over with the older import's `imp` rewritten without it; the config without `rules`.
// - A `fin_b` for every statement line, linked to its entry in this order: (1) the entry's id is the line's old-namespace
//   seed (the retired desk import's UUID v5 of date|memo|debit|balance|n); (2) the one entry of the same date and yen
//   (unique both ways); (3) confirm.json's pairs; (4) none: confirm.json's cash entries stay unlinked. An entry is
//   linked by one live line at most, the record's lines outside this statement counted too.
// - Lines not linked, up to confirm.cutoff, in this order: a memo in confirm.pending stays pending (no decision); in
//   confirm.notSpending not spending (v 'n'); a debit in confirm.toB blocks (a transfer to B with no settlement entry
//   to link); a credit in confirm.fromB blocks likewise; then a debit personal (v 'p'); a credit held pending as a
//   refund when its Visa approval number is on a linked shared debit, or its merchant is (≤ that debit's yen, at most
//   REFUND_DAYS after it); any other credit not spending (v 'n'). After the cutoff: pending.
// - Unchanged slots send nothing, so a run again after success is empty. Groups `run-rebuild-<stamp>-<i>` (fin_log g),
//   at most GROUP_MAX ops each, a line never split.
import { cleanLine } from '../../app/src/lib/contract/text.ts';
import { GROUP_MAX, isLocalDate } from '../../app/src/lib/contract/api.ts';
import { dayNum } from '../../app/src/lib/contract/tokyo.ts';
import { FIN_DESC, finConfigOf, finEntryOf, finNet, finTemplateOf, type FinEntry } from '../../app/src/lib/contract/finance.ts';
import { finBankOf, linkAgrees, type FinBank } from '../../app/src/lib/contract/finBank.ts';
import { createHash } from 'node:crypto';
import { chainBreak, keyLines, type AcctId } from '../../app/src/lib/contract/bankKey.ts';
import { memoParts, merchantKey } from '../../app/src/lib/contract/bankMemo.ts';
import { foldKey } from '../../app/src/lib/contract/fold.ts';
import type { SourceLine } from '../../app/src/lib/contract/sources/source.ts';

type Rec = Record<string, unknown>;

/** The owner's confirmations (a file outside the repo: it names real entries). A memo pattern is folded (fold.ts
 *  foldKey) and matches a line whose folded memo contains it. Every key but `pending` and `notSpending` is required (`[]`
 *  says none); an unknown key blocks, so a misspelt rule is never silently dropped. */
export interface Confirm {
  /** The last date decided now (YYYY-MM-DD): lines after it stay pending. */
  cutoff: string;
  /** The balance (A's side, contract finNet) the record holds now and keeps. */
  net: number;
  /** Links neither rule finds (a date a day or two off): the line's date and signed yen, the entry's id. */
  pairs: { d: string; yen: number; entry: string }[];
  /** Entries paid in cash: never on the statement. */
  cash: string[];
  /** A transfer from B: such a credit unlinked blocks. */
  fromB: string[];
  /** A transfer to B: such a debit unlinked blocks, unless `pending` names it too. */
  toB: string[];
  /** Lines left pending (no decision: the desk decides them). */
  pending?: string[];
  /** Lines not spending (v 'n'): money moved between my own accounts, say. */
  notSpending?: string[];
}
const CONFIRM_KEYS = ['cutoff', 'net', 'pairs', 'cash', 'fromB', 'toB', 'pending', 'notSpending'];
const PATTERNS = ['pending', 'notSpending', 'toB', 'fromB'] as const;
type PatternKey = (typeof PATTERNS)[number];

/** confirm.json checked: what it says, and its problems (each blocks the plan). */
export function readConfirm(v: unknown): { c: Confirm; problems: string[] } {
  const problems: string[] = [];
  const isObj = !!v && typeof v === 'object' && !Array.isArray(v);
  const o = (isObj ? v : {}) as Rec;
  if (!isObj) problems.push('confirm.json: not an object');
  for (const k of Object.keys(o)) if (!CONFIRM_KEYS.includes(k)) problems.push(`confirm.json: unknown key ${JSON.stringify(k)}`);
  if (!isLocalDate(o.cutoff)) problems.push('confirm.json: cutoff missing or not a date (YYYY-MM-DD)');
  if (!Number.isSafeInteger(o.net)) problems.push("confirm.json: net missing or not whole yen (the balance, A's side, the record holds now)");
  const strings = (k: string, required: boolean): string[] => {
    const a = o[k];
    if (a === undefined && !required) return [];
    if (Array.isArray(a) && a.every((x) => typeof x === 'string')) return a as string[];
    problems.push(`confirm.json: ${k} ${a === undefined ? 'missing (required: [] for none)' : 'not a list of strings'}`);
    return [];
  };
  const pats = Object.fromEntries(PATTERNS.map((k) => [k, strings(k, k === 'toB' || k === 'fromB')])) as Record<PatternKey, string[]>;
  for (const k of PATTERNS) if (pats[k].some((p) => !foldKey(p))) problems.push(`confirm.json: ${k} has an empty pattern (it would match every line)`);
  const cash = strings('cash', true);
  const pairs = Array.isArray(o.pairs) ? (o.pairs as unknown[]) : [];
  if (!Array.isArray(o.pairs)) problems.push(`confirm.json: pairs ${o.pairs === undefined ? 'missing (required: [] for none)' : 'not a list'}`);
  pairs.forEach((p, i) => {
    const q = (p && typeof p === 'object' ? p : {}) as Rec;
    if (!isLocalDate(q.d) || !Number.isSafeInteger(q.yen) || q.yen === 0 || typeof q.entry !== 'string' || !q.entry) problems.push(`confirm.json: pairs[${i}] is not {d: YYYY-MM-DD, yen: signed whole yen, entry: an id}`);
  });
  return { c: { cutoff: String(o.cutoff), net: o.net as number, pairs: pairs as Confirm['pairs'], cash, ...pats }, problems };
}

export type How = 'seed' | 'exact' | 'confirm' | 'held';
/** Why a line has its decision (the classification table): linked by `How`, decided in the record already, after the
 *  cutoff, a confirm.json pattern, or the default rules. */
export type Rule = How | 'decided' | 'after' | PatternKey | 'personal' | 'refundApv' | 'refundMerchant' | 'credit';
export interface PlannedLine { i: number; key: string; data: FinBank; how: How | null; hold: 'refund' | 'pending' | null; rule: Rule; pat: string | null; changed: boolean }
export interface Ev { id: string; type: 'fin_e' | 'fin_c' | 'fin_b'; data: Rec; group: string }
type Sum = [number, number];
export interface MonthRow { month: string; debits: Sum; linked: Sum; personal: Sum; notSpend: Sum; held: Sum; pending: Sum; credits: Sum; creditsLinked: Sum; creditsNot: Sum; creditsHeld: Sum }
export interface Plan {
  lines: PlannedLine[];
  groups: { id: string; events: Ev[] }[];
  counts: { links: Record<How, number>; decisions: { p: number; n: number; pending: number; held: number; kept: number }; rewrite: number; config: boolean; unchanged: number; ops: number };
  months: MonthRow[];
  templates: { id: string; instances: number; linked: number; cash: number }[];
  /** Lines and yen by rule (and confirm.json pattern): counts and sums only. */
  classes: { rule: Rule; pat: string | null; n: number; yen: number }[];
  /** The credits not spending, by merchant key: counts and sums. */
  notSpendingCredits: { key: string; n: number; yen: number }[];
  blocks: string[];
}

/** A refund of a shared debit comes at most this many days after it (the desk's suggestion's window too). */
export const REFUND_DAYS = 60;

/** A UUID v5 (RFC 4122: SHA-1 of the namespace's bytes and the name's UTF-8), as Python's uuid.uuid5 makes it: the
 *  old seed's alone (node:crypto; the record's keys are readable, contract/bankKey.ts). */
export function uuid5(name: string, ns: string): string {
  const h = createHash('sha1').update(Buffer.from(ns.replace(/-/g, ''), 'hex')).update(name, 'utf8').digest().subarray(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The retired desk import's id namespace and seed (its idMaker, over the memo without its Visa prefix): kept here
 *  alone, for rule (1). */
const OLD_NS = '6f9d1a2e-4b3c-5d6e-8f70-112233445566';
export function oldSeedIds(lines: readonly SourceLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const debit = l.yen !== null && l.yen > 0 ? '' : String(-(l.yen ?? 0) || 0);
    const seed = `${l.d ?? ''}|${memoParts(l.memo).shop}|${debit}|${l.bal === null ? 'None' : Math.abs(l.bal)}`;
    const n = (seen.get(seed) ?? 0) + 1;
    seen.set(seed, n);
    return uuid5(`${seed}|${n}`, OLD_NS);
  });
}

const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Rec)[k])}`).join(',')}}` : JSON.stringify(v);
const yenAbs = (n: number): number => Math.abs(n);
const emptyPlan = (blocks: string[]): Plan => ({
  lines: [], groups: [], months: [], templates: [], classes: [], notSpendingCredits: [], blocks,
  counts: { links: { seed: 0, exact: 0, confirm: 0, held: 0 }, decisions: { p: 0, n: 0, pending: 0, held: 0, kept: 0 }, rewrite: 0, config: false, unchanged: 0, ops: 0 }
});

/** The plan: `acct` the statement's account, `lines` its lines in its order, `rows` the record's money as A reads it (`kinds` fin and bank,
 *  each slot's latest), `confirm` confirm.json as parsed (readConfirm checks it), `stamp` the run's (group ids). */
export function planRebuild(acct: AcctId, lines: readonly SourceLine[], rows: readonly { type: string; d: Rec }[], confirm: unknown, stamp: string): Plan {
  const { c, problems } = readConfirm(confirm);
  if (problems.length) return emptyPlan(problems);
  const blocks: string[] = [];
  const entries = new Map<string, FinEntry>(), held = new Map<string, FinBank>(), marked = new Set<string>();
  let config: Rec | null = null;
  const tplIds: string[] = [];
  for (const { type, d } of rows) {
    if (type === 'fin_e') {
      // (an older import's mark, `imp`: stripped, the entry rewritten without it)
      const { imp, ...rest } = d;
      const e = finEntryOf(rest);
      if (e) entries.set(e.id, e);
      else blocks.push(`an entry the contract doesn't read (${String(d.id)})`);
      if (e && imp !== undefined) marked.add(e.id);
    } else if (type === 'fin_t') {
      const t = finTemplateOf(d);
      if (t) tplIds.push(t.id);
      else blocks.push(`a template the contract doesn't read (${String(d.id)})`);
    } else if (type === 'fin_c') config = d;
    else if (type === 'fin_b') {
      const b = finBankOf(d);
      if (b && b.id.startsWith('A:')) held.set(b.id, b);
      else blocks.push(`a bank line not A's or unreadable (${String(d.id)})`);
    }
  }
  // the statement: readable, yen, chained, keyed
  for (const l of lines) if (l.bad.length || l.d === null || l.yen === null || l.yen === 0) blocks.push(`statement row ${l.row}: ${l.bad.join('; ') || 'unreadable'}`);
  const ok = blocks.length === 0;
  const ls = lines.map((l) => ({ ...l, d: l.d ?? '', yen: l.yen ?? 0 }));
  const brk = ok ? chainBreak(ls, [...held.values()].filter((b) => !ls.some((l) => l.d === b.d))) : -1;
  if (brk >= 0) blocks.push(`the balance chain breaks at statement row ${ls[brk].row}`);
  const keys = keyLines('A', acct, ls);
  if (new Set(keys).size !== keys.length) blocks.push('two lines share a key');
  const inFile = new Set(keys);
  const seeds = oldSeedIds(lines);

  // links: the record's live lines outside this statement hold their entries (one live line an entry)
  const link = new Map<number, { e: string; how: How }>(), used = new Set<string>();
  const outside = new Map<string, number>();
  for (const b of held.values()) if (b.x && b.gone === undefined && !inFile.has(b.id)) outside.set(b.x, (outside.get(b.x) ?? 0) + 1), used.add(b.x);
  const agree = (i: number, e: FinEntry | undefined): e is FinEntry => !!e && e.del === undefined && yenAbs(e.amt) === yenAbs(ls[i].yen) && linkAgrees('A', ls[i].yen, e);
  const take = (i: number, e: string, how: How) => (link.set(i, { e, how }), used.add(e));
  // (a line the record holds decided already keeps its decision)
  ls.forEach((_, i) => {
    const h = held.get(keys[i]);
    if (h?.x) used.has(h.x) ? blocks.push(`entry ${h.x} linked by two held lines`) : take(i, h.x, 'held');
  });
  const open = (i: number) => !link.has(i) && !held.get(keys[i])?.v;
  ls.forEach((_, i) => {
    const e = entries.get(seeds[i]);
    if (open(i) && agree(i, e) && !used.has(e.id)) take(i, e.id, 'seed');
  });
  const freeByDay = new Map<string, FinEntry[]>();
  for (const e of entries.values()) if (e.del === undefined && !used.has(e.id) && (e.payer === 'A' || e.k === 's')) (freeByDay.get(e.d) ?? freeByDay.set(e.d, []).get(e.d)!).push(e);
  const lineCands = new Map<number, FinEntry[]>(), entryCands = new Map<string, number>();
  ls.forEach((l, i) => {
    if (!open(i)) return;
    const cs = (freeByDay.get(l.d) ?? []).filter((e) => agree(i, e));
    lineCands.set(i, cs);
    for (const e of cs) entryCands.set(e.id, (entryCands.get(e.id) ?? 0) + 1);
  });
  for (const [i, cs] of lineCands) if (cs.length === 1 && entryCands.get(cs[0].id) === 1 && !used.has(cs[0].id)) take(i, cs[0].id, 'exact');
  for (const p of c.pairs) {
    const at = ls.map((l, i) => (l.d === p.d && l.yen === p.yen ? i : -1)).filter((i) => i >= 0);
    const e = entries.get(p.entry);
    if (at.length !== 1) blocks.push(`confirm pair ${p.entry}: ${at.length} statement lines of ${p.d} ${p.yen}`);
    else if (link.get(at[0])?.e === p.entry) continue;
    else if (link.has(at[0]) || used.has(p.entry)) blocks.push(`confirm pair ${p.entry}: the line or the entry is linked already`);
    else if (!agree(at[0], e)) blocks.push(`confirm pair ${p.entry}: no live entry of that yen, sign and payer`);
    else take(at[0], p.entry, 'confirm');
  }
  const cash = new Set(c.cash);
  for (const id of cash) {
    const e = entries.get(id);
    if (!e || e.del !== undefined || e.payer !== 'A') blocks.push(`cash entry ${id}: not a live entry A paid`);
    else if (used.has(id)) blocks.push(`cash entry ${id}: linked to a line`);
  }

  // decisions. A refund: a credit of a linked shared debit's Visa approval number, or of its merchant within REFUND_DAYS
  const sharedApv = new Set<string>(), sharedByMerchant = new Map<string, { day: number; yen: number }[]>();
  for (const [i, { e }] of link) {
    const l = ls[i];
    if (l.yen >= 0 || entries.get(e)?.k !== 'x') continue;
    const { ref, merchant: mk } = memoParts(l.memo);
    if (ref) sharedApv.add(ref);
    if (mk) (sharedByMerchant.get(mk) ?? sharedByMerchant.set(mk, []).get(mk)!).push({ day: dayNum(l.d), yen: -l.yen });
  }
  const pats = Object.fromEntries(PATTERNS.map((k) => [k, (c[k] ?? []).map((p) => [p, foldKey(p)] as const)])) as Record<PatternKey, (readonly [string, string])[]>;
  const matchOf = (k: PatternKey, memo: string): string | null => pats[k].find(([, f]) => memo.includes(f))?.[0] ?? null;
  const planned: PlannedLine[] = ls.map((l, i) => {
    const h = held.get(keys[i]);
    const base: FinBank = { id: keys[i], acct, d: l.d, yen: l.yen, bal: l.bal, memo: cleanLine(l.memo, FIN_DESC) };
    const lk = link.get(i);
    const { ref, merchant: mk } = memoParts(l.memo), folded = foldKey(l.memo);
    let data: FinBank = base, hold: PlannedLine['hold'] = null, rule: Rule, pat: string | null = null;
    const by = (k: PatternKey) => (pat = matchOf(k, folded)) !== null;
    if (h && (h.x || h.v)) (data = { ...h, memo: base.memo, bal: base.bal }), (rule = lk ? 'held' : 'decided');
    else if (lk) (data = { ...base, x: lk.e }), (rule = lk.how);
    else if (l.d > c.cutoff) rule = 'after';
    else if (by('pending')) (hold = 'pending'), (rule = 'pending');
    else if (by('notSpending')) (data = { ...base, v: 'n' }), (rule = 'notSpending');
    else if (l.yen < 0 && by('toB')) {
      blocks.push(`statement row ${l.row}: a transfer to B (toB ${JSON.stringify(pat)}) with no settlement entry to link`);
      rule = 'toB';
    } else if (l.yen > 0 && by('fromB')) {
      blocks.push(`statement row ${l.row}: a transfer from B (fromB ${JSON.stringify(pat)}) with no settlement entry to link`);
      rule = 'fromB';
    } else if (l.yen < 0) (data = { ...base, v: 'p' }), (rule = 'personal');
    else if (ref && sharedApv.has(ref)) (hold = 'refund'), (rule = 'refundApv');
    else if (mk && sharedByMerchant.get(mk)?.some((x) => l.yen <= x.yen && dayNum(l.d) - x.day >= 0 && dayNum(l.d) - x.day <= REFUND_DAYS)) (hold = 'refund'), (rule = 'refundMerchant');
    else (data = { ...base, v: 'n' }), (rule = 'credit');
    const changed = !h || canon(h) !== canon(data);
    return { i, key: keys[i], data, how: lk?.how ?? null, hold, rule, pat, changed };
  });

  // parity: every live A-paid entry up to the cutoff linked once or cash; links' yen, sign and payer
  const linkedBy = new Map(outside);
  for (const p of planned) if (p.data.x) linkedBy.set(p.data.x, (linkedBy.get(p.data.x) ?? 0) + 1);
  for (const [id, n] of linkedBy) if (n > 1) blocks.push(`entry ${id} linked ${n} times${outside.has(id) ? ' (lines outside this statement counted)' : ''}`);
  for (const p of planned) if (p.data.x && !agree(p.i, entries.get(p.data.x))) blocks.push(`statement row ${ls[p.i].row}: its link's yen, sign or payer disagrees`);
  const aPaid = [...entries.values()].filter((e) => e.del === undefined && e.payer === 'A' && e.d <= c.cutoff);
  for (const e of aPaid) if (!linkedBy.has(e.id) && !cash.has(e.id)) blocks.push(`entry ${e.id} (${e.d}): A paid, up to the cutoff, not linked and not cash`);
  const before = [...entries.values()];
  if (finNet(before) !== c.net) blocks.push(`the balance is ${finNet(before)}, not confirm.net ${c.net}`);

  // per month, up to the cutoff: debits = linked + personal + not spending + held (confirm.pending), none pending;
  // credits likewise (refunds and confirm.pending held)
  const months = new Map<string, MonthRow>();
  const add = (t: Sum, y: number) => ((t[0] += 1), (t[1] += yenAbs(y)));
  for (const p of planned) {
    const l = ls[p.i];
    if (l.d > c.cutoff) continue;
    const m = l.d.slice(0, 7);
    const row = months.get(m) ?? { month: m, debits: [0, 0], linked: [0, 0], personal: [0, 0], notSpend: [0, 0], held: [0, 0], pending: [0, 0], credits: [0, 0], creditsLinked: [0, 0], creditsNot: [0, 0], creditsHeld: [0, 0] };
    months.set(m, row);
    if (l.yen < 0) {
      add(row.debits, l.yen);
      add(p.data.x ? row.linked : p.data.v === 'p' ? row.personal : p.data.v === 'n' ? row.notSpend : p.hold ? row.held : row.pending, l.yen);
    } else {
      add(row.credits, l.yen);
      add(p.data.x ? row.creditsLinked : p.data.v ? row.creditsNot : p.hold ? row.creditsHeld : row.pending, l.yen);
    }
  }
  for (const r of months.values()) {
    if (r.pending[0]) blocks.push(`${r.month}: ${r.pending[0]} lines pending up to the cutoff`);
    if (r.debits[1] !== r.linked[1] + r.personal[1] + r.notSpend[1] + r.held[1]) blocks.push(`${r.month}: debits don't add up`);
    if (r.credits[1] !== r.creditsLinked[1] + r.creditsNot[1] + r.creditsHeld[1]) blocks.push(`${r.month}: credits don't add up`);
  }
  const templates = tplIds.map((id) => {
    const inst = aPaid.filter((e) => e.id.startsWith(`${id}#`));
    return { id, instances: inst.length, linked: inst.filter((e) => linkedBy.has(e.id)).length, cash: inst.filter((e) => cash.has(e.id)).length };
  });
  const tally = <K>(m: Map<string, { k: K; n: number; yen: number }>, id: string, k: K, y: number) => {
    const t = m.get(id) ?? m.set(id, { k, n: 0, yen: 0 }).get(id)!;
    t.n++, (t.yen += yenAbs(y));
  };
  const classes = new Map<string, { k: { rule: Rule; pat: string | null }; n: number; yen: number }>();
  const notSpendingCredits = new Map<string, { k: string; n: number; yen: number }>();
  for (const p of planned) {
    tally(classes, `${p.rule}|${p.pat ?? ''}`, { rule: p.rule, pat: p.pat }, ls[p.i].yen);
    if (ls[p.i].yen > 0 && p.data.v === 'n') {
      const mk = merchantKey(ls[p.i].memo);
      tally(notSpendingCredits, mk, mk, ls[p.i].yen);
    }
  }

  // the ops: entries without `imp`, the config without `rules`, then the lines that changed
  const rewrite = before.filter((e) => marked.has(e.id));
  const cfg = config && (config as Rec).rules !== undefined ? finConfigOf(Object.fromEntries(Object.entries(config).filter(([k]) => k !== 'rules'))) : null;
  const ops: Omit<Ev, 'id' | 'group'>[] = [
    ...(cfg ? [{ type: 'fin_c' as const, data: { id: 'cfg', cats: cfg.cats, split: cfg.split, notes: cfg.notes } }] : []),
    ...rewrite.map((e) => ({ type: 'fin_e' as const, data: e as unknown as Rec })),
    ...planned.filter((p) => p.changed).map((p) => ({ type: 'fin_b' as const, data: p.data as unknown as Rec }))
  ];
  if (config && (config as Rec).rules !== undefined && !cfg) blocks.push('the config does not read');
  const groups: Plan['groups'] = [];
  for (let k = 0; k < ops.length; k += GROUP_MAX) {
    const id = `run-rebuild-${stamp}-${groups.length}`;
    groups.push({ id, events: ops.slice(k, k + GROUP_MAX).map((o, j) => ({ ...o, id: `${id}-${j}`, group: id })) });
  }
  const linksBy = (how: How) => planned.filter((p) => p.how === how).length;
  return {
    lines: planned, groups, months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)), templates, blocks,
    classes: [...classes.values()].map((t) => ({ ...t.k, n: t.n, yen: t.yen })),
    notSpendingCredits: [...notSpendingCredits.values()].map((t) => ({ key: t.k, n: t.n, yen: t.yen })).sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1)),
    counts: {
      links: { seed: linksBy('seed'), exact: linksBy('exact'), confirm: linksBy('confirm'), held: linksBy('held') },
      decisions: { p: planned.filter((p) => p.data.v === 'p').length, n: planned.filter((p) => p.data.v === 'n').length, pending: planned.filter((p) => !p.data.x && !p.data.v && !p.hold).length, held: planned.filter((p) => p.hold === 'refund').length, kept: planned.filter((p) => p.hold === 'pending').length },
      rewrite: rewrite.length, config: !!cfg, unchanged: planned.filter((p) => !p.changed).length, ops: ops.length
    }
  };
}

/** A run's stamp: the time to the second and a random suffix (`YYYYMMDDhhmmss_<suffix>`, word characters only: finlog
 *  {run} reads `run-rebuild-<stamp>`), so two runs' group ids never meet. */
export const runStamp = (at: Date, suffix: string): string => `${at.toISOString().slice(0, 19).replace(/\D/g, '')}_${suffix.replace(/\W/g, '')}`;

type Reply = Record<string, unknown>;
/** The run: each group sent (as A), stopped at the first refused or answered `duplicate` (its ids known: nothing
 *  written, never counted sent); then planned again, which must be empty. `ok` false on any of them; `out` to print. */
export async function sendPlan(plan: Plan, send: (events: Ev[]) => Promise<Reply>, replan: () => Promise<Plan>): Promise<{ ok: boolean; sent: number; out: string[] }> {
  const out: string[] = [];
  let sent = 0;
  for (const g of plan.groups) {
    const r = await send(g.events);
    const results = r.ok === true && Array.isArray(r.results) ? (r.results as { ok: boolean; duplicate?: boolean; error?: string; detail?: string }[]) : null;
    const bad = results ? results.filter((x) => !x.ok || x.duplicate === true) : [{ ok: false, error: String(r.error ?? 'no results') }];
    if (bad.length || results!.length !== g.events.length) {
      const b = bad[0] ?? { ok: false, error: 'fewer results than ops' };
      out.push(`group ${g.id} refused (${b.ok && b.duplicate ? 'duplicate: its ids were sent before' : `${b.error}${b.detail ? ` ${b.detail}` : ''}`}): stopped after ${sent} ops; run it again (what's in sends nothing)`);
      return { ok: false, sent, out };
    }
    sent += g.events.length;
    out.push(`sent ${g.id}: ${g.events.length} ops`);
  }
  const again = await replan();
  if (again.counts.ops === 0 && !again.blocks.length) {
    out.push('done: a plan again is empty. Next: node scripts/record.ts fincheck');
    return { ok: true, sent, out };
  }
  const byType = new Map<string, number>();
  for (const g of again.groups) for (const e of g.events) byType.set(e.type, (byType.get(e.type) ?? 0) + 1);
  out.push(`FAILED: a plan again isn't empty: ${again.counts.ops} ops (${[...byType].map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}), ${again.blocks.length} blocks${again.blocks.length ? `:\n  ${again.blocks.join('\n  ')}` : ''}`);
  return { ok: false, sent, out };
}
