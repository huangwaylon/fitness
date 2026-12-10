<script lang="ts">
  // This build's line, inline in its parent's line (the menu's foot: island/HudMenu.svelte; the /money app's 設定:
  // finance/SettingsSheet.svelte): its commit's time in Tokyo · 最新, or a dot and 更新待ち while a newer build is
  // deployed (Kit's `updated`, checked as the app comes to the front: no fetch of its own). That build is taken at a safe
  // moment (ui-state/update.svelte.ts), never from here. VoiceOver hears the commit and when the update comes.
  //   <p><AppVersion /></p>   <p><AppVersion locale={finLang.locale} /></p>
  import { updated } from '$app/state';
  import { version } from '$app/env';
  import { t, type Locale } from '#lib/i18n/index.ts';
  import { shaOf } from '#lib/ui-state/appVersion.ts';

  let { locale }: { locale?: Locale } = $props();
  const when = typeof __APP_TIME__ === 'string' ? __APP_TIME__ : '';
  const say = $derived(t('common.verSay', { when, sha: shaOf(version), state: t(updated.current ? 'common.verNewerSay' : 'common.verLatest', undefined, locale) }, locale));
</script>

<span class="ver" data-app-version={updated.current ? 'newer' : 'latest'}>
  <span aria-hidden="true">{when} · {#if updated.current}<span class="dot"></span>{/if}{t(updated.current ? 'common.verNewer' : 'common.verLatest', undefined, locale)}</span>
  <span class="sr-only">{say}</span>
</span>

<style>
  .ver { font-variant-numeric: tabular-nums; }
  /* a newer build waits: a calm dot (お金's accent in its app) */
  .dot { display: inline-block; width: 7px; height: 7px; margin-inline-end: 5px; border-radius: 50%; vertical-align: .08em; background: var(--accent, var(--c-leaf-edge)); }
</style>
