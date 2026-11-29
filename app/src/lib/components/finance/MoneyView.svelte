<script lang="ts">
  // お金's one screen, the island's sheet's and the /money app's alike (docs/finance.md "The phone"): the old shared-expense
  // app's LedgerScreen and App, screen for screen (sharedfinances src/App.jsx and its components), in its colours too. The
  // balance band (sticky: the all-time balance, ↻, ⚙, the island's ✕), 支出を追加, the offline notice, ‹ the month ›,
  // the month's summary, its entries (定期の支出 first, then by day) and its deleted ones. Every sheet is one value
  // (`overlay`), so exactly one is up: the entry form, a delete's confirmation (handing back what a form had typed on
  // キャンセル), 設定 (ホームに追加 in it), 変更履歴 (設定's, or an entry's from its form: ✕ goes back there), 定期の支出
  // and a cost's form. Each sheet is a chunk of its own (the form's
  // fetched a moment after the mount; the /money app's worker precaches them, scripts/headers.ts).
  import Phrases from '../ui/Phrases.svelte';
  import './fin-palette.css';
  import './fin.css';
  import { onMount, untrack } from 'svelte';
  import { quiet } from '#lib/quiet.ts';
  import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
  import { balanceOf, deletedIn, initialMonth, inMonth, monthFigures, monthSections } from '#lib/finance/balance.ts';
  import { recordableEntry, restoredTemplate, retiredTemplate, unpaidRecurring, type FinDraft } from '#lib/finance/recurring.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { t } from '#lib/i18n/index.ts';
  import Lazy from '../ui/Lazy.svelte';
  import Header from './Header.svelte';
  import MonthNav from './MonthNav.svelte';
  import SummaryCard from './SummaryCard.svelte';
  import EntryList from './EntryList.svelte';
  import DeletedList from './DeletedList.svelte';
  import FinIcon from './FinIcon.svelte';
  import { finAccent } from './accent.svelte.ts';
  import { deleteTemplate, newEntryId, newTemplateId, removeEntry, restoreEntry, saveEntry, saveTemplate, type MoneySource } from './source.ts';
  import type { HistoryTarget } from './history.ts';
  import { newTemplate, peopleOf, titleOf, tplDraftOf, type TplDraft } from './view.ts';
  import { draftOf, draftOfRecurring, newDraft, type Draft } from './entryDraft.ts';

  let { src, onclose = null, onunpair = null }: { src: MoneySource; onclose?: (() => void) | null; onunpair?: (() => void) | null } = $props();

  type EntryOverlay = { kind: 'entry'; draft: Draft; base?: Draft; id: string; editing: FinEntry | null };
  type TplOverlay = { kind: 'template'; template: FinTemplate; draft: TplDraft; base?: TplDraft; editing: boolean };
  type Overlay =
    | EntryOverlay
    | { kind: 'settings' }
    /** 変更履歴 (`target`: one entry's, from its form; `back`: where ✕ returns) */
    | { kind: 'history'; target: HistoryTarget | null; back: Overlay | null }
    | { kind: 'recurring' }
    | TplOverlay
    | { kind: 'confirm'; title: string; body: string; verb: string; onyes: () => void; onno: () => void };
  let overlay = $state<Overlay | null>(null);
  const close = () => (overlay = null);
  // The control that opened the first sheet gets the focus back when the last one closes (its dialog is unmounted, so
  // the browser's own return doesn't happen): the focused one, else the one last pressed (Safari never focuses a tapped
  // button).
  let pressed: HTMLElement | null = null;
  let opener: HTMLElement | null = null;
  let root: HTMLElement | undefined = $state();
  $effect.pre(() => {
    const up = overlay !== null;
    untrack(() => {
      if (up && !opener) {
        const a = document.activeElement;
        opener = a instanceof HTMLElement && root?.contains(a) ? a : pressed;
      } else if (!up && opener) {
        const el = opener;
        opener = null;
        // (gone with what it opened, a deleted row's ✎ or trash: 支出を追加, never <body>)
        requestAnimationFrame(() => (el.isConnected ? el : root?.querySelector<HTMLElement>('[data-fin-add]'))?.focus({ preventScroll: true }));
      }
    });
  });

  const thisMonth = $derived(src.today.slice(0, 7));
  let month = $state(untrack(() => src.today.slice(0, 7)));
  let refreshing = $state(false);
  const ledger = $derived(src.ledger);
  const people = $derived(peopleOf(src.names, src.me, t));
  const balance = $derived(balanceOf(ledger.entries));
  const figures = $derived(monthFigures(ledger.entries, month));
  const sections = $derived(monthSections(inMonth(ledger.entries, month), unpaidRecurring(ledger.templates, ledger.all, month)));
  const gone = $derived(deletedIn(ledger.entries, month));

  // (useInitialMonth: the first ledger with entries opens on the newest month that has any, when this one has none)
  let placed = false;
  $effect(() => {
    if (placed || !ledger.entries.length) return;
    placed = true;
    const m = initialMonth(ledger.entries, untrack(() => thisMonth));
    if (m) month = m;
  });

  const loadForm = () => import('./EntryForm.svelte');
  onMount(() => {
    const timer = setTimeout(() => void quiet(loadForm(), 'fin.form.chunk'), 1200);
    return () => clearTimeout(timer);
  });

  function openAdd() {
    const day = month === thisMonth ? src.today : `${month}-01`;
    overlay = { kind: 'entry', draft: newDraft(src.me, day, ledger.config), id: newEntryId(), editing: null };
  }
  const openEdit = (e: FinEntry) => (overlay = { kind: 'entry', draft: draftOf(e, ledger.config), id: e.id, editing: e });
  /** A cost the month is missing: one tap when nothing needs typing, else the form as an ADD (recordableEntry). */
  function record(d: FinDraft) {
    const e = recordableEntry(d, ledger.config);
    if (e) saveEntry(src, e, false);
    else overlay = { kind: 'entry', draft: draftOfRecurring(d, ledger.config), id: d.id, editing: null };
  }
  async function refresh() {
    refreshing = true;
    try {
      await src.refresh();
    } finally {
      refreshing = false;
    }
  }
  const openTemplate = (template: FinTemplate, editing: boolean) => (overlay = { kind: 'template', template, draft: tplDraftOf(template, ledger.config), editing });
  const toRecurring = () => (overlay = { kind: 'recurring' });
  /** The only way to an entry's delete (a row's trash, or the form's: キャンセル goes back to the form as typed). */
  function confirmEntry(entry: FinEntry, returnTo: EntryOverlay | null) {
    overlay = { kind: 'confirm', title: t('fin.confirm.deleteTitle'), body: t('fin.confirm.deleteBody', { description: titleOf(entry, t), amount: formatYen(entry.amt) }),
      verb: t('fin.delete'), onyes: () => (removeEntry(src, entry), close()), onno: () => (overlay = returnTo) };
  }
  function confirmTemplate(tpl: FinTemplate, returnTo: TplOverlay) {
    overlay = { kind: 'confirm', title: t('fin.confirm.deleteTemplateTitle'), body: t('fin.confirm.deleteTemplateBody', { name: tpl.desc || t('fin.entry.expense') }),
      verb: t('fin.rec.delete'), onyes: () => (deleteTemplate(src, tpl), toRecurring()), onno: () => (overlay = returnTo) };
  }
  function confirmUnpair() {
    overlay = { kind: 'confirm', title: t('fin.unpair'), body: t('fin.unpairAsk'), verb: t('fin.unpairVerb'), onyes: () => (close(), onunpair?.()), onno: () => (overlay = { kind: 'settings' }) };
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (watches which control opened a sheet) -->
<div class="fin mv" data-money data-fin-accent={finAccent.current} bind:this={root} onclickcapture={(e) => (pressed = e.target instanceof Element ? e.target.closest<HTMLElement>('button, summary, [tabindex]') : null)}>
  <Header {balance} names={src.names} me={src.me} busy={refreshing} onrefresh={refresh} onsettings={() => (overlay = { kind: 'settings' })} {onclose} covered={overlay !== null} />

  <main class="layout">
    <div class="layout__aside">
      <button type="button" class="fbtn fbtn--primary fbtn--block add-action" aria-haspopup="dialog" data-fin-add data-sfx="open" onclick={openAdd}><FinIcon name="plus" />{t('fin.addExpense')}</button>
      {#if src.offline}<p class="notice" role="status" data-fin-offline><Phrases text={t('fin.offline')} /></p>{/if}
      <MonthNav {month} {thisMonth} onpick={(m) => (month = m)} />
      <SummaryCard total={figures.total} byCat={figures.byCat} paid={figures.paid} share={figures.share} {people} />
    </div>
    <section class="layout__main">
      <EntryList groups={sections.groups} recurring={sections.recurring} today={src.today} me={src.me} {people} pending={src.pending}
        onedit={openEdit} ondelete={(e) => confirmEntry(e, null)} onrecord={record} />
      <DeletedList entries={gone} today={src.today} me={src.me} {people} onrestore={(e) => restoreEntry(src, e)} />
    </section>
  </main>

  {#if overlay?.kind === 'entry'}
    {@const o = overlay}
    <Lazy load={loadForm}>{#snippet children(EntryForm)}
      <EntryForm draft={o.draft} base={o.base} id={o.id} editing={o.editing} config={ledger.config} {people} onclose={close}
        onsave={(e) => (saveEntry(src, e, !!o.editing), close())}
        ondelete={(e, typed) => confirmEntry(e, { ...o, draft: typed, base: o.base ?? o.draft })}
        onhistory={(e, typed) => (overlay = { kind: 'history', target: { type: 'fin_e', id: e.id, title: titleOf(e, t) }, back: { ...o, draft: typed, base: o.base ?? o.draft } })} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'settings'}
    <Lazy load={() => import('./SettingsSheet.svelte')}>{#snippet children(SettingsSheet)}
      <SettingsSheet config={ledger.config} {people} templateCount={ledger.templates.length} onrecurring={toRecurring}
        onhistory={() => (overlay = { kind: 'history', target: null, back: { kind: 'settings' } })}
        onunpair={onunpair ? confirmUnpair : null} onclose={close} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'history'}
    {@const o = overlay}
    <Lazy load={() => import('./HistorySheet.svelte')}>{#snippet children(HistorySheet)}
      <HistorySheet names={src.names} offline={src.offline} target={o.target} onclose={() => (overlay = o.back)} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'recurring'}
    <Lazy load={() => import('./RecurringSheet.svelte')}>{#snippet children(RecurringSheet)}
      <RecurringSheet templates={ledger.templates} ids={ledger.all} {month} {thisMonth} {people} onclose={close}
        onadd={() => openTemplate(newTemplate(newTemplateId(), src.me, thisMonth, ledger.config), false)} onedit={(tpl) => openTemplate(tpl, true)} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'template'}
    {@const o = overlay}
    <Lazy load={() => import('./TemplateForm.svelte')}>{#snippet children(TemplateForm)}
      <TemplateForm template={o.template} draft={o.draft} base={o.base} editing={o.editing} config={ledger.config} {people} onclose={toRecurring}
        onsave={(tpl) => (saveTemplate(src, tpl, o.editing ? 'fin.toast.saved' : 'fin.toast.added'), toRecurring())}
        onretire={(tpl) => (saveTemplate(src, retiredTemplate(tpl, thisMonth), 'fin.toast.retired'), toRecurring())}
        onrestart={(tpl) => (saveTemplate(src, restoredTemplate(tpl), 'fin.toast.restored'), toRecurring())}
        ondelete={(tpl, typed) => confirmTemplate(tpl, { ...o, draft: typed, base: o.base ?? o.draft })} />
    {/snippet}</Lazy>
  {:else if overlay?.kind === 'confirm'}
    {@const o = overlay}
    <Lazy load={() => import('./ConfirmSheet.svelte')}>{#snippet children(ConfirmSheet)}
      <ConfirmSheet title={o.title} body={o.body} verb={o.verb} onyes={o.onyes} onno={o.onno} />
    {/snippet}</Lazy>
  {/if}
</div>

<style>
  .mv { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; background: var(--bg); }
</style>
