<script lang="ts">
  // The table's keyboard shortcuts (EntryTable.svelte's ?): a popover over the grid, Esc or Close shuts it (the focus
  // back where it was: the table's). The keys themselves: gridNav.ts.
  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Esc closes it) -->
<div class="help" role="dialog" aria-label="Keyboard shortcuts" tabindex="-1" data-desk-shortcuts
  onkeydown={(ev) => ev.key === 'Escape' && (ev.preventDefault(), ev.stopPropagation(), onclose())}>
  <div class="helphead"><strong>Keyboard shortcuts</strong><button type="button" class="x" aria-label="Close" onclick={onclose}>Close</button></div>
  <p class="needs">Marked ✎: only with Edit on (⌘E).</p>
  <dl>
    <dt>⌘E</dt><dd>Edit on / off (off again after 10 minutes idle)</dd>
    <dt>↑ ↓ ← →</dt><dd>Move (⌘ to the edge, Home / End to the row’s ends, PageUp / PageDown)</dd>
    <dt>Shift + arrows / drag</dt><dd>Select a range (or Shift + click)</dd>
    <dt>Type ✎</dt><dd>Edit, replacing the value</dd>
    <dt>Enter / F2 ✎</dt><dd>Edit, keeping the value (or double-click, or the bar above)</dd>
    <dt>Enter / Shift + Enter ✎</dt><dd>Save and move down / up</dd>
    <dt>Tab / Shift + Tab</dt><dd>Save and move right / left</dd>
    <dt>Esc</dt><dd>Stop editing, clear the range</dd>
    <dt>Delete ✎</dt><dd>Clear memos and categories (rows stay)</dd>
    <dt>⌘C</dt><dd>Copy the range (works with spreadsheets)</dd>
    <dt>⌘V ✎</dt><dd>Paste a block (previewed first)</dd>
    <dt>⌘D ✎</dt><dd>Fill down · drag the corner to repeat the block down</dd>
    <dt>⌘Enter ✎</dt><dd>Put the typed value in the whole column of the range</dd>
    <dt>⌘Z</dt><dd>Undo (a paste all at once; a grid change only with Edit on)</dd>
    <dt>Space / ⌘A ✎</dt><dd>Select the row / all shown</dd>
    <dt>⌥Enter</dt><dd>The row’s History</dd>
    <dt>⌘⇧S</dt><dd>Sort by the column (again: the other way)</dd>
    <dt>/</dt><dd>Search</dd>
  </dl>
</div>

<style>
  .help {
    position: absolute; top: 36px; right: 8px; z-index: 6; width: 440px; max-height: calc(100% - 52px); overflow: auto; padding: 12px 14px; background: var(--f-surface);
    border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow-overlay); font-size: 13px;
  }
  .helphead { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .helphead strong { font-weight: 600; font-size: 14px; }
  .help dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; margin: 0; }
  .help dt { font-weight: 600; white-space: nowrap; }
  .help dd { margin: 0; color: var(--ink-2); }
  .needs { margin: 0 0 8px; color: var(--ink-2); }
</style>
