// お金 in the island app (the menu's tile, MoneySheet.svelte): the member's money from the week store, whose snapshot
// carries the record's `fin_*` rows for a member (never the guest's: contract/guest.ts rowsFor), with this phone's
// queued events over them (lib/finance/fold.ts); writes go through the same queue as every other tap (week.send).
import type { FinType } from '#lib/contract/finance.ts';
import { FIN_STALE } from '#lib/contract/api.ts';
import { localDateAt } from '#lib/time/dates.ts';
import { finFold } from '#lib/finance/fold.ts';
import { ledgerOf } from '#lib/finance/ledger.ts';
import { week } from '#lib/store/week.svelte.ts';
import { finRefused } from '#lib/store/live.ts';
import { villagerNameOf } from '#lib/ui-state/viewer.ts';
import type { PersonId } from '#lib/types.ts';
import { PEOPLE } from '#lib/config/people.ts';
import type { MoneySource } from './source.ts';
import type { Names } from './view.ts';
import { finLang, t } from './lang.svelte.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';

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
  send(type: FinType, data: Record<string, unknown>, base?: Record<string, unknown>): boolean {
    return week.send(type, data, base ? { base } : {}).ok;
  }
  refresh(): Promise<void> {
    return week.refresh();
  }
}

export const islandMoney = new IslandMoney();
// (an お金 op the record refused says so in お金's language while お金 shows (toasts.plain: its sheet up), as /money's own
// queue does (standalone.svelte.ts); one made over a copy the other phone had changed, FIN_STALE, says that, and the
// sheet reads the entry again (store/live.ts); come after it closed, the island's banner says it in the island's)
finRefused.say = (evs) =>
  toasts.plain ? { text: t(evs.some((e) => e.detail === FIN_STALE) ? 'fin.stale' : 'fin.toast.failed'), lang: finLang.locale } : null;
