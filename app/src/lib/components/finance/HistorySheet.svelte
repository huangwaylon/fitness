<script lang="ts">
  // 変更履歴 on the phone (設定's row; an entry's 履歴 from its form: `target`): newest first, a line a batch (何を over
  // 誰が・いつ), a batch of several opening to its rows. Online only: offline, a calm note; a read refused, the note
  // under a warning with 再読み込み.
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import { changeLine, groupLine, whenText, whoName, type HistoryTarget } from './history.ts';
  import { FeedPager, finlogPage } from './history.svelte.ts';
  import { isOwnerType } from '#lib/contract/finSlot.ts';
  import type { Names } from './view.ts';

  interface Props {
    names: Names;
    offline: boolean;
    /** One entry's 履歴 (its form's link); none: every change. */
    target?: HistoryTarget | null;
    onclose: () => void;
  }
  let { names, offline, target = null, onclose }: Props = $props();

  // (a member's own bank lines are the desk's alone: never on a phone, its history neither: contract/finSlot.ts)
  const pager = new FeedPager((after) => finlogPage(target ? { id: target.id, type: target.type } : {}, after)
    .then((r) => ('rows' in r ? { ...r, rows: r.rows.filter((x) => !isOwnerType(x[3])) } : r)));
  // (once on, and again when the phone is back online)
  $effect(() => {
    if (!offline) untrack(() => void pager.fill());
  });
  const groups = $derived(pager.groups);
  const error = $derived(pager.error);
  const note = $derived(offline ? t('fin.hist.offline') : error === 'budget' || error === 'busy' ? t('fin.hist.budget') : error ? t('common.loadFailed') : null);
</script>

<FinSheet title={target ? t('fin.hist.entryTitle', { name: target.title }) : t('fin.hist.title')} name="money.history" {onclose} full>
  <div class="stack" data-fin-history={target?.id ?? 'all'}>
    {#if note && !groups.length}
      <div class="empty" role="status" data-fin-history-note={offline ? 'offline' : error}>
        <span class="empty__icon"><FinIcon name="warning" size={28} /></span>
        <p class="empty__text"><Phrases text={note} /></p>
        {#if !offline}<button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-disabled={pager.busy || undefined} data-fin-history-retry data-sfx="tick"
          onclick={() => pager.busy || void pager.fill()}>{t('fin.hist.retry')}</button>{/if}
      </div>
    {:else if !groups.length}
      <div class="empty" data-fin-history-empty>
        <p class="empty__text"><Phrases text={pager.busy ? t('fin.hist.loading') : t('fin.hist.empty')} /></p>
      </div>
    {:else}
      <ul class="fsurface">
        {#each groups as g (g.key)}
          {@const line = groupLine(g, names)}
          {@const meta = `${whoName(g.who, names)}${t('fin.sep')}${whenText(g.at)}`}
          <li class="entry hist" data-fin-change={g.kind} data-fin-change-n={g.rows.length} aria-label="{meta}{t('fin.sep')}{line}">
            {#if g.rows.length > 1}
              <details class="hist__group">
                <summary class="entry__main" data-sfx="tick">
                  <span class="entry__desc"><span class="hist__caret"><FinIcon name="right" size={14} /></span>{line}</span>
                  <span class="entry__meta">{meta}</span>
                </summary>
                <ul class="hist__rows">
                  {#each g.rows as c (c.seq)}<li data-fin-change-row={c.id}>{changeLine(c, names)}</li>{/each}
                </ul>
              </details>
            {:else}
              <span class="entry__main">
                <span class="entry__desc">{line}</span>
                <span class="entry__meta">{meta}</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
      {#if note}<p class="field__hint" role="status" data-fin-history-note={offline ? 'offline' : error}><Phrases text={note} /></p>{/if}
      {#if pager.hasMore && !offline}
        <div class="frow"><button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-disabled={pager.busy || undefined} data-fin-history-more data-sfx="tick" onclick={() => pager.more()}>{t('fin.hist.more')}</button></div>
      {/if}
    {/if}
  </div>
</FinSheet>

<style>
  /* one column: 何を over 誰が · いつ */
  .hist { grid-template-columns: minmax(0, 1fr); padding-inline-end: 12px; }
  .hist__group > summary { list-style: none; cursor: pointer; }
  .hist__group > summary::-webkit-details-marker { display: none; }
  .hist__caret { display: inline-flex; margin-inline-end: 4px; color: var(--ink-3); vertical-align: -0.1em; transition: transform var(--transition-fast); }
  .hist__group[open] .hist__caret { transform: rotate(90deg); }
  .hist__rows { margin: 0 0 8px; padding: 0 0 0 12px; display: grid; gap: 4px; border-inline-start: 2px solid var(--line); color: var(--ink-2); font-size: var(--fs-caption); line-height: var(--lh-tight); }
  .hist__rows > li { list-style: none; overflow-wrap: anywhere; }
</style>
