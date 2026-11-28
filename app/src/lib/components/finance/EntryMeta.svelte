<script lang="ts">
  // An entry's second line (EntryMeta.jsx), the list's and the deleted list's alike: the payer as a mark (🐼 / 🐻) then
  // the category when the title is the note and the viewer's share when it isn't even; a settlement its direction (🐻 →
  // 🐼). Seen and heard apart: the eye gets the marks, a screen reader the sentence. `date`: the deleted list's lead.
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import { metaOf, otherOf, PERSON_MARK, type People } from './view.ts';

  let { entry, me, people, date = null }: { entry: Pick<FinEntry, 'k' | 'desc' | 'cat' | 'payer' | 'ps'>; me: PersonId; people: People; date?: string | null } = $props();
  const m = $derived(metaOf(entry, me));
  const sep = $derived(t('fin.sep'));
  const other = $derived(otherOf(entry.payer));
  const heard = $derived(
    m.settlement
      ? t('fin.entry.settlementMeta', { payer: people.label(entry.payer), other: people.label(other) })
      : [m.category ? t('fin.entry.paidCategory', { name: people.label(entry.payer), category: m.category }) : t('fin.paid', { name: people.label(entry.payer) }),
         m.percent !== null ? t('fin.entry.yourShare', { percent: m.percent }) : null].filter(Boolean).join(sep)
  );
</script>

<span class="entry__meta-seen" aria-hidden="true">{#if date}{date}{sep}{/if}{#if m.settlement}<span class="entry__mark">{PERSON_MARK[entry.payer]}</span>{' → '}<span class="entry__mark">{PERSON_MARK[other]}</span>{:else}<span class="entry__mark">{PERSON_MARK[entry.payer]}</span>{#if m.category}<span class="entry__meta-category">{sep + m.category}</span>{/if}{#if m.percent !== null}<span class="entry__meta-share">{sep + t('fin.entry.sharePercent', { percent: m.percent })}</span>{/if}{/if}</span>
<span class="sr-only">{date ? t('fin.del.dated', { date, meta: heard }) : heard}</span>
