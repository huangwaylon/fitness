<script lang="ts">
  // お金の管理: the desk view of /money/ on a wide screen, members only (docs/finance.md "The desktop"): the shell (the
  // tabs and the URL's tab, the top bar, the status line and its badge, Edit's lock, ⌘Z, the History drawer, the
  // pairing screen) around the tabs: Entries (EntriesTab.svelte), Recurring, Import, Bank, Settings, History. The
  // data is deskStore.svelte.ts's. In English (the route sets the language while wide; its own copy written here in
  // English). Colours: お金's (../fin-palette.css) in this device's アクセントカラー.
  import type { Snippet } from 'svelte';
  import { onMount, untrack } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
  import type { FinRules } from '#lib/contract/finRules.ts';
  import { localDateAt } from '#lib/time/dates.ts';
  import { balanceOf } from '#lib/finance/balance.ts';
  import { sameData } from '#lib/contract/sameData.ts';
  import { FIN_STALE } from '#lib/contract/api.ts';
  import { PEOPLE } from '#lib/config/people.ts';
  import { DeskStore } from './deskStore.svelte.ts';
  import { idFor } from './batchKind.ts';
  import { debounced, monthsEnding } from './deskParts.ts';
  import { gridBatch, opBatch, type Batch } from './batches.ts';
  import { balanceLine, entryTitle } from './labels.ts';
  import { BACK, closeMenus, closeMenusOutside, download, opener, press, refocus } from './deskDom.ts';
  import EntriesTab from './EntriesTab.svelte';
  import HistoryDrawer from './HistoryDrawer.svelte';
  import type { HistoryTarget } from '../history.ts';
  import Lazy from '../../ui/Lazy.svelte';
  import ConfirmSheet from '../../ui/ConfirmSheet.svelte';
  import { Ask } from '../ask.svelte.ts';
  import RecurPanel from './RecurPanel.svelte';
  import ConfigPanel from './ConfigPanel.svelte';
  import { movePlan, type CatMove, type MoveRows } from './catMove.ts';
  import { finAccent, followAccent } from '../accent.svelte.ts';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { onReturn } from '#lib/onReturn.ts';
  import '../fin-palette.css';

  const store = new DeskStore();
  const names = { A: PEOPLE.A.villager, B: PEOPLE.B.villager };
  // today (Tokyo) moved on when the day does (a desk left open past midnight): checked on the window's return and each
  // minute
  let today = $state(localDateAt(Date.now()));
  const month = $derived(today.slice(0, 7));
  const newDay = (): void => void (localDateAt(Date.now()) !== today && (today = localDateAt(Date.now())));

  // ---- the tabs: each key its label (`?tab=` in the URL; the older keys still read) ----
  const TABS = ['Entries', 'Recurring', 'Import', 'Bank', 'Settings', 'History'] as const;
  type Tab = Lowercase<(typeof TABS)[number]>;
  const keyOf = (label: (typeof TABS)[number]): Tab => label.toLowerCase() as Tab;
  const OLD_KEYS: Record<string, Tab> = { rec: 'entries', recur: 'recurring', imp: 'import', mine: 'bank', personal: 'bank', cfg: 'settings', log: 'history' };
  const tabOf = (q: string | null): Tab => (q && (TABS.map(keyOf) as string[]).includes(q) ? (q as Tab) : (q && OLD_KEYS[q]) || 'entries');
  let tab = $state<Tab>(tabOf(new URLSearchParams(location.search).get('tab')));
  /** Entries' view as its query (EntriesTab: the filters and the sort). */
  let query = $state(location.search.slice(1));
  // (written once the typing pauses: deskParts debounced)
  const url = debounced((q) => q !== location.search.slice(1) && history.replaceState(history.state, '', `${location.pathname}${q ? `?${q}` : ''}${location.hash}`));
  $effect(() => {
    const p = new URLSearchParams(query);
    if (tab === 'entries') p.delete('tab');
    else p.set('tab', tab);
    url.set(p.toString());
  });

  // (Import mounted once opened, then kept)
  let importSeen = $state(untrack(() => tab) === 'import');
  let configPanel = $state<ConfigPanel>();
  /** The tab to go to once unsaved Settings are thrown away (the question up). */
  let leaving = $state<Tab | null>(null);
  function show(next: Tab, asked = false): void {
    // (Settings' draft goes with its tab: asked first)
    if (!asked && tab === 'settings' && next !== tab && configPanel?.unsaved()) return void (leaving = next);
    tab = next;
    if (next === 'import') importSeen = true;
  }
  /** An import's lines left out, opened in the Bank tab ("Excluded in this import"). */
  let bankFocus = $state<{ keys: readonly string[]; at: number } | null>(null);
  function showExcluded(keys: string[]): void {
    bankFocus = { keys, at: (bankFocus?.at ?? 0) + 1 };
    show('bank');
  }
  const ledger = $derived(store.ledger);
  const balance = $derived(balanceOf(ledger.entries));
  const me = $derived(store.me === 'B' ? 'B' : 'A');
  let entriesTab = $state<EntriesTab>();
  /** Entries' toolbar, drawn in the top bar (EntriesTab's, while its tab is shown). */
  let tools = $state<Snippet | null>(null);

  // ---- the status line ----
  let toast = $state<string | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string): void {
    toast = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 3200);
  }
  // (the network up but the last send never reached the record is Offline too, never Live beside Not sent)
  const reach = $derived(online.current && !store.away);
  const unsentOps = $derived(store.unsent.reduce((n, b) => n + b.ops.length, 0));
  /** The badge: on (the record read and reachable), wait (reachable, not yet), off; its words with "Not sent (n)". */
  const badge = $derived(!reach ? 'off' : store.status === 'ready' && !store.error ? 'on' : 'wait');
  const badgeText = $derived(`${{ on: 'Live', wait: 'Connecting…', off: 'Offline' }[badge]}${unsentOps ? ` · Not sent (${unsentOps})` : ''}`);

  /** What a batch the record didn't take says: kept to retry, changed elsewhere (the desk read it again), or why. */
  const notSent = (b: Batch, error?: string): string =>
    error === 'offline' ? `Not sent: ${b.label} (you can retry)` : error === FIN_STALE ? 'Changed elsewhere: it now shows the latest; redo your edit.' : `Couldn’t send: ${b.label} (${error ?? ''})`;
  async function send(b: Batch | null): Promise<void> {
    if (!b) return;
    const r = await store.send(b);
    if (r.ok) say(b.label);
    else say(notSent(b, r.error));
  }
  async function undo(): Promise<void> {
    // (view only: an import's, a dialog's, Recurring's or Settings' batch undone; a grid's change made in Edit waits for Edit)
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
    if (!(ev.metaKey || ev.ctrlKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'e' || tab !== 'entries' || ev.isComposing) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    toggleEdit();
  }

  // ---- the History drawer (a row's, a cost's, the config's) ----
  let drawer = $state<HistoryTarget | null>(null);
  let drawerFrom: HTMLElement | null = null;
  /** The drawer opened on `target`, the focus on its ✕. */
  function openDrawer(target: HistoryTarget): void {
    drawerFrom = opener();
    drawer = target;
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-desk-drawer-close]')?.focus());
  }
  function closeDrawer(): void {
    drawer = null;
    refocus(drawerFrom, BACK);
  }
  // (the drawer opening closes a menu: never one left open under it)
  $effect(() => {
    if (drawer) untrack(() => closeMenus());
  });
  /** 変更履歴's months: this one and the 23 before. */
  const logMonths = $derived(monthsEnding(month, 24).reverse());

  // ---- the other tabs' writes ----
  /** A recurring cost saved over the one the form opened (`before`); false, nothing sent, when it changed elsewhere
   *  since (a phone's edit read in meanwhile: never written over). */
  function saveTemplate(tpl: FinTemplate, before: FinTemplate | null): boolean {
    const cur = before && store.current('fin_t', before.id);
    if (before && !sameData(cur, before)) {
      say('Changed elsewhere, so it was reloaded');
      return false;
    }
    void send(opBatch(idFor('tpl'), `Recurring: ${tpl.desc}`, 'fin_t', cur, tpl));
    return true;
  }
  /** A due month recorded (its instance id: a phone's tap of the same month is the same entry, `before` as the desk
   *  has it, so ⌘Z never deletes a phone's). */
  function recordInstance(e: FinEntry): void {
    void send(opBatch(idFor('recur'), `Recorded: ${e.desc} ${e.d.slice(0, 7)}`, 'fin_e', store.current('fin_e', e.id), e));
  }
  /** The member's import rules saved (Settings, the import's Make a rule): one op over the slot as it is. */
  function saveRules(next: FinRules, label = 'Import rules'): void {
    void send(opBatch(idFor('rules'), label, 'fin_r', store.current('fin_r', next.id), next));
  }
  /** The rows a category's move takes (catMove.ts): every entry, the recurring costs, this member's lines and rules. */
  const moveRows = $derived<MoveRows>({ entries: ledger.entries, templates: ledger.templates, bank: [...store.bank.values()], rules: store.rules });
  /** The config saved (Settings' fields): what it doesn't name kept; a renamed or removed category's rows moved with it
   *  (the config first, in groups of at most BATCH_MAX: catMove.ts movePlan), each group sent after the one before. */
  async function saveConfig(c: Partial<FinConfig>, moves: CatMove[] = [], label = 'Settings'): Promise<void> {
    const before = store.current('fin_c', 'cfg') as (FinConfig & { id: 'cfg' }) | null, after = { id: 'cfg' as const, ...ledger.config, ...c };
    if (!moves.length) return send(opBatch(idFor('cfg'), label, 'fin_c', before, after));
    const text = moves.map((m) => `${m.from} → ${m.to || 'Uncategorized'}`).join(', ');
    for (const b of movePlan(before, after, moves, moveRows, () => idFor('cfg'), `Settings: ${text}`)) {
      const r = await store.send(b);
      if (!r.ok) return say(notSent(b, r.error));
      say(b.label);
    }
  }

  /** A press: kept as the opener (WebKit), and outside the open menu it closes it. */
  function outside(ev: PointerEvent): void {
    lastActive = Date.now();
    press(ev.target);
    closeMenusOutside(ev.target);
  }

  // ---- keys ----
  function keys(ev: KeyboardEvent): void {
    // (a ticked box isn't typing: ⌘Z and Esc stay the desk's)
    const typing = (ev.target instanceof HTMLInputElement && ev.target.type !== 'checkbox') || ev.target instanceof HTMLTextAreaElement || ev.target instanceof HTMLSelectElement;
    if (ev.key === 'Escape' && closeMenus(true)) return ev.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    if (ev.key === '/' && !typing && tab === 'entries') {
      ev.preventDefault();
      entriesTab?.focusSearch();
    } else if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z' && !typing) {
      ev.preventDefault();
      void undo();
    } else if (ev.key === 'Escape' && !typing) {
      if (drawer) closeDrawer();
      else entriesTab?.clearSelection();
    }
  }

  onMount(() => {
    void store.load();
    const stopAccent = followAccent();
    const back = () => (newDay(), idle(), store.status === 'ready') && void store.refreshBack();
    const minute = setInterval(() => (newDay(), idle()), 60_000);
    const hide = () => document.visibilityState === 'hidden' && url.flush();
    const stopReturn = onReturn(back, { focus: true });
    document.addEventListener('visibilitychange', hide);
    return () => {
      stopReturn();
      document.removeEventListener('visibilitychange', hide);
      clearInterval(minute);
      clearTimeout(hintTimer);
      stopAccent();
      url.flush();
    };
  });

  // the batches the record hasn't taken live in memory only: a reload or a closed tab would drop them unsaid, so the
  // browser asks first while there are any
  $effect(() => {
    if (!store.unsent.length) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  });

  // ---- pairing (no key on this computer, or the guest's) ----
  let code = $state('');
  let pairSession = $state(true);
  let pairError = $state<string | null>(null);
  /** keepKey's question over another person's island key (a pairing kept on the device, このセッションだけ unticked);
   *  asked with the menus closed (their Esc would be the sheet's). */
  const replace = new Ask();
  const askReplace = (m: string): Promise<boolean> => (closeMenus(), replace.ask(m));
  let forgetting = $state(false);
  async function pair(): Promise<void> {
    pairError = null;
    const r = await store.pair(code, pairSession, askReplace);
    if (r !== 'ok') pairError = r === 'offline' ? 'You’re offline' : r === 'kept' || r === 'wait' ? t(`fin.pair.${r}`) : 'That code is wrong or has expired';
  }
  function forget(): void {
    forgetting = false;
    void store.forget();
  }
</script>

<svelte:window onkeydown={keys} onkeydowncapture={captureKeys} onpointerdown={outside} />
<svelte:head>
  <meta name="robots" content="noindex,nofollow" />
  <title>お金の管理 · Money</title>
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
    <!-- the top bar: Money and the balance | on Entries Undo, Add, Settle up, Export | Key on this computer at the right; on
         Entries a second line of the filters (the bulk controls in their place while rows are ticked: the grid never
         moves) -->
    <header class="top" data-desk-top>
      <h1>お金の管理 · Money</h1>
      <p class="balance" title="Balance" data-desk-balance={balance.net}>{balanceLine(balance.net, names)}</p>
      {#if tab === 'entries' && tools}{@render tools()}{/if}
      <details class="menu key" data-desk-menu>
        <summary data-desk-key>Key on this computer</summary>
        <div class="pop right">
          <label class="row"><input type="checkbox" checked={store.sessionOnly} onchange={async (e) => {
            const box = e.currentTarget;
            await store.setSessionOnly(box.checked, askReplace);
            box.checked = store.sessionOnly;
          }} data-desk-session />
            This session only<small>Forget the key when the tab closes</small></label>
          <button type="button" class="danger" onclick={() => (closeMenus(), (forgetting = true))} data-desk-forget>Forget</button>
        </div>
      </details>
    </header>

    <div class="body">
      <EntriesTab bind:this={entriesTab} bind:query {store} {names} {me} {today} {balance} active={tab === 'entries'} {editMode} {hint} ontoggleEdit={toggleEdit} onlocked={locked}
        {send} onundo={() => void undo()} {say} onhistory={openDrawer} ontools={(s) => (tools = s)} />
      {#if tab === 'recurring'}
        <RecurPanel templates={ledger.templates} all={ledger.all} config={ledger.config} {names} {month} {me} onsave={saveTemplate} onrecord={recordInstance}
          onhistory={(t) => openDrawer({ type: 'fin_t', id: t.id, title: t.desc })} />
      {:else if tab === 'bank'}
        <Lazy load={() => import('./BankPanel.svelte')}>{#snippet children(BankPanel)}
          <BankPanel bank={store.bank} {ledger} {me} {names} rules={store.rules} {say} focus={bankFocus} send={(b) => store.send(b)} onshow={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
        {/snippet}</Lazy>
      {:else if tab === 'settings'}
        <ConfigPanel bind:this={configPanel} config={ledger.config} {names} rows={moveRows} onsave={(c, moves) => void saveConfig(c, moves)} onhistory={() => openDrawer({ type: 'fin_c', id: 'cfg', title: 'Settings' })} {me} rules={store.rules} onrules={saveRules} />
      {:else if tab === 'history'}
        <Lazy load={() => import('./HistoryPanel.svelte')}>{#snippet children(HistoryPanel)}
          <HistoryPanel {names} months={logMonths} {today} read={(f, after) => store.feed(f, after)} save={download} />
        {/snippet}</Lazy>
      {/if}
      <!-- (Import stays mounted once opened: a staged file survives a look at Entries or History) -->
      {#if importSeen}
        <div class="pane" style:display={tab === 'import' ? null : 'none'}>
          <Lazy load={() => import('./ImportPanel.svelte')}>{#snippet children(ImportPanel)}
            <ImportPanel {ledger} {names} {me} {say} send={(b) => store.send(b)} bank={store.bank} readRun={(run) => store.runRows(run)} current={store.current} onexcluded={showExcluded} rules={store.rules} onrules={saveRules} rowsToday={() => store.rowsToday()}
              onshow={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
          {/snippet}</Lazy>
        </div>
      {/if}
      {#if drawer}<HistoryDrawer target={drawer} {names} read={(f, after) => store.feed(f, after)} onclose={closeDrawer} bankKey={drawer.type === 'fin_e' ? store.linked.get(drawer.id) : undefined} />{/if}
    </div>

    <!-- (asked before Settings' unsaved draft goes with its tab; the question itself has no field: navNoDraft) -->
    <ConfirmSheet name="money.desk.leave" bind:open={() => leaving !== null, (v) => { if (!v) leaving = null; }} title="Discard your Settings changes?" verb="Discard" danger cancel="Keep editing" yes="desk-leave-yes" no="desk-leave-no" onyes={() => { const n = leaving; leaving = null; if (n) show(n, true); }}>
      <p class="ask">The changes on Settings aren’t saved.</p>
    </ConfirmSheet>
    <ConfirmSheet name="money.desk.forget" bind:open={forgetting} title="Forget the key on this computer?" verb="Forget" danger yes="desk-forget-yes" no="desk-forget-no" onyes={forget}>
      <p class="ask" data-desk-forget-ask>This removes the Money key and saved data from this computer. To use it again you’ll need a pairing code. The island in this browser stays signed in.</p>
    </ConfirmSheet>

    <!-- the bottom bar: the views as sheet tabs; the status at the right -->
    <footer class="status" data-toast-floor>
      <nav class="tabs" aria-label="Views">
        {#each TABS as label (label)}{@const k = keyOf(label)}<button type="button" class="tab" aria-pressed={tab === k} onclick={() => show(k)} data-tab={k}>{label}</button>{/each}
      </nav>
      <span class="state">
        {#if toast}<span class="toast" role="status" data-desk-toast>{toast}</span>{/if}
        {#if ledger.bad}<span class="soft" data-desk-bad>Unreadable rows: {ledger.bad}</span>{/if}
        {#if store.unsent.length}<button type="button" class="link" onclick={() => void store.resend()} data-desk-resend>Retry</button>{/if}
        <span class="live {badge}" data-desk-badge={badge}>{badgeText}</span>
      </span>
    </footer>

  {/if}
  <!-- (keepKey's question: the pairing screen's, or このセッションだけ unticked) -->
  <ConfirmSheet name="money.desk.replace" bind:open={() => replace.text !== null, (v) => { if (!v) replace.answer(false); }} title="Replace the island key?" verb="Replace" danger yes="desk-replace-yes" no="desk-replace-no" onyes={() => replace.answer(true)}>
    <p class="ask" data-desk-replace-ask>{replace.text}</p>
  </ConfirmSheet>
</div>

<style>
  /* The money app's plain look (../fin.css, the phone's), not the island's: the system font at 13–14px, tabular figures,
     1px lines, flat controls with 4px corners, one filled button (Add expense). The kit inside (ui/Sheet's dialogs, its
     NavBar ✕, .btn, .input) is pointed at the same: its fonts, sizes, radii and lips remapped here. */
  .desk {
    position: fixed; inset: 0; display: flex; flex-direction: column; box-sizing: border-box; background: var(--bg);
    --f-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP",
      "Yu Gothic Medium", "Yu Gothic", Meiryo, sans-serif;
    color: var(--ink); font: 400 14px/1.4 var(--f-sans); font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; letter-spacing: 0;
    /* a dialog's or a panel's field (.input), a select too (WebKit's menulist ignores a min-height) */
    --input-h: 32px;
    /* a control's edge: --ink-4, not --line-input: the desk's controls also sit on the ground, the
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
  /* (its title bar solid: no fade over the rows under it) */
  .desk :global(dialog > .inner > .bar) { background: var(--surface); }
  .desk :global(dialog .navbar:not(.led)) { grid-template-columns: 0 minmax(0, 1fr) var(--hit); margin-inline: 0 -6px; }
  .desk :global(dialog .navbar:not(.led) > .side:first-child) { width: 0; }
  .desk :global(dialog .disc::before) { inset: 8px; border-radius: 4px; }
  @media (hover: hover) {
    .desk :global(dialog .disc:hover::before) { background: var(--sunken); }
  }

  /* the top bar: Money and the balance (the biggest words), the toolbar's 28px controls, Key on this computer at the right */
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

  .body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--f-surface); }
  .pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }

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
  .ask { margin: 0 0 8px; color: var(--ink-2); font: 400 14px/1.45 var(--f-sans); }
  .pair .input { font-size: 18px; text-align: center; letter-spacing: 0.1em; width: 220px; }
  .pair .row { font-size: 13px; color: var(--ink-2); }
  .err { color: var(--danger); font-weight: 600; }
  /* the desk's dialogs (追加 / 精算, まとめて変更, a paste's preview, Make a rule, the import's confirm): centred in the
     window, never the phone's bottom sheet; each the same: its ✕ at the top-right corner, its buttons at the right */
  :global(dialog:has(> .inner > :is([data-desk-form], [data-desk-preview], [data-desk-grid-preview], [data-desk-dialog]))) {
    margin: auto; max-width: 480px; width: calc(100% - 64px); max-height: calc(100dvh - 64px); border-radius: var(--r-sheet);
  }
</style>
