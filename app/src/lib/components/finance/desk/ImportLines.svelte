<script lang="ts">
  // The import's review table (BankImport.svelte's lines shown; docs/finance.md "The desk's import"): a row a line,
  // windowed (window.ts). A click or Space toggles Include, ↑/↓ move, Home/End, Shift-click a range, keys 1-3 a split
  // preset (the line included too), Enter or F2 its memo; a new entry's memo, split or category edited in place. The
  // Note column says why (the whole reason in its title) and holds the row's actions: Make a rule only on the row
  // under the mouse or the cursor's. The edits are the parent's (`on`).
  import { tick } from 'svelte';
  import { memoParts } from '#lib/contract/bankMemo.ts';
  import { finSplit, type FinEntry } from '#lib/contract/finance.ts';
  import { isOffer, isReviewable } from '#lib/finance/import/apply.ts';
  import type { LineEdit, StagedLine } from '#lib/finance/import/types.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import { otherOf } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';
  import { shareText } from '../entryDraft.ts';
  import CatPicker from './CatPicker.svelte';
  import { catOf } from './catPick.ts';
  import { splitText, SPLIT_PRESETS } from './labels.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';

  /** What a row's controls ask of the staging (BankImport.svelte). */
  export interface LineActs {
    /** Include on or off for these lines (the reviewable ones). */
    inc: (keys: readonly string[], on: boolean) => void;
    /** A split preset (the line included too, a suggested link dropped for a new entry). */
    preset: (l: StagedLine, ps: number) => void;
    /** A line's edit merged over its others. */
    edit: (key: string, e: LineEdit) => void;
    makeRule: (l: StagedLine) => void;
    show: (e: FinEntry) => void;
  }
  interface Props {
    visible: StagedLine[];
    ledger: Ledger;
    names: Record<PersonId, string>;
    me: PersonId;
    on: LineActs;
  }
  let { visible, ledger, names, me, on }: Props = $props();

  const other = $derived(otherOf(me));
  const cats = $derived(ledger.config.cats);
  let top = $state(0);
  let height = $state(600);
  let grid = $state<HTMLElement | null>(null);
  const { first, last } = $derived(rowWindow(top, height, visible.length, ROW_H));
  const shown = $derived(visible.slice(first, last));

  // ---- a click or Space toggles, ↑/↓ move, Shift-click a range ----
  let cursor = $state(0);
  let anchor: number | null = null;
  function toggle(pos: number, range = false): void {
    const l = visible[pos];
    if (!l || !isReviewable(l)) return;
    const to = !l.included;
    if (range && anchor !== null) {
      const [a, b] = anchor < pos ? [anchor, pos] : [pos, anchor];
      on.inc(visible.slice(a, b + 1).map((x) => x.key), to);
    } else on.inc([l.key], to);
    anchor = pos;
    cursor = pos;
  }
  function rowClick(ev: MouseEvent, pos: number): void {
    if ((ev.target as HTMLElement).closest('button, select, input:not([data-imp-inc]), a, [data-imp-edit]')) return;
    if (ev.detail > 1) return;
    if (ev.shiftKey) document.getSelection()?.removeAllRanges();
    toggle(pos, ev.shiftKey);
  }
  async function focusRow(pos: number): Promise<void> {
    if (!visible.length) return;
    cursor = Math.max(0, Math.min(visible.length - 1, pos));
    if (grid) {
      const y = cursor * ROW_H;
      if (y < grid.scrollTop) grid.scrollTop = y;
      else if (y + 2 * ROW_H > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + 2 * ROW_H - grid.clientHeight;
      top = grid.scrollTop;
    }
    await tick();
    grid?.querySelector<HTMLElement>(`[data-imp-pos="${cursor}"]`)?.focus({ preventScroll: true });
  }
  function gridKeys(ev: KeyboardEvent): void {
    if (editing || (ev.target as HTMLElement).closest('input, select, textarea') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const l = visible[cursor];
    const key = ['1', '2', '3'].indexOf(ev.key);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') (ev.preventDefault(), void focusRow(cursor + (ev.key === 'ArrowDown' ? 1 : -1)));
    else if (ev.key === 'Home' || ev.key === 'End') (ev.preventDefault(), void focusRow(ev.key === 'Home' ? 0 : visible.length - 1));
    else if (ev.key === ' ' && !(ev.target as HTMLElement).closest('button')) (ev.preventDefault(), toggle(cursor, ev.shiftKey));
    else if (key >= 0 && l && isReviewable(l) && l.act.k !== 'settle') (ev.preventDefault(), on.preset(l, SPLIT_PRESETS[key]));
    else if ((ev.key === 'Enter' || ev.key === 'F2') && l && isReviewable(l) && !(ev.target as HTMLElement).closest('button')) (ev.preventDefault(), startEdit(l, 'desc'));
  }

  // ---- a cell edited in place: the new entry's memo, split or category ----
  type Col = 'desc' | 'ps' | 'cat';
  let editing = $state<{ key: string; col: Col; value: string } | null>(null);
  function startEdit(l: StagedLine, col: Col): void {
    editing = { key: l.key, col, value: col === 'ps' ? shareText(l.entry.ps) : l.entry[col] };
  }
  function commitEdit(): void {
    if (!editing) return;
    const { key, col, value } = editing;
    editing = null;
    if (col === 'ps') {
      const ps = percentBp(value);
      if (ps !== null) on.edit(key, { ps });
    } else on.edit(key, { [col]: value });
    void focusRow(cursor);
  }
  function editKeys(ev: KeyboardEvent): void {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), ev.stopPropagation(), commitEdit());
    else if (ev.key === 'Escape') (ev.preventDefault(), ev.stopPropagation(), (editing = null), void focusRow(cursor));
  }
  const focus = (el: HTMLInputElement) => (el.focus(), el.select());

  const signed = (y: number): string => (y > 0 ? `+${yen(y)}` : yen(y));
  const entryOfAct = (l: StagedLine): FinEntry | undefined => (l.act.k === 'link' ? ledger.all.get(l.act.id) : l.held?.x ? ledger.all.get(l.held.x) : undefined);
  /** A line left out as the Split cell says it (a differs line kept: as it was). */
  const offWord = (l: StagedLine): string => (l.keep ? 'Kept as it was' : l.offAs === 'p' ? 'Personal' : 'Not spending');
</script>

<div class="grid" role="grid" aria-label="Statement lines" tabindex="-1" aria-rowcount={visible.length} style:--row-h="{ROW_H}px" bind:this={grid} bind:clientHeight={height}
  onscroll={(e) => (top = e.currentTarget.scrollTop)} onkeydown={gridKeys} data-imp-grid data-rows={visible.length}>
  <div class="tr head" role="row">
    <span class="th" role="columnheader">Include</span><span class="th" role="columnheader">Date</span><span class="th" role="columnheader">Memo</span>
    <span class="th num" role="columnheader">Amount</span><span class="th" role="columnheader" title="payer : other, and the other’s part (keys 1, 2, 3)">Split</span>
    <span class="th" role="columnheader">Category</span><span class="th" role="columnheader">Note</span>
  </div>
  <div class="tbody">
    <div class="space" style:height="{visible.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
      {#each shown as l, k (l.key)}
        {@const pos = first + k}
        {@const can = isReviewable(l)}
        {@const linked = entryOfAct(l)}
        {@const writes = can && l.included && l.act.k !== 'link'}
        <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keys: Space, ↑/↓) -->
        <div class="tr g-{l.state}" class:inc={can && l.included} class:cur={pos === cursor} role="row" tabindex={pos === cursor ? 0 : -1} aria-selected={can && l.included}
          onclick={(e) => rowClick(e, pos)} onfocus={() => (cursor = pos)} data-imp-line={l.key} data-imp-pos={pos} data-state={l.state} data-inc={String(can && l.included)}
          data-offer={can && isOffer(l) ? l.act.k : null} data-keep={l.keep || null}>
          <span class="td" role="gridcell"><input type="checkbox" checked={can && l.included} disabled={!can} tabindex="-1" aria-label="Include row {l.row ?? ''}" data-imp-inc /></span>
          <span class="td" role="gridcell" data-col="d"><span class="v">{l.d}</span></span>
          <span class="td" role="gridcell" data-col="desc" title={l.memo} data-memo={l.memo}>
            {#if editing?.key === l.key && editing.col === 'desc'}
              <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Memo" data-imp-edit />
            {:else}<span class="v">{writes ? l.entry.desc || l.label : l.label || '(no memo)'}</span>{/if}
          </span>
          <span class="td num" role="gridcell" data-col="amt"><span class="v">{signed(l.yen)}</span></span>
          <span class="td split" role="gridcell" data-col="ps">
            {#if !can || !l.included}<span class="soft">{can ? offWord(l) : '—'}</span>
            {:else if l.act.k === 'link'}<span class="soft">Linked</span>
            {:else if l.act.k === 'settle'}<span class="soft">Settlement</span>
            {:else if editing?.key === l.key && editing.col === 'ps'}
              <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Split (the payer’s %)" placeholder="%" data-imp-edit />
            {:else}
              {@const custom = !(SPLIT_PRESETS as readonly number[]).includes(l.entry.ps)}
              {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={l.entry.ps === bp} onclick={() => on.preset(l, bp)} data-imp-preset={bp}>{splitText(bp)}</button>{/each}
              <button type="button" class="mini custom" aria-pressed={custom} title="Another split: type the payer’s %" onclick={() => startEdit(l, 'ps')} data-imp-custom>{custom ? splitText(l.entry.ps) : 'Other'}</button>
              <span class="otheryen" title="{names[other]}’s part" data-imp-other={finSplit(-l.yen, l.entry.ps).otherYen}>{names[other]} {yen(finSplit(-l.yen, l.entry.ps).otherYen)}</span>
            {/if}
          </span>
          <span class="td" role="gridcell" data-col="cat">
            {#if editing?.key === l.key && editing.col === 'cat'}
              <CatPicker {cats} bind:value={editing.value} keep={l.entry.cat} label="Category" onpick={commitEdit} oncancel={() => ((editing = null), void focusRow(cursor))}
                onblur={() => editing && catOf(editing.value, cats, l.entry.cat) !== null && commitEdit()} {@attach focus} data-imp-edit />
            {:else if can && (writes || (!l.included && l.offAs === 'p'))}
              <button type="button" class="cell" class:soft={!l.entry.cat} onclick={() => startEdit(l, 'cat')}>{l.entry.cat || 'Uncategorized'}</button>
            {:else if linked}<span class="v soft">{linked.cat}</span>{/if}
          </span>
          <span class="td why" role="gridcell" title={l.why} data-imp-why>
            <span class="txt">{l.why}</span>
            {#if l.unresolved && l.old}
              <span class="miss">Its old entry stays:</span>
              <button type="button" class="mini" onclick={() => on.edit(l.key, { act: { k: 'link', id: l.old!.id }, included: true, old: undefined })} data-imp-relink>Relink</button>
              <button type="button" class="mini" onclick={() => on.edit(l.key, { old: 'del' })} data-imp-delold>Delete it</button>
            {:else if l.delOld}
              <span class="soft">Old entry deleted</span><button type="button" class="mini" onclick={() => on.edit(l.key, { old: undefined })} data-imp-keepold>Keep it</button>
            {/if}
            {#if can && isOffer(l) && !l.included}<button type="button" class="mini" title="Include it as suggested (or its tick, or Space)" onclick={() => on.inc([l.key], true)} data-imp-accept>Accept</button>{/if}
            {#if l.rename}<label class="row ren"><input type="checkbox" checked={l.renameOn} onchange={(ev) => on.edit(l.key, { rename: ev.currentTarget.checked })} aria-label="Update its entry's memo" data-imp-rename />Update memo</label>{/if}
            {#if can && l.included && l.act.k === 'link' && linked?.k === 'x'}<button type="button" class="mini" onclick={() => on.edit(l.key, { act: { k: 'new' }, included: true })} data-imp-asnew>New entry</button>{/if}
            {#if linked}<button type="button" class="mini" title="Open its History" onclick={() => on.show(linked)} data-imp-own={linked.id}>Show</button>{/if}
            {#if can && l.act.k !== 'link' && l.act.k !== 'settle' && memoParts(l.memo).shop}<button type="button" class="mini rule" title="A rule for this shop: new lines of it start out as this one is now" onclick={() => on.makeRule(l)} data-imp-make-rule>Make a rule</button>{/if}
          </span>
        </div>
      {/each}
    </div>
    {#if !visible.length}<p class="empty" data-imp-empty>No lines here</p>{/if}
  </div>
</div>

<style>
  /* Include, Date, Memo, Amount, Split (three presets, another, the other's yen), Category, Note (its reason readable
     at 1024: a minimum width) */
  :global(.imp) .grid { --cols: 56px 96px minmax(140px, 2fr) 96px 300px minmax(96px, 1fr) minmax(200px, 1.6fr); }
  .ren { flex: none; gap: 4px; }
  /* Make a rule: only on the row under the mouse or the cursor's (kept in the layout, so nothing moves) */
  .tr:not(.cur):not(:hover) .rule { opacity: 0; }
  .tr:not(.cur):not(:hover):focus-within .rule { opacity: 1; }
</style>
