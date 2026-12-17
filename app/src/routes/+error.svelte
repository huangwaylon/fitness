<script lang="ts">
  // Any route error or unknown URL: Tom Nook and a cozy bilingual line instead of SvelteKit's raw
  // "500 Internal Error", with safe areas, and a way back to the island. Under /money/ お金's own plain screen instead
  // (no island there: no figure, no rounded face; its ground, the system font, a way back to お金).
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import NookScreen from '#lib/components/ui/NookScreen.svelte';
  import { loadEnglish, t as tr } from '#lib/i18n/index.ts';
  import { isMoneyPath, routeOf } from '#lib/ui-state/paths.ts';

  // the English lines once its catalog is in (it loads lazily; until then nothing is shown twice)
  let en = $state(false);
  $effect(() => void loadEnglish().then(() => (en = true), () => {}));
  const t = (key: string, params: undefined, l: 'ja' | 'en') => (l === 'en' && !en ? '' : tr(key, params, l));
  const notFound = $derived(page.status === 404);
  const title = (l: 'ja' | 'en') => t(notFound ? 'error.notFound' : 'error.title', undefined, l);
  const money = $derived(isMoneyPath(routeOf(page.url.pathname)));
</script>

<svelte:head><title>{tr('app.name')}</title></svelte:head>

{#if money}
  <main class="fin-error" data-fin-error>
    <h1><span lang="ja">{title('ja')}</span><small lang="en">{title('en')}</small></h1>
    {#if !notFound}<p><span lang="ja">{t('error.hint', undefined, 'ja')}</span> <span lang="en">{t('error.hint', undefined, 'en')}</span></p>{/if}
    <a href={`${resolve('/money')}/`} data-sveltekit-reload data-sfx="back" data-error-home><span lang="ja">{t('error.money', undefined, 'ja')}</span>{#if en}&nbsp;·&nbsp;<span lang="en">{t('error.money', undefined, 'en')}</span>{/if}</a>
  </main>
{:else}
  <NookScreen>
    <h1><span lang="ja">{title('ja')}</span><small lang="en">{title('en')}</small></h1>
    {#if !notFound}
      <p><span lang="ja">{t('error.hint', undefined, 'ja')}</span> <span lang="en">{t('error.hint', undefined, 'en')}</span></p>
    {/if}
    <a class="btn" href={resolve('/')} data-sveltekit-reload data-sfx="confirm" data-error-home>
      <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-island" /></svg>
      <span class="two"><span lang="ja">{t('error.home', undefined, 'ja')}</span><small lang="en">{t('error.home', undefined, 'en')}</small></span>
    </a>
  </NookScreen>
{/if}

<style>
  .btn { text-decoration: none; }
  .two { display: grid; line-height: 1.2; text-align: left; }
  .two small { font-size: var(--fs-s); }
  .btn svg { width: 22px; height: 22px; }
  /* お金's: its ground and ink (fin-palette.css's values: this page may come before its chunk), the system font, one
     ghost button; 16px in past the safe areas */
  .fin-error {
    min-height: var(--vh-page); display: grid; place-content: center; justify-items: center; gap: 12px; text-align: center; background: #f7f5f2; color: #1c1a17;
    padding: calc(16px + var(--safe-top)) calc(16px + var(--safe-right)) calc(16px + var(--safe-bottom)) calc(16px + var(--safe-left));
    font: 400 1rem/1.5 -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", system-ui, sans-serif;
  }
  .fin-error h1 { display: grid; gap: 2px; margin: 0; font-family: inherit; font-size: 1.125rem; font-weight: 600; line-height: 1.4; }
  .fin-error small { color: #756c62; font-size: 0.875rem; font-weight: 400; }
  .fin-error p { margin: 0; color: #57514a; font-size: 0.875rem; }
  .fin-error a {
    display: inline-flex; align-items: center; min-height: 44px; padding: 0 20px; border: 1px solid #9a9186; border-radius: 12px;
    color: #57514a; font-size: 0.875rem; font-weight: 600; text-decoration: none;
  }
</style>
