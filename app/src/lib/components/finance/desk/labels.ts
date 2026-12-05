// The money's words: the desk's (English) and the 履歴's fields, which both views show (the phone's in Japanese:
// ../lang.ts): the balance as a sentence, a field's name and value as the 履歴 and the bulk preview show them. Pure.
import { FIN_BP, type FinEntry } from '#lib/contract/finance.ts';
import { formatYen } from '#lib/finance/money.ts';
import { shareFor } from '#lib/finance/split.ts';
import type { PersonId } from '#lib/types.ts';
import { jaEn } from '../lang.ts';

/** The balance (A's side) as the desk says it: "うめ owes ウェイ ¥1,200" (who owes whom), or "All settled up". */
export function balanceLine(net: number, names: Record<PersonId, string>): string {
  if (net === 0) return 'All settled up';
  return net > 0 ? `${names.B} owes ${names.A} ${formatYen(net)}` : `${names.A} owes ${names.B} ${formatYen(-net)}`;
}

/** Each field's name (`imp`, `rules`: retired fields, named for the history's rows from before the rebuild). */
const LABEL_JA: Record<string, string> = { d: '日付', desc: 'メモ', cat: 'カテゴリー', payer: '支払った人', ps: '分担', amt: '金額', k: '種別', del: '状態', bal: '残高', imp: '取り込み', id: 'ID',
  yen: '金額', memo: '摘要', x: '記録', v: '区分', gone: '明細から消えた', note: 'ノート', acct: '口座',
  months: '月', day: '日', from: '開始', to: '終了', cats: 'カテゴリー', split: '既定の分担', notes: 'よく使うメモ', rules: '取り込みルール' };
const LABEL_EN: Record<string, string> = { d: 'Date', desc: 'Memo', cat: 'Category', payer: 'Paid by', ps: 'Split', amt: 'Amount', k: 'Type', del: 'Status', bal: 'Balance', imp: 'Import', id: 'ID',
  yen: 'Amount', memo: 'Memo', x: 'Entry', v: 'Kept as', gone: 'Gone from the statement', note: 'Note', acct: 'Account',
  months: 'Months', day: 'Day', from: 'Starts', to: 'Ends', cats: 'Categories', split: 'Default split', notes: 'Frequent memos', rules: 'Import rules' };
export const fieldLabel = (k: string): string => jaEn(LABEL_JA, LABEL_EN)[k] ?? k;

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A month's short name (1…12): 3月, Mar. */
export const monthWord = (m: number): string => jaEn(`${m}月`, MONTH_EN[m - 1] ?? String(m));

/** A field's value for a person to read ('—' for none). `ps` the payer's share (the desk's `payer : other`, 70 : 30); a
 *  share exact (33.33%, never rounded). */
export function fieldValue(k: string, v: unknown, names: Record<PersonId, string>): string {
  if (v === null || v === undefined || v === '') return k === 'del' ? jaEn('有効', 'Active') : k === 'to' ? jaEn('なし', 'None') : k === 'amt' ? jaEn('金額は変動', 'Varies') : '—';
  switch (k) {
    case 'payer': return names[v as PersonId] ?? String(v);
    case 'amt':
    case 'yen':
    case 'bal': return typeof v === 'number' ? formatYen(v) : String(v);
    // (a bank line's decision: personal, not spending)
    case 'v': return v === 'p' ? jaEn('個人', 'Personal') : jaEn('支出でない', 'Not spending');
    case 'gone': return jaEn('消えた', 'Gone');
    case 'ps': return typeof v === 'number' ? jaEn(`支払った人 ${v / 100}%`, splitText(v)) : String(v);
    case 'k': return v === 's' ? jaEn('精算', 'Settlement') : jaEn('支出', 'Expense');
    case 'del': return jaEn('削除', 'Deleted');
    // (the retired import rules, still in the config's fin_log rows before the rebuild: how many, never their patterns)
    case 'rules': return Array.isArray(v) ? jaEn(`${v.length}件`, `${v.length}`) : String(v);
    case 'months': return Array.isArray(v) && v.length ? v.map((m) => monthWord(Number(m))).join(jaEn('・', ' · ')) : jaEn('毎月', 'Every month');
    case 'split': {
      const s = v as Record<PersonId, number>;
      return `${names.A} ${s.A / 100}% · ${names.B} ${s.B / 100}%`;
    }
    default: return Array.isArray(v) ? v.join(jaEn('・', ' · ')) : String(v);
  }
}

/** An entry's words in the desk's lists and status line: its date and memo. */
export const entryTitle = (e: Pick<FinEntry, 'd' | 'desc'>): string => `${e.d} ${e.desc || '(no memo)'}`;

/** A payer's share (basis points) as the desk writes every split, `payer : other`: `70 : 30`, exact (`33.33 : 66.67`). */
export const splitText = (ps: number): string => `${ps / 100} : ${(FIN_BP - ps) / 100}`;

/** The payer's share (basis points) for A's share `aBp` (an import file's A-side column).  */
export const psFromA = (payer: PersonId, aBp: number): number => shareFor({ payer: 'A', ps: aBp }, payer);
