<script lang="ts">
  // One chart's card, the same for every chart in けんこう and ごはん's グラフ (docs/design.md "Goals in place"): its
  // icon and name, its goal at the upper right (GoalEdit: 「— 目標 8,000歩 以上 ✎」, set there when it's ours to set,
  // else shown read-only), then the caller's numbers, chart and key; with nothing recorded yet, one line instead (the
  // goal can still be set before the first record).
  import type { Snippet } from 'svelte';
  import type { Who } from '#lib/types.ts';
  import type { GoalId } from '#lib/contract/goals.ts';
  import { t } from '#lib/i18n/index.ts';
  import { BODY_ART, fruitArt, NUTRIENT_ART } from '#lib/art.ts';
  import { METRIC_FRUIT, type Metric } from '#lib/model/health.ts';
  import OfficialArt from '../characters/OfficialArt.svelte';
  import GoalEdit from '../health/GoalEdit.svelte';
  // protein's and carbs' icons: ごはん's own generated pictures (the egg sheet's 目玉焼き, mext:12021; the rice sheet's
  // ごはん, mext:01088), cut from their 384 px cells to 72 px (3× the 24 px icon), inlined by the build (~2 KB each)
  import egg from '../food/pics/egg.webp';
  import rice from '../food/pics/rice.webp';
  const PICS: Partial<Record<GoalId | 'bmr', string>> = { p: egg, c: rice };
  import { GOAL_SPECS, goalLabel } from '../health/goals.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  interface Props {
    /** Its goal's id; `bmr` (基礎代謝量, worked out from 除脂肪体重) has none: no chip. */
    id: GoalId | 'bmr';
    /** Its name (the heading). */
    title: string;
    /** Its own hook when it shares its goal with another card (the pace card's `pace`, 体重's goal): `data-metric`, ids. */
    name?: string;
    /** Whose data (`data-person`). */
    p: Who;
    /** The goal shown: the one in force at the period's end (null: none). */
    goal: number | null;
    /** Where the editor starts: the goal in force now (null: none), and −/＋ with none (the period's average, say). */
    now?: number | null;
    start?: number | null;
    /** Sets the goal (null clears it); absent: read-only. */
    onsave?: ((v: number | null) => void) | null;
    /** The editor's gentle note on a value (GoalEdit `warn`: the kcal goal's). */
    warn?: ((v: number) => string | null) | null;
    /** The chart's goal line: the bar charts' soft, the dot charts' yuzu (the chip's swatch matches it). */
    tone: 'soft' | 'yuzu';
    /** Nothing recorded yet: the one line. */
    empty: boolean;
    /** The card's hook for tests (`data-metric` / `data-food-chart`) and its look (`mc` bars, `bc` dots). */
    kind: 'metric' | 'food';
    /** Its goal's chip (false: the pace card, whose goal's chip is 体重's; one chip per goal). */
    chip?: boolean;
    children: Snippet;
  }
  let { id, title, name = id, p, goal, now, start = null, onsave = null, warn = null, tone, empty, kind, chip = true, children }: Props = $props();

  const art = $derived(id in NUTRIENT_ART ? NUTRIENT_ART[id as keyof typeof NUTRIENT_ART] : id in BODY_ART ? BODY_ART[id as keyof typeof BODY_ART] : fruitArt(METRIC_FRUIT[id as Metric]));
  const cur = $derived(now === undefined ? goal : now);
  const hid = $derived(`${kind === 'food' ? 'fi' : 'mc'}-${name}`);
  const spec = $derived(id === 'bmr' ? null : GOAL_SPECS[id]);
</script>

<section class="card hcard {tone === 'soft' ? 'mc' : 'bc'}" data-metric={kind === 'metric' ? name : undefined} data-food-chart={kind === 'food' ? id : undefined}
  data-person={p} data-goal-dir={spec?.dir} aria-labelledby={hid}>
  <header>
    <span class="ic">{#if PICS[id]}<img class="pic" src={PICS[id]} alt="" width="24" height="24" data-nutrient-pic={id} />{:else}<OfficialArt key={art} size={24} />{/if}</span>
    <h3 id={hid}>{title}</h3>
    {#if spec && chip}<GoalEdit id="{name}-goal" {spec} label={goalLabel(spec.id, goal)} value={cur} {onsave} {start} {warn} {tone} />{/if}
  </header>
  {#if empty}
    <p class="none" data-health-empty={kind === 'metric' ? '' : undefined} data-food-empty={kind === 'food' ? '' : undefined}><Phrases text={t('kiroku.empty')} /></p>
  {:else}
    {@render children()}
  {/if}
</section>

<style>
  /* a picture on its own warm paper (ごはん's): a small rounded tile, as the food rows' thumbnails */
  .pic { display: block; width: 24px; height: 24px; border-radius: 6px; }
</style>
