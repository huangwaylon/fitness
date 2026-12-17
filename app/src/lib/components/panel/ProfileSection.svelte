<script lang="ts">
  // 設定 → プロフィール (docs/design.md "Profile"): one read-only row a person, A, B and ゲスト alike on every phone
  // (contract/guest.ts rowsFor sends everyone's). Locked: nothing sets it here (the record refuses every profile pref).
  // A value never set is named (性別なし, 生年月日なし); neither: 未設定.
  import type { Who, WeekView } from '#lib/types.ts';
  import { ageAt, profileOf } from '#lib/model/profile.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { villagerNameOf } from '#lib/ui-state/viewer.ts';

  let { view }: { view: WeekView } = $props();

  const whos: Who[] = ['A', 'B', 'G'];
  const name = (p: Who) => villagerNameOf(view, p);
  /** `1990/1/1`, both languages. */
  const ymd = (d: string) => `${d.slice(0, 4)}/${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  function line(p: Who): string {
    const m = week.model!;
    const { sex, birth } = profileOf(m.state, p);
    const age = ageAt(m.state, p, m.now);
    if (!sex && !birth) return t('profile.unset');
    return t('profile.line', {
      sex: t(`profile.sex.${sex ?? 'none'}`),
      birth: birth && age !== null ? t('profile.birth', { date: ymd(birth), n: age }) : t('profile.birth.none')
    });
  }
</script>

{#if week.model}
  <dl class="card dense">
    {#each whos as p (p)}
      <div class="row kv" data-profile={p}><dt>{name(p)}</dt><dd>{line(p)}</dd></div>
    {/each}
  </dl>
{/if}

<style>
  dl { margin: 0; }
  .row.kv > dt { font: 500 var(--fs-body)/1.3 var(--font-ui); color: var(--text); }
  dd { margin: 0; font: 700 var(--fs-body)/1.3 var(--font-ui); }
</style>
