// お金 in the island app (the menu's tile, MoneySheet.svelte): the member's money from the week store, whose snapshot
// carries the record's `fin_*` rows for a member (never the guest's: contract/guest.ts rowsFor), with this phone's
// queued events over them (lib/finance/fold.ts); writes go through the same queue as every other tap (week.send).
import type { FinType } from '#lib/contract/finance.ts';
import { localDateAt } from '#lib/contract/tokyo.ts';
import { finFold } from '#lib/finance/fold.ts';
import { ledgerOf } from '#lib/finance/ledger.ts';
import { week } from '#lib/store/week.svelte.ts';
import { setLanguage } from '#lib/store/actions.ts';
import type { Locale } from '#lib/i18n/state.svelte.ts';
import { villagerNameOf } from '#lib/ui-state/viewer.ts';
import type { PersonId } from '#lib/types.ts';
import { PEOPLE } from '#lib/config/people.ts';
import type { MoneySource } from './source.ts';
import type { Names } from './view.ts';

const EMPTY = { ledger: ledgerOf([]), pending: new Set<string>() };

class IslandMoney implements MoneySource {
  #folded = $derived.by(() => {
    const r = week.rowsAndEvents();
    return r ? finFold(r.rows, r.events, !!week.demo) : EMPTY;
  });
  get me(): PersonId {
    const v = week.view?.viewer;
    return v === 'B' ? 'B' : 'A';
  }
  get names(): Names {
    const v = week.view;
    return v ? { A: villagerNameOf(v, 'A'), B: villagerNameOf(v, 'B') } : { A: PEOPLE.A.villager, B: PEOPLE.B.villager };
  }
  get today(): string {
    return localDateAt(week.model?.now ?? Date.now());
  }
  get ledger() {
    return this.#folded.ledger;
  }
  get pending() {
    return this.#folded.pending;
  }
  get offline(): boolean {
    return week.offline;
  }
  send(type: FinType, data: Record<string, unknown>): boolean {
    return week.send(type, data).ok;
  }
  refresh(): Promise<void> {
    return week.refresh();
  }
  /** The island's own 言語 (設定 → 言語): the pref, and the store writes DEVICE.locale as the view follows. */
  setLanguage(locale: Locale): void {
    setLanguage(locale);
  }
}

export const islandMoney = new IslandMoney();
