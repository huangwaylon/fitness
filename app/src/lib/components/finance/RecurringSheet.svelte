<script lang="ts">
  // 定期の支出, a level inside 設定 (SettingsSheet, whose footer holds its ＋): every cost, a row each (its chevron: a tap
  // pushes its form), and what the month on screen says of it. It only declares; recording is the ledger's.
  import Phrases from '../ui/Phrases.svelte';
  import type { FinTemplate } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { isRetired, recurringRows, type Ids } from '#lib/finance/recurring.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinIcon from './FinIcon.svelte';
  import type { People } from './view.ts';
  import { monthLabel } from '#lib/i18n/format.ts';

  interface Props {
    templates: readonly FinTemplate[];
    ids: Ids;
    month: string;
    thisMonth: string;
    people: People;
    onedit: (t: FinTemplate) => void;
  }
  let { templates, ids, month, thisMonth, people, onedit }: Props = $props();
  const rows = $derived(recurringRows(templates, ids, month));
  const STATUS = { recorded: 'fin.rec.recorded', unpaid: 'fin.rec.unpaid', stopped: 'fin.rec.stopped', notThisMonth: 'fin.rec.notThisMonth' } as const;
</script>

<div class="stack" data-fin-recur>
  <p class="field__hint"><Phrases text={t('fin.rec.hint', { month: monthLabel(month, { year: month.slice(0, 4) !== thisMonth.slice(0, 4), long: true }) })} /></p>
  {#if rows.length}
    <ul>
      {#each rows as r (r.template.id)}
        {@const status = r.recorded ? 'recorded' : r.scheduled ? 'unpaid' : isRetired(r.template) ? 'stopped' : 'notThisMonth'}
        <li class="recurring__row" data-fin-tpl={r.template.id} data-state={status}>
          <button type="button" class="recurring__main" data-sfx="tick" onclick={() => onedit(r.template)}>
            <span class="recurring__text"><span class="recurring__name">{r.template.desc || t('fin.entry.expense')}</span>
            <span class="recurring__meta">{[
              r.template.amt === null ? t('fin.rec.amountVaries') : formatYen(r.template.amt),
              t('fin.rec.schedule', { day: r.template.day }),
              t('fin.paid', { name: people.label(r.template.payer) }),
              t(STATUS[status])
            ].join(t('fin.sep'))}</span></span>
            <span class="recurring__chevron"><FinIcon name="right" size={16} /></span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="field__hint"><Phrases text={t('fin.rec.empty')} /></p>
  {/if}
</div>
