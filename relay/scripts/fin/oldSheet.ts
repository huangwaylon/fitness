// The old shared-expense app's Google Sheet (docs/finance.md "Sources"), read as the old app reads it and mapped to the
// record's money: the same five ranges, the same row decoding, the same reconciliation of repeated ids and the same
// sums, so the sources tool's parity compares the record against exactly what the old app shows. Ported from the old
// app (sharedfinances, read only): src/schema.js (rowToEntry, rowToTemplate, the layouts), src/lib/sheets.js (loadAll,
// decodeRow), src/lib/ledgerState.js (reconcileById), src/lib/recurring.js (reconcileTemplates),
// src/lib/sheetConfig.js (parseConfigRows), src/config.js (mergeConfig), src/lib/money.js (parseAmountToYen,
// parseShare, splitYen), src/lib/dates.js, src/lib/balance.js (computeBalance, spendByPerson, shareByPerson).
// Pure but for the two reads at the end (the token mint, the batchGet), which take their fetch as an argument. A row is
// reported by its place (tab, sheet row) and id alone, never its values. Lives until the old app is retired.
import { finClean, finConfigOf, finEntryOf, finTemplateOf, type FinType } from '../../../app/src/lib/contract/finance.ts';
import { isFinId, isTplId } from '../../../app/src/lib/contract/finSlot.ts';

type Rec = Record<string, unknown>;
type Person = 'A' | 'B';
type SheetPerson = 'p1' | 'p2';
type SheetTab = 'expenses_p1' | 'expenses_p2' | 'settlements' | 'recurring' | 'config';

const EXPENSE_COLUMNS = ['date', 'description', 'amount', 'category', 'payer_share', 'deleted_at', 'id'] as const;
const SETTLEMENT_COLUMNS = ['date', 'description', 'amount', 'payer', 'deleted_at', 'id'] as const;
const RECURRING_COLUMNS = ['description', 'amount', 'category', 'payer', 'payer_share', 'months', 'day_of_month', 'active_from', 'active_to', 'id'] as const;
/** Row 1 is the header: data starts at 2 (schema.js FIRST_DATA_ROW). */
const FIRST_DATA_ROW = 2;
const EVEN_SHARE = 0.5;
const DEFAULT_DAY_OF_MONTH = 1;

interface DataTab { title: SheetTab; columns: readonly string[]; type: 'expense' | 'settlement'; payer: SheetPerson | null }
/** loadAll's order: the data tabs, then recurring, then the config (sheets.js loadAll, schema.js SHEET_TABS). */
const DATA_TABS: readonly DataTab[] = [
  { title: 'expenses_p1', columns: EXPENSE_COLUMNS, type: 'expense', payer: 'p1' },
  { title: 'expenses_p2', columns: EXPENSE_COLUMNS, type: 'expense', payer: 'p2' },
  { title: 'settlements', columns: SETTLEMENT_COLUMNS, type: 'settlement', payer: null }
];
const letter = (n: number): string => String.fromCharCode(64 + n);
/** The five ranges `values:batchGet` asks for, in loadAll's order. */
const SHEET_RANGES = [
  ...DATA_TABS.map((t) => `${t.title}!A${FIRST_DATA_ROW}:${letter(t.columns.length)}`),
  `recurring!A${FIRST_DATA_ROW}:${letter(RECURRING_COLUMNS.length)}`,
  'config!A:B'
];

// ---------------------------------------------------------------- money.js, dates.js

const NOISE = /[\s\u00a0\u202f\u2009]|\p{Sc}/gu;
const NUMERIC_ONLY = /^[0-9.,]+$/;
const MAX_INT_DIGITS = 13;
const SHARE_TEXT = /^\d*\.?\d+$/;

function decimalSeparatorIndex(s: string): number {
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot < 0 && lastComma < 0) return -1;
  const last = Math.max(lastDot, lastComma);
  const bothKinds = lastDot >= 0 && lastComma >= 0;
  const digitsAfter = s.length - last - 1;
  const sep = s[last];
  const repeated = sep === '.' ? s.indexOf('.') !== lastDot : s.indexOf(',') !== lastComma;
  const groupingOnly = !bothKinds && digitsAfter === 3 && (sep === ',' || repeated);
  return groupingOnly ? -1 : last;
}

/** A typed amount as whole yen (half-up on the first decimal digit), or null (money.js parseAmountToYen). */
function parseAmountToYen(input: unknown): number | null {
  let raw: string;
  if (typeof input === 'string') raw = input;
  else if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    raw = String(input);
    if (raw.includes('e') || raw.includes('E')) return null;
  } else return null;
  const cleaned = raw.replace(NOISE, '');
  if (!cleaned) return null;
  if (cleaned[0] === '-' || cleaned[0] === '\u2212') return null;
  const body = cleaned[0] === '+' ? cleaned.slice(1) : cleaned;
  if (!NUMERIC_ONLY.test(body)) return null;
  const decIndex = decimalSeparatorIndex(body);
  const intPart = decIndex < 0 ? body : body.slice(0, decIndex);
  const fracPart = decIndex < 0 ? '' : body.slice(decIndex + 1);
  if (!/^\d*$/.test(fracPart)) return null;
  const groups = intPart.length ? intPart.split(/[.,]/) : [];
  if (groups.length > 1 && groups[0] === '') return null;
  for (let i = 0; i < groups.length; i += 1) {
    const ok = i === 0 ? /^\d*$/.test(groups[i]) : /^\d{3}$/.test(groups[i]);
    if (!ok) return null;
  }
  const intDigits = groups.join('');
  if (!intDigits.length && !fracPart.length) return null;
  if (intDigits.replace(/^0+/, '').length > MAX_INT_DIGITS) return null;
  let yen = Number(intDigits || '0');
  if (Number(fracPart[0] ?? '0') >= 5) yen += 1;
  return Number.isSafeInteger(yen) ? yen : null;
}

const isYenAmount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** A share cell as a fraction in [0, 1]: above 1 or a trailing `%` is a percentage; junk null (money.js parseShare). */
function parseShare(value: unknown): number | null {
  let raw: number;
  let percent = false;
  if (typeof value === 'number') raw = value;
  else if (typeof value === 'string') {
    const trimmed = value.trim();
    percent = trimmed.endsWith('%');
    const text = percent ? trimmed.slice(0, -1) : trimmed;
    if (!SHARE_TEXT.test(text)) return null;
    raw = Number(text);
  } else return null;
  if (!Number.isFinite(raw) || raw < 0) return null;
  const fraction = percent || raw > 1 ? raw / 100 : raw;
  return Math.min(1, Math.max(0, fraction));
}

/** The payer's part rounded half-up, the other's the rest (money.js splitYen). */
export function splitYen(yen: number, payerShare: number): { payerYen: number; otherYen: number } {
  const share = Math.min(1, Math.max(0, payerShare));
  const payerYen = Math.round(yen * share);
  return { payerYen, otherYen: yen - payerYen };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day `YYYY-MM-DD` (dates.js isIsoDate). */
function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}
/** `YYYY-MM` (dates.js isMonthKey: year ≥ 1, month 1–12). */
function isMonthKey(value: unknown): value is string {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}$/.test(text)) return false;
  const [y, m] = text.split('-').map(Number);
  return y >= 1 && m >= 1 && m <= 12;
}

// ---------------------------------------------------------------- schema.js

/** A cell as trimmed text: Sheets returns numbers as numbers and gaps as holes (schema.js cellText). */
const cellText = (row: unknown, i: number): string => {
  const v = Array.isArray(row) ? row[i] : undefined;
  return v == null ? '' : String(v).trim();
};
const hasAnyCell = (row: unknown): boolean => Array.isArray(row) && row.some((_, i) => cellText(row, i));
const isPerson = (v: string): v is SheetPerson => v === 'p1' || v === 'p2';

/** An entry as the old app holds it, plus where it was read (tab, sheet row). */
export interface SheetEntry {
  id: string;
  type: 'expense' | 'settlement';
  date: string;
  payer: SheetPerson;
  amountYen: number;
  category: string;
  description: string;
  payerShare: number;
  deletedAt: string | null;
  tab: SheetTab;
  row: number;
}

/** A raw row as an entry, or null (schema.js rowToEntry). */
function rowToEntry(row: unknown, tab: DataTab, rowNumber: number): SheetEntry | null {
  if (!Array.isArray(row)) return null;
  const at = (f: string) => tab.columns.indexOf(f);
  const get = (f: string) => (at(f) >= 0 ? cellText(row, at(f)) : '');
  const id = get('id');
  if (!id) return null;
  const amountYen = parseAmountToYen(get('amount'));
  if (amountYen == null) return null;
  const payer = tab.payer ?? get('payer').toLowerCase();
  if (!isPerson(payer)) return null;
  const share = parseShare(get('payer_share'));
  const payerShare = at('payer_share') >= 0 ? (share ?? EVEN_SHARE) : 0;
  const date = get('date');
  const deletedAt = get('deleted_at');
  return {
    id, type: tab.type, date: isIsoDate(date) ? date : '', payer, amountYen, category: get('category'), description: get('description'),
    payerShare, deletedAt: deletedAt || null, tab: tab.title, row: rowNumber
  };
}

/** The problem kinds loadAll counts (sheets.js loadAll). */
type RowProblem = 'undecodedRows' | 'undatedRows' | 'unattributedRows';

/** One data row as an entry or not, and which count it adds to (sheets.js decodeRow). */
function decodeRow(tab: DataTab, row: unknown, rowNumber: number): { entry: SheetEntry | null; problem: RowProblem | null } {
  const cell = (f: string) => cellText(row, tab.columns.indexOf(f));
  const live = !cell('deleted_at');
  const entry = rowToEntry(row, tab, rowNumber);
  if (!entry) {
    if (!cell('id')) return { entry: null, problem: hasAnyCell(row) ? 'undecodedRows' : null };
    if (!live) return { entry: null, problem: null };
    const amountReads = parseAmountToYen(cell('amount')) != null;
    return { entry: null, problem: tab.columns.includes('payer') && amountReads ? 'unattributedRows' : 'undecodedRows' };
  }
  const undated = live && !entry.date && cell('date');
  return { entry, problem: undated ? 'undatedRows' : null };
}

const isActive = (e: { deletedAt: string | null } | null | undefined): boolean => Boolean(e) && !e!.deletedAt;
/** A live row beats a dead one; between two dead ones the later `deleted_at` (as strings) (ledgerState.js supersedes). */
const supersedes = (e: SheetEntry, kept: SheetEntry): boolean =>
  isActive(e) !== isActive(kept) ? isActive(e) : String(e.deletedAt ?? '') > String(kept.deletedAt ?? '');

/** One entry per id: live over dead, then the FIRST live, then the latest deleted_at (ledgerState.js reconcileById). */
function reconcileById(entries: SheetEntry[]): SheetEntry[] {
  const byId = new Map<string, SheetEntry>();
  for (const e of entries) {
    const kept = byId.get(e.id);
    if (!kept || supersedes(e, kept)) byId.set(e.id, e);
  }
  return byId.size === entries.length ? entries : [...byId.values()];
}

/** A recurring declaration as the old app holds it (schema.js rowToTemplate), plus its sheet row. */
interface SheetTemplate {
  id: string;
  description: string;
  amountYen: number | null;
  category: string;
  payer: SheetPerson;
  payerShare: number | null;
  months: number[] | null;
  dayOfMonth: number;
  activeFrom: string | null;
  activeTo: string | null;
  row: number;
}

const parseMonths = (text: string): number[] | null => {
  const found = text.split(',').map((p) => Number(p.trim()));
  return found.some((m) => !Number.isInteger(m) || m < 1 || m > 12) ? null : found;
};

/** One `recurring` row as a template, or null: a blank cell its default, a filled one it can't read refuses the row. */
function rowToTemplate(row: unknown, rowNumber: number): SheetTemplate | null {
  if (!Array.isArray(row)) return null;
  const at = (f: string) => RECURRING_COLUMNS.indexOf(f as (typeof RECURRING_COLUMNS)[number]);
  const id = cellText(row, at('id'));
  if (!id) return null;
  let refused = false;
  const read = <T>(f: string, parse: (t: string) => T | null, blank: T | null = null): T | null => {
    const text = cellText(row, at(f));
    if (!text) return blank;
    const v = parse(text);
    if (v == null) refused = true;
    return v;
  };
  const payer = read<SheetPerson>('payer', (t) => {
    const p = t.toLowerCase();
    return isPerson(p) ? p : null;
  });
  const amountYen = read('amount', (t) => {
    const y = parseAmountToYen(t);
    return isYenAmount(y) ? y : null;
  });
  const payerShare = read('payer_share', parseShare);
  const months = read('months', parseMonths);
  const dayOfMonth = read('day_of_month', (t) => (Number.isInteger(Number(t)) && Number(t) >= 1 && Number(t) <= 31 ? Number(t) : null), DEFAULT_DAY_OF_MONTH);
  const activeFrom = read('active_from', (t) => (isMonthKey(t) ? t : null));
  const activeTo = read('active_to', (t) => (isMonthKey(t) ? t : null));
  if (refused || !payer) return null;
  return {
    id, description: cellText(row, at('description')), amountYen, category: cellText(row, at('category')), payer, payerShare, months,
    dayOfMonth: dayOfMonth as number, activeFrom, activeTo, row: rowNumber
  };
}

// ---------------------------------------------------------------- sheetConfig.js, config.js

/** The config as the old app merges it over its defaults (config.js DEFAULT_CONFIG, mergeConfig). */
interface SheetConfig {
  person1Name?: string;
  person2Name?: string;
  categories: string[];
  defaultSplitP1: number;
  defaultSplitP2: number;
  notePresets: string[];
}
const DEFAULT_CONFIG: SheetConfig = { categories: ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Gym', 'Wedding', 'Other'], defaultSplitP1: 0.5, defaultSplitP2: 0.5, notePresets: [] };
const CONFIG_FIELDS: [string, keyof SheetConfig, 'text' | 'list' | 'fraction'][] = [
  ['person1_name', 'person1Name', 'text'], ['person2_name', 'person2Name', 'text'], ['categories', 'categories', 'list'],
  ['default_split_p1', 'defaultSplitP1', 'fraction'], ['default_split_p2', 'defaultSplitP2', 'fraction'], ['note_presets', 'notePresets', 'list']
];
const PARSERS = {
  text: (v: string) => v,
  fraction: parseShare,
  list: (v: string) => {
    const l = v.split(',').map((s) => s.trim()).filter(Boolean);
    return l.length ? l : null;
  }
};

/** The config tab's rows as the sheet's partial config: the FIRST usable value per key (sheetConfig.js parseConfigRows). */
function parseConfigRows(rows: unknown[]): Partial<SheetConfig> {
  const parsed: Record<string, unknown> = {};
  const byKey = new Map(CONFIG_FIELDS.map(([k, f, kind]) => [k, { f, kind }]));
  for (const row of rows) {
    const spec = byKey.get(cellText(row, 0).toLowerCase());
    const value = cellText(row, 1);
    if (!spec || !value || spec.f in parsed) continue;
    const r = PARSERS[spec.kind](value);
    if (r != null) parsed[spec.f] = r;
  }
  return parsed as Partial<SheetConfig>;
}

// ---------------------------------------------------------------- sheets.js loadAll

/** A row loadAll refused or hid, by place only. */
interface RowRef { tab: SheetTab; row: number; why: RowProblem | 'duplicate' | 'superseded' | 'undecodedTemplate' }

export interface SheetRead {
  /** The reconciled entries (what the old app shows and sums), tombstones included. */
  entries: SheetEntry[];
  templates: SheetTemplate[];
  config: SheetConfig;
  configMissing: boolean;
  /** Each refused or hidden row's place (tab, sheet row): never its values. */
  refs: RowRef[];
  /** Every id cell the data tabs and the recurring tab hold, decoded or not (decisions.json's entries are the ids
   *  outside these: made in v2). */
  ids: { entries: Set<string>; templates: Set<string> };
}

/** The saved sheet (`sheet <out.json>`, `--sheet-file`): a `values:batchGet` reply's `valueRanges` in SHEET_RANGES'
 *  order (four when the config tab is missing). */
export interface SheetFile { valueRanges: { values?: unknown[][] }[]; configMissing: boolean }

/** A saved sheet checked for its shape, or null. */
export function sheetFileOf(v: unknown): SheetFile | null {
  const o = (v && typeof v === 'object' ? v : {}) as Rec;
  const vr = o.valueRanges;
  if (!Array.isArray(vr) || vr.length < 4 || vr.length > 5 || !vr.every((r) => r && typeof r === 'object' && ((r as Rec).values === undefined || Array.isArray((r as Rec).values)))) return null;
  return { valueRanges: vr as SheetFile['valueRanges'], configMissing: o.configMissing === true || vr.length === 4 };
}

/**
 * loadAll on a `values:batchGet` reply's `valueRanges`: the entries, reconciled by id (a payer moved: the old tab's row
 * a tombstone, the new one live); the templates (the FIRST per id); the config merged over the defaults; each
 * refused or hidden row's place.
 */
export function readSheet({ valueRanges, configMissing }: SheetFile): SheetRead {
  const refs: RowRef[] = [];
  const decoded = DATA_TABS.flatMap((tab, i) => (valueRanges[i]?.values ?? []).flatMap((row, j) => {
    const { entry, problem } = decodeRow(tab, row, j + FIRST_DATA_ROW);
    if (problem) refs.push({ tab: tab.title, row: j + FIRST_DATA_ROW, why: problem });
    return entry ? [entry] : [];
  }));
  const entries = reconcileById(decoded);
  const kept = new Set(entries);
  for (const e of decoded) if (!kept.has(e)) refs.push({ tab: e.tab, row: e.row, why: e.deletedAt ? 'superseded' : 'duplicate' });
  const templates: SheetTemplate[] = [];
  const seen = new Set<string>();
  for (const [j, row] of (valueRanges[DATA_TABS.length]?.values ?? []).entries()) {
    const t = rowToTemplate(row, j + FIRST_DATA_ROW);
    if (t && !seen.has(t.id)) {
      seen.add(t.id);
      templates.push(t);
    } else if (hasAnyCell(row)) refs.push({ tab: 'recurring', row: j + FIRST_DATA_ROW, why: 'undecodedTemplate' });
  }
  const partial = configMissing ? {} : parseConfigRows(valueRanges[DATA_TABS.length + 1]?.values ?? []);
  const config: SheetConfig = { ...DEFAULT_CONFIG, categories: [...DEFAULT_CONFIG.categories], notePresets: [], ...partial };
  const idsOf = (rows: unknown[][] | undefined, i: number) => (rows ?? []).map((r) => cellText(r, i)).filter(Boolean);
  const ids = {
    entries: new Set(DATA_TABS.flatMap((t, i) => idsOf(valueRanges[i]?.values, t.columns.indexOf('id')))),
    templates: new Set(idsOf(valueRanges[DATA_TABS.length]?.values, RECURRING_COLUMNS.indexOf('id')))
  };
  return { entries, templates, config, configMissing, refs, ids };
}

// ---------------------------------------------------------------- balance.js

/** The all-time balance from p1's side: every live entry ± what the other owes the payer (balance.js computeBalance). */
export function sheetNet(entries: readonly SheetEntry[]): number {
  let net = 0;
  for (const e of entries) {
    if (!isActive(e)) continue;
    const owed = splitYen(e.amountYen, e.payerShare).otherYen;
    net += e.payer === 'p1' ? owed : -owed;
  }
  return net;
}

/** A month's spend per person, expenses only (settlements are transfers): `paid` out of pocket (balance.js
 *  spendByPerson), `share` once each payer_share is applied (shareByPerson). */
export interface PersonSpend { paid: Record<Person, number>; share: Record<Person, number> }
/** Each month's PersonSpend of the sheet's live expenses, by date.slice(0, 7); undated rows in none (filterByMonth). */
export function sheetMonthSpend(entries: readonly SheetEntry[], p1: Person = 'A'): Map<string, PersonSpend> {
  const out = new Map<string, PersonSpend>();
  const who = (p: SheetPerson): Person => (p === 'p1' ? p1 : p1 === 'A' ? 'B' : 'A');
  for (const e of entries) {
    if (!isActive(e) || e.type === 'settlement' || e.date.length < 7) continue;
    const m = e.date.slice(0, 7);
    const s = out.get(m) ?? out.set(m, { paid: { A: 0, B: 0 }, share: { A: 0, B: 0 } }).get(m)!;
    const payer = who(e.payer), other: Person = payer === 'A' ? 'B' : 'A';
    const { payerYen, otherYen } = splitYen(e.amountYen, e.payerShare);
    s.paid[payer] += e.amountYen;
    s.share[payer] += payerYen;
    s.share[other] += otherYen;
  }
  return out;
}

// ---------------------------------------------------------------- the sheet as the record's money

/** A template's `from` when the Sheet leaves `active_from` blank (the old app: no start): a month before any entry. */
const FROM_BLANK = '2000-01';

/** A contract row from the sheet, with its place. */
interface SheetRow { type: Exclude<FinType, 'fin_b'>; data: Rec; ref: { tab: SheetTab; row: number } }
/** A sheet row the contract can't take, by place and id alone. */
interface Refused { tab: SheetTab; row: number; id: string; why: 'date' | 'amount' | 'id' | 'description' | 'contract' }

export interface Mapped {
  rows: SheetRow[];
  refused: Refused[];
  /** Shares not exactly a whole basis point (bp / 10000 isn't the sheet's fraction): mapped rounded, listed (the
   *  parity's sums say whether a yen moved). */
  inexact: { tab: SheetTab; row: number; id: string }[];
  /** Tombstones whose `deleted_at` isn't a time: `del` from the entry's day, listed. */
  stamps: { tab: SheetTab; row: number; id: string }[];
  /** Config notes: the tab missing (no config from the sheet), a share not a whole basis point, lists cut. */
  config: string[];
}

const bpOf = (f: number): { bp: number; exact: boolean } => {
  const bp = Math.round(f * 10_000);
  return { bp, exact: bp / 10_000 === f };
};

/**
 * The sheet's reconciled rows as contract payloads, the sheet's ids kept: expenses_p1 → payer `p1` (A), expenses_p2 →
 * the other (B); a settlement `k` 's', share 0; a tombstone `del` = its deleted_at in ms (a superseded row is gone:
 * reconcileById); every template (blank months every month, blank active_from FROM_BLANK, a blank share null); the
 * config (unless the tab is missing). Cleaned and checked as the relay will (finClean, finEntryOf…); what fails is
 * refused by place. Never `imp`, never `rules`.
 */
export function mapSheet(read: SheetRead, p1: Person = 'A'): Mapped {
  const who = (p: SheetPerson): Person => (p === 'p1' ? p1 : p1 === 'A' ? 'B' : 'A');
  const out: Mapped = { rows: [], refused: [], inexact: [], stamps: [], config: [] };
  for (const e of read.entries) {
    const ref = { tab: e.tab, row: e.row };
    const no = (why: Refused['why']) => out.refused.push({ ...ref, id: e.id, why });
    if (!isFinId(e.id)) { no('id'); continue; }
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
    if (!isTplId(t.id)) { no('id'); continue; }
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
  if (read.configMissing) out.config.push('the config tab is missing: no config from the sheet');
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
    else out.config.push('the config is not one the contract takes');
  }
  return out;
}

// ---------------------------------------------------------------- the two reads (connection.js mint, sheets.js loadAll)

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
/** A failure that says what went wrong and never the URL, the key, the token or the spreadsheet id. */
const quiet = (msg: string): Error => new Error(`the old sheet: ${msg}`);

/**
 * A short-lived Google token from the old app's Apps Script (connection.js mint): `{key}` POSTed as text/plain (the
 * 302 to googleusercontent followed as a GET), the reply always HTTP 200: `{token, spreadsheetId}` or `{error}`. Used
 * only for `values:batchGet` (a read: nothing is written to the sheet). Never printed.
 */
export async function mintToken(fetchFn: Fetch, scriptUrl: string, key: string): Promise<{ token: string; sheetId: string }> {
  let body: string;
  try {
    const res = await fetchFn(scriptUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key }), redirect: 'follow', signal: AbortSignal.timeout(30_000) });
    body = await res.text();
  } catch {
    throw quiet('the token endpoint could not be reached');
  }
  let p: Rec | null;
  try {
    p = JSON.parse(body) as Rec | null;
  } catch {
    throw quiet('the token endpoint did not answer JSON (an Apps Script outage or quota)');
  }
  if (p?.error === 'unauthorized') throw quiet('the app key was refused');
  if (p?.error === 'unavailable') throw quiet('the script could not mint a token (its authorization lapsed)');
  const sheetId = typeof p?.spreadsheetId === 'string' ? p.spreadsheetId : typeof p?.sheetId === 'string' ? p.sheetId : '';
  if (typeof p?.token !== 'string' || !p.token || !sheetId) throw quiet('the token endpoint answered no token or no sheet id');
  return { token: p.token, sheetId };
}

/**
 * The five ranges in one `values:batchGet` (a GET: read only), as loadAll asks (majorDimension ROWS, the default
 * FORMATTED_VALUE); a 400/404 (the config tab missing) asked again without the config's, as the old app does.
 */
export async function getSheet(fetchFn: Fetch, token: string, sheetId: string): Promise<SheetFile> {
  const get = async (ranges: string[]): Promise<{ status: number; valueRanges: SheetFile['valueRanges'] | null }> => {
    const q = new URLSearchParams([...ranges.map((r) => ['ranges', r]), ['majorDimension', 'ROWS']]);
    let res: Response;
    try {
      res = await fetchFn(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw quiet('Google Sheets could not be reached');
    }
    if (!res.ok) return { status: res.status, valueRanges: null };
    const j = (await res.json().catch(() => null)) as { valueRanges?: SheetFile['valueRanges'] } | null;
    if (!j) throw quiet('Google Sheets answered no JSON');
    return { status: 200, valueRanges: j.valueRanges ?? [] };
  };
  const all = await get(SHEET_RANGES);
  if (all.valueRanges) return { valueRanges: all.valueRanges, configMissing: false };
  if (all.status !== 400 && all.status !== 404) throw quiet(`Google Sheets answered HTTP ${all.status}`);
  const some = await get(SHEET_RANGES.slice(0, -1));
  if (!some.valueRanges) throw quiet(`Google Sheets answered HTTP ${some.status} (a data tab missing?)`);
  return { valueRanges: some.valueRanges, configMissing: true };
}
