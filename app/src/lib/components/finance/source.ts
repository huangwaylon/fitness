// What お金's screens read and do (components/finance/*), whichever app they're in: the island's sheet over the week
// store (island.svelte.ts) or the /money app over its own slice and queue (lib/finance/standalone.svelte.ts). The
// actions here are the one way an entry is written: an add, an edit, a delete (`del` set, acting at once, 取り消す
// clearing it), a restore, a recurring month recorded (its instance id: two phones' taps are one entry).
import type { FinEntry, FinType } from '#lib/contract/finance.ts';
import type { Ledger } from '#lib/finance/ledger.ts';
import type { PersonId } from '#lib/types.ts';
import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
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
}

/** A new entry's id (a UUID: ≤ 64 of the contract's characters). */
export const newEntryId = (): string => globalThis.crypto?.randomUUID?.() ?? `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** An entry as a phone sends it: never the import's mark (the record's alone; it carries it over on an edit). */
function wire(e: FinEntry): Record<string, unknown> {
  const { imp: _imp, ...rest } = e;
  return rest;
}

/** An add or an edit (a recurring month's too): the entry live. */
export const saveEntry = (src: MoneySource, e: FinEntry): boolean => restoreEntry(src, e);

/** Deleted at once (`del`), 取り消す for UNDO_MS bringing it back. */
export function removeEntry(src: MoneySource, e: FinEntry): void {
  const { del: _d, ...live } = e;
  if (!src.send('fin_e', { ...wire(live), del: Date.now() })) return;
  const name = e.desc || t(e.k === 's' ? 'fin.settle' : 'fin.noCat');
  toasts.show(t('fin.removed', { desc: name }), UNDO_MS, { action: { label: t('common.undo'), run: () => void restoreEntry(src, live) } });
}

/** Back from the deleted list or by 取り消す: the entry as it was, `del` cleared. */
export function restoreEntry(src: MoneySource, e: FinEntry): boolean {
  const { del: _d, ...live } = e;
  return src.send('fin_e', wire(live));
}
