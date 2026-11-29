<script lang="ts">
  // 変更履歴 on the desk (DeskApp.svelte, its own chunk): every change to the money, newest first, a line a batch (who ·
  // when · 一括変更 n件 / 元に戻す / Sheetから同期 n件 / the one change · what it moved the balance by), opened to each
  // row's fields before → after (../history.ts: the words, the grouping, a no-op never shown). 30 lines a page (もっと見る
  // reads on); filters by person (the record's `who`), type (its `type`) and month (the read stops past it); the whole
  // filtered history as CSV, paged through finlog and made here (exportRows.ts toCsv: formula-like cells as text). A
  // read the record refuses for its budget says so calmly; a row's own 履歴 still works.
  import { untrack } from 'svelte';
  import type { FinType } from '#lib/contract/finSlot.ts';
  import type { PersonId } from '#lib/types.ts';
  import { FEED_PAGE, FEED_START, feedGroups, fieldDiffs, groupLine, historyTable, monthWindow, netText, readFeed, subjectOf, whenText, whoName, type Feed, type FeedFilter, type LogFilter, type LogRead } from '../history.ts';
  import { toCsv } from './exportRows.ts';
  import Phrases from '../../ui/Phrases.svelte';

  type Who = NonNullable<LogFilter['who']>;
  interface Props {
    names: Record<PersonId, string>;
    /** The months offered (newest first). */
    months: string[];
    today: string;
    /** A page of the history with the record's filters. */
    read: (f: LogFilter, after?: number) => ReturnType<LogRead>;
    save: (name: string, blob: Blob) => void;
  }
  let { names, months, today, read, save }: Props = $props();

  let who = $state<'' | Who>('');
  let type = $state<'' | FinType>('');
  let month = $state('');
  let feed = $state.raw<Feed>(FEED_START);
  let want = $state(FEED_PAGE);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let open = $state.raw(new Set<string>());
  let exporting = $state(false);
  let exportError = $state<string | null>(null);
  /** The rows an export waiting on the record's per-minute reads has read. */
  let progress = $state(0);
  /** An export's waits on `busy`: this long, this many times (the record's minute). */
  const BUSY_WAIT_MS = 15_000;
  const BUSY_TRIES = 8;

  const server = $derived({ ...(who ? { who } : {}), ...(type ? { type } : {}) });
  const span = $derived<FeedFilter>(month ? monthWindow(month) : {});
  const groups = $derived(feedGroups(feed, span).slice(0, want));
  const more = $derived(!feed.done || feedGroups(feed, span).length > want);
  const reader = (f: typeof server): LogRead => (after) => read(f, after);

  /** Read on till `want` lines show (a filter's change starts again). */
  async function fill(): Promise<void> {
    const f = server, w = span, n = want, start = feed;
    busy = true;
    error = null;
    const r = await readFeed(start, reader(f), n, w);
    // (a filter changed meanwhile: that read's own)
    if (f !== server || w !== span) return;
    busy = false;
    const { error: e, ...rest } = r;
    feed = rest;
    error = e ?? null;
  }
  $effect(() => {
    void server, void span;
    untrack(() => {
      feed = FEED_START;
      want = FEED_PAGE;
      open = new Set();
      void fill();
    });
  });
  function showMore(): void {
    want += FEED_PAGE;
    void fill();
  }
  function toggle(key: string): void {
    const s = new Set(open);
    if (!s.delete(key)) s.add(key);
    open = s;
  }

  /** The filtered history, every page of it, as CSV. The record takes FINLOG_PER_MINUTE reads a minute from a key: a
   *  long history waits out its `busy` and reads on (the rows read so far said). */
  async function exportCsv(): Promise<void> {
    exporting = true;
    exportError = null;
    let got: Feed = FEED_START, error: string | undefined;
    for (let tries = 0; ; ) {
      ({ error, ...got } = await readFeed(got, reader(server), Infinity, span, 1000));
      if (error !== 'busy' || ++tries > BUSY_TRIES) break;
      progress = got.rows.length;
      await new Promise((ok) => setTimeout(ok, BUSY_WAIT_MS));
    }
    exporting = false;
    progress = 0;
    if (error) return void (exportError = error);
    save(`okane-history-${month || today}.csv`, new Blob([toCsv(historyTable(feedGroups(got, span), names))], { type: 'text/csv;charset=utf-8' }));
  }
  const say = (e: string): string =>
    e === 'budget' || e === 'busy' ? '今は読み込めません。少し待ってからもう一度お試しください。' : e === 'offline' ? 'オフラインです。' : '読み込めませんでした。';
</script>

<section class="hist" data-desk-log>
  <div class="filters" role="search">
    <label>人
      <select bind:value={who} data-lf="who"><option value="">全員</option><option value="A">{names.A}</option><option value="B">{names.B}</option><option value="imp">同期</option></select>
    </label>
    <label>月
      <select bind:value={month} data-lf="month"><option value="">すべて</option>{#each months as m (m)}<option value={m}>{m}</option>{/each}</select>
    </label>
    <label>種別
      <select bind:value={type} data-lf="type"><option value="">すべて</option><option value="fin_e">支出</option><option value="fin_t">定期</option><option value="fin_c">設定</option></select>
    </label>
    <button type="button" class="export" disabled={exporting} onclick={() => void exportCsv()} data-log-export>CSVで書き出す</button>
    {#if progress}<span class="note" role="status">書き出し中…（{progress}件）</span>{/if}
    {#if exportError}<span class="note" role="status" data-log-export-error>{say(exportError)}</span>{/if}
  </div>

  <div class="list">
    {#if error && !groups.length}
      <p class="note" role="status" data-log-error={error}><Phrases text={say(error)} /></p>
    {:else if !groups.length}
      <p class="soft"><Phrases text={busy ? '…' : 'まだ変更はありません'} /></p>
    {:else}
      <ol class="groups">
        {#each groups as g (g.key)}
          {@const isOpen = open.has(g.key)}
          <li class="group" data-log-group={g.kind} data-log-n={g.rows.length}>
            <button type="button" class="line" aria-expanded={isOpen} onclick={() => toggle(g.key)}>
              <span class="caret" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              <strong class="who">{whoName(g.who, names)}</strong>
              <span class="when soft">{whenText(g.at, true)}</span>
              <span class="what">{groupLine(g, names)}</span>
              <span class="net soft">{netText(g.net, names)}</span>
            </button>
            {#if isOpen}
              <ul class="rows">
                {#each g.rows as c (c.seq)}
                  <li data-log-row={c.id}>
                    <span class="subj">{c.type === 'fin_e' && typeof c.after.d === 'string' ? `${c.after.d} ` : ''}{subjectOf(c)}{#if c.kind === 'add'} <em>追加</em>{/if}</span>
                    <ul class="chg">
                      {#each fieldDiffs(c, names) as f (f.k)}
                        <li data-log-field={f.k}><span class="k">{f.label}</span> {#if f.was !== null}<span class="was">{f.was}</span>{' → '}{/if}<span class="now">{f.now}</span></li>
                      {/each}
                    </ul>
                  </li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ol>
      {#if error}<p class="note" role="status" data-log-error={error}><Phrases text={say(error)} /></p>{/if}
      {#if more}<p><button type="button" disabled={busy} onclick={showMore} data-log-feed-more>もっと見る</button></p>{/if}
    {/if}
  </div>
</section>

<style>
  .hist { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; flex: none; font-size: 13px; font-weight: 700; }
  .filters label { display: inline-flex; align-items: center; gap: 6px; }
  .export { margin-left: auto; }
  .list { flex: 1; min-height: 0; overflow-y: auto; background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; padding: 4px 0; }
  .soft { color: var(--ink-2); }
  .note { color: var(--ink-2); font-weight: 500; }
  .list > p { margin: 16px; }
  .groups { list-style: none; margin: 0; padding: 0; }
  .group + .group { border-top: 1px solid var(--line); }
  /* (a line: the table's row height, the whole line the button) */
  .line {
    all: unset; box-sizing: border-box; width: 100%; display: grid; grid-template-columns: 16px 72px 132px minmax(0, 1fr) auto; align-items: center; gap: 10px;
    min-height: 40px; padding: 6px 16px; cursor: pointer; font-size: 14px;
  }
  @media (hover: hover) {
    .line:hover { background: var(--sunken); }
  }
  .line:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .caret { color: var(--ink-3); }
  .what { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .net, .when { font-size: 13px; white-space: nowrap; font-family: var(--font-num), var(--font-ui); }
  .rows { list-style: none; margin: 0 16px 10px 114px; padding: 0; display: grid; gap: 8px; }
  .rows > li { display: grid; gap: 2px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 8px 12px; font-size: 13px; }
  .subj { font-weight: 700; }
  .subj em { font-style: normal; font-weight: 700; padding: 0 6px; border-radius: 999px; background: var(--accent-wash); color: var(--accent); }
  .chg { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .k { display: inline-block; min-width: 76px; color: var(--ink-2); font-weight: 700; }
  .was { text-decoration: line-through; color: var(--ink-2); }
  .now { font-weight: 700; }
  .list > p:last-child { margin: 12px 16px; }
</style>
