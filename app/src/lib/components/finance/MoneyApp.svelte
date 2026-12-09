<script lang="ts">
  // お金's own app (/money/, docs/finance.md "The /money app"): the home screen's お金, bare (no island, no app shell):
  // MoneyView (no ✕) over its own money (standalone.svelte.ts); its 設定 holds a pairing code for another device and
  // この端末を外す. Before a key: the pairing (MoneyPair); the guest's: メンバー専用 and the way back to the island.
  // The whole page in お金's language (lang.svelte.ts: nothing of the island's shows here; routes/+layout.ts reads it at
  // launch).
  import { onMount } from 'svelte';
  import Lazy from '../ui/Lazy.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import MoneyView from './MoneyView.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { registerMoneySw } from '#lib/ui-state/moneySw.ts';
  import { finLang, t } from './lang.svelte.ts';
  import { setLocale } from '#lib/i18n/index.ts';
  import { resolve } from '$app/paths';
  import { PEOPLE } from '#lib/config/people.ts';
  import { finAccent } from './accent.svelte.ts';
  import { MONEY_SKELETON_ID } from './skeleton.ts';

  onMount(() => {
    void money.start();
    void registerMoneySw();
  });
  $effect(() => setLocale(finLang.locale));
  // the shell's static first frame (skeleton.ts) goes as this screen's own is in, in the same frame
  $effect(() => {
    if (money.state !== 'loading') document.getElementById(MONEY_SKELETON_ID)?.remove();
  });
</script>

<svelte:head><title>{t('fin.title')}</title></svelte:head>

<main class="money-app sheet-copy kit" data-money-app={money.state}>
  {#if money.state === 'ready'}
    <MoneyView src={money} onunpair={() => void money.unpair()} />
  {:else if money.state === 'guest'}
    <div class="center fin" data-fin-accent={finAccent.current} data-fin-members>
      <div class="fcard msg">
        <h1>{t('fin.members')}</h1>
        <p><Phrases text={t('fin.membersSub', { a: PEOPLE.A.villager, b: PEOPLE.B.villager })} /></p>
        <a class="fbtn fbtn--ghost" href={resolve('/')} data-sveltekit-reload data-fin-members-back data-sfx="back">{t('fin.membersBack')}</a>
      </div>
    </div>
  {:else if money.state === 'pair'}
    <!-- (its own chunk: a paired phone never loads it; the worker precaches it, scripts/headers.ts) -->
    <Lazy load={() => import('./MoneyPair.svelte')}>{#snippet children(MoneyPair)}<MoneyPair />{/snippet}</Lazy>
  {/if}
</main>

<style>
  .money-app {
    --fin-top: var(--safe-top);
    min-height: var(--vh-page); height: var(--vh-page); display: flex; flex-direction: column; background: #f7f5f2; /* the old app's ground (fin.css --bg; the manifest's) */
    font: 400 var(--fs-body)/1.45 var(--font-body);
  }
  .money-app > :global(.mv) { padding: 0 var(--safe-right) 0 var(--safe-left); }
  .center { flex: 1; display: grid; place-items: center; padding: var(--safe-top) calc(var(--side) + var(--safe-right)) var(--safe-bottom) calc(var(--side) + var(--safe-left)); }
  .msg { display: grid; gap: 10px; justify-items: center; max-width: 360px; padding: 20px 16px; text-align: center; }
  .msg h1 { font-size: var(--fs-lg); }
  .msg p { color: var(--ink-3); font-size: var(--fs-label); line-height: var(--lh-tight); }
</style>
