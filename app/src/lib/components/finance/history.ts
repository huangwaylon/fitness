// お金's change history (docs/finance.md "History"), the desk's 変更履歴 tab and 履歴 drawer and the phone's 変更履歴
// sheet alike: the record's `finlog` rows read as changes (each field before → after in the desk's words, a no-op row
// dropped), grouped by batch (`g`: a desk bulk change, a ⌘Z, an import), each group named (一括変更 n件 /
// 元に戻す / 移行 n件 / 取り込み n件 / the one change's line) with what it moved the balance by; the feed paged a group-count at a time
// over finlog's pages; the CSV export's table. Pure (the reads injected).
import { finEntryOf, finNet, FINLOG_PAGE_MAX, type FinLogQuery, type FinLogRow } from '#lib/contract/finance.ts';
import { isFinType, type FinType } from '#lib/contract/finSlot.ts';
import { clockAt, localDateAt } from '#lib/contract/tokyo.ts';
import { formatYen } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { fieldLabel, fieldValue } from './desk/labels.ts';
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
  /** The fields that changed (never `id` or the import's mark; `del` only when it flips, never a delete's new time). */
  fields: [string, unknown, unknown][];
  /** What it moved the all-time balance by (A's side, yen; 0 but for entries). */
  net: number;
}

type GroupKind = 'bulk' | 'undo' | 'moved' | 'import' | 'single';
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
/** The balance an entry's data adds (A's side): 0 for a deleted or unreadable one. */
const netOf = (d: Data | null): number => {
  const e = d && finEntryOf(d, { imp: true });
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
    .filter((k) => !skip.includes(k) && JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null))
    .map((k) => [k, before?.[k] ?? null, after[k] ?? null]);
}

/** A finlog row as a change; null for a no-op (nothing but a delete's time or the import's mark moved) or a row not
 *  readable. */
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

/** A ⌘Z's batch id (desk/DeskApp undo: newId('dku')). */
const UNDO_ID = /^dku/;
/** The desk's 取り込み's batch ids (desk/importStage.ts importBatches: newId('dki')). */
const IMPORT_ID = /^dki/;

/** Changes (newest first) grouped: the consecutive ones of one batch (`g`) one group; a change of none its own. */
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
  // (who `imp`: the admin's import, the 11-28 carry-over's `sync-…` run among them, whatever its g: 移行)
  for (const grp of out) {
    grp.kind = grp.who === 'imp' ? 'moved' : !grp.g ? 'single' : UNDO_ID.test(grp.g) ? 'undo' : IMPORT_ID.test(grp.g) ? 'import' : grp.rows.length > 1 ? 'bulk' : 'single';
  }
  return out;
}

/** Who made it, in words: the member's name, 移行 for the admin's import (`imp`). */
export const whoName = (who: string, names: Names): string => (who === 'A' || who === 'B' ? names[who] : who === 'imp' ? '移行' : who);

/** When (Tokyo): `11/28 21:04`; `full`: `2026/11/28 21:04`. */
export function whenText(at: string, full = false): string {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return at;
  const [y, m, d] = localDateAt(ms).split('-');
  return `${full ? `${y}/${m}/${d}` : `${Number(m)}/${Number(d)}`} ${clockAt(ms)}`;
}

/** What a change is about: an entry's memo (else its category, else （メモなし）), a cost's name, 設定. */
export function subjectOf(c: Pick<Change, 'type' | 'after'>): string {
  if (c.type === 'fin_c') return '設定';
  const s = (k: string) => (typeof c.after[k] === 'string' ? (c.after[k] as string) : '');
  return c.type === 'fin_t' ? s('desc') || '定期の支出' : s('desc') || s('cat') || '（メモなし）';
}

/** A change's fields in words (FieldDiff: the desk's labels and values). */
export const fieldDiffs = (c: Change, names: Names): FieldDiff[] =>
  c.fields.map(([k, x, y]) => ({ k, label: fieldLabel(k), was: c.kind === 'add' ? null : fieldValue(k, x, names), now: fieldValue(k, y, names) }));

const KIND_WORD: Record<ChangeKind, string> = { add: '追加', edit: '', del: '削除', restore: '元に戻す' };

/** A change in one line, 何を: 「スーパー ¥3,200 → ¥3,400」 (the amount needs no label), 「カフェ カテゴリー Dining →
 *  Groceries、支払った人 ウェイ → うめ」, 「スーパー 追加 ¥3,200」, 「スーパー 削除」. */
export function changeLine(c: Change, names: Names): string {
  const subject = subjectOf(c);
  if (c.kind === 'add') return `${subject} 追加${c.type === 'fin_e' && typeof c.after.amt === 'number' ? ` ${fieldValue('amt', c.after.amt, names)}` : ''}`;
  const parts = fieldDiffs(c, names).filter((f) => f.k !== 'del').map((f) => `${f.k === 'amt' ? '' : `${f.label} `}${f.was ?? ''} → ${f.now}`);
  return [subject, KIND_WORD[c.kind], parts.join('、')].filter(Boolean).join(' ');
}

/** A group's 何を: 一括変更 n件, 取り消し (a ⌘Z: its line when one), 移行 n件 (the admin's import), 取り込み n件 (the desk's), or the
 *  one change's line. */
export function groupLine(grp: Group, names: Names): string {
  const n = grp.rows.length;
  switch (grp.kind) {
    case 'bulk': return `一括変更 ${n}件`;
    case 'moved': return `移行 ${n}件`;
    case 'import': return `取り込み ${n}件`;
    case 'undo': return n === 1 ? `取り消し: ${changeLine(grp.rows[0], names)}` : `取り消し ${n}件`;
    case 'single': return changeLine(grp.rows[0], names);
  }
}

/** What a group moved the balance by, in words (money's direction never in a hue): 「残高 ¥200 ウェイ側へ」; '' for none. */
export const netText = (net: number, names: Names): string => (net ? `残高 ${formatYen(Math.abs(net))} ${net > 0 ? names.A : names.B}側へ` : '');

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

/** A month's window (Tokyo): its first instant and the next month's, as ISO times the rows' `at` compare with. */
export function monthWindow(month: string): { since: string; until: string } {
  const [y, m] = month.split('-').map(Number);
  const iso = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1) - 9 * 3_600_000).toISOString();
  return { since: iso(y, m), until: m === 12 ? iso(y + 1, 1) : iso(y, m + 1) };
}

// ---------------------------------------------------------------- the export

const HEAD = ['日時', '誰', 'まとめ', '対象', 'ID', '内容', '変更', '残高への影響(A側)', 'グループ'];
const TYPE_WORD: Record<FinType, string> = { fin_e: '支出', fin_t: '定期', fin_c: '設定' };

/** The history as a table (exportRows.ts toCsv makes it CSV, formula-safe): one row a change, newest first. */
export function historyTable(groups: readonly Group[], names: Names): Cell[][] {
  const rows: Cell[][] = [HEAD];
  for (const grp of groups) {
    const head = grp.kind === 'single' ? '' : groupLine(grp, names);
    for (const c of grp.rows) {
      const what = KIND_WORD[c.kind];
      const diffs = fieldDiffs(c, names).filter((f) => f.k !== 'del').map((f) => `${f.label}: ${f.was === null ? '' : `${f.was} → `}${f.now}`);
      rows.push([whenText(c.at, true), whoName(c.who, names), head, TYPE_WORD[c.type], c.id, subjectOf(c), [what, ...diffs].filter(Boolean).join(' / '), c.net, c.g ?? '']);
    }
  }
  return rows;
}
