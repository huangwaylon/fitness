// What お金's screens read and do (components/finance), whichever app they're in: the island's sheet over the week
// store (island.svelte.ts) or the /money app over its own slice and queue (standalone.svelte.ts). The actions here are
// the one way the money is written, each said by a toast as the old app's were (App.jsx report): an add or an edit
// (a recurring month's too: its instance id, so two phones' taps are one entry), a delete (`del` set, after the
// confirmation; recovered from the deleted list, never a toast's action), a restore, a recurring cost saved, stopped,
// started again or deleted (its `del`: the record keeps every row).
import { finClean, type FinEntry, type FinTemplate, type FinType } from '#lib/contract/finance.ts';
import type { Ledger } from '#lib/finance/ledger.ts';
import type { PersonId } from '#lib/types.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';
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
  /** Write one op (queued, retried until acked); false when it can't be (no key, the guest). */
  send(type: FinType, data: Record<string, unknown>): boolean;
  /** Read the record again (the header's ↻). */
  refresh(): Promise<void>;
}

/** A new entry's id (a UUID: ≤ 64 of the contract's characters). */
export const newEntryId = (): string => globalThis.crypto?.randomUUID?.() ?? `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
/** A new recurring cost's id (the desk mints its own with it too). */
export const newTemplateId = (): string => `t${(globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)).replace(/-/g, '').slice(0, 16)}`;

/** An entry as a phone sends it: never the import's mark (the record's alone; it carries it over on an edit). */
function wire(e: FinEntry): Record<string, unknown> {
  const { imp: _imp, ...rest } = e;
  return rest;
}
const say = (ok: boolean, key: string) => toasts.show(t(ok ? key : 'fin.toast.failed'), 2600, { low: ok });
/** One op sent, its texts cleaned as the record keeps them (contract/finance.ts finClean): the phone's own copy of an
 *  op folds through the contract's strict check (lib/finance/ledger.ts), so a note typed with a double space or a tab
 *  would otherwise vanish from the list until the record's cleaned row came back (offline: until the phone is online). */
const send = (src: MoneySource, type: FinType, data: Record<string, unknown>): boolean => src.send(type, finClean(type, data));
const live = (e: FinEntry): FinEntry => {
  const { del: _d, ...rest } = e;
  return rest;
};

/** An add or an edit: the entry live. */
export function saveEntry(src: MoneySource, e: FinEntry, edit: boolean): void {
  say(send(src, 'fin_e', wire(live(e))), edit ? 'fin.toast.saved' : 'fin.toast.added');
}
/** Deleted (`del`): it moves to the month's deleted list. */
export function removeEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', { ...wire(live(e)), del: Date.now() }), 'fin.toast.deleted');
}
/** Back from the deleted list: the entry as it was, `del` cleared. */
export function restoreEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', wire(live(e))), 'fin.toast.restored');
}
/** A recurring cost written whole (an add, an edit, a stop, a restart), said by `key`. */
export function saveTemplate(src: MoneySource, tpl: FinTemplate, key: string): void {
  const { del: _d, ...rest } = tpl;
  say(send(src, 'fin_t', { ...rest }), key);
}
/** A recurring cost deleted (`del`: gone from the list; its recorded months stay entries). */
export function deleteTemplate(src: MoneySource, tpl: FinTemplate): void {
  say(send(src, 'fin_t', { ...tpl, del: Date.now() }), 'fin.toast.deleted');
}
