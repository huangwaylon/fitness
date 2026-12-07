<script lang="ts">
  // The desk's Entries tab (DeskApp.svelte, its shell): the view (filters and sort, kept in the URL), the table
  // (EntryTable.svelte), the toolbar (Undo, Add expense, Settle up, Export, Edit; the bulk controls in the filters' place
  // while rows are ticked), the bulk preview, the Add / Settle up dialog, a row's History asked of the shell's drawer.
  // Mounted while the desk is, shown on its tab: the view and the ticks survive a look at another tab.
  import type { Snippet } from 'svelte';
  import { untrack } from 'svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { Balance } from '#lib/finance/balance.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { sameData } from '#lib/contract/sameData.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { DeskStore } from './deskStore.svelte.ts';
  import { newEntryId } from '../source.ts';
  import { idFor } from './batchKind.ts';
  import { NO_FILTER, runningBalances, sortFor, totalsOf, viewFromParams, viewRows, viewToParams, type DeskFilter, type DeskSort, type SortKey } from './filters.ts';
  import { opBatch, planBulk, stalePlan, type Batch, type BulkChange, type BulkPlan } from './batches.ts';
  import { exportName, exportTable, toCsv, toTsv } from './exportRows.ts';
  import { entryTitle } from './labels.ts';
  import { BACK, CURSOR, closeMenus, download, lastPressed, opener, refocus } from './deskDom.ts';
  import type { HistoryTarget } from '../history.ts';
  import EntryTable from './EntryTable.svelte';
  import BulkPreview from './BulkPreview.svelte';
  import EntryDialog from './EntryDialog.svelte';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    store: DeskStore;
    names: Record<PersonId, string>;
    me: PersonId;
    today: string;
    /** The all-time balance (Settle up's amount). */
    balance: Balance;
    /** The tab shown (else the table unmounted, the view and the ticks kept). */
    active: boolean;
    /** Edit on (the shell's lock: ⌘E, idle), its hint shown, and its toggle. */
    editMode: boolean;
    hint: boolean;
    ontoggleEdit: () => void;
    onlocked: () => void;
    /** A batch sent (the shell's: the status line, 未送信, ⌘Z) and ⌘Z. */
    send: (b: Batch | null) => Promise<void>;
    onundo: () => void;
    say: (t: string) => void;
    /** The shell's History drawer. */
    onhistory: (t: HistoryTarget) => void;
    /** The toolbar (drawn in the shell's top bar; null when this tab goes). */
    ontools: (s: Snippet | null) => void;
    /** The view's URL query (the shell adds the tab and writes it). */
    query?: string;
  }
  let { store, names, me, today, balance, active, editMode, hint, ontoggleEdit, onlocked, send, onundo, say, onhistory, ontools, query = $bindable('') }: Props = $props();

  // ---- the view, as the URL keeps it ----
  const first = viewFromParams(new URLSearchParams(location.search));
  let filter = $state<DeskFilter>(first.filter);
  let sort = $state<DeskSort>(first.sort);
  // (状態's sort goes with its column: Show deleted unticked, back to the default)
  $effect(() => {
    if (!filter.del && sort.key === 'del') sort = sortFor(filter, sort);
  });
  $effect(() => {
    query = viewToParams(filter, sort, new URLSearchParams(location.search)).toString();
  });

  const ledger = $derived(store.ledger);
  const entries = $derived(ledger.entries);
  const bal = $derived(runningBalances(entries));
  const rows = $derived(viewRows(entries, filter, sort, bal, store.linked));
  const totals = $derived(totalsOf(rows));
  const months = $derived([...new Set(entries.map((e) => e.d.slice(0, 7)))].sort().reverse());
  /** The filter's categories: Settings', then any a row still has (Settings may have dropped one). */
  const cats = $derived([...new Set([...ledger.config.cats, ...entries.map((e) => e.cat).filter(Boolean)])]);
  const pending = $derived(new Set(store.unsent.flatMap((b) => b.ops.map((o) => String(o.after.id)))));
  const filtered = $derived(!sameData(filter, NO_FILTER));

  /** The ID column (read only, last): shown on asking, this tab only. */
  let showIds = $state(false);
  let selected = $state.raw(new Set<string>());
  // the selection keeps only rows still in view
  $effect(() => {
    const ids = new Set(rows.map((e) => e.id));
    const s = untrack(() => selected);
    if ([...s].some((id) => !ids.has(id))) selected = new Set([...s].filter((id) => ids.has(id)));
  });
  const chosen = $derived(rows.filter((e) => selected.has(e.id)));

  /** Esc on the desk (nothing else to close): the ticks cleared; false when there were none. */
  export function clearSelection(): boolean {
    if (!selected.size) return false;
    selected = new Set();
    return true;
  }
  let search = $state<HTMLInputElement>();
  /** "/": the search box. */
  export function focusSearch(): void {
    search?.focus();
    search?.select();
  }

  // ---- bulk ----
  let plan = $state<BulkPlan | null>(null);
  let planFrom: HTMLElement | null = null;
  let bulkCat = $state('');
  let bulkPayer = $state<'' | 'A' | 'B'>('');
  let bulkShare = $state('');
  let shareError = $state<string | null>(null);
  /** A bulk change previewed (a select applies on its change, Split % on Enter; the selects back to their prompts). */
  function preview(c: BulkChange): void {
    planFrom = opener();
    plan = planBulk(chosen, entries, c, Date.now(), idFor('bulk'));
    bulkCat = '';
    bulkPayer = '';
    keyed = false;
  }
  /** Whether the keys, not the pointer, last worked a bulk select (a typed letter or an arrow picks an option at once:
   *  previewed only on Enter, never mid-typing). */
  let keyed = false;
  /** A bulk select's event: picked with the pointer, its change previewed; with the keys, its Enter. */
  function pick(ev: Event, c: BulkChange | null): void {
    if (ev instanceof KeyboardEvent) {
      keyed = true;
      if (ev.key !== 'Enter' || ev.isComposing || !c) return;
      ev.preventDefault();
    } else if (keyed) return;
    if (c) preview(c);
  }
  /** Split % (the payer's share, 33.33 kept as typed) previewed on Enter; a bad value said at the field. */
  function bulkSplit(ev: KeyboardEvent): void {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    const bp = percentBp(bulkShare);
    shareError = bp === null ? 'Split: the payer’s share, 0 to 100' : null;
    if (bp !== null) preview({ kind: 'share', bp });
  }
  function closePlan(): void {
    plan = null;
    refocus(planFrom, BACK);
  }
  async function sendPlan(p: BulkPlan): Promise<void> {
    // (a row changed since the preview, by another device: planned again over it and shown again, never written over it)
    if (stalePlan(p, store.current)) {
      const ids = new Set(p.batch.ops.map((op) => String(op.after.id)));
      plan = planBulk(entries.filter((e) => ids.has(e.id)), entries, p.change, Date.now(), idFor('bulk'));
      return say('Changed elsewhere, so the preview was updated');
    }
    plan = null;
    await send(p.batch);
    selected = new Set();
  }

  // ---- Add expense / Settle up ----
  let adding = $state<'x' | 's' | null>(null);
  const settle = $derived(balance.debtor ? { payer: balance.debtor, amt: balance.amt } : null);
  /** The dialog closed: its button has the focus back (the dialog's unmounted, so the browser's own return is lost);
   *  Settle up disabled by the settlement just saved: Add. */
  function closeAdding(): void {
    const was = adding;
    adding = null;
    refocus(document.querySelector(was === 's' ? '[data-desk-settle]' : '[data-desk-add]'), '[data-desk-add]');
  }
  function saveNew(e: FinEntry): void {
    void send(opBatch(idFor('add'), e.k === 's' ? 'Settlement' : `Added: ${e.desc || '(no memo)'}`, 'fin_e', null, { ...e, id: newEntryId() }));
  }
  // a dialog opening closes the menus (never a menu left open under it)
  $effect(() => {
    if (adding || plan) untrack(() => closeMenus());
  });

  // ---- export ----
  const table = () => exportTable(rows, names, bal, store.linked);
  function exportCsv(): void {
    download(exportName(filter.from, filter.to, today, 'csv'), new Blob([toCsv(table())], { type: 'text/csv;charset=utf-8' }));
  }
  async function exportXlsx(): Promise<void> {
    const { toXlsx } = await import('./xlsx.ts');
    download(exportName(filter.from, filter.to, today, 'xlsx'), new Blob([toXlsx(table()) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }
  async function copyTsv(): Promise<void> {
    try {
      await navigator.clipboard.writeText(toTsv(table()));
      say(`Copied ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} (paste into a spreadsheet)`);
    } catch {
      say('Couldn’t copy');
    }
  }
  let exportMenu = $state<HTMLDetailsElement>();

  // the toolbar into the shell's top bar while this tab is shown
  $effect(() => {
    ontools(active ? tools : null);
    return () => ontools(null);
  });
</script>

{#snippet tools()}
  <div class="tools" data-desk-tools>
    <span class="sep" aria-hidden="true"></span>
    <button type="button" class="icon" onclick={onundo} disabled={!store.undoStack.length} aria-label="Undo" title="Undo (⌘Z)" data-desk-undo><Icon name="undo" size={14} stroke={2} /></button>
    <button type="button" class="primary" onclick={() => (adding = 'x')} data-desk-add><Icon name="plus" size={14} stroke={2.4} />Add expense</button>
    <button type="button" onclick={() => (adding = 's')} disabled={!settle} data-desk-settle>Settle up</button>
    <details class="menu" bind:this={exportMenu} data-desk-menu>
      <summary data-desk-export><Icon name="download" size={14} stroke={2} />Export</summary>
      <div class="pop" role="menu">
        <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), exportCsv())} data-export="csv">CSV ({rows.length} {rows.length === 1 ? 'row' : 'rows'})</button>
        <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void exportXlsx())} data-export="xlsx">Excel (.xlsx)</button>
        <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void copyTsv())} data-export="tsv">Copy for a spreadsheet</button>
      </div>
    </details>
    <span class="sep" aria-hidden="true"></span>
    <button type="button" aria-pressed={editMode} onclick={() => (ontoggleEdit(), refocus(document.querySelector(CURSOR), BACK))} title="{editMode ? 'Back to view only' : 'Allow changes in the grid'} (⌘E)" data-desk-editmode>
      <Icon name="edit" size={14} stroke={2} />{editMode ? 'Done editing' : 'Edit'}</button>
    {#if hint}<span class="locked" role="status" data-desk-locked>View only — press Edit to make changes</span>{/if}
    {#if editMode && selected.size}
      {@const catC = () => (bulkCat ? { kind: 'cat' as const, cat: bulkCat } : null)}
      {@const payerC = () => (bulkPayer ? { kind: 'payer' as const, payer: bulkPayer } : null)}
      <div class="bulk" data-desk-bulk={selected.size}>
        <strong>{selected.size} selected</strong>
        <select bind:value={bulkCat} onpointerdown={() => (keyed = false)} onkeydown={(e) => pick(e, catC())} onchange={(e) => pick(e, catC())} aria-label="Change category" data-bulk-cat>
          <option value="">Category…</option>{#each ledger.config.cats as c (c)}<option value={c}>{c}</option>{/each}
        </select>
        <select bind:value={bulkPayer} onpointerdown={() => (keyed = false)} onkeydown={(e) => pick(e, payerC())} onchange={(e) => pick(e, payerC())} aria-label="Change who paid" data-bulk-payer>
          <option value="">Paid by…</option><option value="A">{names.A}</option><option value="B">{names.B}</option>
        </select>
        <input class="pct" inputmode="decimal" bind:value={bulkShare} onkeydown={bulkSplit} oninput={() => (shareError = null)} placeholder="Split %" title="The payer’s share (Enter to preview)"
          aria-label="Split, the payer’s % (Enter to preview)" aria-invalid={shareError ? 'true' : undefined} aria-describedby={shareError ? 'desk-bulk-share-e' : undefined} data-bulk-share />
        {#if shareError}<span class="err small" id="desk-bulk-share-e" role="alert" data-bulk-share-error>{shareError}</span>{/if}
        <button type="button" class="danger" onclick={() => preview({ kind: 'del' })} data-bulk-del>Delete</button>
        {#if chosen.some((e) => e.del !== undefined)}<button type="button" onclick={() => preview({ kind: 'restore' })} data-bulk-restore>Restore</button>{/if}
        <button type="button" onclick={() => (selected = new Set())} data-bulk-clear>Clear selection</button>
      </div>
    {:else}
      <div class="filters" role="search" data-desk-filters>
        <label>From
          <select bind:value={filter.from} data-f="from"><option value={null}>The start</option>{#each months as m (m)}<option value={m}>{m}</option>{/each}</select>
        </label>
        <label>to
          <select bind:value={filter.to} data-f="to"><option value={null}>Now</option>{#each months as m (m)}<option value={m}>{m}</option>{/each}</select>
        </label>
        <select bind:value={filter.payer} aria-label="Paid by" data-f="payer"><option value={null}>Anyone paid</option><option value="A">Paid by {names.A}</option><option value="B">Paid by {names.B}</option></select>
        <select bind:value={filter.cat} aria-label="Category" data-f="cat"><option value={null}>All categories</option><option value="">Uncategorized</option>{#each cats as c (c)}<option value={c}>{c}</option>{/each}</select>
        <select bind:value={filter.kind} aria-label="Type" data-f="kind"><option value={null}>All types</option><option value="x">Expenses</option><option value="s">Settlements</option></select>
        <label class="q"><span class="vh">Search</span>
          <input type="search" bind:this={search} bind:value={filter.q} placeholder="Search (/)" data-f="q"
            onkeydown={(e) => e.key === 'Escape' && (filter.q ? (filter.q = '') : search?.blur())} />
        </label>
        <label class="row"><input type="checkbox" bind:checked={filter.bank} data-f="bank" /> Linked to bank</label>
        <label class="row"><input type="checkbox" bind:checked={showIds} data-f="ids" /> Show IDs</label>
        <label class="row"><input type="checkbox" bind:checked={filter.del} data-f="del" /> Show deleted</label>
        {#if filtered}<button type="button" class="link" onclick={() => (filter = { ...NO_FILTER })} data-f-clear>Clear filters</button>{/if}
      </div>
    {/if}
  </div>
{/snippet}

{#if active}
  <main class="main">
    {#if store.status === 'loading'}
      <p class="soft loading">…</p>
    {:else}
      <EntryTable {rows} all={entries} {bal} {totals} {names} cats={ledger.config.cats} config={ledger.config} {me} {today} {sort} {selected} {pending} showDel={filter.del} showId={showIds} linked={store.linked} onsend={send} current={store.current}
        pressed={lastPressed}
        onsort={(k: SortKey) => (sort = sort.key === k ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: k === 'd' || k === 'amt' || k === 'bal' ? -1 : 1 })}
        editable={editMode} {onlocked} onselect={(s) => (selected = s)} onhistory={(e) => onhistory({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
    {/if}
  </main>
{/if}

<BulkPreview {plan} {names} onsend={(p) => void sendPlan(p)} onclose={closePlan} />
<EntryDialog kind={adding} {settle} config={ledger.config} {names} {me} {today} onsave={saveNew} onclose={closeAdding} />

<style>
  /* (the toolbar drawn in the shell's top bar: its flex items through .tools' display: contents) */
  .soft { color: var(--ink-2); }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .row { display: inline-flex; align-items: center; gap: 6px; }
  .menu { position: relative; }
  .menu summary { list-style: none; }
  .menu summary::-webkit-details-marker { display: none; }
  .pop {
    position: absolute; top: calc(100% + 4px); left: 0; z-index: 8; display: grid; gap: 2px; padding: 6px; min-width: 220px; background: var(--f-surface);
    border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow-overlay);
  }
  .pop button { justify-content: flex-start; border-color: transparent; }

  /* the toolbar (the filters', or the selection's in their place), its fields 13px */
  .tools { display: contents; }
  .tools :is(select, input[type='search'], input.pct) { font-size: 13px; }
  .tools .icon { width: 28px; padding: 0; justify-content: center; }
  .sep { width: 1px; height: 20px; background: var(--line); }
  .filters, .bulk { order: 1; flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-height: 30px; }
  .filters label { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-2); }
  /* the search takes the row's room left (≤ 280px) and gives it back first (down to its placeholder): at 1024 Show
     deleted stays on the row */
  .filters .q { flex: 1 1 0; min-width: 72px; max-width: 280px; }
  .filters .q input { width: 100%; }
  .bulk strong { font-weight: 600; }
  .pct { width: 80px; }
  .pct[aria-invalid='true'] { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
  .err { color: var(--danger); font-weight: 600; }
  .err.small { font-size: 13px; }
  .locked { color: var(--ink-2); white-space: nowrap; }

  .main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .loading { margin: 40px auto; }
</style>
