// What お金's screens read and do, in either app: the island's sheet (island.svelte.ts) or the /money app
// (standalone.svelte.ts). The actions here are the phone's one way the money is written, each said by a toast. A
// delete, a restore and a recurring cost's writes start from the row as the ledger has it at the write (another
// phone's change since the form opened kept).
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

/** 32 random characters: a UUID's hex (without crypto, base 36). */
const random32 = (): string => globalThis.crypto?.randomUUID?.().replace(/-/g, '') ?? Array.from({ length: 32 }, () => ((Math.random() * 36) | 0).toString(36)).join('');
/** A new id: `prefix` and `len` (≤ 32) random characters. */
export const newId = (prefix: string, len = 20): string => prefix + random32().slice(0, len);
/** A new entry's id. */
export const newEntryId = (): string => newId('', 32);
/** A new recurring cost's id. */
export const newTemplateId = (): string => newId('t', 16);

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
/** The entry as the ledger has it now (else as given). */
const entryNow = (src: MoneySource, e: FinEntry): FinEntry => src.ledger.all.get(e.id) ?? e;
/** The recurring cost as the ledger has it now (else as given). */
const tplNow = (src: MoneySource, t: FinTemplate): FinTemplate => src.ledger.templates.find((x) => x.id === t.id) ?? t;

/** An add or an edit: the entry live. */
export function saveEntry(src: MoneySource, e: FinEntry, edit: boolean): void {
  say(send(src, 'fin_e', wire(live(e))), edit ? 'fin.toast.saved' : 'fin.toast.added');
}
/** Deleted (`del`): it moves to the month's deleted list. */
export function removeEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', { ...wire(live(entryNow(src, e))), del: Date.now() }), 'fin.toast.deleted');
}
/** Back from the deleted list: `del` cleared. */
export function restoreEntry(src: MoneySource, e: FinEntry): void {
  say(send(src, 'fin_e', wire(live(entryNow(src, e)))), 'fin.toast.restored');
}
/** A recurring cost written (an add, an edit, a stop, a restart), said by `key`; with `opened` (the cost as its form
 *  opened), only the fields `tpl` changes from it, over the cost as it is now. */
export function saveTemplate(src: MoneySource, tpl: FinTemplate, key: string, opened?: FinTemplate): void {
  const changed = opened && Object.entries(tpl).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(opened[k as keyof FinTemplate]));
  const { del: _d, ...rest } = changed ? ({ ...tplNow(src, tpl), ...Object.fromEntries(changed) } as FinTemplate) : tpl;
  say(send(src, 'fin_t', rest), key);
}
/** A recurring cost deleted (`del`: gone from the list; its recorded months stay entries). */
export function deleteTemplate(src: MoneySource, tpl: FinTemplate): void {
  say(send(src, 'fin_t', { ...tplNow(src, tpl), del: Date.now() }), 'fin.toast.deleted');
}
