<script lang="ts">
  // A category picker (catPick.ts): a text box that filters Settings' categories as it's typed, ↑ ↓ to move, Enter or
  // Tab to take the one marked, a click to take one; anything else refused with why. The grid's cell (EntryTable: its
  // keys passed on, `onkeys`, after the marked one is taken), the import's column and bulk bar, the Bank tab's personal
  // category, an import rule's form. The list in the top layer (a popover), so a cell's or a panel's edge never cuts it.
  import type { Action } from 'svelte/action';
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { catChoices, catOf, notACat } from './catPick.ts';

  interface Props extends Omit<HTMLInputAttributes, 'value' | 'onkeydown' | 'onblur'> {
    cats: readonly string[];
    value: string;
    /** The row's own category (a choice even when Settings has dropped it). */
    keep?: string;
    /** None ('') a choice, and its words. */
    none?: string | null;
    label: string;
    /** A choice taken (Enter, Tab, a click): its category. */
    onpick?: (cat: string) => void;
    /** The keys, once the marked choice is in `value` (the grid's own Enter, Tab and Esc). */
    onkeys?: (ev: KeyboardEvent) => void;
    /** Esc (without `onkeys`). */
    oncancel?: () => void;
    onblur?: () => void;
    /** Outside's refusal (the grid's: cellWrite); else the picker's own. */
    error?: string | null;
    errorId?: string;
    use?: Action<HTMLInputElement>;
  }
  let { cats, value = $bindable(''), keep = '', none = 'Uncategorized', label, onpick, onkeys, oncancel, onblur, error = null, errorId, use = () => {}, ...rest }: Props = $props();

  const uid = $props.id();
  let input = $state<HTMLInputElement>();
  let pop = $state<HTMLElement>();
  let open = $state(false);
  let active = $state(0);
  /** The mark moved by ↑ ↓ since the last key typed (Enter then takes it over what's typed). */
  let moved = false;
  let own = $state<string | null>(null);
  const choices = $derived(catChoices(value, cats, keep, none !== null));
  const shownError = $derived(error ?? own);
  const word = (c: string) => c || none || '';

  /** The list opened under the box (the top layer's: placed by the box's rect), the current choice marked. */
  function show(): void {
    if (!input || !pop) return;
    const r = input.getBoundingClientRect();
    Object.assign(pop.style, { left: `${r.left}px`, top: `${r.bottom + 2}px`, minWidth: `${Math.max(r.width, 140)}px` });
    if (!open) pop.showPopover?.();
    open = true;
    moved = false;
    const at = choices.indexOf(catOf(value, cats, keep) ?? '\u0000');
    active = at >= 0 ? at : 0;
  }
  function hide(): void {
    if (open) pop?.hidePopover?.();
    open = false;
  }
  /** The marked choice taken into `value` when the mark was moved, or what's typed isn't one. */
  function takeMarked(): void {
    if (open && choices[active] !== undefined && (moved || catOf(value, cats, keep) === null)) value = choices[active];
    moved = false;
  }
  function pick(): void {
    const c = catOf(value, cats, keep);
    if (c === null) return void (own = notACat(value.trim()));
    own = null;
    value = c;
    hide();
    onpick?.(c);
  }
  function keys(ev: KeyboardEvent): void {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!open) return show();
      const n = choices.length;
      if (n) (active = (active + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n), (moved = true);
      return;
    }
    if (ev.key === 'Enter' || ev.key === 'Tab') takeMarked();
    if (onkeys) {
      if (ev.key === 'Enter' || ev.key === 'Tab' || ev.key === 'Escape') hide();
      return onkeys(ev);
    }
    if (ev.key === 'Enter') (ev.preventDefault(), ev.stopPropagation(), pick());
    else if (ev.key === 'Escape' && (open || oncancel)) (ev.preventDefault(), ev.stopPropagation(), hide(), oncancel?.());
  }
  function typed(): void {
    own = null;
    moved = false;
    if (!open) show();
    active = 0;
  }
  function clicked(ev: MouseEvent, c: string): void {
    // (the box keeps the focus: no blur commits before the choice)
    ev.preventDefault();
    value = c;
    if (onkeys) hide();
    if (onkeys) onpick?.(c);
    else pick();
  }
  $effect(() => () => hide());
</script>

<input bind:this={input} bind:value type="text" role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open} aria-controls="{uid}-list"
  aria-activedescendant={open && choices[active] !== undefined ? `${uid}-${active}` : undefined} aria-invalid={shownError ? 'true' : undefined}
  aria-describedby={shownError ? (errorId ?? `${uid}-err`) : undefined} autocomplete="off" spellcheck="false" use:use
  onfocus={show} oninput={typed} onkeydown={keys} onblur={() => (hide(), onblur?.())} {...rest} />
<ul bind:this={pop} id="{uid}-list" class="catpop" role="listbox" aria-label={label} popover="manual" data-cat-list>
  {#each choices as c, i (c)}
    <!-- svelte-ignore a11y_click_events_have_key_events (the box's keys: ↑ ↓ Enter) -->
    <li id="{uid}-{i}" role="option" aria-selected={i === active} class:soft={!c} onmousedown={(e) => clicked(e, c)} onmouseenter={() => (active = i)} data-cat-option={c}>{word(c)}</li>
  {:else}<li class="soft" role="presentation">No such category</li>{/each}
</ul>
{#if own && !error}<span class="caterr" id="{uid}-err" role="alert" data-cat-error>{own}</span>{/if}

<style>
  .catpop { position: fixed; inset: auto; margin: 0; padding: 2px 0; list-style: none; max-height: 240px; overflow-y: auto; background: var(--f-surface); color: var(--ink);
    border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow-overlay); font-size: 13px; }
  .catpop li { padding: 4px 8px; cursor: pointer; white-space: nowrap; }
  .catpop li[aria-selected='true'] { background: var(--sunken); }
  .soft { color: var(--ink-2); }
  .caterr { display: block; color: var(--danger); font-size: 13px; }
</style>
