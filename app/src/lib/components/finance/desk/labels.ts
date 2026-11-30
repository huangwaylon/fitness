// The desk's words for the money (kanji chrome): the balance as a sentence, a field's name and value as the 履歴 and
// the bulk preview show them. Pure.
import { FIN_BP, type FinEntry } from '#lib/contract/finance.ts';
import { formatYen } from '#lib/finance/money.ts';
import { shareFor } from '#lib/finance/split.ts';
import type { PersonId } from '#lib/types.ts';

/** The balance (A's side) as a sentence: 「うめがウェイに ¥1,200」 (who owes whom), or 精算ずみ. */
export function balanceLine(net: number, names: Record<PersonId, string>): string {
  if (net === 0) return '精算ずみ';
  return net > 0 ? `${names.B}が${names.A}に ${formatYen(net)}` : `${names.A}が${names.B}に ${formatYen(-net)}`;
}

const LABEL: Record<string, string> = { d: '日付', desc: 'メモ', cat: 'カテゴリー', payer: '支払った人', ps: '分担', amt: '金額', k: '種別', del: '状態', bal: '残高', imp: '取り込み',
  months: '月', day: '日', from: '開始', to: '終了', cats: 'カテゴリー', split: '既定の分担', notes: 'よく使うメモ', rules: '取り込みルール' };
export const fieldLabel = (k: string): string => LABEL[k] ?? k;

/** A field's value for a person to read ('—' for none). `ps` the payer's share; a share exact (33.33%, never rounded). */
export function fieldValue(k: string, v: unknown, names: Record<PersonId, string>): string {
  if (v === null || v === undefined || v === '') return k === 'del' ? '有効' : k === 'to' ? 'なし' : k === 'amt' ? '金額は変動' : '—';
  switch (k) {
    case 'payer': return names[v as PersonId] ?? String(v);
    case 'amt': return typeof v === 'number' ? formatYen(v) : String(v);
    case 'ps': return typeof v === 'number' ? `支払った人 ${v / 100}%` : String(v);
    case 'k': return v === 's' ? '精算' : '支出';
    case 'del': return '削除';
    // (the import rules: how many, never their patterns in a line)
    case 'rules': return Array.isArray(v) ? `${v.length}件` : String(v);
    case 'months': return Array.isArray(v) && v.length ? v.map((m) => `${m}月`).join('・') : '毎月';
    case 'split': {
      const s = v as Record<PersonId, number>;
      return `${names.A} ${s.A / 100}% · ${names.B} ${s.B / 100}%`;
    }
    default: return Array.isArray(v) ? v.join('・') : String(v);
  }
}

/** An entry's words in a list or a status line: its date and memo. */
export const entryTitle = (e: Pick<FinEntry, 'd' | 'desc'>): string => `${e.d} ${e.desc || '（メモなし）'}`;

/** A's share of an entry as the table shows it, `60 : 40` (A : B), exact (`33.33 : 66.67`). */
export const abText = (e: Pick<FinEntry, 'payer' | 'ps'>): string => {
  const a = shareFor(e, 'A');
  return `${a / 100} : ${(FIN_BP - a) / 100}`;
};

/** The payer's share (basis points) for A's share `aBp`: the desk's A-side boxes written as the record keeps it. */
export const psFromA = (payer: PersonId, aBp: number): number => shareFor({ payer: 'A', ps: aBp }, payer);
