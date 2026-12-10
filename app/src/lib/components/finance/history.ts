// お金's change history (docs/finance.md "History"): finlog rows read as changes in the desk's words, grouped by
// batch, each group named with what it moved the balance by; the feed paged over finlog; the CSV table. Pure.
import { finEntryOf, finNet, FINLOG_PAGE_MAX, type FinLogQuery, type FinLogRow } from '#lib/contract/finance.ts';
import { isFinType, type FinType } from '#lib/contract/finSlot.ts';
import { ZONE_OFFSET_MS, clockAt, localDateAt } from '#lib/time/dates.ts';
import { formatYen } from '#lib/finance/money.ts';
import { sameData } from '#lib/contract/sameData.ts';
import type { PersonId } from '#lib/types.ts';
import { fieldLabel, fieldValue } from './desk/labels.ts';
import { jaEn } from './lang.svelte.ts';
import { HISTORY_KIND, kindOf } from './desk/batchKind.ts';
import type { Cell } from './desk/exportRows.ts';

type Data = Record<string, unknown>;
type Names = Record<PersonId, string>;

/** The feed's filters (the record's): `id` and `type` a slot's 履歴, `who` / `type` 変更履歴's. */
export type LogFilter = Pick<FinLogQuery, 'id' | 'who' | 'type'>;
/** What a 履歴 is of: a slot and its title (the desk's drawer, the phone's entry 履歴). */
export interface HistoryTarget { type: FinType; id: string; title: string }
/** finlog's reply. */
export interface LogPage { rows: FinLogRow[]; next?: number }
/** A read of finlog: a page, or the record's refusal (`budget`: the account's reads are tight; `offline`, …). */
export type LogRead = (after?: number) => Promise<LogPage | { error: string }>;

/** A refused read's error as the history says it: `budget` (the account's reads are tight: the relay's 429, whose body
 *  the transport never reads), else as the transport said it. */
export const logError = (r: { error: string; detail?: string }): string => (r.error === 'budget' || r.detail === 'HTTP 429' ? 'budget' : r.error);

/** A finlog page's rows (the record's cap). */
export const LOG_LIMIT = FINLOG_PAGE_MAX;
/** A feed's groups a page (もっと見る adds as many). */
export const FEED_PAGE = 30;
/** One ask's finlog pages at most (a month far back, a filter that matches little): もっと見る reads on. */
const READS_MAX = 20;

type ChangeKind = 'add' | 'edit' | 'del' | 'restore';
/** A field's change in words: its label, the value before (null: none, an add) and after. */
export interface FieldDiff { k: string; label: string; was: string | null; now: string }

export interface Change {
  seq: number;
  at: string;
  who: string;
  type: FinType;
  id: string;
  g: string | null;
  kind: ChangeKind;
  before: Data | null;
  after: Data;
  /** The fields that changed (never `id`, nor an older import's `imp`, still in old fin_log rows; `del` only when it
   *  flips, never a delete's new time). */
  fields: [string, unknown, unknown][];
  /** What it moved the all-time balance by (A's side, yen; 0 but for entries). */
  net: number;
}

type GroupKind = 'bulk' | 'clear' | 'undo' | 'import' | 'single';
export interface Group { key: string; g: string | null; who: string; at: string; kind: GroupKind; rows: Change[]; net: number }

const parse = (s: string | null): Data | null => {
  if (s === null) return null;
  try {
    const v: unknown = JSON.parse(s);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : null;
  } catch {
    return null;
  }
};
const deleted = (d: Data | null): boolean => d?.del !== undefined && d?.del !== null;
/** The balance an entry's data adds (A's side): 0 for a deleted or unreadable one. An old row's `imp` (the older
 *  import's mark, before the rebuild) is dropped first: the contract no longer reads an entry carrying it. */
const netOf = (d: Data | null): number => {
  const e = d && finEntryOf(Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'imp')));
  return e ? finNet([e]) : 0;
};
const SKIP = ['id', 'imp', 'del'];
/** The fields in reading order: the amount, what, who, the share, the day, then the rest as they come. */
const ORDER = ['amt', 'desc', 'cat', 'payer', 'ps', 'd', 'k'];
const rank = (k: string): number => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);

/** The fields that changed, each [field, before, after] (null: absent), but those `skip` names (the bulk and grid
 *  previews: only `id`, so `del` and `imp` show). */
export function diffFields(before: Data | null, after: Data, skip: readonly string[] = ['id']): [string, unknown, unknown][] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])];
  return keys
    .filter((k) => !skip.includes(k) && !sameData(before?.[k] ?? null, after[k] ?? null))
    .map((k) => [k, before?.[k] ?? null, after[k] ?? null]);
}

/** A finlog row as a change; null for a no-op (nothing but a delete's time or an older import's mark moved) or a row not
 *  readable. @internal (exported for the tests) */
export function changeOf(r: FinLogRow): Change | null {
  const [seq, at, who, type, id, b, a, g] = r;
  const before = parse(b), after = parse(a);
  if (!after || !isFinType(type) || (b !== null && !before)) return null;
  const fields = diffFields(before, after, SKIP).sort(([x], [y]) => rank(x) - rank(y));
  const kind: ChangeKind = !before ? 'add' : deleted(before) === deleted(after) ? 'edit' : deleted(after) ? 'del' : 'restore';
  if (kind === 'edit' && !fields.length) return null;
  // (a delete or restore states itself: 状態 有効 → 削除)
  if (kind === 'del' || kind === 'restore') fields.push(['del', before?.del ?? null, after.del ?? null]);
  return { seq, at, who, type, id, g: g ?? null, kind, before, after, fields, net: type === 'fin_e' ? netOf(after) - netOf(before) : 0 };
}

/** A group's kind by its batch id (desk/batchKind.ts: a ⌘Z, an import or a run, a clear, else a bulk change; one row
 *  alone a single change unless an undo or an import). */
function kindOfGroup(grp: Pick<Group, 'g' | 'who' | 'rows'>): GroupKind {
  if (!grp.g) return 'single';
  const k = kindOf(grp.g);
  const h = k ? HISTORY_KIND[k] : 'bulk';
  if (h === 'undo' || h === 'import') return h;
  return grp.rows.length < 2 ? 'single' : h;
}

/** Changes (newest first) grouped: the consecutive ones of one batch (`g`) one group; a change of none its own.
 *  @internal (exported for the tests) */
export function groupsOf(changes: readonly Change[]): Group[] {
  const out: Group[] = [];
  for (const c of changes) {
    const last = out.at(-1);
    if (c.g !== null && last?.g === c.g) {
      last.rows.push(c);
      last.net += c.net;
      continue;
    }
    out.push({ key: `k${c.seq}`, g: c.g, who: c.who, at: c.at, kind: 'single', rows: [c], net: c.net });
  }
  for (const grp of out) grp.kind = kindOfGroup(grp);
  return out;
}

/** Who made it, in words: the member's name. */
export const whoName = (who: string, names: Names): string => (who === 'A' || who === 'B' ? names[who] : who);

/** When (Tokyo): `11/28 21:04` (the phone's); `full` (the desk's, ISO): `2026-11-28 21:04`. */
export function whenText(at: string, full = false): string {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return at;
  const [y, m, d] = localDateAt(ms).split('-');
  return `${full ? `${y}-${m}-${d}` : `${Number(m)}/${Number(d)}`} ${clockAt(ms)}`;
}

/** What a change is about: an entry's memo (else its category, else （メモなし）), a cost's name, 設定 (in English on the desk). */
export function subjectOf(c: Pick<Change, 'type' | 'after'>): string {
  if (c.type === 'fin_c') return jaEn('設定', 'Settings');
  if (c.type === 'fin_r') return jaEn('取り込みルール', 'Import rules');
  const s = (k: string) => (typeof c.after[k] === 'string' ? (c.after[k] as string) : '');
  if (c.type === 'fin_b') return s('memo') || jaEn('銀行の明細', 'Bank line');
  return c.type === 'fin_t' ? s('desc') || jaEn('定期の支出', 'Recurring cost') : s('desc') || s('cat') || jaEn('（メモなし）', '(no memo)');
}

/** A change's fields in words (FieldDiff: the desk's labels and values). */
export const fieldDiffs = (c: Change, names: Names): FieldDiff[] =>
  c.fields.map(([k, x, y]) => ({ k, label: fieldLabel(k), was: c.kind === 'add' ? null : fieldValue(k, x, names), now: fieldValue(k, y, names) }));

const KIND_JA: Record<ChangeKind, string> = { add: '追加', edit: '', del: '削除', restore: '元に戻す' };
const KIND_EN: Record<ChangeKind, string> = { add: 'added', edit: '', del: 'deleted', restore: 'restored' };
const kindWord = (k: ChangeKind): string => jaEn(KIND_JA, KIND_EN)[k];

/** A change in one line, 何を: 「スーパー ¥3,200 → ¥3,400」 (the amount needs no label), 「カフェ カテゴリー Dining →
 *  Groceries、支払った人 ウェイ → うめ」, 「スーパー 追加 ¥3,200」, 「スーパー 削除」. */
export function changeLine(c: Change, names: Names): string {
  const subject = subjectOf(c);
  if (c.kind === 'add') return `${subject} ${kindWord('add')}${c.type === 'fin_e' && typeof c.after.amt === 'number' ? ` ${fieldValue('amt', c.after.amt, names)}` : ''}`;
  const parts = fieldDiffs(c, names).filter((f) => f.k !== 'del').map((f) => `${f.k === 'amt' ? '' : `${f.label} `}${f.was ?? ''} → ${f.now}`);
  return [subject, kindWord(c.kind), parts.join(jaEn('、', ', '))].filter(Boolean).join(' ');
}

/** A group's 何を: 一括変更 n件, 消去 n件 (a range's memos and categories emptied), 取り消し (a ⌘Z: its line when one), 取り込み n件 (the
 *  desk's), or the one change's line. */
export function groupLine(grp: Group, names: Names): string {
  const n = grp.rows.length;
  switch (grp.kind) {
    case 'bulk': return jaEn(`一括変更 ${n}件`, `Bulk change (${n})`);
    case 'clear': return jaEn(`消去 ${n}件`, `Cleared (${n})`);
    case 'import': {
      // (an import's entries; its bank lines said apart)
      const x = grp.rows.filter((c) => c.type === 'fin_b').length, e = n - x;
      return jaEn(`取り込み ${e}件${x ? `・明細 ${x}件` : ''}`, `Import ${e}${x ? ` · ${x} bank lines` : ''}`);
    }
    case 'undo': return n === 1 ? `${jaEn('取り消し', 'Undo')}: ${changeLine(grp.rows[0], names)}` : jaEn(`取り消し ${n}件`, `Undo (${n})`);
    case 'single': return changeLine(grp.rows[0], names);
  }
}

/** Desk only (English, as it is): what a group moved the balance by, in the desk's balance words (labels.ts balanceLine,
 *  money's direction never in a hue): "Balance: うめ owes ウェイ ¥200"; '' for none. */
export const netText = (net: number, names: Names): string =>
  net ? `Balance: ${net > 0 ? `${names.B} owes ${names.A}` : `${names.A} owes ${names.B}`} ${formatYen(Math.abs(net))}` : '';

// ---------------------------------------------------------------- the feed

/** The rows read so far (newest first), the cursor past them, whether all are. */
export interface Feed { rows: FinLogRow[]; next?: number; done: boolean }
export const FEED_START: Feed = { rows: [], done: false };

/** What a feed shows: a change kept by the filter, inside a window of time (a month: `since` its start, where the read
 *  stops; `until` the next's). */
export interface FeedFilter { keep?: (c: Change) => boolean; since?: string; until?: string }

/** The feed's groups as shown: its kept changes grouped, the last held back while more may belong to it. */
export function feedGroups(feed: Feed, f: FeedFilter = {}): Group[] {
  const changes = feed.rows.map(changeOf).filter((c): c is Change => !!c && (!f.since || c.at >= f.since) && (!f.until || c.at < f.until) && (!f.keep || f.keep(c)));
  const groups = groupsOf(changes);
  return feed.done ? groups : groups.slice(0, -1);
}

/** The feed read on till it shows `want` groups (or all is read; at most READS_MAX pages an ask). A refusal leaves what
 *  was read, with the error. */
export async function readFeed(feed: Feed, read: LogRead, want: number, f: FeedFilter = {}, reads = READS_MAX): Promise<Feed & { error?: string }> {
  let cur = feed;
  for (let i = 0; i < reads && !cur.done && feedGroups(cur, f).length < want; i++) {
    const r = await read(cur.next);
    if ('error' in r) return { ...cur, error: r.error };
    const rows = [...cur.rows, ...r.rows];
    const last = r.rows.at(-1);
    // (newest first: a row older than the window ends it; a filtered page may come short, even empty, with a `next`)
    cur = { rows, next: r.next, done: r.next === undefined || (!!f.since && !!last && last[1] < f.since) };
  }
  return cur;
}

/** An export's waits on the record's `busy` (FINLOG_PER_MINUTE reads a minute from a key): this long, this many times. */
const BUSY_WAIT_MS = 15_000;
const BUSY_TRIES = 8;

/** The whole filtered feed (the export): a long history waits out its `busy` and reads on (`onwait`: the rows read so
 *  far). Null once `signal` aborts (the tab left): no read after it. */
export async function readWhole(read: LogRead, f: FeedFilter, signal: AbortSignal, onwait: (rows: number) => void): Promise<(Feed & { error?: string }) | null> {
  let got: Feed = FEED_START, error: string | undefined;
  for (let tries = 0; ; ) {
    ({ error, ...got } = await readFeed(got, read, Infinity, f, 1000));
    if (signal.aborted) return null;
    if (error !== 'busy' || ++tries > BUSY_TRIES) return error ? { ...got, error } : got;
    onwait(got.rows.length);
    await new Promise<void>((ok) => {
      const t = setTimeout(ok, BUSY_WAIT_MS);
      signal.addEventListener('abort', () => (clearTimeout(t), ok()), { once: true });
    });
    if (signal.aborted) return null;
  }
}

/** A month's window (Tokyo): its first instant and the next month's, as ISO times the rows' `at` compare with. */
export function monthWindow(month: string): { since: string; until: string } {
  const [y, m] = month.split('-').map(Number);
  const iso = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1) - ZONE_OFFSET_MS).toISOString();
  return { since: iso(y, m), until: m === 12 ? iso(y + 1, 1) : iso(y, m + 1) };
}

// ---------------------------------------------------------------- the export

const HEAD = ['When', 'Who', 'Batch', 'Kind', 'ID', 'Subject', 'Change', 'Balance effect (A side)', 'Group'];
const TYPE_WORD: Record<FinType, string> = { fin_e: 'Entry', fin_t: 'Recurring', fin_c: 'Settings', fin_b: 'Bank line', fin_r: 'Import rules' };

/** Desk only (English, as it is): the history as a table (exportRows.ts toCsv makes it CSV, formula-safe), one row a
 *  change, newest first. */
export function historyTable(groups: readonly Group[], names: Names): Cell[][] {
  const rows: Cell[][] = [HEAD];
  for (const grp of groups) {
    const head = grp.kind === 'single' ? '' : groupLine(grp, names);
    for (const c of grp.rows) {
      const what = kindWord(c.kind);
      const diffs = fieldDiffs(c, names).filter((f) => f.k !== 'del').map((f) => `${f.label}: ${f.was === null ? '' : `${f.was} → `}${f.now}`);
      rows.push([whenText(c.at, true), whoName(c.who, names), head, TYPE_WORD[c.type], c.id, subjectOf(c), [what, ...diffs].filter(Boolean).join(' / '), c.net, c.g ?? '']);
    }
  }
  return rows;
}
