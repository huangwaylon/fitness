// The sources tool's plan (docs/finance.md "Sources"): the money the record should hold, made from its sources alone
// (the old sheet, the bank statements, decisions.json, rules.json, pairs.json), the ops that carry the record there,
// and the parity table that gates them. Pure (test/finSources.test.ts).
// - Target: the sheet's entries, recurring costs and config (oldSheet.ts mapSheet), decisions.json's entries (made in
//   v2), and every statement line a fin_b under its readable key. A line carries its decision from decisions.json;
//   an undecided one is linked by (1) the retired desk import's seed (sources.ts oldSeedIds), (2) the one live entry of
//   the same date and |yen| (unique both ways), (3) pairs.json; else classified by rules.json (the v2 rebuild's
//   order): after the cutoff pending; `pending` pending; `notSpending` v 'n'; a debit `toB` / a credit `fromB`
//   blocks (a transfer with no settlement to link); a debit personal (v 'p'); a credit held pending as a refund when
//   its Visa approval number is on a linked shared debit, or its merchant is (≤ its yen, ≤ REFUND_DAYS after); any
//   other credit v 'n'.
// - Diff against the record (`wipe`: against an empty one, every target slot sent). What the record holds and the
//   target doesn't blocks: an entry or template not in the sheet nor decisions.json (export again), a line no
//   statement holds; a v2 (UUID) line blocks unless `wipe`.
// - Ops in phases: (non-wipe) a line's old link dropped first, then the config, the recurring costs, the entries, the
//   lines; each as its person (a line its owner, an entry or cost its payer, the config A), in groups
//   `run-src-<stamp>-<i>` of at most GROUP_MAX, one person's each. Unchanged slots send nothing: a plan again after
//   apply is empty.
// - Parity (each failure blocks): the balance of the sheet's entries = the old app's own sum; each month's spend per
//   person (paid, share) = the sheet's; per account and month, debits = linked + personal + not spending + pending
//   (none pending up to the cutoff but `pending` and held refunds), credits likewise; per owner one live link an entry
//   at most; every link's entry live and agreeing (sign, payer); every live entry an owner paid up to the cutoff linked
//   or cash.
// Counts for the terminal (`counts`, `parity`, block kinds); the rest (`details`: ids, dates, yen) for a 0600 file.
import { GROUP_MAX, type PersonId } from '../../../app/src/lib/contract/api.ts';
import { chainBreak, parseBankKey } from '../../../app/src/lib/contract/bankKey.ts';
import { memoParts, merchantKey } from '../../../app/src/lib/contract/bankMemo.ts';
import { finBankOf, linkAgrees, type FinBank } from '../../../app/src/lib/contract/finBank.ts';
import { finConfigOf, finEntryOf, finNet, finSplit, type FinEntry, type FinType } from '../../../app/src/lib/contract/finance.ts';
import { finSlot, isFinType } from '../../../app/src/lib/contract/finSlot.ts';
import { finRulesOf } from '../../../app/src/lib/contract/finRules.ts';
import { foldKey } from '../../../app/src/lib/contract/fold.ts';
import { dayNum } from '../../../app/src/lib/contract/tokyo.ts';
import { PATTERNS, sameData, type Decision, type Decisions, type Pairs, type PatternKey, type RecRow, type Rules } from './inputs.ts';
import { sheetMonthSpend, sheetNet, splitYen, type Mapped, type PersonSpend, type SheetRead } from './oldSheet.ts';
import type { KeyedLine, Statement } from './sources.ts';

type Rec = Record<string, unknown>;

/** A refund of a shared debit comes at most this many days after it (the desk's suggestion's window too). */
const REFUND_DAYS = 60;

export interface PlanIn {
  sheet: SheetRead;
  mapped: Mapped;
  decisions: Decisions;
  statements: readonly Statement[];
  rules: Rules;
  pairs: Pairs;
  /** The record's money: the members' rows and each member's own lines, a slot each. */
  record: readonly RecRow[];
  /** Plan against an empty record (apply --wipe: the record reset first), the record's rows still checked for loss. */
  wipe: boolean;
  /** The run's stamp (sources-stamp), its groups' ids. */
  stamp: string;
}

/** How a line got its decision: decisions.json, a link rule, or a rules.json class. */
type How = 'decided' | 'seed' | 'exact' | 'pair' | 'after' | PatternKey | 'personal' | 'refundApv' | 'refundMerchant' | 'credit';
interface Op { type: FinType; data: Rec; sender: PersonId; phase: number }
export interface Ev { id: string; type: FinType; data: Rec; group: string }
interface Group { id: string; sender: PersonId; events: Ev[] }
interface Block { kind: string; detail: string }
interface ParityRow { check: string; ok: boolean; n: number }
export interface Plan {
  ops: Op[];
  groups: Group[];
  /** Counts only: the terminal's. */
  counts: Record<string, number>;
  parity: ParityRow[];
  blocks: Block[];
  /** Per row: ids, dates and yen. Never on the terminal: the 0600 details file. */
  details: Rec;
}

const PHASE = { unlink: 0, fin_c: 1, fin_r: 1, fin_t: 2, fin_e: 3, fin_b: 4 } as const;
const other = (p: PersonId): PersonId => (p === 'A' ? 'B' : 'A');
const senderOf = (type: FinType, d: Rec): PersonId => (type === 'fin_b' || type === 'fin_r' ? (String(d.id)[0] as PersonId) : type === 'fin_c' ? 'A' : (d.payer as PersonId));

/** A run's stamp: the time to the second and a random suffix (`YYYYMMDDhhmmss_<suffix>`, word characters only: finlog
 *  {run} reads `run-src-<stamp>`), so two runs' group and event ids never meet. */
export const runStamp = (at: Date, suffix: string): string => `${at.toISOString().slice(0, 19).replace(/\D/g, '')}_${suffix.replace(/\W/g, '')}`;

export function plan(p: PlanIn): Plan {
  const blocks: Block[] = [];
  const block = (kind: string, detail: string) => blocks.push({ kind, detail });
  const counts: Record<string, number> = {};
  const count = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);

  // ---------------------------------------------------------------- the target's entries, costs, config
  const target = new Map<string, { type: FinType; data: Rec }>();
  const put = (type: FinType, data: Rec) => target.set(finSlot(type, data)!, { type, data });
  for (const r of p.mapped.refused) block('sheet row refused', `${r.tab}:${r.row} ${r.id} (${r.why})`);
  const sheetSlots = new Set<string>();
  for (const r of p.mapped.rows) {
    put(r.type, r.data);
    sheetSlots.add(finSlot(r.type, r.data)!);
  }
  count('sheet entries', p.mapped.rows.filter((r) => r.type === 'fin_e').length);
  count('sheet live entries', p.mapped.rows.filter((r) => r.type === 'fin_e' && r.data.del === undefined).length);
  count('sheet templates', p.mapped.rows.filter((r) => r.type === 'fin_t').length);
  count('sheet rows superseded or hidden', p.sheet.refs.length);
  count('sheet shares rounded to a basis point', p.mapped.inexact.length);
  count('sheet tombstones without a time', p.mapped.stamps.length);
  for (const e of p.decisions.entries) {
    const slot = finSlot(e.type, e.data)!;
    const inSheet = sheetSlots.has(slot) || (e.type === 'fin_e' ? p.sheet.ids.entries : p.sheet.ids.templates).has(String(e.data.id));
    if (inSheet) count('decisions entries the sheet holds now (the sheet kept)');
    else (put(e.type, e.data), count(e.type === 'fin_e' ? 'v2 entries' : 'v2 templates'));
  }
  const recSlots = new Map<string, RecRow>();
  for (const r of p.record) {
    const slot = isFinType(r.type) ? finSlot(r.type, r.data) : null;
    if (slot) recSlots.set(slot, r);
  }
  if (!p.mapped.rows.some((r) => r.type === 'fin_c')) {
    // (no config from the sheet: the record's kept, without the retired `rules`)
    const held = recSlots.get('fin_c|cfg')?.data;
    const { rules: _r, ...rest } = held ?? {};
    const cfg = held ? finConfigOf(rest) : null;
    if (cfg) put('fin_c', { id: 'cfg', cats: cfg.cats, split: cfg.split, notes: cfg.notes });
    for (const n of p.mapped.config) block('config', n);
  } else for (const n of p.mapped.config) count(`config: ${n}`);
  // (the members' import rules: the desk's, no source holds them; the record's kept as they are, through a --wipe too)
  for (const [slot, r] of recSlots) if (r.type === 'fin_r' && finRulesOf(r.data)) (target.set(slot, { type: 'fin_r', data: r.data }), count('record import rules kept'));
  const entries = new Map<string, FinEntry>();
  for (const { type, data } of target.values()) if (type === 'fin_e') entries.set(String(data.id), finEntryOf(data)!);

  // ---------------------------------------------------------------- the lines: read, keyed, chained
  const owners = new Set<PersonId>();
  const seen = new Set<string>();
  const lines: KeyedLine[] = [], seedOf = new Map<string, string>();
  for (const s of p.statements) {
    if (seen.has(`${s.owner}|${s.acct}`)) {
      block('statement', `two statements of ${s.owner}'s ${s.acct}: give one (the whole history)`);
      continue;
    }
    seen.add(`${s.owner}|${s.acct}`);
    owners.add(s.owner);
    const bad = s.lines.filter((l) => l.bad.length || l.d === null || l.yen === null || l.yen === 0);
    for (const l of bad) block('statement row unreadable', `${s.acct} row ${l.row}: ${l.bad.join('; ') || 'unreadable'}`);
    if (bad.length) continue;
    const brk = chainBreak(s.lines.map((l) => ({ d: l.d!, yen: l.yen!, bal: l.bal })));
    if (brk >= 0) block('balance chain', `${s.acct}: the balance chain breaks at row ${s.lines[brk].row}`);
    s.lines.forEach((l, i) => (lines.push(l), seedOf.set(l.key, s.seeds[i])));
    count(`lines ${s.owner}:${s.acct}`, s.lines.length);
  }
  const lineKeys = new Set(lines.map((l) => l.key));
  for (const key of Object.keys(p.decisions.lines)) if (!lineKeys.has(key)) block('decision without a line', `${key}: no statement holds it (a statement short of the whole history?)`);
  const D = (l: KeyedLine) => l.d!, Y = (l: KeyedLine) => l.yen!;

  // ---------------------------------------------------------------- links
  const link = new Map<string, { e: string; how: How }>();
  const used = new Map<PersonId, Map<string, string>>([['A', new Map()], ['B', new Map()]]);
  const agree = (l: KeyedLine, e: FinEntry | undefined, sameYen: boolean): e is FinEntry =>
    !!e && e.del === undefined && linkAgrees(l.owner, Y(l), e) && (!sameYen || Math.abs(e.amt) === Math.abs(Y(l)));
  const take = (l: KeyedLine, e: string, how: How) => (link.set(l.key, { e, how }), used.get(l.owner)!.set(e, l.key));
  const dec = (l: KeyedLine): Decision | undefined => p.decisions.lines[l.key];
  const decided = (l: KeyedLine) => !!(dec(l)?.x || dec(l)?.v);
  for (const l of lines) {
    const x = dec(l)?.x;
    if (!x) continue;
    const e = entries.get(x);
    if (!e) block('decision links no entry', `${l.key} → ${x}: the target has no such entry`);
    else if (e.del !== undefined) block('decision links a deleted entry', `${l.key} → ${x}: decide it again on the desk, then export`);
    else if (!linkAgrees(l.owner, Y(l), e)) block('decision link disagrees', `${l.key} → ${x}: sign or payer`);
    else if (used.get(l.owner)!.has(x)) block('entry linked twice', `${x}: ${used.get(l.owner)!.get(x)} and ${l.key}`);
    else take(l, x, 'decided');
  }
  const open = (l: KeyedLine) => !link.has(l.key) && !decided(l);
  for (const l of lines) {
    const e = entries.get(seedOf.get(l.key)!);
    if (open(l) && agree(l, e, true) && !used.get(l.owner)!.has(e.id)) take(l, e.id, 'seed');
  }
  const freeByDay = new Map<string, FinEntry[]>();
  for (const e of entries.values()) if (e.del === undefined) (freeByDay.get(e.d) ?? freeByDay.set(e.d, []).get(e.d)!).push(e);
  const lineCands = new Map<KeyedLine, FinEntry[]>(), entryCands = new Map<string, number>();
  for (const l of lines) {
    if (!open(l)) continue;
    const cs = (freeByDay.get(D(l)) ?? []).filter((e) => agree(l, e, true) && !used.get(l.owner)!.has(e.id));
    lineCands.set(l, cs);
    for (const e of cs) entryCands.set(`${l.owner}|${e.id}`, (entryCands.get(`${l.owner}|${e.id}`) ?? 0) + 1);
  }
  for (const [l, cs] of lineCands) if (cs.length === 1 && entryCands.get(`${l.owner}|${cs[0].id}`) === 1) take(l, cs[0].id, 'exact');
  for (const pr of p.pairs.pairs) {
    const at = lines.filter((l) => D(l) === pr.d && Y(l) === pr.yen);
    if (at.length !== 1) { block('pair', `${pr.entry}: ${at.length} lines of ${pr.d} ${pr.yen}`); continue; }
    const l = at[0];
    if (decided(l)) { count('pairs decided already (decisions.json kept)'); continue; }
    if (link.get(l.key)?.e === pr.entry) continue;
    if (link.has(l.key) || used.get(l.owner)!.has(pr.entry)) block('pair', `${pr.entry}: the line or the entry is linked already`);
    else if (!agree(l, entries.get(pr.entry), false)) block('pair', `${pr.entry}: no live entry of that sign and payer`);
    else take(l, pr.entry, 'pair');
  }
  const cash = new Set(p.pairs.cash);
  for (const id of cash) {
    const e = entries.get(id);
    if (!e || e.del !== undefined) block('cash', `${id}: not a live entry`);
    else if (used.get(e.payer)!.has(id)) block('cash', `${id}: linked to a line`);
  }

  // ---------------------------------------------------------------- decisions: decided, linked, classified
  const sharedApv = new Set<string>(), sharedByMerchant = new Map<string, { day: number; yen: number }[]>();
  for (const l of lines) {
    const lk = link.get(l.key);
    if (!lk || Y(l) >= 0 || entries.get(lk.e)?.k !== 'x') continue;
    const { ref, merchant } = memoParts(l.memo);
    if (ref) sharedApv.add(ref);
    if (merchant) (sharedByMerchant.get(merchant) ?? sharedByMerchant.set(merchant, []).get(merchant)!).push({ day: dayNum(D(l)), yen: -Y(l) });
  }
  const pats = Object.fromEntries(PATTERNS.map((k) => [k, p.rules[k].map((x) => [x, foldKey(x)] as const)])) as Record<PatternKey, (readonly [string, string])[]>;
  const planned = lines.map((l) => {
    const d = dec(l) ?? {}, lk = link.get(l.key);
    const base: FinBank = { id: l.key, acct: l.acct, d: D(l), yen: Y(l), bal: l.bal, memo: l.memo };
    const folded = foldKey(l.memo), { ref, merchant } = memoParts(l.memo);
    let pat: string | null = null;
    const by = (k: PatternKey) => (pat = pats[k].find(([, f]) => folded.includes(f))?.[0] ?? null) !== null;
    let data: FinBank = base, hold: 'refund' | 'pending' | null = null, how: How;
    if (lk) (data = { ...base, x: lk.e }), (how = lk.how);
    else if (d.v) (data = { ...base, v: d.v, ...(d.cat !== undefined ? { cat: d.cat } : {}) }), (how = 'decided');
    else if (D(l) > p.rules.cutoff) how = 'after';
    else if (by('pending')) (hold = 'pending'), (how = 'pending');
    else if (by('notSpending')) (data = { ...base, v: 'n' }), (how = 'notSpending');
    else if (Y(l) < 0 && by('toB')) (block('transfer to the other member', `${l.key} (toB ${JSON.stringify(pat)}): no settlement entry to link`), (how = 'toB'));
    else if (Y(l) > 0 && by('fromB')) (block('transfer from the other member', `${l.key} (fromB ${JSON.stringify(pat)}): no settlement entry to link`), (how = 'fromB'));
    else if (Y(l) < 0) (data = { ...base, v: 'p' }), (how = 'personal');
    else if (ref && sharedApv.has(ref)) (hold = 'refund'), (how = 'refundApv');
    else if (merchant && sharedByMerchant.get(merchant)?.some((x) => Y(l) <= x.yen && dayNum(D(l)) - x.day >= 0 && dayNum(D(l)) - x.day <= REFUND_DAYS)) (hold = 'refund'), (how = 'refundMerchant');
    else (data = { ...base, v: 'n' }), (how = 'credit');
    if (d.note !== undefined) data = { ...data, note: d.note };
    if (!finBankOf(data as unknown as Rec)) block('line the contract refuses', l.key);
    put('fin_b', data as unknown as Rec);
    count(`lines: ${how}`);
    return { l, data, how, hold, pat };
  });

  // ---------------------------------------------------------------- parity
  const parity: ParityRow[] = [];
  const check = (name: string, bad: string[], n: number) => {
    parity.push({ check: name, ok: bad.length === 0, n });
    for (const b of bad) block(`parity: ${name}`, b);
  };
  // the sheet's entries as the target holds them, against the old app's own sums
  const sheetEntries = [...entries.values()].filter((e) => sheetSlots.has(`fin_e|${e.id}`));
  const v2Entries = [...entries.values()].filter((e) => !sheetSlots.has(`fin_e|${e.id}`));
  const net = { sheet: sheetNet(p.sheet.entries) || 0, target: finNet(sheetEntries), v2: finNet(v2Entries), all: finNet(entries.values()) };
  check('balance = the old app\'s', net.sheet === net.target ? [] : [`the sheet's entries: ${net.target}, the old app's sum ${net.sheet}`], 1);
  const sm = sheetMonthSpend(p.sheet.entries, 'A'), tm = new Map<string, PersonSpend>();
  for (const e of sheetEntries) {
    if (e.del !== undefined || e.k !== 'x') continue;
    const m = e.d.slice(0, 7), s = tm.get(m) ?? tm.set(m, { paid: { A: 0, B: 0 }, share: { A: 0, B: 0 } }).get(m)!;
    const { payerYen, otherYen } = finSplit(e.amt, e.ps);
    s.paid[e.payer] += e.amt, (s.share[e.payer] += payerYen), (s.share[other(e.payer)] += otherYen);
  }
  const months = [...new Set([...sm.keys(), ...tm.keys()])].sort();
  const zero: PersonSpend = { paid: { A: 0, B: 0 }, share: { A: 0, B: 0 } };
  const monthRows = months.map((m) => ({ month: m, sheet: sm.get(m) ?? zero, target: tm.get(m) ?? zero }));
  check('month spend per person = the sheet\'s', monthRows.filter((r) => !sameData(r.sheet, r.target)).map((r) => `${r.month}: ${JSON.stringify(r.target)} vs the sheet's ${JSON.stringify(r.sheet)}`), months.length);
  const rowsOff: string[] = [];
  for (const s of p.sheet.entries) {
    const e = entries.get(s.id);
    if (!e || !sheetSlots.has(`fin_e|${s.id}`)) continue;
    const live = !s.deletedAt;
    const same = live === (e.del === undefined) && (!live || (e.payer === (s.payer === 'p1' ? 'A' : 'B') && e.k === (s.type === 'settlement' ? 's' : 'x') && e.amt === s.amountYen && e.d.slice(0, 7) === s.date.slice(0, 7) && finSplit(e.amt, e.ps).payerYen === splitYen(s.amountYen, s.payerShare).payerYen));
    if (!same) rowsOff.push(s.id);
  }
  check('entries = the sheet\'s rows', rowsOff, p.sheet.entries.length);
  // the lines per account and month
  type Sum = [number, number];
  const bank = new Map<string, Record<'debits' | 'linked' | 'personal' | 'notSpend' | 'pending' | 'credits' | 'creditsLinked' | 'creditsNot' | 'creditsPending', Sum>>();
  const pendingEarly: string[] = [];
  for (const q of planned) {
    const k = `${q.l.owner}:${q.l.acct} ${D(q.l).slice(0, 7)}`;
    const r = bank.get(k) ?? bank.set(k, { debits: [0, 0], linked: [0, 0], personal: [0, 0], notSpend: [0, 0], pending: [0, 0], credits: [0, 0], creditsLinked: [0, 0], creditsNot: [0, 0], creditsPending: [0, 0] }).get(k)!;
    const add = (t: Sum) => ((t[0] += 1), (t[1] += Math.abs(Y(q.l))));
    const v = q.data.x ? 'linked' : q.data.v === 'p' ? 'personal' : q.data.v === 'n' ? 'notSpend' : 'pending';
    if (Y(q.l) < 0) add(r.debits), add(r[v]);
    else add(r.credits), add(v === 'linked' ? r.creditsLinked : v === 'pending' ? r.creditsPending : r.creditsNot);
    if (v === 'pending' && D(q.l) <= p.rules.cutoff && !q.hold) pendingEarly.push(q.l.key);
  }
  const bankOff: string[] = [];
  for (const [k, r] of bank) {
    if (r.debits[1] !== r.linked[1] + r.personal[1] + r.notSpend[1] + r.pending[1] || r.debits[0] !== r.linked[0] + r.personal[0] + r.notSpend[0] + r.pending[0]) bankOff.push(`${k}: debits don't add up`);
    if (r.credits[1] !== r.creditsLinked[1] + r.creditsNot[1] + r.creditsPending[1]) bankOff.push(`${k}: credits don't add up`);
  }
  check('debits = linked + personal + not spending + pending', bankOff, bank.size);
  check('none pending up to the cutoff (but rules.pending, refunds held)', pendingEarly, planned.length);
  const linkN = new Map<string, string[]>();
  for (const q of planned) if (q.data.x) (linkN.get(`${q.l.owner}|${q.data.x}`) ?? linkN.set(`${q.l.owner}|${q.data.x}`, []).get(`${q.l.owner}|${q.data.x}`)!).push(q.l.key);
  check('one live link an entry per owner', [...linkN].filter(([, ks]) => ks.length > 1).map(([k, ks]) => `${k}: ${ks.join(', ')}`), linkN.size);
  const disagree: string[] = [];
  let amtDiffers = 0;
  for (const q of planned) {
    if (!q.data.x) continue;
    const e = entries.get(q.data.x);
    if (!e || e.del !== undefined || !linkAgrees(q.l.owner, Y(q.l), e)) disagree.push(`${q.l.key} → ${q.data.x}`);
    else if (Math.abs(e.amt) !== Math.abs(Y(q.l))) amtDiffers++;
  }
  check('links agree (a live entry, its sign and payer)', disagree, linkN.size);
  count('links whose |yen| isn\'t the entry\'s (the desk\'s differs)', amtDiffers);
  const unlinked: string[] = [];
  for (const e of entries.values()) if (owners.has(e.payer) && e.del === undefined && e.d <= p.rules.cutoff && !used.get(e.payer)!.has(e.id) && !cash.has(e.id)) unlinked.push(`${e.id} (${e.payer}, ${e.d})`);
  check('every live entry an owner paid up to the cutoff linked or cash', unlinked, [...entries.values()].filter((e) => owners.has(e.payer) && e.del === undefined && e.d <= p.rules.cutoff).length);

  // ---------------------------------------------------------------- the diff and the ops
  let legacy = 0;
  for (const [slot, r] of recSlots) {
    if (target.has(slot)) continue;
    if (r.type === 'fin_b' && !parseBankKey(r.data.id)) {
      legacy++;
      if (!p.wipe) block('v2 line (apply --wipe)', slot);
    } else if (r.type === 'fin_b') block('record line no statement holds', slot);
    else if (r.type !== 'fin_c') block('record row the target lacks (export again?)', slot);
  }
  count('record v2 lines', legacy);
  const ops: Op[] = [];
  let unchanged = 0;
  for (const [slot, t] of target) {
    const held = p.wipe ? undefined : recSlots.get(slot)?.data;
    if (held && sameData(held, t.data)) {
      unchanged++;
      continue;
    }
    // (a line whose link moves: its old link dropped first, so no entry is linked twice nor changed under a link)
    if (held && t.type === 'fin_b' && held.x !== undefined && held.x !== t.data.x) {
      const { x: _x, ...rest } = held;
      ops.push({ type: 'fin_b', data: rest, sender: senderOf('fin_b', held), phase: PHASE.unlink });
    }
    ops.push({ type: t.type, data: t.data, sender: senderOf(t.type, t.data), phase: PHASE[t.type] });
    count(`ops ${t.type} ${held ? 'changed' : 'new'}`);
  }
  count('unchanged slots', unchanged);
  ops.sort((a, b) => a.phase - b.phase || (a.sender < b.sender ? -1 : a.sender > b.sender ? 1 : 0));
  const groups: Group[] = [];
  for (const o of ops) {
    let g = groups.at(-1);
    if (!g || g.sender !== o.sender || g.events.length >= GROUP_MAX) groups.push((g = { id: `run-src-${p.stamp}-${groups.length}`, sender: o.sender, events: [] }));
    g.events.push({ id: `${g.id}-${g.events.length}`, type: o.type, data: o.data, group: g.id });
  }
  count('ops', ops.length);
  count('groups', groups.length);

  const details: Rec = {
    net, months: monthRows, bank: Object.fromEntries(bank),
    lines: planned.map((q) => ({ key: q.l.key, row: q.l.row, how: q.how, pat: q.pat, hold: q.hold, x: q.data.x, v: q.data.v })),
    notSpendingCredits: Object.entries(planned.filter((q) => Y(q.l) > 0 && q.data.v === 'n').reduce((m: Record<string, [number, number]>, q) => {
      const t = (m[merchantKey(q.l.memo)] ??= [0, 0]);
      t[0]++, (t[1] += Y(q.l));
      return m;
    }, {})).sort((a, b) => b[1][0] - a[1][0]),
    v2Entries: v2Entries.map((e) => ({ id: e.id, d: e.d, amt: e.amt, payer: e.payer, del: e.del })),
    sheetRefs: p.sheet.refs, inexact: p.mapped.inexact, stamps: p.mapped.stamps,
    ops: ops.map((o) => ({ type: o.type, id: o.data.id, sender: o.sender, phase: o.phase })),
    blocks
  };
  return { ops, groups, counts, parity, blocks, details };
}

type Reply = Record<string, unknown>;
/** The ops sent: each group as its person, stopped at the first refused or answered `duplicate` (its ids were sent
 *  before: never counted sent); then planned again, which must be empty. `ok` false on any of them; `out` to print
 *  (counts only). */
export async function sendPlan(p: Plan, send: (sender: PersonId, events: Ev[]) => Promise<Reply>, replan: () => Promise<Plan>): Promise<{ ok: boolean; sent: number; out: string[] }> {
  const out: string[] = [];
  let sent = 0;
  for (const g of p.groups) {
    const r = await send(g.sender, g.events);
    const results = r.ok === true && Array.isArray(r.results) ? (r.results as { ok: boolean; duplicate?: boolean; error?: string; detail?: string }[]) : null;
    const bad = results ? results.filter((x) => !x.ok || x.duplicate === true) : [{ ok: false, error: String(r.error ?? 'no results'), detail: r.detail as string | undefined }];
    if (bad.length || results!.length !== g.events.length) {
      const b = bad[0] ?? { ok: false, error: 'fewer results than ops' };
      out.push(`group ${g.id} (${g.sender}) refused (${b.ok && b.duplicate ? 'duplicate: its ids were sent before' : `${b.error}${b.detail ? ` ${b.detail}` : ''}`}): stopped after ${sent} ops`);
      return { ok: false, sent, out };
    }
    sent += g.events.length;
    out.push(`sent ${g.id} as ${g.sender}: ${g.events.length} ops`);
  }
  const again = await replan();
  if (again.ops.length === 0 && !again.blocks.length) {
    out.push('done: a plan again is empty. Next: node scripts/record.ts fincheck');
    return { ok: true, sent, out };
  }
  out.push(`FAILED: a plan again isn't empty: ${again.ops.length} ops, ${again.blocks.length} blocks`);
  return { ok: false, sent, out };
}
