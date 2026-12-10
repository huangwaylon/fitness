<script lang="ts">
  // けんこう and ごはん in one sheet (docs/design.md "Kenkou", "Gohan"), opened by the HUD's dumbbell. Each tab is mounted
  // the first time it shows and kept (hidden) after, so ごはん's pictures and catalogue never load for 健康 alone; the
  // sheet is kept mounted between openings (Sheet's `keep`).
  import { untrack, type Snippet } from 'svelte';
  import Sheet from '../ui/Sheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import Health from './Health.svelte';
  import Food from '../food/Food.svelte';
  import { t } from '#lib/i18n/index.ts';
  import { last, pickWhose, resetHealth, type KenkouTab } from './session.svelte.ts';
  import { rememberTab } from '#lib/ui-state/tabs.svelte.ts';
  import type { Metric } from '#lib/model/health.ts';
  import { closeGoalEdit } from './GoalEdit.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { kenkou } from './open.svelte.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  /** The tab shown (the last one, this session). */
  const shown = rememberTab<KenkouTab>('kenkou', 'health', ['health', 'food']);
  const tab = $derived(shown.current);
  /** ごはん has shown once (mounted from then on). */
  let foodSeen = $state(shown.current === 'food');
  /** 健康 has shown once (mounted from then on): an opening on ごはん builds ごはん alone. */
  let healthSeen = $state(shown.current === 'health');
  const food = $derived(open && tab === 'food');

  /** Whose data's pill (Health's), whose day's (Food's), left of the title. */
  let healthLead = $state<Snippet | null>(null);
  let foodLead = $state<Snippet | null>(null);
  /** ごはん's open level's title, the one below's (‹'s name) and ‹ (set by Food: search, an amount, an editor). */
  let foodTitle = $state('');
  let foodUnder = $state<string | undefined>();
  let back = $state<(() => void) | null>(null);

  const TABS = $derived([
    { id: 'health' as const, label: t('title.health'), emoji: '💪' },
    { id: 'food' as const, label: t('island.food'), emoji: '🍙' }
  ]);

  /** The sheet (its `close`: ごはん's editor changed, ✕ asks first). */
  let sheet: ReturnType<typeof Sheet> | undefined = $state();
  function pick(id: KenkouTab) {
    if (id === tab) return;
    closeGoalEdit();
    shown.current = id;
    if (id === 'food') foodSeen = true;
    else healthSeen = true;
  }
  const close = () => sheet?.close();

  /** The card a tree's goal asked for (Health scrolls to it and marks it), a new object each ask. */
  let focus = $state<{ metric: Metric } | null>(null);
  // a tree's ask (on its mount too: the ask that mounts it)
  $effect.pre(() => {
    const ask = kenkou.ask;
    if (!ask) return;
    const { who, metric } = ask.arg;
    untrack(() => {
      pickWhose(who);
      if (!metric) return pick('food');
      pick('health');
      last.group = 'activity';
      focus = { metric };
    });
  });

  function closed() {
    resetHealth();
    closeGoalEdit();
  }
  /** Its openings: Health, kept mounted between them, starts each from 1週 on かつどう at the top. */
  let opens = $state(0);
  let healthBody: HTMLElement | undefined = $state();
  let foodBody: HTMLElement | undefined = $state();

  // (the content let go while closed, keptSheets': the next opening mounts only the tab it shows)
  $effect(() => {
    if (!healthBody) untrack(() => (healthSeen = tab === 'health'));
  });
  $effect(() => {
    if (!foodBody) untrack(() => (foodSeen = tab === 'food'));
  });
  // Each opening: counted, at the top.
  $effect(() => {
    if (!open) return;
    opens = untrack(() => opens) + 1;
    queueMicrotask(() => healthBody?.scrollTo({ top: 0 }));
  });
  // ごはん shown: the day's top again (kept mounted, once the dialog shows)
  $effect(() => {
    if (food) queueMicrotask(() => foodBody?.scrollTo({ top: 0 }));
  });
</script>

{#snippet pages()}<Segmented variant="page" items={TABS} value={tab} label={t('health.tabs')} attr="kenkou-tab" onpick={pick} />{/snippet}

<Sheet bind:this={sheet} bind:open tunes label={t('title.health')} variant="pop" onclose={closed} timed={tab === 'food' ? 'food' : 'health'} keep>
  <div class="titlebar">
    {#if tab === 'food' && back}
      <NavBar title={foodTitle} onback={back} backTo={foodUnder} closes={t('title.health')} onclose={close} sfx="self" />
    {:else}
      <NavBar title={tab === 'food' ? t('island.food') : t('title.health')} lead={tab === 'food' ? foodLead : healthLead} middle={pages} closes={t('title.health')} onclose={close} sfx="self" />
    {/if}
  </div>
  <div class="body sheet-scroll" data-health-sheet bind:this={healthBody} hidden={tab !== 'health'}>
    {#if week.view && healthSeen}
      <Health bind:lead={healthLead} {opens} {focus} />
    {/if}
  </div>
  {#if foodSeen}
    <div class="body sheet-scroll" data-food-sheet bind:this={foodBody} hidden={tab !== 'food'}>
      {#if week.view}
        <Food bind:title={foodTitle} bind:under={foodUnder} bind:back bind:lead={foodLead} open={food} />
      {/if}
    </div>
  {/if}
</Sheet>

<style>
  /* The shown tab's one scroller (as the panel's): it bleeds 8px past the side padding so focus rings and lips are not
     clipped. Both tabs' spacing: --kk-gap between rows and cards, --kk-row a control row's height (健康's 活動 · 体 with
     its period, ごはん's 記録 · グラフ), so their range rows sit at one height. */
  .body {
    --kk-gap: 12px; --kk-row: var(--hit);
    margin: 0 -8px; padding: 6px 8px var(--body-pad);
  }
  .body[hidden] { display: none; }
</style>
