// The desk's import rules (contract/finance.ts FinRule, kept on the config: members only, never in the repo): which
// statement rows are whose and what. Ordered, first match wins; a rule matches when the row's text contains its
// pattern, both folded the same way (`loose`: width, case, hiragana as katakana, small kana as full size, every dash
// one, spaces and punctuation gone: a bank writes one shop several ways), and the amount is within its range when it
// has one. What matches nothing is a shared 未分類 at the default share, flagged (the old bank script's rule). Pure.
import { FIN_BP, type FinRule } from '#lib/contract/finance.ts';
import type { PersonId } from '#lib/types.ts';

const SMALL = 'ァィゥェォャュョッヮヵヶ', BIG = 'アイウエオヤユヨツワカケ';
const DASHES = /[‐‑‒–—―−ー－-]/g;
const DROP = /[\s・･/,、。()（）＊*'’"`&＆.]/g;

/** A text folded to compare (both a pattern and a row's): NFKC, upper case, hiragana as katakana, small kana full
 *  size, every dash-like mark one `-` (folded, not dropped: オーケー stays apart from オケ), spaces and punctuation
 *  gone. */
export function loose(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC').toUpperCase()) {
    const c = ch.codePointAt(0)!;
    const kata = c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
    const i = SMALL.indexOf(kata);
    out += i >= 0 ? BIG[i] : kata;
  }
  return out.replace(DASHES, '-').replace(DROP, '');
}

/** The first rule (index) matching a row's text and amount, or -1. `text` the row's memo and note; `amt` null
 *  (unreadable) never meets a range; `folded` the rules' patterns already `loose` (a staging folds them once, not per
 *  row). */
export function matchRule(rules: readonly FinRule[], text: string, amt: number | null, folded: readonly string[] = rules.map((r) => loose(r.p))): number {
  const t = loose(text);
  return rules.findIndex((r, i) => {
    const p = folded[i];
    if (!p || !t.includes(p)) return false;
    if (r.min !== undefined && (amt === null || amt < r.min)) return false;
    return !(r.max !== undefined && (amt === null || amt > r.max));
  });
}

/** What a rule makes of a statement's debit: its kind (`skip`: not the two's money), payer, the payer's share and the
 *  category. `payer` the statement's person, `share` the import's default shared share for a payer. */
export function ruleOutcome(r: FinRule | undefined, payer: PersonId, share: (p: PersonId) => number): { kind: 'x' | 's' | 'skip'; payer: PersonId; ps: number; cat: string } {
  const who = r?.payer ?? payer;
  if (!r) return { kind: 'x', payer: who, ps: share(who), cat: '' };
  switch (r.m) {
    case 'own': return { kind: 'x', payer: who, ps: FIN_BP, cat: r.cat ?? '' };
    case 'share': return { kind: 'x', payer: who, ps: r.ps ?? share(who), cat: r.cat ?? '' };
    case 'settle': return { kind: 's', payer: who, ps: 0, cat: '' };
    case 'skip': return { kind: 'skip', payer: who, ps: share(who), cat: r.cat ?? '' };
  }
}

/** A rule's mode in words (the rules' list, a row's reason). */
export const RULE_MODE: Record<FinRule['m'], string> = { own: '自分の分（100%）', share: '共有', settle: '精算', skip: 'スキップ' };
