<script lang="ts">
  // 定期の支出, reached from 設定: every cost, a row each (its chevron: a tap edits it), and what the month on screen says
  // of it.
  // It only declares; recording is the ledger's. Opened after a cost's write, so its toast stays (FinSheet keepToast).
  import Phrases from '../ui/Phrases.svelte';
  import type { FinTemplate } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { isRetired, recurringRows } from '#lib/finance/recurring.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import { monthLabel, type People } from './view.ts';

  interface Props {
    templates: readonly FinTemplate[];
    ids: { has(id: string): boolean };
    month: string;
    thisMonth: string;
    people: People;
    onadd: () => void;
    onedit: (t: FinTemplate) => void;
    onclose: () => void;
  }
  let { templates, ids, month, thisMonth, people, onadd, onedit, onclose }: Props = $props();
  const rows = $derived(recurringRows(templates, ids, month));
  const STATUS = { recorded: 'fin.rec.recorded', unpaid: 'fin.rec.unpaid', stopped: 'fin.rec.stopped', notThisMonth: 'fin.rec.notThisMonth' } as const;
</script>

{#snippet footer()}
  <button type="button" class="fbtn fbtn--primary fbtn--block" data-fin-tpl-add data-sfx="open" onclick={onadd}><FinIcon name="plus" />{t('fin.rec.add')}</button>
{/snippet}

<FinSheet title={t('fin.rec.title')} name="money.recurring" {onclose} {footer} full keepToast>
  <div class="stack" data-fin-recur>
    <p class="field__hint"><Phrases text={t('fin.rec.hint', { month: monthLabel(month, thisMonth, i18n.locale) })} /></p>
    {#if rows.length}
      <ul>
        {#each rows as r (r.template.id)}
          {@const status = r.recorded ? 'recorded' : r.scheduled ? 'unpaid' : isRetired(r.template) ? 'stopped' : 'notThisMonth'}
          <li class="recurring__row" data-fin-tpl={r.template.id} data-state={status}>
            <button type="button" class="recurring__main" aria-haspopup="dialog" data-sfx="tick" onclick={() => onedit(r.template)}>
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
</FinSheet>
