<script lang="ts">
  // The stop before a destructive write (docs/design.md "Forms and confirms"): the question with its object as the title,
  // the caller's sentence, then キャンセル and the verb in the danger colour (ui/Sheet's confirm: no ✕). Stacked over
  // the sheet it came from (a form stays as typed under it).
  import Phrases from '../ui/Phrases.svelte';
  import FinSheet from './FinSheet.svelte';

  let { title, body, verb, onyes, onno }: { title: string; body: string; verb: string; onyes: () => void; onno: () => void } = $props();
</script>

<FinSheet {title} name="money.confirm" onclose={onno} ask={{ verb, onyes }}>
  <p class="confirm__text" data-fin-confirm><Phrases text={body} /></p>
</FinSheet>
