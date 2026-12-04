<script lang="ts">
  // A row's 履歴 (DeskApp.svelte): one entry's, recurring cost's or the config's changes, newest first, each field
  // before → after. A drawer at the right; ✕ or Esc (DeskApp's keys) closes it.
  import { untrack } from 'svelte';
  import type { PersonId } from '#lib/types.ts';
  import { fieldDiffs, whenText, whoName, type HistoryTarget, type LogFilter, type LogRead } from '../history.ts';
  import { FeedPager } from '../history.svelte.ts';
  import NavButton from '../../ui/NavButton.svelte';

  interface Props {
    target: HistoryTarget;
    names: Record<PersonId, string>;
    /** A page of the history (deskStore feed), filtered to the slot. */
    read: (f: LogFilter, after?: number) => ReturnType<LogRead>;
    onclose: () => void;
  }
  let { target, names, read, onclose }: Props = $props();

  const pager = new FeedPager();
  $effect(() => {
    const { id, type } = target;
    untrack(() => {
      pager.reset((after) => read({ id, type }, after));
      void pager.fill();
    });
  });
  // (a ⌘Z's rows read 取り消し: their batch's kind)
  const changes = $derived(pager.groups.flatMap((g) => g.rows.map((c) => ({ c, undo: g.kind === 'undo' }))));
</script>

<aside class="drawer" aria-label="History" data-desk-drawer={target.id} data-desk-drawer-type={target.type}>
  <header>
    <h2>History <small>{target.title}</small></h2>
    <NavButton kind="close" onclick={onclose} data-desk-drawer-close />
  </header>
  {#if pager.error && !changes.length}
    <p class="soft">Couldn’t load the history</p>
  {:else if !changes.length && pager.busy}
    <p class="soft">…</p>
  {:else if !changes.length && !pager.hasMore}
    <p class="soft">No history yet</p>
  {:else}
    <ol class="log">
      {#each changes as { c, undo } (c.seq)}
        <li data-log-seq={c.seq} data-log-kind={undo ? 'undo' : c.kind}>
          <div class="meta">
            <strong class="who who-{c.who}">{whoName(c.who, names)}</strong><span class="soft">{whenText(c.at, true)}</span>
            {#if undo}<span class="tag">Undo</span>{:else if c.kind === 'add'}<span class="tag">Added</span>{/if}
          </div>
          <ul class="chg">
            {#each fieldDiffs(c, names) as f (f.k)}
              <li data-log-field={f.k}><span class="k">{f.label}</span> {#if f.was !== null}<span class="was">{f.was}</span>{' → '}{/if}<span class="now">{f.now}</span></li>
            {/each}
          </ul>
        </li>
      {/each}
    </ol>
    {#if pager.hasMore}
      <p>
        <button type="button" disabled={pager.busy} onclick={() => pager.more()} data-log-more>Show more</button>
        {#if pager.error}<span class="soft">Couldn’t load</span>{/if}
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
