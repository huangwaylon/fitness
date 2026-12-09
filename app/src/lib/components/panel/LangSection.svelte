<script lang="ts">
  // 設定 → 言語: a control row (theme.css .prow) that is one native dropdown, iOS's own picker: 日本語 (the default) |
  // English, a chevron at its end as 季節's. The select fills the row (its whole face the tap target), 16px so Safari
  // doesn't zoom; named by the section's heading.
  import { setLanguage } from '#lib/store/actions.ts';
  import { t, i18n, type Locale } from '#lib/i18n/index.ts';

  const LANGS: { id: Locale; label: string }[] = [{ id: 'ja', label: '日本語' }, { id: 'en', label: 'English' }];
</script>

<label class="prow lang">
  <select data-pick="lang" aria-label={t('panel.lang')} value={i18n.locale} data-sfx="none"
    onchange={(e) => { const l = e.currentTarget.value as Locale; if (l !== i18n.locale) setLanguage(l); }}>
    <!-- (each name in its own voice for VoiceOver) -->
    {#each LANGS as o (o.id)}<option value={o.id} lang={o.id}>{o.label}</option>{/each}
  </select>
  <span class="chev down" aria-hidden="true"></span>
</label>

<style>
  .lang { position: relative; padding: 0; }
  .lang:has(select:focus-visible) { outline: 3px solid var(--focus); outline-offset: 2px; }
  select {
    appearance: none; -webkit-appearance: none; border: 0; margin: 0; background: transparent; color: inherit; cursor: pointer;
    flex: 1; min-width: 0; align-self: stretch; padding: 0 46px 0 12px; border-radius: inherit; outline: none;
    font: 700 var(--fs-input)/1 var(--font-ui);
  }
  .chev { position: absolute; right: 12px; pointer-events: none; }
</style>
