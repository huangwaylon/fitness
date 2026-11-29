// The one-way sync from the old app's Sheet (scripts/fin-sync.ts; docs/finance.md "Sync from the Sheet"), its pure half:
// the Sheet's rows as contract payloads (map), the plan against the record's money rows (plan: add, change, delete,
// conflict), and the parity report (parity: the old app's own sums on the Sheet against the record's after the plan).
// The Sheet is the system of record during the proof of concept: it wins, except over a slot a phone wrote last (a
// conflict: reported, written over only with --force). Ids, tabs and row numbers only in what's reported per row:
// never an amount, a description or a category (the balance and the month totals are the operator's terminal's).
import { finClean, finConfigOf, finEntryOf, finNet, finSplit, finTemplateOf, type FinType } from '../../app/src/lib/contract/finance.ts';
import { canon, FIN_IMPORT_ID } from '../src/finImport.ts';
import { sheetMonthSpend, sheetNet, splitYen, type SheetEntry, type SheetPerson, type SheetRead, type SheetTab } from './finSheet.ts';

type Rec = Record<string, unknown>;
type Person = 'A' | 'B';

/** A template's `from` when the Sheet leaves `active_from` blank (the old app: no start): a month before any entry. */
export const FROM_BLANK = '2000-01';

/** A contract row, from the Sheet (`ref`: where) or the record. */
export interface FinRow { type: FinType; data: Rec; ref?: { tab: SheetTab; row: number } }
/** A Sheet row the contract can't take, by place and id alone. */
export interface Refused { tab: SheetTab; row: number; id: string; why: 'date' | 'amount' | 'id' | 'description' | 'contract' }

export interface Mapped {
  rows: FinRow[];
  refused: Refused[];
  /** Shares not exactly a whole basis point (bp / 10000 isn't the Sheet's fraction): mapped rounded, listed. */
  inexact: { tab: SheetTab; row: number; id: string }[];
  /** Tombstones whose `deleted_at` isn't a time: `del` from the entry's day, listed. */
  stamps: { tab: SheetTab; row: number; id: string }[];
  /** Config notes: missing tab (not synced), lists cut to the contract's 50. */
  config: string[];
}

const ENTRY_ID = /^[A-Za-z0-9#:_-]{1,64}$/;
const TPL_ID = /^[A-Za-z0-9:_-]{1,56}$/;
const bpOf = (f: number): { bp: number; exact: boolean } => {
  const bp = Math.round(f * 10_000);
  return { bp, exact: bp / 10_000 === f };
};
/** A Sheet entry's tab (the winning row's), from the record's side. */
const tabOfEntry = (k: unknown, payer: unknown, p1: Person): SheetTab => (k === 's' ? 'settlements' : payer === p1 ? 'expenses_p1' : 'expenses_p2');

/**
 * The Sheet's reconciled rows as contract payloads (`p1`: the record's person for the Sheet's p1, the other p2):
 * every entry (a settlement `k` 's', share 0; a tombstone `del` = its deleted_at in ms), every template (blank months
 * every month, blank active_from FROM_BLANK, a blank share null), the config (unless the tab is missing). Cleaned and
 * checked as the relay will (finClean, finEntryOf…); what fails is refused by place, never sent.
 */
export function mapSheet(read: SheetRead, p1: Person): Mapped {
  const who = (p: SheetPerson): Person => (p === 'p1' ? p1 : p1 === 'A' ? 'B' : 'A');
  const out: Mapped = { rows: [], refused: [], inexact: [], stamps: [], config: [] };
  for (const e of read.entries) {
    const ref = { tab: e.tab, row: e.row };
    const no = (why: Refused['why']) => out.refused.push({ ...ref, id: e.id, why });
    if (!ENTRY_ID.test(e.id)) { no('id'); continue; }
    if (!e.date) { no('date'); continue; }
    if (!Number.isInteger(e.amountYen) || e.amountYen < 1 || e.amountYen > 100_000_000) { no('amount'); continue; }
    const share = bpOf(e.type === 'settlement' ? 0 : e.payerShare);
    if (!share.exact) out.inexact.push({ ...ref, id: e.id });
    let del: number | undefined;
    if (e.deletedAt) {
      const ms = Date.parse(e.deletedAt);
      del = Number.isFinite(ms) && ms >= 1e12 && ms <= 1e14 ? ms : Date.parse(`${e.date}T00:00:00+09:00`);
      if (del !== ms) out.stamps.push({ ...ref, id: e.id });
    }
    const raw: Rec = { id: e.id, k: e.type === 'settlement' ? 's' : 'x', d: e.date, amt: e.amountYen, payer: who(e.payer), ps: share.bp, desc: e.description, cat: e.category, ...(del !== undefined ? { del } : {}) };
    const data = finClean('fin_e', raw);
    if (!finEntryOf(data)) { no('contract'); continue; }
    out.rows.push({ type: 'fin_e', data, ref });
  }
  for (const t of read.templates) {
    const ref = { tab: 'recurring' as const, row: t.row };
    const no = (why: Refused['why']) => out.refused.push({ ...ref, id: t.id, why });
    if (!TPL_ID.test(t.id)) { no('id'); continue; }
    const share = t.payerShare === null ? null : bpOf(t.payerShare);
    if (share && !share.exact) out.inexact.push({ ...ref, id: t.id });
    const raw: Rec = {
      id: t.id, desc: t.description, cat: t.category, payer: who(t.payer), amt: t.amountYen, ps: share ? share.bp : null,
      months: [...new Set(t.months ?? [])].sort((x, y) => x - y), day: t.dayOfMonth, from: t.activeFrom ?? FROM_BLANK, to: t.activeTo
    };
    const data = finClean('fin_t', raw);
    if (!data.desc) { no('description'); continue; }
    if (t.amountYen !== null && t.amountYen > 100_000_000) { no('amount'); continue; }
    if (!finTemplateOf(data)) { no('contract'); continue; }
    out.rows.push({ type: 'fin_t', data, ref });
  }
  if (read.configMissing) out.config.push('the config tab is missing: the config is not synced');
  else {
    const c = read.config;
    const split = { [who('p1')]: bpOf(c.defaultSplitP1), [who('p2')]: bpOf(c.defaultSplitP2) } as Record<Person, { bp: number; exact: boolean }>;
    for (const p of ['A', 'B'] as const) if (!split[p].exact) out.config.push(`${p}'s default share is not a whole basis point`);
    const cleaned = finClean('fin_c', { id: 'cfg', cats: c.categories, split: { A: split.A.bp, B: split.B.bp }, notes: c.notePresets });
    for (const k of ['cats', 'notes'] as const) {
      const l = cleaned[k] as string[];
      if (l.length > 50) (out.config.push(`${k} cut to 50 of ${l.length}`), (cleaned[k] = l.slice(0, 50)));
    }
    if (finConfigOf(cleaned)) out.rows.push({ type: 'fin_c', data: cleaned, ref: { tab: 'config', row: 1 } });
    else out.config.push('the config is not one the contract takes: not synced');
  }
  return out;
}

/** The record's money row of a slot as a members' snapshot carries it: the event id (its last writer: the import's
 *  `fin-imp-…` or a phone's) and the data. */
export interface Held { type: FinType; eventId: string; data: Rec }

/** A snapshot's `[at, person, id, type, data]` rows as the money's slots (`type|id`). */
export function heldOf(events: readonly unknown[][]): Map<string, Held> {
  const m = new Map<string, Held>();
  for (const [, , eventId, type, data] of events) {
    if (type !== 'fin_e' && type !== 'fin_t' && type !== 'fin_c') continue;
    let d: unknown;
    try {
      d = JSON.parse(String(data));
    } catch {
      continue;
    }
    if (d && typeof d === 'object' && !Array.isArray(d)) m.set(`${type}|${String((d as Rec).id)}`, { type, eventId: String(eventId), data: d as Rec });
  }
  return m;
}

export type ActionKind = 'add' | 'change' | 'delete' | 'conflict';
export interface Action {
  kind: ActionKind;
  slot: string;
  /** What's sent (`base`: the event id the slot holds now, null empty); a conflict's only with --force. */
  send: { type: FinType; data: Rec; base: string | null } | null;
  /** A conflict's: the Sheet changed it (`edited`), or the row is a phone's and gone from the Sheet (`fitness-only`). */
  why?: 'edited' | 'fitness-only';
}
export interface Plan {
  actions: Action[];
  same: number;
  /** Record rows whose id is in the Sheet but on a row the sync refused: left alone. */
  held: string[];
  /** The record's money slots once the plan's writes are in. */
  after: Map<string, Held>;
}

const noImp = (d: Rec): string => canon({ ...d, imp: undefined });
const byImport = (h: Held): boolean => h.eventId.startsWith(FIN_IMPORT_ID);

/**
 * The plan: each Sheet row against its slot (none: add; equal but for `imp`: nothing; the import wrote it last: change;
 * a phone did: a conflict), then each live record row of a type the Sheet sent whose id the Sheet holds nowhere (gone:
 * a `del` of `now`; a phone's row: a conflict, `fitness-only`). `force`: conflicts are written too (the Sheet wins);
 * every write carries the slot's event id as its base, so a phone's write since the plan is never written over.
 */
export function plan(mapped: Mapped, held: Map<string, Held>, read: SheetRead, { force = false, now }: { force?: boolean; now: number }): Plan {
  const actions: Action[] = [];
  let same = 0;
  const sheetSlots = new Set<string>();
  for (const r of mapped.rows) {
    const slot = `${r.type}|${String(r.data.id)}`;
    sheetSlots.add(slot);
    const cur = held.get(slot);
    // (the config's import rules are the desk's, never the Sheet's: the record's carried over, so the Sheet's config
    // neither differs for lacking them nor writes them away)
    const data = r.type === 'fin_c' && cur?.data.rules !== undefined ? { ...r.data, rules: cur.data.rules } : r.data;
    const send = { type: r.type, data, base: cur?.eventId ?? null };
    if (!cur) actions.push({ kind: 'add', slot, send });
    else if (noImp(cur.data) === noImp(data)) same++;
    else if (byImport(cur)) actions.push({ kind: 'change', slot, send });
    else actions.push({ kind: 'conflict', slot, send: force ? send : null, why: 'edited' });
  }
  const keep: string[] = [];
  for (const [slot, h] of held) {
    if (sheetSlots.has(slot) || h.type === 'fin_c' || h.data.del !== undefined) continue;
    const id = String(h.data.id);
    if ((h.type === 'fin_e' ? read.ids.entries : read.ids.templates).has(id)) {
      keep.push(slot);
      continue;
    }
    const data: Rec = { ...h.data, del: now };
    delete data.imp;
    const send = { type: h.type, data, base: h.eventId };
    if (byImport(h)) actions.push({ kind: 'delete', slot, send });
    else actions.push({ kind: 'conflict', slot, send: force ? send : null, why: 'fitness-only' });
  }
  const after = new Map(held);
  for (const a of actions) if (a.send) after.set(a.slot, { type: a.send.type, eventId: `${FIN_IMPORT_ID}${a.slot}`, data: { ...a.send.data, ...(a.send.type === 'fin_e' ? { imp: 1 } : {}) } });
  return { actions, same, held: keep, after };
}

/** One tab's rows: all, live. */
interface Count { all: number; live: number }
export interface Parity {
  /** Rows per tab, the Sheet's (reconciled) and the record's. */
  tabs: { tab: SheetTab; sheet: Count; record: Count }[];
  /** The all-time balance from A's side: the old app's on the Sheet (computeBalance, signed for A) and finNet's. */
  net: { sheet: number; record: number };
  /** Each month's spend (expenses, live), either side. */
  months: { month: string; sheet: number; record: number }[];
  /** Entries that differ (live, payer, kind, amount, month, the payer's yen), or on one side only: ids alone. */
  rows: string[];
  ok: boolean;
}

/**
 * The parity report: the Sheet as the old app sums it (balance.js) against the record's money (`slots`: the planned
 * state, or the record re-read after --apply), to the yen: rows per tab, the all-time balance, each month's spend, and
 * the entries that differ.
 */
export function parity(read: SheetRead, slots: Map<string, Held>, p1: Person): Parity {
  const entries = [...slots.values()].filter((h) => h.type === 'fin_e').map((h) => h.data);
  const tabs = (['expenses_p1', 'expenses_p2', 'settlements', 'recurring', 'config'] as const).map((tab) => {
    const sheet: Count = { all: 0, live: 0 }, record: Count = { all: 0, live: 0 };
    const add = (c: Count, live: boolean) => (c.all++, live && c.live++);
    if (tab === 'recurring') {
      sheet.all = sheet.live = read.templates.length;
      for (const h of slots.values()) if (h.type === 'fin_t') add(record, h.data.del === undefined);
    } else if (tab === 'config') {
      if (!read.configMissing) add(sheet, true);
      for (const h of slots.values()) if (h.type === 'fin_c') add(record, true);
    } else {
      for (const e of read.entries) if (e.tab === tab) add(sheet, !e.deletedAt);
      for (const d of entries) if (tabOfEntry(d.k, d.payer, p1) === tab) add(record, d.del === undefined);
    }
    return { tab, sheet, record };
  });
  const sign = p1 === 'A' ? 1 : -1;
  const net = { sheet: sign * sheetNet(read.entries) || 0, record: finNet(entries as never[]) };
  const sm = sheetMonthSpend(read.entries), rm = new Map<string, number>();
  for (const d of entries) if (d.del === undefined && d.k === 'x') rm.set(String(d.d).slice(0, 7), (rm.get(String(d.d).slice(0, 7)) ?? 0) + Number(d.amt));
  const months = [...new Set([...sm.keys(), ...rm.keys()])].sort().map((month) => ({ month, sheet: sm.get(month) ?? 0, record: rm.get(month) ?? 0 }));
  const rows: string[] = [];
  const byId = new Map(entries.map((d) => [String(d.id), d]));
  const sheetIds = new Set<string>();
  for (const e of read.entries) {
    sheetIds.add(e.id);
    const d = byId.get(e.id);
    if (!d ? !e.deletedAt : !sameEntry(e, d, p1)) rows.push(e.id);
  }
  for (const [id, d] of byId) if (!sheetIds.has(id) && d.del === undefined) rows.push(id);
  // (live rows only: a row compacted out of the Sheet stays in the record, deleted, for good)
  const ok = net.sheet === net.record && rows.length === 0 && months.every((m) => m.sheet === m.record) && tabs.every((t) => t.sheet.live === t.record.live || (t.tab === 'config' && read.configMissing));
  return { tabs, net, months, rows, ok };
}

/** Whether a Sheet entry and a record entry say the same to every sum (a deleted pair: whatever else they say). */
function sameEntry(e: SheetEntry, d: Rec, p1: Person): boolean {
  const live = !e.deletedAt;
  if (live !== (d.del === undefined)) return false;
  if (!live) return true;
  const payer = e.payer === 'p1' ? p1 : p1 === 'A' ? 'B' : 'A';
  return d.payer === payer && d.k === (e.type === 'settlement' ? 's' : 'x') && d.amt === e.amountYen && String(d.d).slice(0, 7) === e.date.slice(0, 7)
    && finSplit(Number(d.amt), Number(d.ps)).payerYen === splitYen(e.amountYen, e.payerShare).payerYen;
}
