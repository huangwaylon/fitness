<script lang="ts">
  // The desk table's formula bar (EntryTable.svelte; docs/finance.md "The desktop"): the name box (F12, B3:F12), the
  // cursor cell's text (edited here as in the cell: the table's commit), the mode (Editing / View only) and the
  // shortcuts' ?. The table keeps the edit; the bar shows it and hands its keys and focus back.
  interface Props {
    /** The name box's text (none while rows are ticked). */
    ref: string;
    /** The cursor cell's text, and whether it may be edited here. */
    text: string;
    writable: boolean;
    /** The open edit is the bar's: `draft` shown and typed into. */
    open: boolean;
    draft: string;
    /** The open edit's refusal (said under the bar). */
    error: string | null;
    /** The cell's name for a screen reader ("Memo, row 3"). */
    label: string;
    editable: boolean;
    help: boolean;
    /** The ? (the shortcuts' focus goes back to it). */
    helpBtn?: HTMLButtonElement;
    onfocus: () => void;
    onblur: (ev: FocusEvent) => void;
    /** A key while the bar's edit is open (the table's editKeys). */
    onkeys: (ev: KeyboardEvent) => void;
    /** A key typed in view only. */
    onlocked: () => void;
    onhelp: () => void;
  }
  let { ref, text, writable, open, draft = $bindable(), error, label, editable, help, helpBtn = $bindable(), onfocus, onblur, onkeys, onlocked, onhelp }: Props = $props();
</script>

<!-- the formula bar: the name box, the cursor cell's text (edited here as in the cell), the shortcuts' ? -->
<div class="fbar" class:editing={editable} data-desk-bar>
  <span class="ref"><span class="vh">Selected cells </span><span data-desk-ref>{ref}</span></span>
  <input class="fx" tabindex="-1" value={open ? draft : text} readonly={!writable} aria-label={label}
    aria-invalid={open && error ? 'true' : undefined} aria-describedby={open && error ? 'desk-cell-error' : undefined}
    autocomplete="off" spellcheck="false" {onfocus} {onblur} oninput={(e) => open && (draft = e.currentTarget.value)}
    onkeydown={(e) => (open ? onkeys(e) : !editable && e.key.length === 1 && !e.metaKey && !e.ctrlKey && onlocked())} data-desk-edit={open || undefined} />
  {#if open && error}<span class="cellerr" id="desk-cell-error" role="alert" data-desk-cell-error>{error}</span>{/if}
  <span class="mode" class:on={editable} data-desk-mode={editable ? 'edit' : 'view'}>{editable ? 'Editing' : 'View only'}</span>
  <button type="button" class="helpbtn" tabindex="-1" bind:this={helpBtn} aria-label="Keyboard shortcuts" aria-expanded={help} onclick={onhelp} data-desk-help>?</button>
</div>

<style>
  .fbar { flex: none; display: flex; align-items: center; height: 32px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--f-surface); position: relative; }
  .ref {
    flex: none; width: 80px; box-sizing: border-box; height: 100%; display: flex; align-items: center; padding: 0 8px; border-right: 1px solid var(--line);
    font-size: 13px; color: var(--ink); white-space: nowrap; overflow: hidden;
  }
  .fx { flex: 1; min-width: 0; height: 100%; box-sizing: border-box; border: 0; border-radius: 0; padding: 0 10px; font-family: inherit; font-size: var(--fs-input); color: var(--ink); background: transparent; }
  .fx:focus { outline: none; box-shadow: inset 0 0 0 2px var(--accent); }
  .fx[readonly] { color: var(--ink-2); }
  .fx[readonly]:focus { box-shadow: inset 0 0 0 1px var(--edge); }
  .fx[aria-invalid='true'] { box-shadow: inset 0 0 0 2px var(--danger); }
  /* view only: the bar's text plain, no caret */
  .fx[readonly] { caret-color: transparent; }
  /* Edit on: a 3px accent line over the bar and its word in the accent; off, View only in the soft ink */
  .fbar.editing { box-shadow: inset 0 3px 0 var(--accent); }
  .mode { flex: none; margin-left: 8px; font-size: 13px; color: var(--ink-3); white-space: nowrap; }
  .mode.on { color: var(--accent); font-weight: 600; }
  .helpbtn {
    flex: none; width: 24px; height: 24px; margin: 0 8px; padding: 0; justify-content: center; border-radius: 50%; font-weight: 600;
  }
  /* (as a cell's: EntryTable .cellerr) under the bar's text */
  .cellerr {
    position: absolute; top: 100%; left: 80px; z-index: 4; padding: 3px 8px; white-space: nowrap;
    font-size: 13px; font-weight: 600; background: var(--f-surface); color: var(--danger); border: 1px solid var(--danger);
  }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
