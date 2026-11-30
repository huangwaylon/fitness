<script lang="ts">
  // お金の管理: the desk view of /money/ on a wide screen, members only (docs/finance.md "The desktop"): the tabs, the
  // status line, bulk changes, ⌘Z, the dialogs and the pairing screen; the data is deskStore.svelte.ts's. Colours:
  // お金's (../fin-palette.css) in this device's アクセントカラー.
  import { onMount, untrack } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { FinConfig, FinEntry, FinTemplate } from '#lib/contract/finance.ts';
  import { localDateAt } from '#lib/contract/tokyo.ts';
  import { balanceOf } from '#lib/finance/balance.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { PEOPLE } from '#lib/config/people.ts';
  import { liveBadge } from '../../editor/liveBadge.ts';
  import { DeskStore } from './deskStore.svelte.ts';
  import { newEntryId, newId } from '../source.ts';
  import { debounced, monthsEnding } from './deskParts.ts';
  import { NO_FILTER, runningBalances, totalsOf, viewFromParams, viewRows, viewToParams, type DeskFilter, type DeskSort, type SortKey } from './filters.ts';
  import { opBatch, planBulk, same, stalePlan, type Batch, type BulkChange, type BulkPlan } from './batches.ts';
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
  import Phrases from '../../ui/Phrases.svelte';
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
  const TABS = [['rec', '記録'], ['recur', '定期の支出'], ['imp', '取り込み'], ['cfg', '設定'], ['log', '変更履歴']] as const;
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
  const rows = $derived(viewRows(entries, filter, sort, bal));
  const totals = $derived(totalsOf(rows));
  const balance = $derived(balanceOf(entries));
  const months = $derived([...new Set(entries.map((e) => e.d.slice(0, 7)))].sort().reverse());
  const cats = $derived([...new Set([...ledger.config.cats, ...entries.map((e) => e.cat).filter(Boolean)])]);
  const pending = $derived(new Set(store.unsent.flatMap((b) => b.ops.map((o) => String(o.after.id)))));
  const me = $derived(store.me === 'B' ? 'B' : 'A');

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
  // (the network up but the last send never reached the record is オフライン too, never ライブ beside 未送信)
  const reach = $derived(online && !store.away);
  const badge = $derived(liveBadge(reach && store.status === 'ready' && !store.error, reach, store.unsent.reduce((n, b) => n + b.ops.length, 0)));

  async function send(b: Batch | null): Promise<void> {
    if (!b) return;
    const r = await store.send(b);
    if (r.ok) say(b.label);
    else say(r.error === 'offline' ? `未送信: ${b.label}（再送できます）` : `送れませんでした: ${b.label}（${r.error ?? ''}）`);
  }
  async function undo(): Promise<void> {
    const r = await store.undo();
    if (!r) return say('取り消せる変更はありません');
    say(`取り消した: ${r.label}${r.skipped ? `（${r.skipped}件は他で変更ずみのためそのまま）` : ''}`);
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
  /** The table's cursor cell, else 追加. */
  const BACK = '[data-desk-table] [data-c][tabindex="0"], [data-desk-add]';

  // ---- bulk ----
  let plan = $state<BulkPlan | null>(null);
  let planFrom: HTMLElement | null = null;
  let bulkCat = $state('');
  let bulkPayer = $state<'' | 'A' | 'B'>('');
  let bulkShare = $state('');
  /** A's share typed in the bulk bar (basis points: 33.33 kept as typed), or null. */
  const bulkBp = $derived(percentBp(bulkShare));
  function preview(c: BulkChange): void {
    planFrom = opener();
    plan = planBulk(chosen, entries, c, Date.now(), newId('dkb'));
  }
  function closePlan(): void {
    plan = null;
    refocus(planFrom, BACK);
  }
  async function sendPlan(p: BulkPlan): Promise<void> {
    // (a row changed since the preview, by another device: planned again over it and shown again, never written over it)
    if (stalePlan(p, store.current)) {
      const ids = new Set(p.batch.ops.map((op) => String(op.after.id)));
      plan = planBulk(entries.filter((e) => ids.has(e.id)), entries, p.change, Date.now(), newId('dkb'));
      return say('他で変更があったため、プレビューを更新しました');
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
   *  精算 disabled by the settlement just saved: 追加. */
  function closeAdding(): void {
    const was = adding;
    adding = null;
    refocus(document.querySelector(was === 's' ? '[data-desk-settle]' : '[data-desk-add]'), '[data-desk-add]');
  }
  function saveNew(e: FinEntry): void {
    void send(opBatch(newId('dkn'), e.k === 's' ? '精算' : `追加: ${e.desc || '（メモなし）'}`, 'fin_e', null, { ...e, id: newEntryId() }));
  }
  /** A recurring cost saved over the one the form opened (`before`); false, nothing sent, when it changed elsewhere
   *  since (a phone's edit read in meanwhile: never written over). */
  function saveTemplate(t: FinTemplate, before: FinTemplate | null): boolean {
    const cur = before && store.current('fin_t', before.id);
    if (before && !same(cur, before)) {
      say('他で変更があったため、読み込み直しました');
      return false;
    }
    void send(opBatch(newId('dkt'), `定期の支出: ${t.desc}`, 'fin_t', cur, t));
    return true;
  }
  /** A due month recorded (its instance id: a phone's tap of the same month is the same entry, `before` as the desk
   *  has it, so ⌘Z never deletes a phone's). */
  function recordInstance(e: FinEntry): void {
    void send(opBatch(newId('dkr'), `定期の支出を記録: ${e.desc} ${e.d.slice(0, 7)}`, 'fin_e', store.current('fin_e', e.id), e));
  }
  /** The config saved (設定's fields, or 取り込み's rules): what it doesn't name kept (設定 never drops the rules). */
  function saveConfig(c: Partial<FinConfig>, label = '設定'): void {
    void send(opBatch(newId('dkc'), label, 'fin_c', store.current('fin_c', 'cfg'), { id: 'cfg', ...ledger.config, ...c }));
  }

  // ---- export ----
  function download(name: string, blob: Blob): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const table = () => exportTable(rows, names, bal);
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
      say(`${rows.length}件をコピーしました（スプレッドシートに貼り付けできます）`);
    } catch {
      say('コピーできませんでした');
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
    pressed = ev.target instanceof Element ? ev.target.closest<HTMLElement>('button, summary, input, select, [tabindex]') : null;
    if (!(ev.target instanceof Node) || ![exportMenu, keyMenu].some((m) => m?.open && m.contains(ev.target as Node))) closeMenus();
  }

  // ---- keys ----
  let search = $state<HTMLInputElement>();
  function keys(ev: KeyboardEvent): void {
    const typing = ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement || ev.target instanceof HTMLSelectElement;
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
    const back = () => document.visibilityState === 'visible' && (newDay(), store.status === 'ready') && void store.refreshBack();
    const minute = setInterval(newDay, 60_000);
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
    if (e) pairError = e === 'offline' ? 'オフラインです' : e === 'kept' || e === 'wait' ? t(`fin.pair.${e}`) : 'コードが違うか、期限切れです';
  }
  function forget(): void {
    if (!confirm('この端末からお金のキーと保存したデータを削除します。もう一度使うにはペアリングコードが必要です。ブラウザの島のサインインはそのままです。')) return;
    keyMenu?.removeAttribute('open');
    void store.forget();
  }
  const filtered = $derived(JSON.stringify(filter) !== JSON.stringify({ ...NO_FILTER }));
</script>

<svelte:window onkeydown={keys} onpointerdown={outside} />
<svelte:head>
  <meta name="robots" content="noindex,nofollow" />
  <title>お金の管理</title>
</svelte:head>

<div class="desk fin-palette" data-fin-accent={finAccent.current} data-desk={store.status} data-me={store.me ?? ''}>
  {#if store.status === 'guest' || store.status === 'nokey'}
    <!-- the guest's key here (the island signed in as ゲスト) or none: a member's pairing code (the guest's key replaced
         only on a confirm, else this tab's alone: deskStore pair) -->
    <form class="msg pair" onsubmit={(e) => (e.preventDefault(), void pair())} data-desk-pair data-desk-guest={store.status === 'guest' || undefined}>
      {#if store.status === 'guest'}
        <h1>メンバー専用</h1>
        <p>お金のページは{names.A}と{names.B}だけが見られます。このブラウザのキーはゲストのものです。</p>
        <p><Phrases text={`${names.A}か${names.B}のスマホのお金 → 設定 で出るペアリングコードでつなげます（5分有効）。`} /></p>
      {:else}
        <h1>この端末をつなぐ</h1>
        <p>スマホのお金 → 設定 で出るペアリングコードを入力してください（5分有効）。</p>
      {/if}
      <input class="input" bind:value={code} placeholder="ABCD-EFGH" autocomplete="off" spellcheck="false" data-pair-code />
      <label class="row"><input type="checkbox" bind:checked={pairSession} /> このセッションだけ（タブを閉じたらキーを忘れる）</label>
      {#if pairError}<p class="err"><Phrases text={pairError} /></p>{/if}
      <button type="submit" class="primary" disabled={code.trim().length < 8}>つなぐ</button>
    </form>
  {:else if store.status === 'error'}
    <div class="msg"><h1>読み込めませんでした</h1><p><Phrases text={store.error === 'offline' ? 'オフラインです。' : '時間をおいてもう一度。'} /></p><button type="button" onclick={() => void store.load()}>もう一度</button></div>
  {:else}
    <header class="top">
      <h1>お金の管理</h1>
      <nav class="tabs" aria-label="表示">
        {#each TABS as [k, label] (k)}<button type="button" aria-pressed={tab === k} onclick={() => show(k)} data-tab={k}>{label}</button>{/each}
      </nav>
      <p class="balance" aria-live="polite" data-desk-balance={balance.net}><span class="soft">残高</span> <strong>{balanceLine(balance.net, names)}</strong></p>
      <div class="acts">
        <button type="button" onclick={() => (adding = 'x')} data-desk-add><Icon name="plus" size={16} stroke={2.6} />追加</button>
        <button type="button" onclick={() => (adding = 's')} disabled={!settle} data-desk-settle>精算</button>
        <button type="button" onclick={() => void undo()} disabled={!store.undoStack.length} title="⌘Z" data-desk-undo><Icon name="undo" size={16} stroke={2.6} />取り消す</button>
        <details class="menu" bind:this={exportMenu}>
          <summary data-desk-export><Icon name="download" size={16} stroke={2.6} />書き出す</summary>
          <div class="pop" role="menu">
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), exportCsv())} data-export="csv">CSV（{rows.length}件）</button>
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void exportXlsx())} data-export="xlsx">Excel（.xlsx）</button>
            <button type="button" role="menuitem" onclick={() => (exportMenu?.removeAttribute('open'), void copyTsv())} data-export="tsv">スプレッドシート用にコピー</button>
          </div>
        </details>
        <details class="menu" bind:this={keyMenu}>
          <summary data-desk-key>この端末</summary>
          <div class="pop right">
            <label class="row"><input type="checkbox" checked={store.sessionOnly} onchange={async (e) => {
              const box = e.currentTarget;
              await store.setSessionOnly(box.checked);
              box.checked = store.sessionOnly;
            }} data-desk-session />
              このセッションだけ<small>タブを閉じたらキーを忘れる</small></label>
            <button type="button" class="danger" onclick={forget} data-desk-forget>忘れる</button>
          </div>
        </details>
      </div>
    </header>

    <div class="body">
      {#if tab === 'rec'}
        <div class="filters" role="search" data-desk-filters>
          <label>期間
            <select bind:value={filter.from} data-f="from"><option value={null}>はじめから</option>{#each months as m (m)}<option value={m}>{m}</option>{/each}</select>
            〜
            <select bind:value={filter.to} data-f="to"><option value={null}>今まで</option>{#each months as m (m)}<option value={m}>{m}</option>{/each}</select>
          </label>
          <label>支払った人
            <select bind:value={filter.payer} data-f="payer"><option value={null}>全員</option><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
          </label>
          <label>カテゴリー
            <select bind:value={filter.cat} data-f="cat"><option value={null}>すべて</option><option value="">未分類</option>{#each cats as c (c)}<option value={c}>{c}</option>{/each}</select>
          </label>
          <label>種別
            <select bind:value={filter.kind} data-f="kind"><option value={null}>すべて</option><option value="x">支出</option><option value="s">精算</option></select>
          </label>
          <label class="q"><span class="vh">検索</span>
            <input type="search" bind:this={search} bind:value={filter.q} placeholder="検索（/）" data-f="q"
              onkeydown={(e) => e.key === 'Escape' && (filter.q ? (filter.q = '') : search?.blur())} />
          </label>
          <label class="row"><input type="checkbox" bind:checked={filter.del} data-f="del" /> 削除も表示</label>
          {#if filtered}<button type="button" class="link" onclick={() => (filter = { ...NO_FILTER })} data-f-clear>条件をクリア</button>{/if}
        </div>

        {#if selected.size}
          <div class="bulk" data-desk-bulk={selected.size}>
            <strong>{selected.size}件を選択</strong>
            <span class="grp">
              <select bind:value={bulkCat} aria-label="カテゴリーを変更" data-bulk-cat>
                <option value="">カテゴリー…</option>{#each cats as c (c)}<option value={c}>{c}</option>{/each}
              </select>
              <button type="button" disabled={!bulkCat} onclick={() => preview({ kind: 'cat', cat: bulkCat })} data-bulk-cat-go>変更</button>
            </span>
            <span class="grp">
              <select bind:value={bulkPayer} aria-label="支払った人を変更" data-bulk-payer>
                <option value="">支払った人…</option><option value="A">{names.A}</option><option value="B">{names.B}</option>
              </select>
              <button type="button" disabled={!bulkPayer} onclick={() => bulkPayer && preview({ kind: 'payer', payer: bulkPayer })} data-bulk-payer-go>変更</button>
            </span>
            <span class="grp">
              <input class="pct" inputmode="decimal" bind:value={bulkShare} placeholder="{names.A}の負担 %" aria-label="分担（{names.A}の負担 %）" data-bulk-share />
              <button type="button" disabled={bulkBp === null} onclick={() => bulkBp !== null && preview({ kind: 'share', aBp: bulkBp })} data-bulk-share-go>分担を変更</button>
            </span>
            <button type="button" class="danger" onclick={() => preview({ kind: 'del' })} data-bulk-del>削除</button>
            {#if chosen.some((e) => e.del !== undefined)}<button type="button" onclick={() => preview({ kind: 'restore' })} data-bulk-restore>元に戻す</button>{/if}
            <button type="button" class="link" onclick={() => (selected = new Set())}>選択解除</button>
          </div>
        {/if}

        <main class="main">
          {#if store.status === 'loading'}
            <p class="soft loading">…</p>
          {:else}
            <EntryTable {rows} all={entries} {bal} {totals} {names} {cats} config={ledger.config} {me} {today} {sort} {selected} {pending} onsend={send} current={store.current}
              onsort={(k: SortKey) => (sort = sort.key === k ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: k === 'd' || k === 'amt' || k === 'bal' ? -1 : 1 })}
              onselect={(s) => (selected = s)} onhistory={(e) => openDrawer({ type: 'fin_e', id: e.id, title: entryTitle(e) })} />
          {/if}
        </main>
      {:else if tab === 'recur'}
        <RecurPanel templates={ledger.templates} all={ledger.all} config={ledger.config} {names} {month} {me} onsave={saveTemplate} onrecord={recordInstance}
          onhistory={(t) => openDrawer({ type: 'fin_t', id: t.id, title: t.desc })} />
      {:else if tab === 'cfg'}
        <ConfigPanel config={ledger.config} {names} onsave={saveConfig} onhistory={() => openDrawer({ type: 'fin_c', id: 'cfg', title: '設定' })} />
      {:else if tab === 'log'}
        <Lazy load={() => import('./HistoryPanel.svelte')}>{#snippet children(HistoryPanel)}
          <HistoryPanel {names} months={logMonths} {today} read={(f, after) => store.feed(f, after)} save={download} />
        {/snippet}</Lazy>
      {/if}
      <!-- (取り込み stays mounted once opened: a staged file survives a look at 記録 or 変更履歴) -->
      {#if importSeen}
        <div class="pane" style:display={tab === 'imp' ? null : 'none'}>
          <Lazy load={() => import('./ImportPanel.svelte')}>{#snippet children(ImportPanel)}
            <ImportPanel {ledger} {names} {me} {say} send={(b) => store.send(b)} saveRules={(rules) => saveConfig({ rules }, `取り込みルール（${rules.length}件）`)} />
          {/snippet}</Lazy>
        </div>
      {/if}
      {#if drawer}<HistoryDrawer target={drawer} {names} read={(f, after) => store.feed(f, after)} onclose={closeDrawer} />{/if}
    </div>

    <footer class="status">
      <span class="live {badge.state}" data-desk-badge={badge.state}>{badge.text}</span>
      {#if store.unsent.length}<button type="button" class="link" onclick={() => void store.resend()} data-desk-resend>再送</button>{/if}
      {#if ledger.bad}<span class="soft" data-desk-bad>読めない行 {ledger.bad}</span>{/if}
      {#if toast}<span class="toast" role="status" data-desk-toast>{toast}</span>{/if}
      <span class="keys soft">/ 検索 · ⌘Z 取り消す · 入力で編集 · ⌘C / ⌘V · ? ショートカット</span>
    </footer>

    <BulkPreview {plan} {names} onsend={(p) => void sendPlan(p)} onclose={closePlan} />
    <EntryDialog kind={adding} {settle} config={ledger.config} {names} {me} {today} onsave={saveNew} onclose={closeAdding} />
  {/if}
</div>

<style>
  .desk {
    position: fixed; inset: 0; display: flex; flex-direction: column; gap: 10px; padding: 12px 16px 0; box-sizing: border-box; background: var(--bg);
    color: var(--ink); font-family: var(--font-ui); font-size: 14px;
    /* a control's edge: the old app's --ink-4, not its --line-input: the desk's controls also sit on the ground, the
       sunken hover and the accent's wash, where --line-input falls under 3:1 (fin.test.ts) */
    --edge: var(--ink-4);
    /* the kit inside (ui/Sheet's dialogs, NavButton's ✕, .btn, .input) in the same palette: its semantic tokens pointed at
       fin-palette.css's (declared on this element, so they follow the accent preset set here too) */
    --surface: var(--f-surface); --card: var(--f-surface); --text: var(--ink); --text-soft: var(--ink-2); --focus: var(--accent);
    --leaf-text: var(--accent); --coral-text: var(--danger); --ctl: var(--f-surface); --ctl-off: var(--sunken);
    --sh-ctl-s: inset 0 0 0 1.5px var(--edge), 0 2px 0 var(--edge); --sh-ctl-s-press: inset 0 0 0 1.5px var(--edge), 0 0 0 var(--edge);
    --sh-float: var(--shadow-overlay);
  }
  .desk :global(.btn) { --fill: var(--accent); --lip-c: var(--accent-hover); color: var(--accent-text); }
  .desk :global(.btn.paper) { --fill: var(--f-surface); --lip-c: var(--edge); color: var(--ink); }
  .desk :global(.btn.danger) { --fill: var(--danger); --lip-c: var(--danger-hover); color: var(--danger-text); }
  .desk :global(.btn:is(:disabled, [aria-disabled='true'])) { --fill: var(--sunken); color: var(--ink-3); }
  .desk :global(.input[aria-invalid='true']), .desk :global(.input[aria-invalid='true']:focus) { box-shadow: inset 0 0 0 2px var(--danger); }
  .desk :global(::placeholder) { color: var(--ink-4); opacity: 1; }
  .soft { color: var(--ink-2); }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .row { display: inline-flex; align-items: center; gap: 6px; }
  /* (the desk's controls, its parts' too; never the kit's NavButton): white with the old app's control edge, the sunken
     fill under a mouse; pressed (a tab), the accent with white */
  :global(:where(.desk button:not(.disc, .sort, .due, .btn))), :global(:where(.desk summary)) {
    font: inherit; font-weight: 700; font-size: 13px; color: var(--ink); background: var(--f-surface); border: 2px solid var(--edge);
    border-radius: 10px; padding: 5px 10px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;
  }
  @media (hover: hover) {
    :global(:where(.desk button:not(.disc, .sort, .due, .btn, .link, .primary, [aria-pressed='true']):hover:enabled)), :global(:where(.desk summary:hover)) { background: var(--sunken); }
  }
  /* (out of :where: theme.css's `button { color: inherit }` outranks a zero-specificity colour) */
  .desk :global(button:not(.disc, .btn)[aria-pressed='true']) { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  :global(:where(.desk button:not(.disc, .btn):disabled)) { opacity: 0.45; cursor: default; }
  :global(:where(.desk select:not(.input), .desk input.pct, .desk input[type='search'])) {
    font-family: inherit; font-size: var(--fs-input); color: var(--ink); background: var(--f-surface); border: 2px solid var(--edge); border-radius: 8px; padding: 4px 6px; min-height: 30px;
  }
  :global(:where(.desk input[type='checkbox'])) { accent-color: var(--accent); }
  .desk .danger { border-color: var(--danger); color: var(--danger); }
  .desk .primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  @media (hover: hover) {
    .desk .primary:hover:enabled { background: var(--accent-hover); border-color: var(--accent-hover); }
  }
  .desk .link { border: 0; background: none; text-decoration: underline; color: var(--ink-2); padding: 4px; }
  .top { display: flex; align-items: center; gap: 16px; flex: none; }
  h1 { font-size: 18px; margin: 0; white-space: nowrap; }
  .tabs { display: flex; gap: 4px; }
  .balance { margin: 0 auto 0 8px; font-size: 15px; white-space: nowrap; }
  .balance strong { font-family: var(--font-num), var(--font-ui); }
  .acts { display: flex; gap: 6px; align-items: center; }
  .menu { position: relative; }
  .menu summary { list-style: none; }
  .menu summary::-webkit-details-marker { display: none; }
  .pop {
    position: absolute; top: calc(100% + 6px); left: 0; z-index: 8; display: grid; gap: 6px; padding: 10px; min-width: 220px; background: var(--f-surface);
    border: 2px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-overlay);
  }
  .pop.right { left: auto; right: 0; }
  .pop button { text-align: left; }
  .pop label { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; font-weight: 700; font-size: 13px; }
  .pop small { grid-column: 2; color: var(--ink-3); font-weight: 500; }
  .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; flex: none; font-size: 13px; font-weight: 700; }
  .filters label { display: inline-flex; align-items: center; gap: 6px; }
  .filters .q input { width: 220px; }
  .bulk {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; flex: none; padding: 8px 12px; border-radius: 12px; background: var(--accent-wash);
    border: 2px solid var(--accent);
  }
  .grp { display: inline-flex; gap: 4px; }
  .pct { width: 110px; }
  .body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .loading { margin: 40px auto; }
  .status { display: flex; align-items: center; gap: 12px; flex: none; min-height: 34px; font-size: 13px; font-weight: 700; padding-bottom: 4px; }
  /* the badge's dot: the accent when live, the soft ink while waiting, danger when away (its words carry the state) */
  .live { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .live::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--danger); flex: none; }
  .live.on::before { background: var(--accent); }
  .live.wait::before { background: var(--ink-3); }
  .toast { background: var(--f-surface); border: 2px solid var(--edge); border-radius: 999px; padding: 3px 12px; }
  .keys { margin-left: auto; font-weight: 500; }
  .msg { margin: auto; display: grid; gap: 12px; justify-items: center; text-align: center; max-width: 420px; }
  .msg p { margin: 0; }
  .pair .input { font-size: 18px; text-align: center; letter-spacing: 0.1em; width: 220px; }
  .err { color: var(--danger); font-weight: 700; }
  /* the desk's dialogs (追加 / 精算, まとめて変更, a paste's preview): centred in the window, never the phone's bottom sheet */
  :global(dialog:has(> .inner > :is([data-desk-form], [data-desk-preview], [data-desk-grid-preview]))) {
    margin: auto; max-width: 480px; width: calc(100% - 64px); max-height: calc(100dvh - 64px); border-radius: var(--r-sheet);
  }
</style>
