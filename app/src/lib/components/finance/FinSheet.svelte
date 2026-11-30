<script lang="ts">
  // One of お金's sheets (docs/finance.md "The phone"): a title bar (title, ✕), one scroller, a footer over a hairline;
  // `full`: the whole screen. ui/Sheet's `bare` frame gives the dialog, backdrop, Esc and the discard question (`dirty`).
  // A low toast from before it opened is dismissed (it would stand over the sheet's text); `keepToast`: a sheet opened
  // by a write, whose toast says it.
  import { untrack, type Snippet } from 'svelte';
  import Sheet from '../ui/Sheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import { finAccent } from './accent.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  interface Props {
    title: string;
    name: string;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    focusField?: boolean;
    full?: boolean;
    /** The form in it holds input not saved (ui/Sheet's `dirty`). */
    dirty?: () => boolean;
    keepToast?: boolean;
  }
  let { title, name, onclose, children, footer, focusField = false, full = false, dirty, keepToast = false }: Props = $props();
  untrack(() => !keepToast && toasts.current?.low && !toasts.current.action && toasts.dismiss());
  let open = $state(true);
  let sheet: Sheet | undefined = $state();
</script>

<Sheet bind:this={sheet} bind:open label={title} name={name} {onclose} {focusField} {dirty} bare={full ? 'full' : true}>
  <div class="fin fsheet" class:full data-fin-sheet={name} data-fin-accent={finAccent.current}>
    <header class="fsheet__header">
      <h2 class="fsheet__title">{title}</h2>
      <button type="button" class="fbtn fbtn--icon fsheet__close" aria-label={t('fin.close')} data-fin-sheet-close data-sfx="back"
        onclick={() => sheet?.guard(() => (open = false))}><FinIcon name="close" /></button>
    </header>
    <div class="fsheet__body">{@render children()}</div>
    {#if footer}<footer class="fsheet__footer" data-toast-floor>{@render footer()}</footer>{/if}
  </div>
</Sheet>

<style>
  .fsheet { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding-bottom: var(--kb, 0px); background-color: var(--f-surface); }
  .fsheet__header {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: 48px;
    padding: 10px calc(var(--side) + var(--safe-right)) 6px calc(var(--side) + var(--safe-left));
  }
  .full > .fsheet__header { padding-top: calc(var(--ui-top) + 4px); border-bottom: 1px solid var(--line); }
  .fsheet__title { min-width: 0; font-size: var(--fs-lg); font-weight: 600; line-height: var(--lh-tight); overflow-wrap: anywhere; }
  /* the glyph on the sides' edge, its 44px hit past it */
  .fsheet__close { margin-inline-end: -12px; }
  .fsheet__body {
    flex: 1 1 auto; min-height: 0; overflow: hidden auto; overscroll-behavior: contain;
    padding: 4px calc(var(--side) + var(--safe-right)) 16px calc(var(--side) + var(--safe-left));
  }
  .full > .fsheet__body { padding-top: 12px; }
  .fsheet__body:last-child { padding-bottom: var(--pad-foot); }
  .fsheet__footer {
    flex: none; display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); border-top: 1px solid var(--line);
    padding: 10px calc(var(--side) + var(--safe-right)) var(--pad-foot) calc(var(--side) + var(--safe-left));
  }
  .fsheet__footer > :global(.fbtn--icon:first-child) { margin-inline-start: -12px; }
</style>
