<script lang="ts">
  // `/money/`: お金's own installable app (docs/finance.md): its own manifest, service worker and cache, the finance slice
  // only. Served bare (ui-state/paths.ts isMoney): no app shell, no island, no three.js.
  // A window ≥ 900 px wide with a mouse or trackpad (a fine pointer that hovers) is the desk view instead (お金の管理:
  // components/finance/desk/, its own lazy chunk; docs/finance.md "The desktop"); else the phone's (a wide touch
  // screen too: an iPad, a big iPhone turned sideways).
  // The desk is in English (its user's language, the owner's call 2026-12-04): English while it shows, お金's own
  // language back with the phone's (its 設定 → 言語: MoneyApp follows it).
  // (no font of its own: the page is the old app's system fonts, components/finance/fin.css)
  import { onMount } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import MoneyApp from '#lib/components/finance/MoneyApp.svelte';
  import Lazy from '#lib/components/ui/Lazy.svelte';
  import { loadEnglish, setLocale } from '#lib/i18n/index.ts';
  import { applyLocale } from '#lib/i18n/state.svelte.ts';
  import { swallowed } from '#lib/quiet.ts';
  import { finLang } from '#lib/components/finance/lang.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  // every banner on these pages plain, お金's (ui/Toast.svelte `plain`): no island figure, no reaction, no rounded face
  onMount(() => toasts.plainScope());
  const wide = new MediaQuery('(min-width: 900px)');
  // (a computer's mouse or trackpad: a wide iPad held sideways gets the phone's view, and launches its cached shell)
  const fine = new MediaQuery('(hover: hover) and (pointer: fine)');
  /** The desk shows: wide, and a fine pointer that hovers. */
  const desk = $derived(wide.current && fine.current);
  // the worker's mark while the desk shows (service-worker/money.ts moneyNav): a desk's reload is the network's page,
  // the deployed build; the phone's launch its cached shell. Its name caches.ts MONEY_DESK's, written out (an import
  // was a shared chunk more in /money's first load; money.test.ts holds them equal).
  const MONEY_DESK = 'island-money-desk';
  $effect(() => {
    const on = desk, store = globalThis.caches as CacheStorage | undefined;
    void (on ? store?.open(MONEY_DESK).then((c) => c.put('desk', new Response('1'))) : store?.delete(MONEY_DESK))?.catch(() => swallowed('money.desk'));
  });
  $effect(() => {
    if (!desk) return;
    // English at once, its catalog or not (jaEn's words with it: no 日付 beside the desk's own English), and the
    // catalog's strings as it lands (setLocale: a failed fetch leaves those in Japanese, never the desk unopened)
    applyLocale('en');
    setLocale('en');
    finLang.desk = true;
    // (the phone's MoneyApp sets お金's language back)
    return () => void (finLang.desk = false);
  });
  /** The desk's chunk, then the English its strings need (money.en.json joins once the chunk has added お金's strings),
   *  so the desk's first frame is English; the desk opens without it if it fails (Lazy's error is the chunk's alone). */
  const loadDesk = () => import('#lib/components/finance/desk/DeskApp.svelte').then(async (m) => (await loadEnglish().catch(() => swallowed('i18n.en')), m));
</script>

<!-- (お金's colours round both: a failed chunk's row, ui/LoadError, in them too; no box of its own) -->
<div class="fin-palette" style:display="contents">
  {#if desk}
    <Lazy load={loadDesk}>{#snippet children(Desk)}<Desk />{/snippet}</Lazy>
  {:else}
    <MoneyApp />
  {/if}
</div>
