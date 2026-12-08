// A bank line's memo (docs/finance.md "The record"): stored as the bank prints it (NFKC, one clean line: the 摘要, then
// ` · ` and the 参考情報 when the statement prints one), and what is read from it, never stored: the shop's name, the
// Visa debit's approval number (`ref`), the flags the bank wraps a shop in (`/NFC`: paid by contactless; `ラクテンペイ`:
// through Rakuten Pay), the merchant key (the same shop's lines alike across exports) and an entry's default memo.
// THE one place for these rules: the desk's import and Bank tab, the relay's tools. Pure.
//
// The shapes (ソニー銀行's FutsuRireki.csv, after NFKC; the Visa prefix's gaps are U+3000 or runs of spaces):
//   Visaデビット 01 123456 <shop>        a debit (the approval number: exactly 6 digits)
//   Visaデビット 01 <shop>               the same, no approval number (a shop's own leading digits stay its own)
//   …<shop>/NFC                          paid by contactless
//   ラクテンペイ <shop>                   paid through Rakuten Pay
//   anything else (振込 …, 給与振込 …, ATM, interest) kept as printed.
// The shop's name is the card network's (romanized, AMAZON.CO.JP) for the first days, then Sony's rewrite (Japanese):
// a re-import's renames (BankImport.svelte, lib/finance/import/prepare.ts `rename`).
import { FIN_DESC } from './finance.ts';
import { foldKey } from './fold.ts';
import { cleanLine } from './text.ts';

/** Between a memo's 摘要 and its 参考情報 (stored). */
const INFO = ' · ';

/** A memo as a line keeps it: the 摘要 as printed and the 参考情報 (when any) after ` · `, NFKC, one clean line of
 *  FIN_DESC at most. */
export function bankMemo(raw: string, info = ''): string {
  const m = cleanLine(raw.normalize('NFKC'), FIN_DESC), i = cleanLine(info.normalize('NFKC'), FIN_DESC);
  return cleanLine(m && i ? `${m}${INFO}${i}` : m || i, FIN_DESC);
}

/** The Visa debit's prefix: the card's tag, two digits, then the approval number when printed (6 digits and a gap:
 *  never a shop's own leading digits). */
const VISA = /^Visa\s*デビット\s*\d{2}(?:\s+(\d{6}))?(?:\s+|$)/i;
/** Paid by contactless (a trailing tag). */
const NFC = /\s*\/\s*NFC$/i;
/** Paid through Rakuten Pay (a leading tag). */
const RAKUTEN = /^ラクテンペイ(?:\s+|$)/;
/** Dates a memo may carry (2026/11/03, 11.3, 2026年11月3日) and digits: never part of a merchant. */
const DATES = /\d{1,4}[/年.-]\d{1,2}([/月.-]\d{1,2}日?)?/g;

export interface MemoParts {
  /** The shop as the memo names it: without the Visa prefix, `/NFC` or ラクテンペイ (a memo of another shape: as
   *  printed). */
  shop: string;
  /** The Visa debit's approval number, or null. */
  ref: string | null;
  /** Paid by contactless (`/NFC`). */
  nfc: boolean;
  /** Paid through a service the bank names (ラクテンペイ), or null. */
  via: 'rakuten-pay' | null;
  /** The 参考情報 ('' none). */
  info: string;
  /** The shop folded, without dates, digits or punctuation ('' for a memo of digits alone). */
  merchant: string;
}

/** A memo's parts (a stored line's memo, or a raw 摘要: NFKC first). */
export function memoParts(memo: string): MemoParts {
  const all = memo.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  const at = all.indexOf(INFO);
  let s = at < 0 ? all : all.slice(0, at);
  const info = at < 0 ? '' : all.slice(at + INFO.length).trim();
  const visa = VISA.exec(s);
  if (visa) s = s.slice(visa[0].length);
  const nfc = NFC.test(s);
  if (nfc) s = s.replace(NFC, '');
  const rakuten = RAKUTEN.exec(s);
  if (rakuten) s = s.slice(rakuten[0].length);
  const shop = s.trim();
  return { shop, ref: visa?.[1] ?? null, nfc, via: rakuten ? 'rakuten-pay' : null, info, merchant: foldKey(shop.replace(DATES, '').replace(/\d+/g, '')) };
}

/** A memo's merchant key (memoParts). */
export const merchantKey = (memo: string): string => memoParts(memo).merchant;

/** An entry's memo from its line's (a new entry's default; the Bank tab's Memo): the shop, and ` · ` the 参考情報 when
 *  any (a memo with no shop left: as stored). */
export function memoDesc(memo: string): string {
  const { shop, info } = memoParts(memo);
  return cleanLine(shop ? (info ? `${shop}${INFO}${info}` : shop) : memo, FIN_DESC);
}
