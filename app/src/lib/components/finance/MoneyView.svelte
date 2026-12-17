<script lang="ts">
  // お金's one screen, the island's sheet's and the /money app's (docs/finance.md "The phone"). One sheet at a time
  // (`overlay`), each its own chunk (the entry form's fetched a moment after the mount).
  import Phrases from '../ui/Phrases.svelte';
  import './fin-palette.css';
  import './fin.css';
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import { quiet } from '#lib/quiet.ts';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { balanceOf, deletedIn, initialMonth, inMonth, monthFigures, monthSections } from '#lib/finance/balance.ts';
  import { recordableEntry, unpaidRecurring, type FinDraft } from '#lib/finance/recurring.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { finLang, t } from './lang.svelte.ts';
  import Lazy from '../ui/Lazy.svelte';
  import Header from './Header.svelte';
  import MonthNav from './MonthNav.svelte';
  import SummaryCard from './SummaryCard.svelte';
  import EntryList from './EntryList.svelte';
  import DeletedList from './DeletedList.svelte';
  import FinIcon from './FinIcon.svelte';
  import { finAccent } from './accent.svelte.ts';
  import { newEntryId, removeEntry, restoreEntry, saveEntry, type MoneySource } from './source.ts';
  import { entryKeeper, peopleOf, titleOf } from './view.ts';
  import type { Ask } from './view.ts';
  import type { Opening } from './entryDraft.ts';
  import { unsentMoney } from './pair.ts';

  /** `closer`: the island's ✕ (MoneySheet's), in the header's band. */
  let { src, closer = null, onunpair = null }: { src: MoneySource; closer?: Snippet | null; onunpair?: (() => void) | null } = $props();

  type Overlay = { kind: 'entry'; opening: Opening; id: string; editing: FinEntry | null } | { kind: 'settings' };
  /** The sheet up (the form, or 設定 with its levels), and a question over it (or over the page: a row's 削除). */
  let overlay = $state<Overlay | null>(null);
  let ask = $state<Ask | null>(null);
  const close = () => ((overlay = null), (ask = null));
  // The control that opened the first sheet gets the focus back when the last one closes: the focused one, else the
  // one last pressed (Safari never focuses a tapped button).
  let pressed: HTMLElement | null = null;
  let opener: HTMLElement | null = null;
  let root: HTMLElement | undefined = $state();
  $effect.pre(() => {
    const up = overlay !== null || ask !== null;
    untrack(() => {
      if (up && !opener) {
        const a = document.activeElement;
        opener = a instanceof HTMLElement && a !== primer && root?.contains(a) ? a : pressed;
      } else if (!up && opener) {
        const el = opener;
        opener = null;
        requestAnimationFrame(() => (el.isConnected ? el : addButton())?.focus({ preventScroll: true }));
      }
    });
  });

  /** Where the focus goes when its control left with its row: 支出を追加, never <body>. */
  const addButton = () => root?.querySelector<HTMLElement>('[data-fin-add]');
  /** 元に戻す: the row back in the list, scrolled to and focused (its ✎, or the row while it's saving). */
  async function restore(e: FinEntry) {
    restoreEntry(src, e);
    await tick();
    requestAnimationFrame(() => {
      const row = root?.querySelector<HTMLElement>(`[data-fin-entry="${CSS.escape(e.id)}"]`);
      row?.scrollIntoView({ block: 'center' });
      (row?.querySelector<HTMLElement>('[data-fin-edit]') ?? row ?? addButton())?.focus({ preventScroll: true });
    });
  }

  const thisMonth = $derived(src.today.slice(0, 7));
  let month = $state(untrack(() => src.today.slice(0, 7)));
  let refreshing = $state(false);
  const ledger = $derived(src.ledger);
  /** The ledger's entries, each the same object while it's unchanged (every fold makes them anew): a save, an ack or a
   *  read re-renders the rows that changed, not the month's every row. */
  const keep = entryKeeper();
  const entries = $derived(keep(ledger.entries));
  const people = $derived(peopleOf(src.names, src.me, t));
  const balance = $derived(balanceOf(entries));
  const figures = $derived(monthFigures(entries, month));
  const sections = $derived(monthSections(inMonth(entries, month), unpaidRecurring(ledger.templates, ledger.all, month)));
  const gone = $derived(deletedIn(entries, month));

  // the first ledger with entries opens on the newest month that has any, when this one has none
  let placed = false;
  $effect(() => {
    if (placed || !entries.length) return;
    placed = true;
    const m = initialMonth(entries, untrack(() => thisMonth));
    if (m) month = m;
  });

  const loadForm = () => import('./EntryForm.svelte');
  onMount(() => {
    const timer = setTimeout(() => void quiet(loadForm(), 'fin.form.chunk'), 1200);
    // its banners plain while it shows (the island's お金 sheet too): no しずえ, no reaction, お金's type
    const plain = toasts.plainScope();
    return () => (clearTimeout(timer), plain());
  });

  /** iOS raises the keyboard only for a focus made in the tap itself, and the form mounts later (its chunk, the sheet's
   *  effect): a field of ours takes the focus in the tap, and the form's 金額 takes it from there field to field (ui/Sheet
   *  focusField), the keyboard up from the first frame. */
  let primer: HTMLInputElement | undefined = $state();
  const primeKeyboard = () => primer?.focus({ preventScroll: true });

  function openAdd() {
    primeKeyboard();
    const day = month === thisMonth ? src.today : `${month}-01`;
    overlay = { kind: 'entry', opening: { from: 'new', me: src.me, day }, id: newEntryId(), editing: null };
  }
  const openEdit = (e: FinEntry) => (overlay = { kind: 'entry', opening: { from: 'entry', e }, id: e.id, editing: e });
  /** A cost the month is missing: one tap when nothing needs typing, else the form as an ADD (recordableEntry). */
  function record(d: FinDraft) {
    const e = recordableEntry(d, ledger.config);
    if (e) saveEntry(src, e);
    else (primeKeyboard(), (overlay = { kind: 'entry', opening: { from: 'instance', d }, id: d.id, editing: null }));
  }
  // an add the record refused for its category (/money: Settings changed it after this phone's last read): its form
  // again, what was typed kept, the category to pick (entryDraft.ts draftFromInstance), once nothing else is up;
  // several refused: the next as this one closes
  $effect(() => {
    if (!src.refusedAdd || overlay || ask) return;
    const d = untrack(() => src.takeRefused?.());
    if (d) overlay = { kind: 'entry', opening: { from: 'instance', d }, id: d.id, editing: null };
  });
  async function refresh() {
    refreshing = true;
    try {
      await src.refresh();
    } finally {
      refreshing = false;
    }
  }
  /** The only way to an entry's delete (a row's trash, or the form's: キャンセル back to it as typed). */
  const confirmEntry = (entry: FinEntry) => (ask = {
    title: t('fin.confirm.deleteTitle'), body: t('fin.confirm.deleteBody', { description: titleOf(entry, t), amount: formatYen(entry.amt) }),
    verb: t('fin.delete'), onyes: () => (removeEntry(src, entry), close())
  });
  /** この端末を外す's question: what's still 保存中 goes with the rest, said with its count. */
  function confirmUnpair() {
    const count = unsentMoney();
    ask = { title: t('fin.unpairQ'), body: count ? t('fin.unpairAskQueued', { count }) : t('fin.unpairAsk'), verb: t('fin.unpairVerb'), onyes: () => (close(), onunpair?.()) };
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (watches which control opened a sheet) -->
<div class="fin mv" lang={finLang.locale} data-money data-fin-accent={finAccent.current} bind:this={root} onclickcapture={(e) => (pressed = e.target instanceof Element ? e.target.closest<HTMLElement>('button, summary, [tabindex]') : null)}>
  <!-- The status bar's band (--fin-top: the safe area, the island's --ui-top): solid お金's ground over whatever
       scrolls, so iOS 27's top-edge blur of a Home Screen app has an opaque bar to stop at (WebKit bug 329103) -->
  <div class="topband" aria-hidden="true"></div>
  <Header {balance} names={src.names} me={src.me} busy={refreshing} onrefresh={refresh} onsettings={() => (overlay = { kind: 'settings' })} close={closer} covered={overlay !== null || ask !== null} />

  <main class="layout">
    <div class="layout__aside">
      <button type="button" class="fbtn fbtn--primary fbtn--block add-action" aria-haspopup="dialog" data-fin-add data-sfx="open" onclick={openAdd}><FinIcon name="plus" />{t('fin.addExpense')}</button>
      {#if src.offline}<p class="notice" role="status" data-fin-offline><Phrases text={t('fin.offline')} /></p>{/if}
      <MonthNav {month} {thisMonth} onpick={(m) => (month = m)} />
      <SummaryCard total={figures.total} byCat={figures.byCat} paid={figures.paid} share={figures.share} {people} />
    </div>
    <section class="layout__main">
      <EntryList groups={sections.groups} recurring={sections.recurring} today={src.today} me={src.me} pending={src.pending} loading={src.loading}
        onedit={openEdit} ondelete={confirmEntry} onrecord={record} />
      <DeletedList entries={gone} today={src.today} me={src.me} onrestore={restore} />
    </section>
  </main>
  <!-- (the keyboard's primer: focused in 支出を追加's tap, out of sight; numeric, as 金額 is) -->
  <input bind:this={primer} class="kb-primer" type="text" inputmode="numeric" tabindex="-1" aria-label={t('fin.form.amount')} data-fin-kb data-sfx="none" />

  {#if overlay?.kind === 'entry'}
    {@const o = overlay}
    <Lazy load={loadForm}>{#snippet children(EntryForm)}
      <EntryForm opening={o.opening} id={o.id} editing={o.editing} config={ledger.config} {people} names={src.names} offline={src.offline} onclose={close}
        onsave={(e) => (saveEntry(src, e, o.editing ?? undefined), close())} ondelete={confirmEntry} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'settings'}
    <Lazy load={() => import('./SettingsSheet.svelte')}>{#snippet children(SettingsSheet)}
      <SettingsSheet {src} {people} {month} {thisMonth} onconfirm={(a) => (ask = a)} onunpair={onunpair ? confirmUnpair : null} onclose={close} />
    {/snippet}</Lazy>
  {/if}
  {#if ask}
    <!-- (`a` a derived of `ask`: read before it's cleared) -->
    {@const a = ask}
    <Lazy load={() => import('./FinConfirm.svelte')}>{#snippet children(FinConfirm)}
      <FinConfirm title={a.title} body={a.body} verb={a.verb} onyes={() => { const run = a.onyes; ask = null; run(); }} onno={() => (ask = null)} />
    {/snippet}</Lazy>
  {/if}
</div>

<style>
  .mv { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; background: var(--bg); }
  /* over the balance band's top padding (the same ground), above it and the rows; nothing under the status bar shows */
  .topband { position: fixed; top: 0; left: 0; right: 0; z-index: 4; height: var(--fin-top, 0px); background: var(--bg); pointer-events: none; }
  /* in the viewport (iOS focuses nothing off it or hidden), unseen; 16px, so iOS never zooms to it */
  .kb-primer { position: fixed; top: 0; left: 0; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; font-size: 16px; pointer-events: none; }
</style>
