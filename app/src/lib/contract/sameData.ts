// Whether two slot datas (or any JSON values) say the same: THE comparison of the money's records, as the record
// keeps them (JSON): objects' keys in any order, a key holding `undefined` the same as none (JSON drops it), arrays
// in order. The desk's ⌘Z and stale previews (desk/batches.ts), the bank import's "unchanged" (lib/finance/import/), the
// history's fields (history.ts), the relay's log and check (relay/src/finance.ts), the sources tool. Pure.

export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameData(x, b[i]));
  }
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  let n = 0;
  for (const k in x) {
    if (x[k] === undefined) continue;
    if (!Object.hasOwn(y, k) || !sameData(x[k], y[k])) return false;
    n++;
  }
  for (const k in y) if (y[k] !== undefined) n--;
  return n === 0;
}
