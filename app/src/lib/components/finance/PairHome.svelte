<script lang="ts">
  // ホームに追加 (お金's sheet, docs/finance.md "The /money app"): how お金 becomes an app of its own on the home screen —
  // three Safari steps, its link (to copy), and a one-time code (the relay's `paircode`: 8 letters, 5 minutes, once,
  // this member's) to type into the new app, which redeems it for a device token of this member's (the key's paste stays
  // its fallback), then つないだ端末 (DeviceList: each code-paired device, 外す to remove one). A paper sheet over the
  // money's.
  import Phrases from '../ui/Phrases.svelte';
  import Sheet from '../ui/Sheet.svelte';
  import DeviceList from './DeviceList.svelte';
  import { resolve } from '$app/paths';
  import { post } from '#lib/sync/transport.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  let code = $state<{ code: string; exp: number } | null>(null);
  let busy = $state(false);
  let failed = $state(false);
  const link = $derived(`${location.origin}${resolve('/')}money/`);

  async function mint() {
    if (busy) return;
    busy = true;
    failed = false;
    const r = await post<{ code: string; exp: number }>('paircode');
    busy = false;
    if (r.ok && typeof r.code === 'string') code = { code: r.code, exp: r.exp };
    else failed = true;
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toasts.show(t('fin.home.copied'), 1800, { low: true });
    } catch {
      /* no clipboard: the link is on screen to select */
    }
  }
</script>

<Sheet bind:open title={t('fin.home')} name="money.home">
  <div class="ph" data-fin-pairhome>
    <ol class="steps">
      <li>{t('fin.home.s1')}</li>
      <li>{t('fin.home.s2')}</li>
      <li>{t('fin.home.s3')}</li>
    </ol>
    <p class="link"><span class="u selectable">{link}</span><button type="button" class="chip s" data-fin-copy data-sfx="tick" onclick={copy}>{t('fin.home.copy')}</button></p>
    {#if code}
      <div class="code card pad" data-fin-code={code.code}>
        <span class="fl">{t('fin.home.code')}</span>
        <b class="c selectable">{code.code}</b>
      </div>
    {:else}
      <button type="button" class="btn" data-fin-mint disabled={busy} data-sfx="confirm" onclick={mint}>{t('fin.home.mint')}</button>
      {#if failed}<p class="err" role="alert" data-fin-mint-fail><Phrases text={t('fin.home.fail')} /></p>{/if}
    {/if}
    <DeviceList />
  </div>
</Sheet>

<style>
  .ph { display: grid; gap: 14px; padding-bottom: 8px; }
  .steps { margin: 0; padding-left: 1.6em; display: grid; gap: 8px; font: 700 var(--fs-body)/1.4 var(--font-ui); }
  .link { margin: 0; display: flex; align-items: center; gap: 8px; font: 600 var(--fs-s)/1.3 var(--font-num); color: var(--text-soft); }
  .u { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .code { display: grid; justify-items: center; gap: 6px; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .c { font: 700 2rem/1.1 var(--font-num); letter-spacing: .08em; }
  .err { margin: 0; color: var(--coral-text); font: 700 var(--fs-s)/1.3 var(--font-ui); text-align: center; }
  .btn { margin: 0; }
</style>
