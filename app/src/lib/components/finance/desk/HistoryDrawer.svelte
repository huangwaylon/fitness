<script lang="ts">
  // A row's 履歴 (DeskApp.svelte): the record's fin_log for one entry, recurring cost or the config, newest first: who,
  // when (Tokyo), 追加 or a ⌘Z's 取り消し, and each field before → after in the desk's words (../history.ts readFeed: a
  // no-op row never shown), FEED_PAGE batches at a time (もっと見る for older). A drawer at the right; ✕ or Esc (DeskApp's
  // keys) closes it.
  import { untrack } from 'svelte';
  import type { PersonId } from '#lib/types.ts';
  import { FEED_PAGE, FEED_START, feedGroups, fieldDiffs, readFeed, whenText, whoName, type Feed, type HistoryTarget, type LogFilter, type LogPage } from '../history.ts';
  import NavButton from '../../ui/NavButton.svelte';

  interface Props {
    target: HistoryTarget;
    names: Record<PersonId, string>;
    /** A page of the history (deskStore feed), filtered to the slot. */
    read: (f: LogFilter, after?: number) => Promise<LogPage | { error: string }>;
    onclose: () => void;
  }
  let { target, names, read, onclose }: Props = $props();

  let feed = $state.raw<Feed | null>(null);
  let want = $state(FEED_PAGE);
  let more = $state<'idle' | 'busy' | 'failed'>('idle');
  let failed = $state(false);
  const key = $derived(`${target.type}|${target.id}`);
  /** The feed read on till `want` batches show (a stale reply, of a slot no longer shown, dropped). */
  async function fill(from: Feed, k: string): Promise<void> {
    const { id, type } = target;
    const r = await readFeed(from, (after) => read({ id, type }, after), want);
    if (k !== key) return;
    const { error, ...rest } = r;
    if (error && from === FEED_START) return void (failed = true);
    feed = rest;
    more = error ? 'failed' : 'idle';
  }
  $effect(() => {
    const k = key;
    feed = null;
    failed = false;
    more = 'idle';
    untrack(() => {
      want = FEED_PAGE;
      void fill(FEED_START, k);
    });
  });
  /** もっと見る: the next batches shown (read when not yet). */
  function loadMore(): void {
    if (!feed || more === 'busy') return;
    want += FEED_PAGE;
    if (feed.done) return;
    more = 'busy';
    void fill(feed, key);
  }
  // (a ⌘Z's rows read 取り消し: their batch's kind)
  const groups = $derived(feed ? feedGroups(feed) : []);
  const changes = $derived(groups.slice(0, want).flatMap((g) => g.rows.map((c) => ({ c, undo: g.kind === 'undo' }))));
  const hasMore = $derived(!!feed && (!feed.done || groups.length > want));
</script>

<aside class="drawer" aria-label="履歴" data-desk-drawer={target.id} data-desk-drawer-type={target.type}>
  <header>
    <h2>履歴 <small>{target.title}</small></h2>
    <NavButton kind="close" onclick={onclose} data-desk-drawer-close />
  </header>
  {#if failed}
    <p class="soft">履歴を読み込めませんでした</p>
  {:else if !feed}
    <p class="soft">…</p>
  {:else if !changes.length && !hasMore}
    <p class="soft">まだ履歴がありません</p>
  {:else}
    <ol class="log">
      {#each changes as { c, undo } (c.seq)}
        <li data-log-seq={c.seq} data-log-kind={undo ? 'undo' : c.kind}>
          <div class="meta">
            <strong class="who who-{c.who}">{whoName(c.who, names)}</strong><span class="soft">{whenText(c.at, true)}</span>
            {#if undo}<span class="tag">取り消し</span>{:else if c.kind === 'add'}<span class="tag">追加</span>{/if}
          </div>
          <ul class="chg">
            {#each fieldDiffs(c, names) as f (f.k)}
              <li data-log-field={f.k}><span class="k">{f.label}</span> {#if f.was !== null}<span class="was">{f.was}</span>{' → '}{/if}<span class="now">{f.now}</span></li>
            {/each}
          </ul>
        </li>
      {/each}
    </ol>
    {#if hasMore}
      <p>
        <button type="button" disabled={more === 'busy'} onclick={() => void loadMore()} data-log-more>もっと見る</button>
        {#if more === 'failed'}<span class="soft">読み込めませんでした</span>{/if}
      </p>
    {/if}
  {/if}
</aside>

<style>
  .drawer {
    position: absolute; top: 0; right: 0; bottom: 0; width: 380px; z-index: 6; display: flex; flex-direction: column; background: var(--f-surface);
    border-left: 2px solid var(--line); box-shadow: var(--shadow-overlay); overflow: hidden;
  }
  header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 8px 8px 16px; border-bottom: 2px solid var(--line); }
  h2 { font-size: 16px; margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h2 small { font-size: 13px; color: var(--ink-3); margin-left: 6px; }
  .soft { color: var(--ink-2); }
  p { margin: 16px; }
  .log { list-style: none; margin: 0; padding: 12px 16px; overflow-y: auto; display: grid; gap: 12px; }
  .log > li { background: var(--bg); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; display: grid; gap: 6px; }
  .meta { display: flex; gap: 8px; align-items: baseline; font-size: 13px; }
  .tag { font-size: 13px; font-weight: 700; padding: 0 6px; border-radius: 999px; background: var(--accent-wash); color: var(--accent); }
  .chg { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; font-size: 13px; }
  .k { display: inline-block; min-width: 76px; color: var(--ink-2); font-weight: 700; }
  .was { text-decoration: line-through; color: var(--ink-2); }
  .now { font-weight: 700; }
</style>
