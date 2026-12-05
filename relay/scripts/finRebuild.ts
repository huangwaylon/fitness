// The お金 v2 rebuild's plan (docs/finance.md "The rebuild"; the CLI: fin-rebuild.ts): from A's bank statement and the
// record's money, the ops that carry the record to v2, and the parity proof that gates them. Pure (test/finRebuild.test.ts).
// - Entries carried over with the older import's `imp` rewritten without it; the config without `rules`.
// - A `fin_b` for every statement line, linked to its entry in this order: (1) the entry's id is the line's old-namespace
//   seed (the retired desk import's UUID v5 of date|memo|debit|balance|n); (2) the one entry of the same date and yen
//   (unique both ways); (3) confirm.json's pairs; (4) none: confirm.json's cash entries stay unlinked.
// - Lines not linked, up to confirm.cutoff: a debit personal (v 'p'); a Visa credit whose approval number is on a linked
//   shared debit pending (a refund held for the desk); a credit from B (confirm.fromB) blocks; any other credit not
//   spending (v 'n'). After the cutoff: pending.
// - Unchanged slots send nothing, so a run again after success is empty. Groups `run-rebuild-<stamp>-<i>` (fin_log g),
//   at most GROUP_MAX ops each, a line never split.
import { cleanLine } from '../../app/src/lib/contract/text.ts';
import { GROUP_MAX } from '../../app/src/lib/contract/api.ts';
import { FIN_DESC, finConfigOf, finEntryOf, finNet, finTemplateOf, type FinEntry } from '../../app/src/lib/contract/finance.ts';
import { finBankOf, linkAgrees, type FinBank } from '../../app/src/lib/contract/finBank.ts';
import { chainBreak, fold, keyLines, uuid5 } from '../../app/src/lib/contract/bankKey.ts';
import type { BankLine } from '../../app/src/lib/contract/bankKey.ts';

type Rec = Record<string, unknown>;

/** The owner's confirmations (a file outside the repo: it names real entries). */
export interface Confirm {
  /** The last date decided now (YYYY-MM-DD): lines after it stay pending. */
  cutoff: string;
  /** Links neither rule finds (a date a day or two off): the line's date and signed yen, the entry's id. */
  pairs: { d: string; yen: number; entry: string }[];
  /** Entries paid in cash: never on the statement. */
  cash: string[];
  /** A transfer from B in a credit's memo (folded, contained): such a credit unlinked blocks. */
  fromB: string[];
  /** The balance (A's side) the record must keep, when given. */
  net?: number;
}

export type How = 'seed' | 'exact' | 'confirm' | 'held';
export interface PlannedLine { i: number; key: string; data: FinBank; how: How | null; hold: 'refund' | null; changed: boolean }
export interface Ev { id: string; type: 'fin_e' | 'fin_c' | 'fin_b'; data: Rec; group: string }
export interface MonthRow { month: string; debits: [number, number]; linked: [number, number]; personal: [number, number]; notSpend: [number, number]; pending: [number, number]; credits: [number, number]; creditsLinked: [number, number]; creditsNot: [number, number]; creditsHeld: [number, number] }
export interface Plan {
  lines: PlannedLine[];
  groups: { id: string; events: Ev[] }[];
  counts: { links: Record<How, number>; decisions: { p: number; n: number; pending: number; held: number }; rewrite: number; config: boolean; unchanged: number; ops: number };
  months: MonthRow[];
  templates: { id: string; instances: number; linked: number; cash: number }[];
  blocks: string[];
}

/** The retired desk import's id namespace and seed (its idMaker): kept here alone, for rule (1). */
const OLD_NS = '6f9d1a2e-4b3c-5d6e-8f70-112233445566';
export function oldSeedIds(lines: readonly BankLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const debit = l.yen !== null && l.yen > 0 ? '' : String(-(l.yen ?? 0) || 0);
    const seed = `${l.d ?? l.rawD}|${l.memo}|${debit}|${l.bal === null ? 'None' : Math.abs(l.bal)}`;
    const n = (seen.get(seed) ?? 0) + 1;
    seen.set(seed, n);
    return uuid5(`${seed}|${n}`, OLD_NS);
  });
}

const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Rec)[k])}`).join(',')}}` : JSON.stringify(v);
const yenAbs = (n: number): number => Math.abs(n);

/** The plan: `lines` the statement's in its order, `rows` the record's money as A reads it (`kinds` fin and bank,
 *  each slot's latest), `stamp` the run's (group ids). */
export function planRebuild(lines: readonly BankLine[], rows: readonly { type: string; d: Rec }[], c: Confirm, stamp: string): Plan {
  const blocks: string[] = [];
  const entries = new Map<string, FinEntry>(), held = new Map<string, FinBank>();
  let config: Rec | null = null;
  const tplIds: string[] = [];
  for (const { type, d } of rows) {
    if (type === 'fin_e') {
      const e = finEntryOf(d, { imp: true });
      if (e) entries.set(e.id, e);
      else blocks.push(`an entry the contract doesn't read (${String(d.id)})`);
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
  for (const l of lines) if (l.bad.length || l.d === null || l.yen === null || l.yen === 0) blocks.push(`statement row ${l.n}: ${l.bad.join('; ') || 'unreadable'}`);
  const ok = blocks.length === 0;
  const ls = lines.map((l) => ({ ...l, d: l.d ?? '', yen: l.yen ?? 0 }));
  const brk = ok ? chainBreak(ls, [...held.values()].filter((b) => !ls.some((l) => l.d === b.d))) : -1;
  if (brk >= 0) blocks.push(`the balance chain breaks at statement row ${ls[brk].n}`);
  const keys = keyLines('A', 'sony', ls);
  if (new Set(keys).size !== keys.length) blocks.push('two lines share a key');
  const seeds = oldSeedIds(lines);

  // links
  const link = new Map<number, { e: string; how: How }>(), used = new Set<string>();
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
  const free = [...entries.values()].filter((e) => e.del === undefined && !used.has(e.id) && (e.payer === 'A' || e.k === 's'));
  const lineCands = new Map<number, FinEntry[]>(), entryCands = new Map<string, number[]>();
  ls.forEach((l, i) => {
    if (!open(i)) return;
    const cs = free.filter((e) => e.d === l.d && agree(i, e));
    lineCands.set(i, cs);
    for (const e of cs) entryCands.set(e.id, [...(entryCands.get(e.id) ?? []), i]);
  });
  for (const [i, cs] of lineCands) if (cs.length === 1 && entryCands.get(cs[0].id)?.length === 1 && !used.has(cs[0].id)) take(i, cs[0].id, 'exact');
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

  // decisions
  const sharedApv = new Set<string>();
  for (const [i, { e }] of link) if (ls[i].yen < 0 && ls[i].apv && entries.get(e)?.k === 'x') sharedApv.add(ls[i].apv!);
  const fromB = c.fromB.map(fold).filter(Boolean);
  const planned: PlannedLine[] = ls.map((l, i) => {
    const h = held.get(keys[i]);
    const base: FinBank = { id: keys[i], acct: 'sony', d: l.d, yen: l.yen, bal: l.bal, memo: cleanLine(l.memo, FIN_DESC) };
    let data: FinBank, hold: 'refund' | null = null;
    const lk = link.get(i);
    if (h && (h.x || h.v)) data = { ...h, memo: base.memo, bal: base.bal };
    else if (lk) data = { ...base, x: lk.e };
    else if (l.d > c.cutoff) data = base;
    else if (l.yen < 0) data = { ...base, v: 'p' };
    else if (l.apv && sharedApv.has(l.apv)) (data = base), (hold = 'refund');
    else if (fromB.some((p) => fold(l.memo).includes(p))) {
      blocks.push(`statement row ${l.n}: a transfer from B with no settlement entry to link`);
      data = base;
    } else data = { ...base, v: 'n' };
    const changed = !h || canon(h) !== canon(data);
    return { i, key: keys[i], data, how: lk?.how ?? null, hold, changed };
  });

  // parity: every live A-paid entry up to the cutoff linked once or cash; links' yen, sign and payer
  const linkedBy = new Map<string, number>();
  for (const p of planned) if (p.data.x) linkedBy.set(p.data.x, (linkedBy.get(p.data.x) ?? 0) + 1);
  for (const [id, n] of linkedBy) if (n > 1) blocks.push(`entry ${id} linked ${n} times`);
  for (const p of planned) if (p.data.x && !agree(p.i, entries.get(p.data.x))) blocks.push(`statement row ${ls[p.i].n}: its link's yen, sign or payer disagrees`);
  const aPaid = [...entries.values()].filter((e) => e.del === undefined && e.payer === 'A' && e.d <= c.cutoff);
  for (const e of aPaid) if (!linkedBy.has(e.id) && !cash.has(e.id)) blocks.push(`entry ${e.id} (${e.d}): A paid, up to the cutoff, not linked and not cash`);
  const before = [...entries.values()], after = before.map(({ imp: _imp, ...e }) => e as FinEntry);
  if (finNet(after) !== finNet(before)) blocks.push('the balance moved');
  if (c.net !== undefined && finNet(after) !== c.net) blocks.push(`the balance is ${finNet(after)}, not confirm.net ${c.net}`);

  // per month, up to the cutoff: debits = linked + personal + not spending, none pending; credits likewise (refunds held)
  const months = new Map<string, MonthRow>();
  const add = (t: [number, number], y: number) => ((t[0] += 1), (t[1] += yenAbs(y)));
  for (const p of planned) {
    const l = ls[p.i];
    if (l.d > c.cutoff) continue;
    const m = l.d.slice(0, 7);
    const row = months.get(m) ?? { month: m, debits: [0, 0], linked: [0, 0], personal: [0, 0], notSpend: [0, 0], pending: [0, 0], credits: [0, 0], creditsLinked: [0, 0], creditsNot: [0, 0], creditsHeld: [0, 0] };
    months.set(m, row);
    if (l.yen < 0) {
      add(row.debits, l.yen);
      add(p.data.x ? row.linked : p.data.v === 'p' ? row.personal : p.data.v === 'n' ? row.notSpend : row.pending, l.yen);
    } else {
      add(row.credits, l.yen);
      add(p.data.x ? row.creditsLinked : p.data.v ? row.creditsNot : p.hold ? row.creditsHeld : row.pending, l.yen);
    }
  }
  for (const r of months.values()) {
    if (r.pending[0]) blocks.push(`${r.month}: ${r.pending[0]} lines pending up to the cutoff`);
    if (r.debits[1] !== r.linked[1] + r.personal[1] + r.notSpend[1]) blocks.push(`${r.month}: debits don't add up`);
    if (r.credits[1] !== r.creditsLinked[1] + r.creditsNot[1] + r.creditsHeld[1]) blocks.push(`${r.month}: credits don't add up`);
  }
  const templates = tplIds.map((id) => {
    const inst = aPaid.filter((e) => e.id.startsWith(`${id}#`));
    return { id, instances: inst.length, linked: inst.filter((e) => linkedBy.has(e.id)).length, cash: inst.filter((e) => cash.has(e.id)).length };
  });

  // the ops: entries without `imp`, the config without `rules`, then the lines that changed
  const rewrite = before.filter((e) => e.imp !== undefined).map(({ imp: _imp, ...e }) => e);
  const cfg = config && (config as Rec).rules !== undefined ? finConfigOf(config) : null;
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
    counts: {
      links: { seed: linksBy('seed'), exact: linksBy('exact'), confirm: linksBy('confirm'), held: linksBy('held') },
      decisions: { p: planned.filter((p) => p.data.v === 'p').length, n: planned.filter((p) => p.data.v === 'n').length, pending: planned.filter((p) => !p.data.x && !p.data.v && !p.hold).length, held: planned.filter((p) => p.hold).length },
      rewrite: rewrite.length, config: !!cfg, unchanged: planned.filter((p) => !p.changed).length, ops: ops.length
    }
  };
}
