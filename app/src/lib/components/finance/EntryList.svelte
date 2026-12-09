<script lang="ts">
  // The month's entries in sections: 定期の支出 first (costs still to record, then recorded), then a section a day,
  // newest first. A row is its edit's button (named with its amount) over a trailing 削除 a swipe left reveals
  // (rowSwipe.ts, its own chunk; the edit form's delete is the way for the keyboard and VoiceOver); a row still in the
  // queue says 保存中… and offers neither.
  import Phrases from '../ui/Phrases.svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import type { DayGroup } from '#lib/finance/balance.ts';
  import type { FinDraft } from '#lib/finance/recurring.ts';
  import type { PersonId } from '#lib/types.ts';
  import { finLang, t } from './lang.svelte.ts';
  import FinIcon from './FinIcon.svelte';
  import EntryMeta from './EntryMeta.svelte';
  import { dayLabel, titleOf, type People } from './view.ts';

  interface Props {
    groups: readonly DayGroup[];
    recurring: { entries: FinEntry[]; unpaid: FinDraft[]; total: number } | null;
    today: string;
    me: PersonId;
    people: People;
    pending: ReadonlySet<string>;
    /** The first read on its way with nothing kept (MoneySource.loading): said instead of the empty card. */
    loading?: boolean;
    onedit: (e: FinEntry) => void;
    ondelete: (e: FinEntry) => void;
    onrecord: (d: FinDraft) => void;
  }
  let { groups, recurring, today, me, people, pending, loading = false, onedit, ondelete, onrecord }: Props = $props();
  /** The rows' swipe (rowSwipe.ts): its own chunk, fetched after the first paint (never the first load's weight). */
  function rowSwipe(list: HTMLElement) {
    let off: (() => void) | undefined, gone = false;
    import('./rowSwipe.ts').then((m) => void (gone || (off = m.rowSwipe(list))), () => {});
    return () => ((gone = true), off?.());
  }
  const labels = $derived({ today: t('fin.date.today'), yesterday: t('fin.date.yesterday') });
</script>

{#snippet row(e: FinEntry)}
  {@const wait = pending.has(e.id)}
  {@const title = titleOf(e, t)}
  <!-- (tabindex -1: 元に戻す focuses a row still saving, which has no ✎) -->
  <li class="entry entry--swipe" class:entry--settlement={e.k === 's'} class:entry--pending={wait} data-fin-entry={e.id} data-fin-pending={wait || undefined} tabindex="-1">
    <div class="entry__slide">
      {#if wait}
        <span class="entry__main"><span class="entry__desc">{#if e.k === 's'}<FinIcon name="swap" size={16} />{/if}{title}</span><span class="entry__meta">{t('fin.entry.saving')}</span></span>
        <span class="entry__amount tnum">{formatYen(e.amt)}</span>
      {:else}
        <button type="button" class="entry__main" aria-haspopup="dialog" data-fin-edit data-sfx="tick" onclick={() => onedit(e)}>
          <span class="entry__desc">{#if e.k === 's'}<FinIcon name="swap" size={16} />{/if}{title}</span>
          <span class="entry__meta"><EntryMeta entry={e} {me} {people} /></span>
          <span class="sr-only">{formatYen(e.amt)}</span>
        </button>
        <span class="entry__amount tnum" aria-hidden="true">{formatYen(e.amt)}</span>
      {/if}
    </div>
    {#if !wait}
      <!-- (behind the row till a swipe shows it: out of the tab order and hidden from VoiceOver till then, rowSwipe.ts) -->
      <button type="button" class="entry__action" tabindex="-1" aria-hidden="true" aria-haspopup="dialog" data-fin-delete={e.id} data-sfx="tick"
        aria-label={e.k === 's' ? t('fin.entry.deleteSettlement', { amount: formatYen(e.amt) }) : t('fin.entry.delete', { description: title })}
        onclick={() => ondelete(e)}>{t('fin.delete')}</button>
    {/if}
  </li>
{/snippet}

{#snippet section(title: string, total: number, entries: readonly FinEntry[], attr: Record<string, string>, repeat: boolean, unpaid: readonly FinDraft[])}
  <section class="entry-section" {...attr}>
    <header class="entry-section__label">
      <h3 class="entry-section__title">{#if repeat}<FinIcon name="repeat" size={15} />{/if}{title}</h3>
      {#if total > 0}<span class="entry-section__total tnum">{formatYen(total)}</span>{/if}
    </header>
    <ul class="fsurface">
      {#each unpaid as d (d.id)}
        {@const name = titleOf(d, t)}
        <li class="entry entry--unpaid" data-fin-unpaid={d.id}>
          <span class="entry__main"><span class="entry__desc">{name}</span><span class="entry__meta">{t('fin.rec.unpaid')}</span></span>
          <span class="entry__amount tnum">{d.amt ? formatYen(d.amt) : t('fin.rec.amountVaries')}</span>
          <button type="button" class="fbtn fbtn--icon entry__record" aria-label={t('fin.rec.recordName', { name })} data-fin-record={d.id} data-sfx="confirm" onclick={() => onrecord(d)}><FinIcon name="check" /></button>
        </li>
      {/each}
      {#each entries as e (e.id)}{@render row(e)}{/each}
    </ul>
  </section>
{/snippet}

{#if !groups.length && !recurring && loading}
  <div class="fcard empty" role="status" aria-busy="true" data-fin-loading>
    <span class="empty__icon"><span class="spin" aria-hidden="true"></span></span>
    <p class="empty__text"><Phrases text={t('fin.list.loading')} /></p>
  </div>
{:else if !groups.length && !recurring}
  <div class="fcard empty" data-fin-empty>
    <span class="empty__icon"><FinIcon name="wallet" size={28} /></span>
    <p class="empty__title"><Phrases text={t('fin.list.emptyTitle')} /></p>
    <p class="empty__text"><Phrases text={t('fin.list.emptyText')} /></p>
  </div>
{:else}
  <div data-fin-list {@attach rowSwipe}>
    {#if recurring}{@render section(t('fin.list.recurring'), recurring.total, recurring.entries, { 'data-fin-recurring': '' }, true, recurring.unpaid)}{/if}
    {#each groups as g (g.d)}{@render section(dayLabel(g.d, today, labels, finLang.locale), g.total, g.entries, { 'data-fin-day': g.d }, false, [])}{/each}
  </div>
{/if}

