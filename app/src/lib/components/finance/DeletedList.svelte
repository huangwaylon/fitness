<script lang="ts">
  // The month's deleted entries (DeletedList.jsx), newest deleted first, closed until asked for (a native <details>):
  // each as its live twin said it, its day leading the meta, and 元に戻す.
  import Phrases from '../ui/Phrases.svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import FinIcon from './FinIcon.svelte';
  import EntryMeta from './EntryMeta.svelte';
  import { dayLabel, titleOf, type People } from './view.ts';

  let { entries, today, me, people, onrestore }: { entries: readonly FinEntry[]; today: string; me: PersonId; people: People; onrestore: (e: FinEntry) => void } = $props();
  const labels = $derived({ today: t('fin.date.today'), yesterday: t('fin.date.yesterday') });
</script>

{#if entries.length}
  <details class="deleted" data-fin-deleted>
    <summary class="deleted__summary" data-sfx="tick"><span class="deleted__chevron"><FinIcon name="right" size={16} /></span>{t('fin.del.title', { count: entries.length })}</summary>
    <p class="field__hint"><Phrases text={t('fin.del.hint')} /></p>
    <ul class="fsurface">
      {#each entries as e (e.id)}
        {@const title = titleOf(e, t)}
        <li class="entry" class:entry--settlement={e.k === 's'} data-fin-gone={e.id}>
          <span class="entry__main">
            <span class="entry__desc">{#if e.k === 's'}<FinIcon name="swap" size={16} />{/if}{title}</span>
            <span class="entry__meta"><EntryMeta entry={e} {me} {people} date={dayLabel(e.d, today, labels, i18n.locale)} /></span>
          </span>
          <span class="entry__amount tnum">{formatYen(e.amt)}</span>
          <button type="button" class="fbtn fbtn--sm fbtn--ghost" aria-label={t('fin.del.restoreEntry', { description: title })} data-fin-restore={e.id} data-sfx="undo"
            onclick={() => onrestore(e)}>{t('fin.del.restore')}</button>
        </li>
      {/each}
    </ul>
  </details>
{/if}
