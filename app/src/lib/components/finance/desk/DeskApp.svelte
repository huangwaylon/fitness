<script lang="ts">
  // お金の管理: the desk view of /money/ on a wide screen, members only (docs/finance.md "The desktop"): the tabs, the
  // status line, bulk changes, ⌘Z, the dialogs and the pairing screen; the data is deskStore.svelte.ts's. In English
  // (the route sets the language while wide; its own copy written here in English). Colours: お金's
  // (../fin-palette.css) in this device's アクセントカラー.
  import { onMount, untrack } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
  import { localDateAt } from '#lib/contract/tokyo.ts';
  import { balanceOf } from '#lib/finance/balance.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { PEOPLE } from '#lib/config/people.ts';
  import { DeskStore } from './deskStore.svelte.ts';
  import { newEntryId } from '../source.ts';
  import { idFor } from './batchKind.ts';
  import { debounced, monthsEnding } from './deskParts.ts';
  import { NO_FILTER, runningBalances, sortFor, totalsOf, viewFromParams, viewRows, viewToParams, type DeskFilter, type DeskSort, type SortKey } from './filters.ts';
  import { sameData } from '#lib/finance/sameData.ts';
  import { gridBatch, opBatch, planBulk, stalePlan, type Batch, type BulkChange, type BulkPlan } from './batches.ts';
  import { exportName, exportTable, toCsv, toTsv } from './exportRows.ts';
  import { balanceLine, entryTitle } from './labels.ts';
  import EntryTable from './EntryTable.svelte';
  import BulkPreview from './BulkPreview.svelte';
  import HistoryDrawer from './HistoryDrawer.svelte';
  import type { HistoryTarget } from '../history.ts';
  import Lazy from '../../ui/Lazy.svelte';
  import EntryDialog from './EntryDialog.svelte';
  import RecurPanel from './RecurPanel.svelte';
  import ConfigPanel from './ConfigPanel.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { finAccent, followAccent } from '../accent.svelte.ts';
  import '../fin-palette.css';

  const store = new DeskStore();
  const names = { A: PEOPLE.A.villager, B: PEOPLE.B.villager };
  // today (Tokyo) moved on when the day does (a desk left open past midnight): checked on the window's return and each
  // minute
  let today = $state(localDateAt(Date.now()));
  const month = $derived(today.slice(0, 7));
  const newDay = (): void => void (localDateAt(Date.now()) !== today && (today = localDateAt(Date.now())));

  // ---- the view, as the URL keeps it ----
  const first = viewFromParams(new URLSearchParams(location.search));
  let filter = $state<DeskFilter>(first.filter);
  let sort = $state<DeskSort>(first.sort);
  // (状態's sort goes with its column: Show deleted unticked, back to the default)
  $effect(() => {
    if (!filter.del && sort.key === 'del') sort = sortFor(filter, sort);
  });
  const TABS = [['rec', 'Entries'], ['recur', 'Recurring'], ['imp', 'Import'], ['mine', 'Personal'], ['cfg', 'Settings'], ['log', 'History']] as const;
  type Tab = (typeof TABS)[number][0];
  let tab = $state<Tab>(((t) => TABS.find(([k]) => k === t)?.[0] ?? 'rec')(new URLSearchParams(location.search).get('tab')));
  // (written once the typing pauses: deskParts debounced)
  const url = debounced((q) => q !== location.search.slice(1) && history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`));
  $effect(() => {
    const p = viewToParams(filter, sort, new URLSearchParams(location.search));
    if (tab === 'rec') p.delete('tab');
    else p.set('tab', tab);
    url.set(p.toString());
  });

  // (取り込み mounted once opened, then kept)
  let importSeen = $state(untrack(() => tab) === 'imp');
  function show(t: Tab): void {
    tab = t;
    if (t === 'imp') importSeen = true;
  }
  const ledger = $derived(store.ledger);
  const entries = $derived(ledger.entries);
  const bal = $derived(runningBalances(entries));
  const rows = $derived(viewRows(entries, filter, sort, bal, store.linked));
  const totals = $derived(totalsOf(rows));
  const balance = $derived(balanceOf(entries));
  const months = $derived([...new Set(entries.map((e) => e.d.slice(0, 7)))].sort().reverse());
  const cats = $derived([...new Set([...ledger.config.cats, ...entries.map((e) => e.cat).filter(Boolean)])]);
  const pending = $derived(new Set(store.unsent.flatMap((b) => b.ops.map((o) => String(o.after.id)))));
  const me = $derived(store.me === 'B' ? 'B' : 'A');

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

  // ---- the status line ----
  let toast = $state<string | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function say(t: string): void {
    toast = t;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 3200);
  }
  let online = $state(navigator.onLine);
  // (the network up but the last send never reached the record is Offline too, never Live beside Not sent)
  const reach = $derived(online && !store.away);
  const unsentOps = $derived(store.unsent.reduce((n, b) => n + b.ops.length, 0));
  /** The badge: on (the record read and reachable), wait (reachable, not yet), off; its words with "Not sent (n)". */
  const badge = $derived(!reach ? 'off' : store.status === 'ready' && !store.error ? 'on' : 'wait');
  const badgeText = $derived(`${{ on: 'Live', wait: 'Connecting…', off: 'Offline' }[badge]}${unsentOps ? ` · Not sent (${unsentOps})` : ''}`);

  async function send(b: Batch | null): Promise<void> {
    if (!b) return;
    const r = await store.send(b);
    if (r.ok) say(b.label);
    else say(r.error === 'offline' ? `Not sent: ${b.label} (you can retry)` : `Couldn’t send: ${b.label} (${r.error ?? ''})`);
  }
  async function undo(): Promise<void> {
    // (view only: an import's, a dialog's, 定期's or 設定's batch undone; a grid's change made in Edit waits for Edit)
    const top = store.undoStack.at(-1);
    if (!editMode && top && gridBatch(top)) return locked();
    const r = await store.undo();
    if (!r) return say('Nothing to undo');
    say(`Undone: ${r.label}${r.skipped ? ` (${r.skipped} left as they are: changed elsewhere since)` : ''}`);
  }

  // ---- Edit: off on every load (never saved), on by the toolbar's Edit or ⌘E; off again by Done editing, ⌘E or 10
  // minutes with no key or press (a tab hidden that long included) ----
  const IDLE_MS = 10 * 60_000;
  let editMode = $state(false);
  let lastActive = Date.now();
  let hint = $state(false);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  /** An edit tried in view only: one calm line beside Edit. */
  function locked(): void {
    hint = true;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hint = false), 3200);
  }
  function toggleEdit(): void {
    editMode = !editMode;
    hint = false;
    lastActive = Date.now();
  }
  const idle = (): void => void (editMode && Date.now() - lastActive >= IDLE_MS && (editMode = false));
  /** ⌘E (before a cell's editor keeps its keys), and every key the desk's activity. */
  function captureKeys(ev: KeyboardEvent): void {
    lastActive = Date.now();
    if (!(ev.metaKey || ev.ctrlKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'e' || tab !== 'rec' || ev.isComposing) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    toggleEdit();
  }

  // ---- the focus a dialog or the drawer gives back ----
  /** The last control pressed (WebKit focuses no clicked button, so the focused element alone can't say). */
  let pressed: HTMLElement | null = null;
  /** The control a dialog opens from: the focused one, else the one just pressed. */
  function opener(): HTMLElement | null {
    const a = document.activeElement;
    return a instanceof HTMLElement && a !== document.body ? a : pressed;
  }
  /** The focus back on `el` once a dialog has gone (`el` gone or disabled: the first of `fallback` there is). */
  function refocus(el: HTMLElement | null, fallback: string): void {
    requestAnimationFrame(() => {
      const ok = el?.isConnected && !(el as HTMLButtonElement).disabled;
      (ok ? el : document.querySelector<HTMLElement>(fallback))?.focus();
    });
  }
  /** The table's cursor cell, else Add. */
  const CURSOR = '[data-desk-table] [data-c][tabindex="0"]';
  const BACK = `${CURSOR}, [data-desk-add]`;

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

  // ---- 履歴, the dialogs ----
  let drawer = $state<HistoryTarget | null>(null);
  let drawerFrom: HTMLElement | null = null;
  /** The 履歴 drawer opened on `t`, the focus on its ✕. */
  function openDrawer(t: HistoryTarget): void {
    drawerFrom = opener();
    drawer = t;
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-desk-drawer-close]')?.focus());
  }
  function closeDrawer(): void {
    drawer = null;
    refocus(drawerFrom, BACK);
  }
  /** 変更履歴's months: this one and the 23 before. */
  const logMonths = $derived(monthsEnding(month, 24).reverse());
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
  /** A recurring cost saved over the one the form opened (`before`); false, nothing sent, when it changed elsewhere
   *  since (a phone's edit read in meanwhile: never written over). */
  function saveTemplate(t: FinTemplate, before: FinTemplate | null): boolean {
    const cur = before && store.current('fin_t', before.id);
    if (before && !sameData(cur, before)) {
      say('Changed elsewhere, so it was reloaded');
      return false;
    }
    void send(opBatch(idFor('tpl'), `Recurring: ${t.desc}`, 'fin_t', cur, t));
    return true;
  }
  /** A due month recorded (its instance id: a phone's tap of the same month is the same entry, `before` as the desk
   *  has it, so ⌘Z never deletes a phone's). */
  function recordInstance(e: FinEntry): void {
    void send(opBatch(idFor('recur'), `Recorded: ${e.desc} ${e.d.slice(0, 7)}`, 'fin_e', store.current('fin_e', e.id), e));
  }
  /** The config saved (Settings' fields): what it doesn't name kept. */
  function saveConfig(c: Partial<FinConfig>, label = 'Settings'): void {
    void send(opBatch(idFor('cfg'), label, 'fin_c', store.current('fin_c', 'cfg'), { id: 'cfg', ...ledger.config, ...c }));
  }

  // ---- export ----
  function download(name: string, blob: Blob): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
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
  let keyMenu = $state<HTMLDetailsElement>();
  /** The open menu (書き出す, この端末) closed; `focus`: its button focused (Esc). */
  function closeMenus(focus = false): boolean {
    const open = [exportMenu, keyMenu].find((m) => m?.open);
    if (!open) return false;
    open.removeAttribute('open');
    if (focus) open.querySelector('summary')?.focus();
    return true;
  }
  // a dialog opening closes them (never a menu left open under it)
  $effect(() => {
    if (adding || plan || drawer) untrack(() => closeMenus());
  });
  /** A press: kept as the opener (WebKit), and outside the open menu it closes it. */
  function outside(ev: PointerEvent): void {
    lastActive = Date.now();
    pressed = ev.target instanceof Element ? ev.target.closest<HTMLElement>('button, summary, input, select, [tabindex]') : null;
    if (!(ev.target instanceof Node) || ![exportMenu, keyMenu].some((m) => m?.open && m.contains(ev.target as Node))) closeMenus();
  }

  // ---- keys ----
  let search = $state<HTMLInputElement>();
  function keys(ev: KeyboardEvent): void {
    // (a ticked box isn't typing: ⌘Z and Esc stay the desk's)
    const typing = (ev.target instanceof HTMLInputElement && ev.target.type !== 'checkbox') || ev.target instanceof HTMLTextAreaElement || ev.target instanceof HTMLSelectElement;
    if (ev.key === 'Escape' && closeMenus(true)) return ev.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    if (ev.key === '/' && !typing && tab === 'rec') {
      ev.preventDefault();
      search?.focus();
      search?.select();
    } else if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && !typing) {
      ev.preventDefault();
      void undo();
    } else if (ev.key === 'Escape' && !typing) {
      if (drawer) closeDrawer();
      else if (selected.size) selected = new Set();
    }
  }

  onMount(() => {
    void store.load();
    const stopAccent = followAccent();
    const on = () => (online = navigator.onLine);
    const back = () => document.visibilityState === 'visible' && (newDay(), idle(), store.status === 'ready') && void store.refreshBack();
    const minute = setInterval(() => (newDay(), idle()), 60_000);
    const hide = () => document.visibilityState === 'hidden' && url.flush();
    addEventListener('online', on);
    addEventListener('offline', on);
    document.addEventListener('visibilitychange', back);
    document.addEventListener('visibilitychange', hide);
    addEventListener('focus', back);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', on);
      document.removeEventListener('visibilitychange', back);
      document.removeEventListener('visibilitychange', hide);
      removeEventListener('focus', back);
      clearInterval(minute);
      clearTimeout(hintTimer);
      stopAccent();
      url.flush();
    };
  });

  // ---- pairing (no key on this computer, or the guest's) ----
  let code = $state('');
  let pairSession = $state(true);
  let pairError = $state<string | null>(null);
  async function pair(): Promise<void> {
    pairError = null;
    const e = await store.pair(code, pairSession);
    if (e) pairError = e === 'offline' ? 'You’re offline' : e === 'kept' || e === 'wait' ? t(`fin.pair.${e}`) : 'That code is wrong or has expired';
  }
  function forget(): void {
    if (!confirm('This removes the Money key and saved data from this computer. To use it again you’ll need a pairing code. The island in this browser stays signed in.')) return;
    keyMenu?.removeAttribute('open');
    void store.forget();
  }
  const filtered = $derived(!sameData(filter, NO_FILTER));
</script>

<svelte:window onkeydown={keys} onkeydowncapture={captureKeys} onpointerdown={outside} />
<svelte:head>
  <meta name="robots" content="noindex,nofollow" />
  <title>Money</title>
</svelte:head>

<div class="desk fin-palette" data-fin-accent={finAccent.current} data-desk={store.status} data-me={store.me ?? ''}>
  {#if store.status === 'guest' || store.status === 'nokey'}
    <!-- the guest's key here (the island signed in as ゲスト) or none: a member's pairing code (the guest's key replaced
         only on a confirm, else this tab's alone: deskStore pair) -->
    <form class="msg pair" onsubmit={(e) => (e.preventDefault(), void pair())} data-desk-pair data-desk-guest={store.status === 'guest' || undefined}>
      {#if store.status === 'guest'}
        <h1>Members only</h1>
        <p>Only {names.A} and {names.B} can see Money. The key in this browser is the guest’s.</p>
        <p>Connect with a pairing code from {names.A}’s or {names.B}’s phone: お金 → 設定 (valid for 5 minutes).</p>
      {:else}
        <h1>Connect this computer</h1>
        <p>Enter the pairing code from your phone: お金 → 設定 (valid for 5 minutes).</p>
      {/if}
      <input class="input" bind:value={code} placeholder="ABCD-EFGH" autocomplete="off" spellcheck="false" data-pair-code />
      <label class="row"><input type="checkbox" bind:checked={pairSession} /> This session only (forget the key when the tab closes)</label>
      {#if pairError}<p class="err">{pairError}</p>{/if}
      <button type="submit" class="primary" disabled={code.trim().length < 8}>Connect</button>
    </form>
  {:else if store.status === 'error'}
    <div class="msg"><h1>Couldn’t load</h1><p>{store.error === 'offline' ? 'You’re offline.' : 'Try again in a little while.'}</p><button type="button" onclick={() => void store.load()}>Try again</button></div>
  {:else}
    <!-- the top bar: Money and the balance | on Entries Undo, Add, Settle up, Export | This computer at the right; on
         Entries a second line of the filters (the bulk controls in their place while rows are ticked: the grid never
         moves) -->
    <header class="top" data-desk-top>
      <h1>Money</h1>
      <p class="balance" aria-live="polite" title="Balance" data-desk-balance={balance.net}>{balanceLine(balance.net, names)}</p>
      {#if tab === 'rec'}
      <div class="tools" data-desk-tools>
        <span class="sep" aria-hidden="true"></span>
        <button type="button" class="icon" onclick={() => void undo()} disabled={!store.undoStack.length} aria-label="Undo" title="Undo (⌘Z)" data-desk-undo><Icon name="undo" size={14} stroke={2} /></button>
        <button type="button" class="primary" onclick={() => (adding = 'x')} data-desk-add><Icon name="plus" size={14} stroke={2.4} />Add expense</button>
        <button type="button" onclick={() => (adding = 's')} disabled={!settle} data-desk-settle>Settle up</button>
        <details class="menu" bind:this={exportMenu}>
          <summary data-desk-export><Icon name="download" size={14} stroke={2} />Export</summary>
          <div class="pop" role="menu">
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), exportCsv())} data-export="csv">CSV ({rows.length} {rows.length === 1 ? 'row' : 'rows'})</button>
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void exportXlsx())} data-export="xlsx">Excel (.xlsx)</button>
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void copyTsv())} data-export="tsv">Copy for a spreadsheet</button>
          </div>
        </details>
        <span class="sep" aria-hidden="true"></span>
        <button type="button" aria-pressed={editMode} onclick={() => (toggleEdit(), refocus(document.querySelector(CURSOR), BACK))} title="{editMode ? 'Back to view only' : 'Allow changes in the grid'} (⌘E)" data-desk-editmode>
          <Icon name="edit" size={14} stroke={2} />{editMode ? 'Done editing' : 'Edit'}</button>
        {#if hint}<span class="locked" role="status" data-desk-locked>View only — press Edit to make changes</span>{/if}
        {#if editMode && selected.size}
          {@const catC = () => (bulkCat ? { kind: 'cat' as const, cat: bulkCat } : null)}
          {@const payerC = () => (bulkPayer ? { kind: 'payer' as const, payer: bulkPayer } : null)}
          <div class="bulk" data-desk-bulk={selected.size}>
            <strong>{selected.size} selected</strong>
            <select bind:value={bulkCat} onpointerdown={() => (keyed = false)} onkeydown={(e) => pick(e, catC())} onchange={(e) => pick(e, catC())} aria-label="Change category" data-bulk-cat>
              <option value="">Category…</option>{#each cats as c (c)}<option value={c}>{c}</option>{/each}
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
      {/if}
      <details class="menu key" bind:this={keyMenu}>
        <summary data-desk-key>This computer</summary>
        <div class="pop right">
          <label class="row"><input type="checkbox" checked={store.sessionOnly} onchange={async (e) => {
            const box = e.currentTarget;
            await store.setSessionOnly(box.checked);
            box.checked = store.sessionOnly;
          }} data-desk-session />
            This session only<small>Forget the key when the tab closes</small></label>
          <button type="button" class="danger" onclick={forget} data-desk-forget>Forget</button>
        </div>
      </details>
    </header>

    <div class="body">
      {#if tab === 'rec'}
        <main class="main">
          {#if store.status === 'loading'}
            <p class="soft loading">…</p>
          {:else}
            <EntryTable {rows} all={entries} {bal} {totals} {names} {cats} config={ledger.config} {me} {today} {sort} {selected} {pending} showDel={filter.del} showId={showIds} linked={store.linked} onsend={send} current={store.current}
              pressed={() => pressed}
              onsort={(k: SortKey) => (sort = sort.key === k ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: k === 'd' || k === 'amt' || k === 'bal' ? -1 : 1 })}
              editable={editMode} onlocked={locked} onselect={(s) => (selected = s)} onhistory={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
          {/if}
        </main>
      {:else if tab === 'recur'}
        <RecurPanel templates={ledger.templates} all={ledger.all} config={ledger.config} {names} {month} {me} onsave={saveTemplate} onrecord={recordInstance}
          onhistory={(t) => openDrawer({ type: 'fin_t', id: t.id, title: t.desc })} />
      {:else if tab === 'mine'}
        <Lazy load={() => import('./PersonalPanel.svelte')}>{#snippet children(PersonalPanel)}
          <PersonalPanel bank={store.bank} {ledger} {me} send={(b) => store.send(b)} onshow={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
        {/snippet}</Lazy>
      {:else if tab === 'cfg'}
        <ConfigPanel config={ledger.config} {names} onsave={saveConfig} onhistory={() => openDrawer({ type: 'fin_c', id: 'cfg', title: 'Settings' })} />
      {:else if tab === 'log'}
        <Lazy load={() => import('./HistoryPanel.svelte')}>{#snippet children(HistoryPanel)}
          <HistoryPanel {names} months={logMonths} {today} read={(f, after) => store.feed(f, after)} save={download} />
        {/snippet}</Lazy>
      {/if}
      <!-- (取り込み stays mounted once opened: a staged file survives a look at 記録 or 変更履歴) -->
      {#if importSeen}
        <div class="pane" style:display={tab === 'imp' ? null : 'none'}>
          <Lazy load={() => import('./ImportPanel.svelte')}>{#snippet children(ImportPanel)}
            <ImportPanel {ledger} {names} {me} {say} send={(b) => store.send(b)} bank={store.bank} readRun={(run) => store.runRows(run)} current={store.current}
              onshow={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
          {/snippet}</Lazy>
        </div>
      {/if}
      {#if drawer}<HistoryDrawer target={drawer} {names} read={(f, after) => store.feed(f, after)} onclose={closeDrawer} bankKey={drawer.type === 'fin_e' ? store.linked.get(drawer.id) : undefined} />{/if}
    </div>

    <!-- the bottom bar: the views as sheet tabs; the status at the right -->
    <footer class="status">
      <nav class="tabs" aria-label="Views">
        {#each TABS as [k, label] (k)}<button type="button" class="tab" aria-pressed={tab === k} onclick={() => show(k)} data-tab={k}>{label}</button>{/each}
      </nav>
      <span class="state">
        {#if toast}<span class="toast" role="status" data-desk-toast>{toast}</span>{/if}
        {#if ledger.bad}<span class="soft" data-desk-bad>Unreadable rows: {ledger.bad}</span>{/if}
        {#if store.unsent.length}<button type="button" class="link" onclick={() => void store.resend()} data-desk-resend>Retry</button>{/if}
        <span class="live {badge}" data-desk-badge={badge}>{badgeText}</span>
      </span>
    </footer>

    <BulkPreview {plan} {names} onsend={(p) => void sendPlan(p)} onclose={closePlan} />
    <EntryDialog kind={adding} {settle} config={ledger.config} {names} {me} {today} onsave={saveNew} onclose={closeAdding} />
  {/if}
</div>

<style>
  /* The old app's plain look (../fin.css, the phone's), not the island's: the system font at 13–14px, tabular figures,
     1px lines, flat controls with 4px corners, one filled button (Add expense). The kit inside (ui/Sheet's dialogs, its
     NavBar ✕, .btn, .input) is pointed at the same: its fonts, sizes, radii and lips remapped here. */
  .desk {
    position: fixed; inset: 0; display: flex; flex-direction: column; box-sizing: border-box; background: var(--bg);
    --f-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP",
      "Yu Gothic Medium", "Yu Gothic", Meiryo, sans-serif;
    color: var(--ink); font: 400 14px/1.4 var(--f-sans); font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; letter-spacing: 0;
    /* a dialog's or a panel's field (.input), a select too (WebKit's menulist ignores a min-height) */
    --input-h: 32px;
    /* a control's edge: the old app's --ink-4, not its --line-input: the desk's controls also sit on the ground, the
       sunken fill and the accent's wash, where --line-input falls under 3:1 (fin.test.ts) */
    --edge: var(--ink-4);
    --font-ui: var(--f-sans); --font-num: var(--f-sans); --font-body: var(--f-sans);
    --fs-body: 14px; --fs-talk: 16px; --fs-input: 14px; --r-btn: 4px; --r-chip: 4px; --r-sheet: 8px; --lip-h: 0px; --lip-s: 0px;
    --surface: var(--f-surface); --card: var(--f-surface); --text: var(--ink); --text-soft: var(--ink-2); --focus: var(--accent);
    --leaf-text: var(--accent); --coral-text: var(--danger); --ctl: var(--f-surface); --ctl-off: var(--sunken);
    --sh-ctl-s: inset 0 0 0 1px var(--edge); --sh-ctl-s-press: inset 0 0 0 1px var(--edge);
    --sh-float: var(--shadow-overlay);
  }
  .desk :global(:is(h1, h2, h3)) { font-family: var(--f-sans); letter-spacing: 0; }
  .desk :global(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
  .desk :global(::placeholder) { color: var(--ink-3); opacity: 1; }
  .soft { color: var(--ink-2); }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .row { display: inline-flex; align-items: center; gap: 6px; }

  /* (the desk's controls, its parts' too; zero specificity, so a part's own rule wins): white, a 1px edge, 4px corners,
     the sunken fill under a mouse; pressed, the accent with white */
  :global(:where(.desk button:not(.disc, .sort, .due, .btn, .hist, .line, .cell, .tab))), :global(:where(.desk summary)) {
    font: inherit; font-size: 13px; font-weight: 500; color: var(--ink); background: var(--f-surface); border: 1px solid var(--edge); border-radius: 4px;
    height: 28px; padding: 0 10px; box-sizing: border-box; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px;
  }
  @media (hover: hover) {
    :global(:where(.desk button:not(.disc, .sort, .due, .btn, .hist, .line, .cell, .tab, .link, .primary, .danger, [aria-pressed='true']):hover:enabled)), :global(:where(.desk summary:hover)) { background: var(--sunken); }
  }
  /* (out of :where: theme.css's `button { color: inherit }` outranks a zero-specificity colour) */
  .desk :global(button:not(.disc, .btn, .tab, .item, .m, .chip)[aria-pressed='true']) { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  :global(:where(.desk button:not(.disc, .btn):disabled)) { opacity: 0.45; cursor: default; }
  :global(:where(.desk select:not(.input), .desk input.pct, .desk input.catin, .desk input[type='search'])) {
    font-family: inherit; font-size: var(--fs-input); color: var(--ink); background: var(--f-surface); border: 1px solid var(--edge); border-radius: 4px;
    height: 28px; padding: 0 6px; box-sizing: border-box;
  }
  :global(:where(.desk input[type='checkbox'], .desk input[type='radio'])) { accent-color: var(--accent); }
  .desk :global(button.danger:not(.btn)) { border-color: var(--danger); color: var(--danger); }
  .desk :global(button.primary) { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
  @media (hover: hover) {
    .desk :global(button.primary:hover:enabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
  }
  .desk :global(button.link) { border: 0; background: none; text-decoration: underline; text-underline-offset: 2px; color: var(--ink-2); padding: 0 4px; height: auto; }

  /* the kit inside: .input a plain field, .btn a flat button (the dialogs' Save, Cancel, Delete), the dialog square-ish
     with a hairline, its title plain, its ✕ a small square */
  .desk :global(.input) {
    min-height: var(--input-h); padding: 4px 8px; border: 1px solid var(--edge); border-radius: 4px; box-shadow: none; background: var(--f-surface); color: var(--ink);
    font: 400 var(--fs-input)/1.3 var(--f-sans);
  }
  /* (a select keeps its chevron: the kit's .input draws none) */
  .desk :global(select.input) { appearance: auto; -webkit-appearance: menulist; height: var(--input-h); box-sizing: border-box; }
  .desk :global(.input:focus) { outline: none; border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .desk :global(.input[aria-invalid='true']), .desk :global(.input[aria-invalid='true']:focus) { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
  .desk :global(.btn) {
    --fill: var(--accent); --lip-c: var(--accent); width: auto; min-height: 32px; margin: 0; padding: 0 16px; border-radius: 4px; box-shadow: none; transform: none; transition: none;
    font: 600 14px/1 var(--f-sans); color: var(--accent-text);
  }
  .desk :global(.btn:active:not(:disabled, [aria-disabled='true'])) { transform: none; box-shadow: none; }
  @media (hover: hover) {
    .desk :global(.btn:not(.paper, .danger):hover:not(:disabled, [aria-disabled='true'])) { --fill: var(--accent-hover); }
  }
  .desk :global(.btn.paper) { --fill: var(--f-surface); color: var(--ink); box-shadow: inset 0 0 0 1px var(--edge); }
  .desk :global(.btn.danger) { --fill: var(--danger); color: var(--danger-text); }
  .desk :global(.btn:is(:disabled, [aria-disabled='true'])) { --fill: var(--sunken); color: var(--ink-2); box-shadow: none; transform: none; }
  .desk :global(.two-cta) { display: flex; justify-content: flex-end; gap: 8px; }
  .desk :global(dialog) { border: 1px solid var(--line); box-shadow: var(--shadow-overlay); font-family: var(--f-sans); }
  .desk :global(dialog .ttl) { font: 600 16px/1.3 var(--f-sans); text-align: left; }
  .desk :global(dialog .navbar:not(.led)) { grid-template-columns: 0 minmax(0, 1fr) var(--hit); margin-inline: 0 -6px; }
  .desk :global(dialog .navbar:not(.led) > .side:first-child) { width: 0; }
  .desk :global(dialog .disc::before) { inset: 8px; border-radius: 4px; }
  @media (hover: hover) {
    .desk :global(dialog .disc:hover::before) { background: var(--sunken); }
  }

  /* the top bar: Money and the balance (the biggest words), the toolbar's 28px controls, This computer at the right */
  .top {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 40px; padding: 5px 12px; box-sizing: border-box;
    background: var(--f-surface); border-bottom: 1px solid var(--line); font-size: 13px;
  }
  h1 { font-size: 15px; font-weight: 600; margin: 0; white-space: nowrap; }
  .balance { margin: 0 4px 0 0; font-size: 15px; font-weight: 600; white-space: nowrap; }
  .key { margin-left: auto; }
  .menu { position: relative; }
  .menu summary { list-style: none; }
  .menu summary::-webkit-details-marker { display: none; }
  .pop {
    position: absolute; top: calc(100% + 4px); left: 0; z-index: 8; display: grid; gap: 2px; padding: 6px; min-width: 220px; background: var(--f-surface);
    border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow-overlay);
  }
  .pop.right { left: auto; right: 0; }
  .pop button { justify-content: flex-start; border-color: transparent; }
  .pop label { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; font-size: 13px; padding: 6px 4px; }
  .pop small { grid-column: 2; color: var(--ink-3); font-size: 13px; }
  .pop .danger { border-color: var(--danger); justify-content: center; margin-top: 4px; }

  /* the toolbar (the filters', or the selection's in their place), its fields 13px */
  .tools { display: contents; }
  .tools :is(select, input[type='search'], input.pct) { font-size: 13px; }
  .tools .icon { width: 28px; padding: 0; justify-content: center; }
  .sep { width: 1px; height: 20px; background: var(--line); }
  .filters, .bulk { order: 1; flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 30px; }
  .filters label { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-2); }
  .filters .q input { width: 150px; }
  .bulk strong { font-weight: 600; }
  .pct { width: 80px; }
  .pct[aria-invalid='true'] { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
  .err.small { font-size: 13px; }
  .locked { color: var(--ink-2); white-space: nowrap; }

  .body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--f-surface); }
  .pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .loading { margin: 40px auto; }

  /* the bottom bar: the views as sheet tabs at the left (the shown one white, its words and a 3px underline the accent);
     the status at the right */
  .status { flex: none; display: flex; align-items: stretch; gap: 12px; height: 36px; padding: 0 12px 0 0; background: var(--bg); border-top: 1px solid var(--line); font-size: 13px; }
  .tabs { display: flex; align-items: stretch; }
  .tab {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; padding: 0 16px; cursor: pointer; color: var(--ink-2); font-weight: 500;
    border-right: 1px solid var(--line);
  }
  @media (hover: hover) {
    .tab:hover:not([aria-pressed='true']) { background: var(--sunken); color: var(--ink); }
  }
  .tab:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .tab[aria-pressed='true'] { background: var(--f-surface); color: var(--accent); font-weight: 600; box-shadow: inset 0 -3px 0 var(--accent); }
  .state { margin-left: auto; display: flex; align-items: center; gap: 12px; min-width: 0; }
  /* the badge's dot: the accent when live, the soft ink while waiting, danger when away (its words carry the state) */
  .live { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; color: var(--ink-2); }
  .live::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--danger); flex: none; }
  .live.on::before { background: var(--accent); }
  .live.wait::before { background: var(--ink-3); }
  .toast { color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .msg { margin: auto; display: grid; gap: 12px; justify-items: center; text-align: center; max-width: 420px; }
  .msg h1 { font-size: 20px; }
  .msg p { margin: 0; color: var(--ink-2); }
  .pair .input { font-size: 18px; text-align: center; letter-spacing: 0.1em; width: 220px; }
  .pair .row { font-size: 13px; color: var(--ink-2); }
  .err { color: var(--danger); font-weight: 600; }
  /* the desk's dialogs (追加 / 精算, まとめて変更, a paste's preview): centred in the window, never the phone's bottom sheet */
  :global(dialog:has(> .inner > :is([data-desk-form], [data-desk-preview], [data-desk-grid-preview]))) {
    margin: auto; max-width: 480px; width: calc(100% - 64px); max-height: calc(100dvh - 64px); border-radius: var(--r-sheet);
  }
</style>
