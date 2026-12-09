<script lang="ts">
  // カレンダー's list (its sheet's top level): the lead, then a card a calendar (the newest change first: the relay's
  // order): its title, months, members and its link (共有中 · 3/14まで, or リンクなし); a tap opens it. None yet: the
  // lead and 新しいカレンダー.
  import { shareState } from '#lib/contract/share.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { untilDate } from '#lib/i18n/format.ts';
  import Phrases from '../ui/Phrases.svelte';
  import Icon from '../ui/Icon.svelte';
  import { monthsText, type CalListed } from './api.ts';

  let { cals, now, onopen, onnew }: { cals: CalListed[]; now: number; onopen: (id: string) => void; onnew: () => void } = $props();

  const linkOf = (c: CalListed) => (c.share && shareState(c.share, now) === 'live' ? t('cal.sharedUntil', { date: untilDate(c.share.exp, i18n.locale) }) : t('cal.noLink'));
</script>

<p class="lead"><Phrases text={t('cal.lead')} /></p>
{#if cals.length}
  <ul class="list" data-cal-list>
    {#each cals as c (c.id)}
      <li>
        <button type="button" class="card pad row" data-cal-row={c.id} data-sfx="page" onclick={() => onopen(c.id)}>
          <span class="txt">
            <span class="nm" data-cal-row-title>{c.title}</span>
            <span class="meta">{monthsText(c.months)}</span>
            <span class="meta">{t('cal.members', { n: c.members.length })} · <span data-cal-row-link={c.share && shareState(c.share, now) === 'live' ? 'live' : 'none'}>{linkOf(c)}</span></span>
          </span>
          <Icon name="chevron-right" size={22} stroke={2.6} />
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <button type="button" class="btn" data-cal-new data-sfx="page" onclick={onnew}><Icon name="plus" />{t('cal.new')}</button>
{/if}

<style>
  .lead { margin: 0 4px; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .btn { margin: 0; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .row {
    appearance: none; border: 0; width: 100%; cursor: pointer; display: flex; align-items: center; gap: 10px;
    min-height: var(--hit); text-align: start; color: var(--text); font: inherit;
  }
  .row :global(svg) { flex: none; color: var(--text-soft); }
  .txt { flex: 1; min-width: 0; display: grid; gap: 3px; }
  .nm { font: 700 var(--fs-body)/1.3 var(--font-ui); overflow-wrap: anywhere; }
  .meta { font: 600 var(--fs-s)/1.35 var(--font-ui); color: var(--text-soft); }
</style>
