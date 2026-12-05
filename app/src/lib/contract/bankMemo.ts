// A bank line's memo (docs/finance.md "The record"): stored as the bank prints it (NFKC, one clean line), and what is
// read from it, never stored: the shop's name, the Visa debit's approval number (`ref`) and the merchant key (the
// same shop's lines alike across exports). THE one place for these rules: the desk's import and the relay's tools.
// Pure.
import { FIN_DESC } from './finance.ts';
import { foldKey } from './fold.ts';
import { cleanLine } from './text.ts';

/** A memo as a line keeps it: the 摘要 (and 参考情報) as printed, NFKC, one clean line of FIN_DESC at most. */
export const bankMemo = (raw: string): string => cleanLine(raw.normalize('NFKC'), FIN_DESC);

/** The Visa debit's prefix (NFKC): the card's tag, a number, then the approval number (absent on some lines). */
const VISA = /^Visa\s*デビット\s*(\d+)\s*(\d*)\s*/i;
/** Dates a memo may carry (2026/11/03, 11.3, 2026年11月3日) and digits: never part of a merchant. */
const DATES = /\d{1,4}[/年.-]\d{1,2}([/月.-]\d{1,2}日?)?/g;

export interface MemoParts {
  /** The shop as the memo names it: without the Visa prefix. */
  shop: string;
  /** The Visa debit's approval number, or null. */
  ref: string | null;
  /** The shop folded, without dates, digits or punctuation ('' for a memo of digits alone). */
  merchant: string;
}

/** A memo's parts (a stored line's memo, or a raw 摘要: NFKC first). */
export function memoParts(memo: string): MemoParts {
  const s = memo.normalize('NFKC').trim();
  const m = VISA.exec(s);
  const shop = m ? s.slice(m[0].length).trim() : s;
  return { shop, ref: m?.[2] || null, merchant: foldKey(shop.replace(DATES, '').replace(/\d+/g, '')) };
}

/** A memo's merchant key (memoParts). */
export const merchantKey = (memo: string): string => memoParts(memo).merchant;
