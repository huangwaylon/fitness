// The money's one text fold (docs/finance.md "The record"): what the desk's search, a bank memo's merchant key and a
// tool's memo patterns compare. Pure and dependency-free.

const SMALL = 'ァィゥェォャュョッヮヵヶ', BIG = 'アイウエオヤユヨツワカケ';
const DASHES = /[‐‑‒–—―−ー－-]/g;
/** Spaces and the punctuation a shop's name is written with or without (foldKey). */
const DROP = /[\s・･/,、。()（）＊*'’"`&＆.#%$@!?:;~_+=]/g;

/**
 * A text folded to compare: NFKC (full-width as half-width), lower case, hiragana as katakana, small kana full size,
 * every dash-like mark one `-` (folded, not dropped: オーケー stays apart from オケ), grouping commas and the yen sign
 * dropped (`¥1,480` finds 1480), each run of blank space one space, trimmed. The words stay apart (a search splits on
 * the spaces). Idempotent.
 */
export function fold(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC').toLowerCase()) {
    const c = ch.codePointAt(0)!;
    const kata = c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
    const i = SMALL.indexOf(kata);
    out += i >= 0 ? BIG[i] : kata;
  }
  return out.replace(DASHES, '-').replace(/(?<=\d),(?=\d{3})|¥/g, '').replace(/\s+/gu, ' ').trim();
}

/** A text folded with no spaces or punctuation left (a shop's name written `OK STORE`, `ok-store.` or `Ok Store` alike,
 *  but its dashes kept): the key two texts are the same name by. */
export const foldKey = (text: string): string => fold(text).replace(DROP, '');
