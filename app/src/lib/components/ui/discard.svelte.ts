// A sheet's half-filled forms (docs/design.md "Navigation"): every way a sheet closes (✕, ‹, the backdrop, Esc, a swipe
// down) asks first while a form in it holds input not saved: 「入力した内容を破棄しますか？」 [編集を続ける] [破棄する] (ui/Sheet).
// A form inside the sheet registers how it knows (`guardForm`); a level that throws its draft away on ‹ asks through
// `askDiscard` (the sheet's own question). A form that is its own sheet passes Sheet's `dirty` instead. NavBar's ✕ goes
// through `navGuard` (the same ask, once: a guard inside a guard, or an ask once 破棄する was given, runs at once).
import { getContext, setContext } from 'svelte';

interface Discard {
  /** Register a form's "anything unsaved?" (the returned function unregisters it). */
  form(dirty: () => boolean): () => void;
  /** Ask, then `run` on 破棄する. */
  ask(run: () => void): void;
  /** `run` at once when nothing is unsaved, else after 破棄する. */
  guard(run: () => void): void;
}
const KEY = Symbol('discard');

/** In Sheet's setup: its forms and question, for what's inside it. */
export const provideDiscard = (d: Discard): Discard => setContext(KEY, d);

/** In a form's setup (inside a Sheet): `dirty` is read on every close of that sheet, while the form is mounted. */
export function guardForm(dirty: () => boolean): void {
  const d = getContext<Discard | undefined>(KEY);
  if (d) $effect(() => d.form(dirty));
}

/** In a component's setup (inside a Sheet): ask before `run` (no sheet around it: `run` at once). */
export function askDiscard(): (run: () => void) => void {
  const d = getContext<Discard | undefined>(KEY);
  return (run) => (d ? d.ask(run) : run());
}

/** In a component's setup (NavBar's ✕): `run` once the sheet round it has nothing unsaved, or after 破棄する (none: at once). */
export function navGuard(): (run: () => void) => void {
  const d = getContext<Discard | undefined>(KEY);
  return (run) => (d ? d.guard(run) : run());
}
