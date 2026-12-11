<script lang="ts">
  // An entry's second line: the payer's mark, the category when the title is the note, the viewer's share when it isn't
  // even; a settlement its direction. `date`: the deleted list's lead.
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from './lang.svelte.ts';
  import { metaOf, PERSON_MARK } from './view.ts';
  import { partnerOf } from '#lib/types.ts';

  let { entry, me, date = null }: { entry: Pick<FinEntry, 'k' | 'desc' | 'cat' | 'payer' | 'ps'>; me: PersonId; date?: string | null } = $props();
  const m = $derived(metaOf(entry, me));
  const sep = $derived(t('fin.sep'));
  const other = $derived(partnerOf(entry.payer));
</script>

<span class="entry__meta-seen">{#if date}{date}{sep}{/if}{#if m.settlement}<span class="entry__mark">{PERSON_MARK[entry.payer]}</span>{' → '}<span class="entry__mark">{PERSON_MARK[other]}</span>{:else}<span class="entry__mark">{PERSON_MARK[entry.payer]}</span>{#if m.category}<span class="entry__meta-category">{sep + m.category}</span>{/if}{#if m.percent !== null}<span class="entry__meta-share">{sep + t('fin.entry.sharePercent', { percent: m.percent })}</span>{/if}{/if}</span>
