<script lang="ts">
  // A row's 履歴 (DeskApp.svelte): the record's fin_log for the entry, newest first: who, when (Tokyo), and each field
  // before → after, a page at a time (もっと見る for older). A drawer at the right; Esc or ✕ closes it.
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { localDateAt, clockAt } from '#lib/contract/tokyo.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { LogRow } from './deskStore.svelte.ts';
  import { diffFields } from './deskParts.ts';
  import { fieldLabel, fieldValue } from './labels.ts';
  import NavButton from '../../ui/NavButton.svelte';

  interface Props {
    entry: FinEntry;
    names: Record<PersonId, string>;
    /** A page of the row's history (`after`: past a reply's `next`); null when the read failed. */
    load: (id: string, after?: number) => Promise<{ rows: LogRow[]; next?: number } | null>;
    onclose: () => void;
  }
  let { entry, names, load, onclose }: Props = $props();

  let rows = $state.raw<LogRow[] | null>(null);
  let failed = $state(false);
  /** The cursor past the rows shown (none: all shown). */
  let next = $state<number | undefined>(undefined);
  let more = $state<'idle' | 'busy' | 'failed'>('idle');
  $effect(() => {
    const id = entry.id;
    rows = null;
    failed = false;
    next = undefined;
    more = 'idle';
    void load(id).then((r) => {
      if (id !== entry.id) return;
      if (r) ((rows = r.rows), (next = r.next));
      else failed = true;
    });
  });
  /** もっと見る: the next page appended. */
  async function loadMore(): Promise<void> {
    const id = entry.id, after = next;
    if (after === undefined || more === 'busy') return;
    more = 'busy';
    const r = await load(id, after);
    if (id !== entry.id) return;
    if (!r) return void (more = 'failed');
    rows = [...(rows ?? []), ...r.rows];
    next = r.next;
    more = 'idle';
  }

  const parse = (s: string | null): Record<string, unknown> | null => {
    if (s === null) return null;
    try {
      return JSON.parse(s) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const whoName = (w: string): string => (w === 'A' || w === 'B' ? names[w] : w === 'imp' ? '取り込み' : w);
  const when = (at: string): string => {
    const ms = Date.parse(at);
    return `${localDateAt(ms).replace(/-/g, '/')} ${clockAt(ms)}`;
  };
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), onclose())} />

<aside class="drawer" aria-label="履歴" data-desk-drawer={entry.id}>
  <header>
    <h2>履歴 <small>{entry.d} {entry.desc || '（メモなし）'}</small></h2>
    <NavButton kind="close" onclick={onclose} data-desk-drawer-close />
  </header>
  {#if failed}
    <p class="soft">履歴を読み込めませんでした</p>
  {:else if !rows}
    <p class="soft">…</p>
  {:else if !rows.length}
    <p class="soft">まだ履歴がありません</p>
  {:else}
    <ol class="log">
      {#each rows as [seq, at, who, , , before, after] (seq)}
        {@const b = parse(before)}
        {@const a = parse(after)}
        <li data-log-seq={seq}>
          <div class="meta"><strong class="who who-{who}">{whoName(who)}</strong><span class="soft">{when(at)}</span>{#if !b}<span class="tag">作成</span>{/if}</div>
          {#if a}
            <ul class="chg">
              {#each diffFields(b, a) as [k, x, y] (k)}
                <li data-log-field={k}><span class="k">{fieldLabel(k)}</span> {#if b}<span class="was">{fieldValue(k, x, names)}</span> → {/if}<span class="now">{fieldValue(k, y, names)}</span></li>
              {:else}
                <li class="soft">変更なし</li>
              {/each}
            </ul>
          {/if}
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
    position: absolute; top: 0; right: 0; bottom: 0; width: 380px; z-index: 6; display: flex; flex-direction: column; background: var(--c-cream);
    border-left: 2px solid var(--c-lip); box-shadow: var(--sh-float); overflow: hidden;
  }
  header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 8px 8px 16px; border-bottom: 2px solid var(--c-lip); }
  h2 { font-size: 16px; margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h2 small { font-size: 13px; color: var(--c-ink-soft); margin-left: 6px; }
  .soft { color: var(--c-ink-soft); }
  p { margin: 16px; }
  .log { list-style: none; margin: 0; padding: 12px 16px; overflow-y: auto; display: grid; gap: 12px; }
  .log > li { background: var(--c-card); border-radius: 12px; padding: 10px 12px; display: grid; gap: 6px; }
  .meta { display: flex; gap: 8px; align-items: baseline; font-size: 13px; }
  .who-A { color: var(--person-a); }
  .who-B { color: var(--person-b); }
  .tag { font-size: 13px; font-weight: 700; padding: 0 6px; border-radius: 999px; background: var(--ok-bg); }
  .chg { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; font-size: 13px; }
  .k { display: inline-block; min-width: 76px; color: var(--c-ink-soft); font-weight: 700; }
  .was { text-decoration: line-through; color: var(--c-ink-soft); }
  .now { font-weight: 700; }
</style>
