// The money's categories come from Settings alone (docs/finance.md "The record"): the categories an op names, and the
// record's write rule over them (relay/src/store.ts finRefusal) and its nightly count (relay/src/finance.ts check).
// A category is set only to one of the config's `cats`; a row's own category, unchanged, stays (Settings may drop one
// a row still has: the row stays editable, and Settings' move puts it right). Pure and dependency-free.
import { isRec } from './guards.ts';

type Rec = Record<string, unknown>;

/** The categories an op's data names ('' none): an entry's, a recurring cost's, a personal bank line's, each import
 *  rule's. Any other type none. */
export function catsNamed(type: string, d: Rec | null): string[] {
  if (!d) return [];
  const one = (v: unknown) => (typeof v === 'string' && v !== '' ? [v] : []);
  if (type === 'fin_e' || type === 'fin_t') return one(d.cat);
  if (type === 'fin_b') return d.v === 'p' ? one(d.cat) : [];
  if (type === 'fin_r') return Array.isArray(d.rules) ? d.rules.flatMap((r) => (isRec(r) ? one(r.cat) : [])) : [];
  return [];
}

/** The first category an op sets that Settings (`cats`) doesn't have and its row (`held`, the slot's data before)
 *  didn't have already, or null: a new row of an unknown category, or a change to one, is refused; an unchanged one is
 *  kept. */
export function unknownCat(type: string, data: Rec, held: Rec | null, cats: readonly string[]): string | null {
  const had = new Set(catsNamed(type, held));
  return catsNamed(type, data).find((c) => !cats.includes(c) && !had.has(c)) ?? null;
}
