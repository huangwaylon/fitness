// The sources tool's inputs besides the sources (docs/finance.md "Sources"): decisions.json (what the record holds
// that the sources don't: each bank line's decision, the entries made in v2), rules.json (the classification of the
// undecided lines) and pairs.json (links neither link rule finds, the entries paid in cash). Files outside the repo
// (they name real entries and shops). Each read here checked: anything missing, malformed or unknown is a problem,
// and a problem blocks. Pure.
import { isLocalDate } from '../../../app/src/lib/contract/api.ts';
import { bankKey, isAcct, parseBankKey } from '../../../app/src/lib/contract/bankKey.ts';
import { finBankOf, type FinBank } from '../../../app/src/lib/contract/finBank.ts';
import { finClean, finEntryOf, finTemplateOf } from '../../../app/src/lib/contract/finance.ts';
import { isFinId } from '../../../app/src/lib/contract/finSlot.ts';
import { foldKey } from '../../../app/src/lib/contract/fold.ts';
import { legacyN } from './sources.ts';

type Rec = Record<string, unknown>;
/** A JSON value with its objects' keys sorted (a key holding undefined dropped, as JSON drops it). */
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => (v as Rec)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Rec)[k])}`).join(',')}}` : (JSON.stringify(v) ?? 'null');
/** Whether two slot datas say the same, whatever their keys' order (the relay's own comparison: finance.ts canon). */
export const sameData = (a: unknown, b: unknown): boolean => canon(a) === canon(b);
const isObj = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const unknownKeys = (file: string, o: Rec, keys: readonly string[], problems: string[], at = '') => {
  for (const k of Object.keys(o)) if (!keys.includes(k)) problems.push(`${file}: unknown key ${JSON.stringify(k)}${at}`);
};

/** A line's decision: `x` the entry it is, or `v` personal ('p', `cat?`) / not spending ('n'); `note` anyone's. A
 *  decision with neither x nor v (a note alone) leaves the line to the rules. */
export interface Decision { x?: string; v?: 'p' | 'n'; cat?: string; note?: string }
const DECISION_KEYS = ['x', 'v', 'cat', 'note'] as const;

/**
 * decisions.json (`export`): `v` 1; `at` when it was made (ISO); `lines` each fin_b decision by the line's readable
 * key (contract/bankKey.ts), a v2 line's mapped to it; `entries` every fin_e and fin_t whose id the sheet holds
 * nowhere (made in v2), as the record keeps them (deleted ones too).
 */
export interface Decisions { v: 1; at: string; lines: Record<string, Decision>; entries: { type: 'fin_e' | 'fin_t'; data: Rec }[] }

/** An entry's or a template's data as the record will keep it (cleaned, `imp` gone), or null: the contract refuses it. */
function entryRow(type: 'fin_e' | 'fin_t', d: Rec): Rec | null {
  const { imp: _imp, ...rest } = d;
  const data = finClean(type, rest);
  return (type === 'fin_e' ? finEntryOf(data) : finTemplateOf(data)) ? data : null;
}

/** decisions.json checked: what it says, and its problems. */
export function readDecisions(v: unknown): { d: Decisions; problems: string[] } {
  const problems: string[] = [];
  const o = isObj(v) ? v : {};
  if (!isObj(v)) problems.push('decisions.json: not an object');
  unknownKeys('decisions.json', o, ['v', 'at', 'lines', 'entries'], problems);
  if (o.v !== 1) problems.push('decisions.json: v is not 1');
  const lines: Record<string, Decision> = {};
  if (!isObj(o.lines)) problems.push('decisions.json: lines is not an object');
  else for (const [key, dec] of Object.entries(o.lines)) {
    const at = ` (lines ${JSON.stringify(key)})`;
    if (!parseBankKey(key)) { problems.push(`decisions.json: not a line key${at}`); continue; }
    if (!isObj(dec)) { problems.push(`decisions.json: not an object${at}`); continue; }
    unknownKeys('decisions.json', dec, DECISION_KEYS, problems, at);
    const ok = (dec.x === undefined || isFinId(dec.x)) && (dec.v === undefined || dec.v === 'p' || dec.v === 'n') && !(dec.x !== undefined && dec.v !== undefined)
      && (dec.cat === undefined || (dec.v === 'p' && typeof dec.cat === 'string')) && (dec.note === undefined || typeof dec.note === 'string')
      && (dec.x !== undefined || dec.v !== undefined || dec.note !== undefined);
    if (!ok) problems.push(`decisions.json: not a decision (x, or v 'p' with cat? / 'n', note?)${at}`);
    else lines[key] = Object.fromEntries(DECISION_KEYS.filter((k) => dec[k] !== undefined).map((k) => [k, dec[k]])) as Decision;
  }
  const entries: Decisions['entries'] = [];
  if (!Array.isArray(o.entries)) problems.push('decisions.json: entries is not a list');
  else o.entries.forEach((r, i) => {
    const t = isObj(r) ? r.type : undefined;
    const data = (t === 'fin_e' || t === 'fin_t') && isObj(r) && isObj(r.data) ? entryRow(t, r.data) : null;
    if (!data) problems.push(`decisions.json: entries[${i}] is not a {type: fin_e | fin_t, data} the contract takes`);
    else entries.push({ type: t as 'fin_e' | 'fin_t', data });
  });
  return { d: { v: 1, at: typeof o.at === 'string' ? o.at : '', lines, entries }, problems };
}

/** A record row as the tools read it (a snapshot's): its type and data. */
export interface RecRow { type: string; data: Rec }

/**
 * decisions.json from the record's money (`rows`: the members' kinds and each member's bank lines, a slot each) and
 * the sheet's ids: every line's decision under its readable key (a v2 line's recomputed from its acct, d, yen and the
 * n its UUID was made with: sources.ts legacyN), every fin_e / fin_t the sheet doesn't name. Problems: a line or an
 * entry the contract doesn't read, a v2 id that recomputes to no key, two lines under one key that decide otherwise.
 */
export function exportDecisions(rows: readonly RecRow[], sheetIds: { entries: Set<string>; templates: Set<string> }, at: string): { d: Decisions; problems: string[]; counts: { lines: number; legacy: number; entries: number; templates: number } } {
  const problems: string[] = [];
  const lines: Record<string, Decision> = {};
  const entries: Decisions['entries'] = [];
  let legacy = 0;
  // (the readable keys first: a line the desk kept under its new key wins over its v2 twin, when they agree)
  const banks = rows.filter((r) => r.type === 'fin_b').map((r) => ({ r, b: finBankOf(r.data) }));
  banks.sort((p, q) => Number(!parseBankKey(p.b?.id)) - Number(!parseBankKey(q.b?.id)));
  for (const { r, b } of banks) {
    if (!b) { problems.push(`a bank line the contract doesn't read (${String(r.data.id)})`); continue; }
    const dec = Object.fromEntries(DECISION_KEYS.filter((k) => b[k as keyof FinBank] !== undefined).map((k) => [k, b[k as keyof FinBank]])) as Decision;
    let key = b.id;
    if (!parseBankKey(b.id)) {
      const n = isAcct(b.acct) ? legacyN(b.id, b.acct, b.d, b.yen) : null;
      if (n === null) { problems.push(`a v2 line whose key doesn't recompute (${b.id})`); continue; }
      key = bankKey(b.id[0] as 'A' | 'B', b.acct, b.d, b.yen, n);
      legacy++;
    }
    if (!Object.keys(dec).length) continue;
    const had = lines[key];
    if (had && JSON.stringify(had) !== JSON.stringify(dec)) problems.push(`two lines under ${key} decide otherwise`);
    else lines[key] = dec;
  }
  for (const r of rows) {
    if (r.type !== 'fin_e' && r.type !== 'fin_t') continue;
    const id = String(r.data.id);
    if ((r.type === 'fin_e' ? sheetIds.entries : sheetIds.templates).has(id)) continue;
    const data = entryRow(r.type, r.data);
    if (!data) problems.push(`a ${r.type} the contract doesn't read (${id})`);
    else entries.push({ type: r.type, data });
  }
  entries.sort((p, q) => (p.type + p.data.id < q.type + q.data.id ? -1 : 1));
  const counts = { lines: Object.keys(lines).length, legacy, entries: entries.filter((e) => e.type === 'fin_e').length, templates: entries.filter((e) => e.type === 'fin_t').length };
  return { d: { v: 1, at, lines, entries }, problems, counts };
}

/** The classification of the lines no decision and no link decides (the v2 rebuild's confirm.json, its patterns): a
 *  pattern is folded (fold.ts foldKey) and matches a line whose folded memo contains it. */
export interface Rules {
  /** The last date decided now (YYYY-MM-DD): undecided lines after it stay pending. */
  cutoff: string;
  /** Lines left pending (the desk decides them). */
  pending: string[];
  /** Lines not spending (v 'n'): money moved between my own accounts, say. */
  notSpending: string[];
  /** A transfer to the other member: such a debit unlinked blocks (record its settlement), unless `pending` names it. */
  toB: string[];
  /** A transfer from the other member: such a credit unlinked blocks likewise. */
  fromB: string[];
}
export const PATTERNS = ['pending', 'notSpending', 'toB', 'fromB'] as const;
export type PatternKey = (typeof PATTERNS)[number];

/** rules.json checked: `cutoff`, `toB` and `fromB` required ([] says none), `pending` and `notSpending` optional. */
export function readRules(v: unknown): { r: Rules; problems: string[] } {
  const problems: string[] = [];
  const o = isObj(v) ? v : {};
  if (!isObj(v)) problems.push('rules.json: not an object');
  unknownKeys('rules.json', o, ['cutoff', ...PATTERNS], problems);
  if (!isLocalDate(o.cutoff)) problems.push('rules.json: cutoff missing or not a date (YYYY-MM-DD)');
  const strings = (k: PatternKey): string[] => {
    const a = o[k];
    if (a === undefined && (k === 'pending' || k === 'notSpending')) return [];
    if (Array.isArray(a) && a.every((x) => typeof x === 'string')) {
      if (a.some((p) => !foldKey(p))) problems.push(`rules.json: ${k} has an empty pattern (it would match every line)`);
      return a as string[];
    }
    problems.push(`rules.json: ${k} ${a === undefined ? 'missing (required: [] for none)' : 'not a list of strings'}`);
    return [];
  };
  const pats = Object.fromEntries(PATTERNS.map((k) => [k, strings(k)])) as Record<PatternKey, string[]>;
  return { r: { cutoff: String(o.cutoff), ...pats }, problems };
}

/** pairs.json: links neither rule finds (a date a day or two off: the line's date and signed yen, the entry's id), and
 *  the entries paid in cash (never on a statement). */
export interface Pairs { pairs: { d: string; yen: number; entry: string }[]; cash: string[] }

/** pairs.json checked (both keys optional: [] none). */
export function readPairs(v: unknown): { p: Pairs; problems: string[] } {
  const problems: string[] = [];
  const o = isObj(v) ? v : {};
  if (!isObj(v)) problems.push('pairs.json: not an object');
  unknownKeys('pairs.json', o, ['pairs', 'cash'], problems);
  const pairs = o.pairs === undefined ? [] : Array.isArray(o.pairs) ? (o.pairs as unknown[]) : (problems.push('pairs.json: pairs is not a list'), []);
  pairs.forEach((p, i) => {
    const q = isObj(p) ? p : {};
    if (!isLocalDate(q.d) || !Number.isSafeInteger(q.yen) || q.yen === 0 || !isFinId(q.entry) || Object.keys(q).some((k) => !['d', 'yen', 'entry'].includes(k))) problems.push(`pairs.json: pairs[${i}] is not {d: YYYY-MM-DD, yen: signed whole yen, entry: an id}`);
  });
  const cash = o.cash === undefined ? [] : Array.isArray(o.cash) && o.cash.every(isFinId) ? (o.cash as string[]) : (problems.push('pairs.json: cash is not a list of entry ids'), []);
  return { p: { pairs: pairs as Pairs['pairs'], cash }, problems };
}

/** A record row from a snapshot's or a dump's `[at, person, id, type, data]`, or null: not the money's, or its data no
 *  JSON object. */
export function recRowOf(r: unknown): RecRow | null {
  if (!Array.isArray(r) || typeof r[3] !== 'string' || !r[3].startsWith('fin_')) return null;
  try {
    const data = JSON.parse(String(r[4])) as unknown;
    return isObj(data) ? { type: r[3], data } : null;
  } catch {
    return null;
  }
}

/** Why a dump (record.ts dump's `{rows: {events, fin_log}}`) isn't of the record now, before --wipe deletes the money
 *  (none: it is): every money row the record holds (`record`, as read just now) there with the same data, and fin_log
 *  beside them. Said by count. */
export function dumpProblems(dump: unknown, record: readonly RecRow[]): string[] {
  const rows = isObj(dump) && isObj(dump.rows) ? dump.rows : null;
  if (!rows || !Array.isArray(rows.events)) return ['the dump has no rows.events: not a record.ts dump'];
  const held = new Map<string, Rec>();
  for (const r of rows.events) {
    const x = recRowOf(r);
    if (x) held.set(`${x.type}|${String(x.data.id)}`, x.data);
  }
  const missing = record.filter((r) => !sameData(held.get(`${r.type}|${String(r.data.id)}`), r.data)).length;
  const problems: string[] = [];
  if (missing) problems.push(`${missing} of the record's ${record.length} money rows not in the dump as they are now: dump again`);
  if (record.length && !(Array.isArray(rows.fin_log) && rows.fin_log.length)) problems.push('the dump has no fin_log');
  return problems;
}
