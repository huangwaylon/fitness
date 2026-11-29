<script lang="ts">
  // 変更履歴 on the phone (設定's row; an entry's 履歴 from its form: `target`), in the old app's list style: its sheet
  // frame (FinSheet, full), a surface of rows with the dashed stitch, its fonts, in fin-palette's colours with fitness's
  // spacing. Newest first, a line a batch, each readable: 何を (「スーパー ¥3,200 → ¥3,400」, 一括変更 n件, 取り消し,
  // Sheetから同期 n件) over 誰が · いつ (「うめ · 11/28 21:04」); a batch of several opens to its rows. 30 lines a page
  // (もっと見る). Online only: offline, a calm note and no read; a read the record refuses for its budget, a calm note too.
  // No badges, no unread, no push. The guest never gets here (no お金 for them; the record refuses `finlog` too).
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { post } from '#lib/sync/transport.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import { FEED_PAGE, FEED_START, LOG_LIMIT, changeLine, feedGroups, groupLine, logError, readFeed, whenText, whoName, type Feed, type HistoryTarget, type LogPage, type LogRead } from './history.ts';
  import type { Names } from './view.ts';

  interface Props {
    names: Names;
    offline: boolean;
    /** One entry's 履歴 (its form's link); none: every change. */
    target?: HistoryTarget | null;
    onclose: () => void;
  }
  let { names, offline, target = null, onclose }: Props = $props();

  const read: LogRead = async (after) => {
    const r = await post<LogPage>('finlog', { ...(target ? { id: target.id, type: target.type } : {}), desc: true, limit: LOG_LIMIT, ...(after !== undefined ? { after } : {}) });
    return r.ok ? { rows: r.rows, ...(r.next !== undefined ? { next: r.next } : {}) } : { error: logError(r) };
  };
  let feed = $state.raw<Feed>(FEED_START);
  let want = $state(FEED_PAGE);
  let busy = $state(false);
  let error = $state<string | null>(null);
  const all = $derived(feedGroups(feed));
  const groups = $derived(all.slice(0, want));
  const more = $derived(!feed.done || all.length > want);

  async function fill(): Promise<void> {
    if (offline) return;
    busy = true;
    error = null;
    const { error: e, ...rest } = await readFeed(feed, read, want);
    busy = false;
    feed = rest;
    error = e ?? null;
  }
  // (once on, and again when the phone is back online)
  $effect(() => {
    if (!offline) untrack(() => void fill());
  });
  function showMore(): void {
    if (busy) return;
    want += FEED_PAGE;
    void fill();
  }
  const note = $derived(offline ? t('fin.hist.offline') : error === 'budget' || error === 'busy' ? t('fin.hist.budget') : error ? t('fin.hist.failed') : null);
</script>

{#snippet footer()}
  <button type="button" class="fbtn fbtn--primary fbtn--block" data-fin-history-close data-sfx="back" onclick={onclose}>{t('fin.close')}</button>
{/snippet}

<FinSheet title={target ? t('fin.hist.entryTitle', { name: target.title }) : t('fin.hist.title')} name="money.history" {onclose} {footer} full>
  <div class="stack" data-fin-history={target?.id ?? 'all'}>
    {#if note && !groups.length}
      <div class="empty" role="status" data-fin-history-note={offline ? 'offline' : error}>
        <span class="empty__icon"><FinIcon name="repeat" size={28} /></span>
        <p class="empty__text"><Phrases text={note} /></p>
      </div>
    {:else if !groups.length}
      <div class="empty" data-fin-history-empty>
        <p class="empty__text"><Phrases text={busy ? t('fin.hist.loading') : t('fin.hist.empty')} /></p>
      </div>
    {:else}
      <ul class="fsurface">
        {#each groups as g (g.key)}
          {@const line = groupLine(g, names)}
          {@const meta = `${whoName(g.who, names)} · ${whenText(g.at)}`}
          <li class="entry hist" data-fin-change={g.kind} data-fin-change-n={g.rows.length} aria-label="{meta} · {line}">
            {#if g.rows.length > 1}
              <details class="hist__group">
                <summary class="entry__main" data-sfx="tick">
                  <span class="entry__desc">{line}</span>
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
      {#if more && !offline}
        <div class="frow"><button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-disabled={busy || undefined} data-fin-history-more data-sfx="tick" onclick={showMore}>{t('fin.hist.more')}</button></div>
      {/if}
    {/if}
  </div>
</FinSheet>

<style>
  /* (a row of the old app's list: one column, its 何を over 誰が · いつ; no amount column) */
  .hist { grid-template-columns: minmax(0, 1fr); padding-inline-end: 12px; }
  .hist__group > summary { list-style: none; cursor: pointer; }
  .hist__group > summary::-webkit-details-marker { display: none; }
  .hist__rows { margin: 0 0 8px; padding: 0 0 0 12px; display: grid; gap: 4px; border-inline-start: 2px solid var(--line); color: var(--ink-2); font-size: var(--fs-caption); line-height: var(--lh-tight); }
  .hist__rows > li { list-style: none; overflow-wrap: anywhere; }
</style>
