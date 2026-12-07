// THE balance chain of a bank statement (docs/finance.md "The desk's import"): each line's balance is the one before
// plus its yen, the file's first line follows on from the stored line just before it (no day cap: a quiet fortnight
// is no break) and its last leads into the stored line just after (`tail`). The desk's import (lib/finance/import/)
// and the sources tool (relay/scripts/fin/plan.ts) alike. Pure.

/** `ok` (each balance follows, onto the stored line before and into the one after), `none` (no balances), `broken` (a
 *  line doesn't follow: nothing from it on), `tail` (the file's last balance doesn't lead into the next stored line:
 *  lines changed or never imported between). Missing lines are marked only when `ok` or `none`. */
export type Chain = 'ok' | 'none' | 'broken' | 'tail';
export interface ChainLine { d: string; yen: number; bal: number | null; row?: number }
/** The chain, the first line that breaks it (-1 none) and why, in words ('' none). */
export interface ChainOf { chain: Chain; at: number; why: string }

/** The stored lines of the day nearest the file (`last`: the latest day before it; `first`: the earliest after), and
 *  of those the chain's end facing the file (a line the day's others don't follow on from, or onto): any of the day's
 *  when the balances don't tell. */
function edgeOf(xs: readonly ChainLine[], side: 'first' | 'last'): ChainLine[] {
  if (!xs.length) return [];
  const day = xs.reduce((a, b) => (side === 'last' ? (b.d > a ? b.d : a) : b.d < a ? b.d : a), xs[0].d);
  const same = xs.filter((s) => s.d === day);
  const end = same.filter((c) => !same.some((o) => o !== c && o.bal !== null && c.bal !== null && (side === 'last' ? c.bal + o.yen === o.bal : o.bal + c.yen === c.bal)));
  return end.length === 1 ? end : same;
}

/**
 * A file's chain: its readable lines oldest first (`lines`), against the account's stored lines the file doesn't hold
 * (`stored`; none: the file alone). `balance` false (the format prints none) or no balance in the file: `none`.
 * `wholeDays`: the file holds every line of its first and last days, so the stored lines it chains onto are of the days
 * outside it.
 */
export function chainOf(lines: readonly ChainLine[], stored: readonly ChainLine[], o: { balance: boolean; wholeDays: boolean }): ChainOf {
  if (!lines.length || !o.balance || lines.every((l) => l.bal === null)) return { chain: 'none', at: -1, why: '' };
  let brk = -1;
  for (let i = 0; i < lines.length && brk < 0; i++) {
    const c = lines[i], p = lines[i - 1];
    if (c.bal === null || (p && (p.bal === null || p.bal + c.yen !== c.bal))) brk = i;
  }
  const first = lines[0], last = lines.at(-1)!;
  const before = edgeOf(stored.filter((s) => (o.wholeDays ? s.d < first.d : s.d <= first.d)), 'last');
  if (brk !== 0 && before.length && !before.some((s) => s.bal === null || s.bal + first.yen === first.bal)) brk = 0;
  if (brk >= 0) {
    const why = brk === 0 && first.bal !== null
      ? `The first line’s balance doesn’t follow on from the stored line of ${before[0].d}: lines missing between, or changed. Nothing from here is imported.`
      : `The balance doesn’t follow on from the line before (row ${lines[brk].row ?? brk + 1}): a line missing or changed. Nothing from here is imported.`;
    return { chain: 'broken', at: brk, why };
  }
  const after = edgeOf(stored.filter((s) => (o.wholeDays ? s.d > last.d : s.d >= last.d)), 'first');
  if (after.length && !after.some((s) => s.bal === null || last.bal! + s.yen === s.bal))
    return { chain: 'tail', at: -1, why: `The last line’s balance doesn’t lead into the stored line of ${after[0].d}: lines changed or never imported between. Nothing is marked missing.` };
  return { chain: 'ok', at: -1, why: '' };
}
