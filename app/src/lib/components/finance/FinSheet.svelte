<script lang="ts">
  // One of お金's sheets (docs/finance.md "The phone"): the one title bar (ui/NavBar: ‹ on the left only on a level,
  // the title centred, ✕ on the right), in お金's skin (fin.css), one scroller, a footer over a hairline (`footer`), or a
  // form's one verb in ui/Sheet's slim footer bar above the keyboard (`verb`, 追加 / 保存); `full`: the whole screen
  // (its height the visible part above the keyboard), else half-height with ui/Sheet's handle (`swipe`), dragged down
  // from it or the bar to dismiss. ui/Sheet's `bare` frame gives the dialog, backdrop, Esc (‹ while one shows) and the discard
  // question (`dirty`, which ✕, a swipe, the backdrop and Esc ask). `ask`: a question, ui/ConfirmSheet's (no ✕,
  // キャンセル + the verb in the danger colour).
  // Levels inside it (SettingsSheet, EntryForm's 履歴): `depth`, `backTo`, `onback` are NavBar's; `shown` the level's
  // name (data-fin-sheet).
  // A low toast from before it opened is dismissed (it would stand over the sheet's text); `keepToast`: a sheet opened
  // by a write, whose toast says it.
  import { untrack, type ComponentProps, type Snippet } from 'svelte';
  import Sheet from '../ui/Sheet.svelte';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import { finAccent } from './accent.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  type SheetProps = ComponentProps<typeof Sheet>;
  interface Props {
    title: string;
    name: string;
    /** The level shown's name (data-fin-sheet; default `name`). */
    shown?: string;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    /** A form's one action (ui/Sheet's slim footer bar). */
    verb?: SheetProps['verb'];
    /** A question: its verb (danger) and what it does (ui/ConfirmSheet: no ✕, キャンセル + the verb). */
    ask?: { verb: string; onyes: () => void } | null;
    focusField?: boolean;
    full?: boolean;
    /** The form in it holds input not saved (ui/Sheet's `dirty`). */
    dirty?: () => boolean;
    keepToast?: boolean;
    depth?: number;
    backTo?: string;
    onback?: (() => void) | null;
  }
  let { title, name, shown, onclose, children, footer, verb, ask = null, focusField = false, full = false, dirty, keepToast = false, depth = 0, backTo, onback = null }: Props = $props();
  untrack(() => !keepToast && toasts.current?.low && !toasts.current.action && toasts.dismiss());
  let open = $state(true);
  let sheet: { guard(run: () => void): void } | undefined = $state();
  /** `run` once nothing is unsaved, else after 破棄する (the sheet's question: a level's ‹). */
  export const guard = (run: () => void): void => (sheet ? sheet.guard(run) : run());
</script>

{#snippet body()}
  <div class="fin fsheet" class:full data-fin-sheet={shown ?? name} data-fin-accent={finAccent.current}>
    <header class="fsheet__header" data-sheet-grip={full ? undefined : ''}>
      <NavBar {title} {depth} {backTo} {onback} onclose={ask ? null : () => (open = false)} />
    </header>
    <div class="fsheet__body" class:barred={!!verb || !!ask}>{@render children()}</div>
    {#if footer}<footer class="fsheet__footer" data-toast-floor>{@render footer()}</footer>{/if}
  </div>
{/snippet}
<!-- (a question or not is the instance's for its life: FinConfirm passes `ask`, nothing else does) -->
{#if ask}
  <ConfirmSheet bind:this={sheet} bind:open label={title} name={name} {onclose} verb={ask.verb} onyes={ask.onyes} danger {focusField} {dirty} bare={full ? 'full' : true} swipe={!full}>{@render body()}</ConfirmSheet>
{:else}
  <Sheet bind:this={sheet} bind:open label={title} name={name} {onclose} {focusField} {dirty} {verb} bare={full ? 'full' : true} swipe={!full}>{@render body()}</Sheet>
{/if}

<style>
  .fsheet { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding-bottom: var(--kb, 0px); background-color: var(--f-surface); }
  .fsheet__header { flex: none; padding: 10px calc(var(--side) + var(--safe-right)) 2px calc(var(--side) + var(--safe-left)); }
  .full > .fsheet__header { padding-top: calc(var(--ui-top) + 4px); }
  .fsheet__body {
    /* (positioned: a level popped leaves over the one below, absolute in it) */
    position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden auto; overscroll-behavior: contain;
    padding: 4px calc(var(--side) + var(--safe-right)) 16px calc(var(--side) + var(--safe-left));
  }
  .full > .fsheet__body { padding-top: 12px; }
  /* (the last thing, but over ui/Sheet's footer bar: its own padding then) */
  .fsheet__body:last-child:not(.barred) { padding-bottom: var(--pad-foot); }
  .fsheet__footer {
    flex: none; display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); border-top: 1px solid var(--line);
    padding: 10px calc(var(--side) + var(--safe-right)) var(--pad-foot) calc(var(--side) + var(--safe-left));
  }
  .fsheet__footer > :global(.fbtn--icon:first-child) { margin-inline-start: -12px; }
</style>
