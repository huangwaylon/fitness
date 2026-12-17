<script lang="ts">
  // The sticky ‹ range › きょう row (けんこう's, ごはん's day and its グラフ): it stays at the top of the panel while the
  // cards scroll under it. The middle (the range, the day) is the caller's, styled there; `end` after きょう (ごはん's
  // グラフ: its period).
  import Icon from '../ui/Icon.svelte';
  import type { Snippet } from 'svelte';

  interface Props {
    /** ‹ and ›'s accessible names. */
    earlier: string;
    later: string;
    today: string;
    /** Whether ‹ / › have anything to show (null: ‹ always does, no aria-disabled). */
    canBack?: boolean | null;
    canOn: boolean;
    /** Already on today (きょう disabled). */
    atToday: boolean;
    onback: () => void;
    onon: () => void;
    ontoday: () => void;
    children: Snippet;
    end?: Snippet;
  }
  let { earlier, later, today, canBack = null, canOn, atToday, onback, onon, ontoday, children, end }: Props = $props();
</script>

<div class="nav">
  <button type="button" class="disc" data-nav="back" aria-label={earlier} aria-disabled={canBack === null ? undefined : !canBack} data-sfx="tick" onclick={onback}>
    <Icon name="back" size={20} />
  </button>
  {@render children()}
  <button type="button" class="disc" data-nav="on" aria-label={later} aria-disabled={!canOn} data-sfx="tick" onclick={onon}>
    <Icon name="chevron-right" size={20} />
  </button>
  <button type="button" class="disc pill today" data-nav="today" aria-disabled={atToday} data-sfx="tick" onclick={ontoday}><span>{today}</span></button>
  {@render end?.()}
</div>

<style>
  .nav {
    position: sticky; top: -6px; z-index: 2; display: flex; align-items: center; gap: 8px; min-width: 0;
    margin: 0 -8px; padding: 2px 8px 4px; background: var(--surface);
  }
  .nav::after { content: ''; position: absolute; left: 0; right: 0; top: 100%; height: 12px; pointer-events: none; background: linear-gradient(var(--surface), transparent); }
  /* ‹ › and 今日: the kit's .disc (今日 its pill), faded while they can't act (theme.css) */
  .today { padding: 0 12px; font: 700 var(--fs-s)/1 var(--font-ui); }
</style>
