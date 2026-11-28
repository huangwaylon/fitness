<script lang="ts">
  // The stop between a destructive control and its write (ConfirmSheet.jsx): the question, the caller's sentence (what
  // goes, and whether it comes back), キャンセル first, then the verb in the danger colour. Its own chunk (with the
  // sheet's frame): the page's first load draws no sheet.
  import Phrases from '../ui/Phrases.svelte';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';

  let { title, body, verb, onyes, onno }: { title: string; body: string; verb: string; onyes: () => void; onno: () => void } = $props();
</script>

{#snippet foot()}
  <button type="button" class="fbtn fbtn--ghost" data-confirm-no data-sfx="back" onclick={onno}>{t('fin.cancel')}</button>
  <button type="button" class="fbtn fbtn--danger" data-confirm-yes data-sfx="confirm" onclick={onyes}>{verb}</button>
{/snippet}

<FinSheet {title} name="money.confirm" onclose={onno} footer={foot}>
  <p class="confirm__text" data-fin-confirm><Phrases text={body} /></p>
</FinSheet>
