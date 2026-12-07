<script lang="ts">
  // A failed load, every sheet's one look (docs/design.md "Unified kit"): a yuzu-tinted row, the one string
  // 「読み込めませんでした」 (common.loadFailed; `cause`: 「読み込めませんでした（オフライン）」), or what failed in the caller's
  // words (`text`), and もう一度 (sunk while a load is on its way). Whatever was shown before
  // stays under it. More attributes (a data-* for tests) go on the row. `tone="bad"`: an act that failed (coral); no
  // `onretry`: nothing to try again (no button).
  import type { HTMLAttributes } from 'svelte/elements';
  import Phrases from './Phrases.svelte';
  import { scoped } from '#lib/i18n/index.ts';

  type Props = Omit<HTMLAttributes<HTMLDivElement>, 'class'> & {
    /** What failed in the caller's words; absent: common.loadFailed (with `cause` in brackets). */
    text?: string;
    cause?: string;
    /** The cause: offline (common.offline). */
    offline?: boolean;
    onretry?: () => void;
    busy?: boolean;
    tone?: 'bad';
    /** The button's label, when not もう一度. */
    retry?: string;
  };
  let { text, cause, offline = false, onretry, busy = false, retry, tone, ...rest }: Props = $props();
  const { t } = scoped();
  const said = $derived(text ?? (cause || offline ? t('common.loadFailedCause', { cause: cause ?? t('common.offline') }) : t('common.loadFailed')));
</script>

<div class="card dense load-error" class:bad={tone === 'bad'} aria-live="polite" {...rest}><div class="row">
  <span class="prl"><Phrases text={said} /></span>
  {#if onretry}<button type="button" class="btn small paper" data-sfx="tick" aria-disabled={busy} onclick={() => busy || onretry()}>{retry ?? t('state.retry')}</button>{/if}
</div></div>

<style>
  /* an information row (theme.css .card.dense .row), tinted */
  .load-error { width: 100%; background: var(--warn-soft); }
  .load-error.bad { color: var(--coral-text); background: color-mix(in srgb, var(--c-coral) 18%, var(--card)); }
  .btn { flex: none; }
</style>
