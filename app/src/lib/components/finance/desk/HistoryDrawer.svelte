<script lang="ts">
  // A row's 履歴 (DeskApp.svelte): the record's fin_log for one entry, recurring cost or the config, newest first: who,
  // when (Tokyo), 追加 or a ⌘Z's 取り消し, and each field before → after in the desk's words
  // (../history.ts; a no-op row never shown), a page at a time (もっと見る for older). A drawer at the right; Esc or ✕
  // closes it.
  import type { FinType } from '#lib/contract/finSlot.ts';
  import type { PersonId } from '#lib/types.ts';
  import { changeOf, fieldDiffs, groupsOf, whenText, whoName, type Change, type HistoryTarget, type LogRow } from '../history.ts';
  import NavButton from '../../ui/NavButton.svelte';

  interface Props {
    target: HistoryTarget;
    names: Record<PersonId, string>;
    /** A page of the slot's history (`after`: past a reply's `next`); null when the read failed. */
    load: (type: FinType, id: string, after?: number) => Promise<{ rows: LogRow[]; next?: number } | null>;
    onclose: () => void;
  }
  let { target, names, load, onclose }: Props = $props();

  let rows = $state.raw<LogRow[] | null>(null);
  let failed = $state(false);
  /** The cursor past the rows shown (none: all shown). */
  let next = $state<number | undefined>(undefined);
  let more = $state<'idle' | 'busy' | 'failed'>('idle');
  const key = $derived(`${target.type}|${target.id}`);
  $effect(() => {
    const k = key, { type, id } = target;
    rows = null;
    failed = false;
    next = undefined;
    more = 'idle';
    void load(type, id).then((r) => {
      if (k !== key) return;
      if (r) ((rows = r.rows), (next = r.next));
      else failed = true;
    });
  });
  /** もっと見る: the next page appended. */
  async function loadMore(): Promise<void> {
    const k = key, after = next;
    if (after === undefined || more === 'busy') return;
    more = 'busy';
    const r = await load(target.type, target.id, after);
    if (k !== key) return;
    if (!r) return void (more = 'failed');
    rows = [...(rows ?? []), ...r.rows];
    next = r.next;
    more = 'idle';
  }
  // (a ⌘Z's rows read 取り消し: their batch's kind)
  const changes = $derived.by(() => {
    const cs = (rows ?? []).map(changeOf).filter((c): c is Change => !!c);
    const undo = new Set(groupsOf(cs).filter((g) => g.kind === 'undo').flatMap((g) => g.rows.map((c) => c.seq)));
    return cs.map((c) => ({ c, undo: undo.has(c.seq) }));
  });
  
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), onclose())} />

<aside class="drawer" aria-label="履歴" data-desk-drawer={target.id} data-desk-drawer-type={target.type}>
  <header>
    <h2>履歴 <small>{target.title}</small></h2>
    <NavButton kind="close" onclick={onclose} data-desk-drawer-close />
  </header>
  {#if failed}
    <p class="soft">履歴を読み込めませんでした</p>
  {:else if !rows}
    <p class="soft">…</p>
  {:else if !changes.length && next === undefined}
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
    {#if next !== undefined}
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
