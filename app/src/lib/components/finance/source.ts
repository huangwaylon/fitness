// What お金's phone screens read and do (island.svelte.ts, standalone.svelte.ts), and the phone's writes, each said by
// a toast. A delete, a restore, an edit and a cost's writes start from the row as the ledger has it at the write.
import { finClean, type FinEntry, type FinTemplate, type FinType } from '#lib/contract/finance.ts';
import { isFinType } from '#lib/contract/finSlot.ts';
import { randomHex } from '#lib/contract/hex.ts';
import { sameData } from '#lib/contract/sameData.ts';
import type { Ledger } from '#lib/finance/ledger.ts';
import type { PersonId } from '#lib/types.ts';
import { toasts, type ToastOptions } from '#lib/ui-state/toast.svelte.ts';
import { finLang, t } from './lang.svelte.ts';
import type { Names } from './view.ts';

export interface MoneySource {
  /** The member looking (the guest never gets here). */
  readonly me: PersonId;
  readonly names: Names;
  /** Today in Tokyo (`YYYY-MM-DD`; the scene's day in the demo). */
  readonly today: string;
  readonly ledger: Ledger;
  /** The entries an unsent write is on (保存中…). */
  readonly pending: ReadonlySet<string>;
  /** The phone is offline (adds still go: they wait in the queue). */
  readonly offline: boolean;
  /** No copy kept yet and the first read on its way (a first launch): the list says so, not 「まだありません」. */
  readonly loading?: boolean;
  /** Write one op (queued, retried until acked); false when it can't be (no key, the guest). `base`: the slot as this
   *  phone had it when the op was made over it (contract/api.ts FIN_BASE_KEY: refused `stale` if it moved meanwhile). */
  send(type: FinType, data: Record<string, unknown>, base?: Record<string, unknown>): boolean;
  /** Read the record again (the header's ↻). */
  refresh(): Promise<void>;
  /** The oldest add the record refused for its category (/money's, standalone.svelte.ts, which keeps every one): MoneyView
   *  opens its form on it again (takeRefused), to pick one of Settings', then the next. */
  readonly refusedAdd?: FinEntry | null;
  takeRefused?(): FinEntry | null;
}

/** An op of the money's (fin_e, fin_t, …): what お金's queue, its copy and この端末を外す pick out. */
export const isFinOp = (e: { type: string }): boolean => isFinType(e.type);

/** A new id: `prefix` and `len` random hex digits (randomHex: crypto.getRandomValues, there in an insecure dev
 *  context too). */
export const newId = (prefix: string, len = 20): string => prefix + randomHex(Math.ceil(len / 2)).slice(0, len);
/** A new entry's id. */
export const newEntryId = (): string => newId('', 32);
/** A new recurring cost's id. */
export const newTemplateId = (): string => newId('t', 16);

/** An お金 banner: its words in お金's language, read in it (the toast's `lang`, never the island's). */
export const finToast = (key: string, ms = 2600, opts: ToastOptions = {}): void => toasts.show(t(key), ms, { ...opts, lang: finLang.locale });
const say = (ok: boolean, key: string) => finToast(ok ? key : 'fin.toast.failed', 2600, { low: ok });
/** One op sent, its texts cleaned as the record keeps them (finClean): the phone's own copy folds through the
 *  contract's strict check, so an untidy note would vanish from the list until the record's row came back. Its base
 *  goes as the ledger has it: the record cleans it before comparing (contract/finance.ts finBaseStale). */
const send = (src: MoneySource, type: FinType, data: Record<string, unknown>, base?: object): boolean =>
  src.send(type, finClean(type, data), base ? { ...base } : undefined);
const live = (e: FinEntry): FinEntry => {
  const { del: _d, ...rest } = e;
  return rest;
};
/** The entry as the ledger has it now (else as given). */
const entryNow = (src: MoneySource, e: FinEntry): FinEntry => src.ledger.all.get(e.id) ?? e;
/** The recurring cost as the ledger has it now (else as given). */
const tplNow = (src: MoneySource, t: FinTemplate): FinTemplate => src.ledger.templates.find((x) => x.id === t.id) ?? t;

/** The fields `next` changes from `opened`, over `now`: another phone's change to a field this write leaves alone stays. */
const merged = <T extends object>(now: T, opened: T, next: T): T =>
  ({ ...now, ...Object.fromEntries(Object.entries(next).filter(([k, v]) => !sameData(v, opened[k as keyof T]))) });

/** An add (the entry live), or an edit (`opened`: the entry as its form opened): only the fields it changes, over the
 *  entry as the ledger has it now; refused, said, when it was deleted since (an edit never brings it back). */
export function saveEntry(src: MoneySource, e: FinEntry, opened?: FinEntry): void {
  const now = opened && src.ledger.all.get(e.id);
  if (now?.del) return void finToast('fin.toast.entryGone', 2600, { low: true });
  // (over the entry as the ledger has it now: its base)
  say(send(src, 'fin_e', { ...live(now && opened ? merged(now, opened, e) : e) }, now || undefined), opened ? 'fin.toast.saved' : 'fin.toast.added');
}
/** Deleted (`del`): it moves to the month's deleted list. */
export function removeEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', { ...live(entryNow(src, e)), del: Date.now() }, src.ledger.all.get(e.id)), 'fin.toast.deleted');
}
/** Back from the deleted list: `del` cleared. */
export function restoreEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', { ...live(entryNow(src, e)) }, src.ledger.all.get(e.id)), 'fin.toast.restored');
}
/** A recurring cost written (an add, an edit, a stop, a restart), said by `key`; with `opened` (the cost as its form
 *  opened), only the fields `tpl` changes from it, over the cost as it is now; refused when it was deleted since. */
export function saveTemplate(src: MoneySource, tpl: FinTemplate, key: string, opened?: FinTemplate): void {
  const now = opened && src.ledger.templates.find((x) => x.id === tpl.id);
  if (opened && !now) return void finToast('fin.toast.tplGone', 2600, { low: true });
  const { del: _d, ...rest } = now && opened ? merged(now, opened, tpl) : tpl;
  say(send(src, 'fin_t', rest, now || undefined), key);
}
/** A recurring cost deleted (`del`: gone from the list; its recorded months stay entries). */
export function deleteTemplate(src: MoneySource, tpl: FinTemplate): void {
  say(send(src, 'fin_t', { ...tplNow(src, tpl), del: Date.now() }, src.ledger.templates.find((x) => x.id === tpl.id)), 'fin.toast.deleted');
}
