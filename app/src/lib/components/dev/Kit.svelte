<script lang="ts">
  // The unified kit on one page (docs/design.md "Unified kit"; routes/dev/kit, `vite dev` only): every piece the info
  // sheets are built from, in a full sheet, so a change to one is seen in place.
  import Sheet from '#lib/components/ui/Sheet.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import NavButton from '#lib/components/ui/NavButton.svelte';
  import ToolButton from '#lib/components/ui/ToolButton.svelte';
  import TabBar from '#lib/components/ui/TabBar.svelte';
  import Chip from '#lib/components/ui/Chip.svelte';
  import ChipRow from '#lib/components/ui/ChipRow.svelte';
  import Segmented from '#lib/components/ui/Segmented.svelte';
  import Tick from '#lib/components/ui/Tick.svelte';
  import StatStrip from '#lib/components/ui/StatStrip.svelte';
  import PhotoBand from '#lib/components/ui/PhotoBand.svelte';
  import ProgressBar from '#lib/components/ui/ProgressBar.svelte';
  import ActionSheet from '#lib/components/ui/ActionSheet.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import PhraseCard from '#lib/english/components/PhraseCard.svelte';
  import KeyedText from '#lib/english/components/KeyedText.svelte';
  import { keyed } from '#lib/english/phrases.ts';
  import { rememberTab } from '#lib/ui-state/tabs.svelte.ts';

  let open = $state(true);
  let form = $state(false);
  let acts = $state(false);
  let draft = $state('');
  // (the tab remembered for the session: ui-state/tabs.svelte.ts)
  const tab = rememberTab<'plan' | 'map' | 'pack'>('kit', 'plan');
  let chip = $state('all');
  let unit = $state<'km' | 'mi'>('km');
  let ticks = $state([true, false, false]);
  let sw = $state(true);
  const ICONS = ['calendar', 'map', 'backpack', 'list', 'checks', 'edit', 'heart', 'gear', 'plus', 'clock', 'pin', 'distance', 'mountain', 'users', 'sunrise', 'trash'] as const;
</script>

<Sheet name="kit" bind:open label="Kit" variant="full">
  <div class="col">
    <PhotoBand src="/travel/okinawa/cover.webp" height={120} edge>
      {#snippet nav()}<NavBar over title="Kit" onback={() => {}} onclose={() => (open = false)} />{/snippet}
      <b class="ttl">PhotoBand · NavBar over</b>
    </PhotoBand>
    <NavBar title="りょこう" closes="旅行" onclose={() => (open = false)} trailing={add} />
    {#snippet add()}<ToolButton icon="plus" label="add" onclick={() => {}} />{/snippet}
    <!-- the bar's states (docs/design.md "Navigation"): a level (‹ named after the one below), a long title on one line,
         a top level with its tools; the world's discs (`float`) and a route's labelled pill -->
    <NavBar title="1日目" depth={1} backTo="沖縄" onback={() => {}} closes="旅行" onclose={() => (open = false)} />
    <NavBar title="とても長いレベルのタイトルは一行で省略されます" depth={2} backTo="1日目" onback={() => {}} onclose={() => (open = false)} />
    <NavBar title="top level · ‹ hidden" depth={0} onback={() => {}} onclose={() => (open = false)} trailing={add} />
    <div class="row-x world"><NavButton kind="back" text="しま" to="しま" float onclick={() => {}} /><NavButton kind="back" float to="沖縄" onclick={() => {}} /><NavButton kind="close" float onclick={() => {}} /><NavButton kind="back" text="英語" to="英語" onclick={() => {}} /></div>
    <ChipRow label="filter">
      {#each ['all', 'late', 'soon', 'later'] as c (c)}<Chip label={c} count={3} dot={c === 'late' ? 'var(--c-coral)' : undefined} selected={chip === c} onclick={() => (chip = c)} />{/each}
      <Segmented items={[{ id: 'km', label: 'km' }, { id: 'mi', label: 'mi' }]} value={unit} label="units" attr="units" onpick={(u) => (unit = u)} />
    </ChipRow>
    <div class="scroll sheet-scroll">
      <h3 class="sec-label head sticky coral">期限切れ<span class="n">3件</span></h3>
      <div class="card dense">
        {#each ticks as on, i (i)}
          <div class="row"><Tick checked={on} label="item {i}" onchange={(v) => (ticks[i] = v)} who={on ? [{ name: 'うめ', tone: 'b' }] : []} /><span>パスポート</span><span class="tag">書類</span></div>
        {/each}
        <button type="button" class="row" data-sfx="open" onclick={() => (acts = true)}><Icon name="more" />ActionSheet</button>
        <button type="button" class="row" data-sfx="open" onclick={() => (form = true)}><Icon name="edit" />Form sheet</button>
        <div class="row kv"><span>距離</span><span>8.4 km</span></div>
      </div>
      <h3 class="sec-label head leaf">今月<span class="n">2件</span></h3>
      <div class="card dense"><StatStrip items={[{ icon: 'distance', value: '8.4', unit: 'km', label: '距離' }, { icon: 'mountain', value: 620, unit: 'm', label: '標高差' }, { icon: 'clock', value: '4:30', label: '時間' }]} /></div>
      <!-- a fold row (details.card.dense > summary.row), a row that goes on (.chev), a section's fold (.sec-label.fold),
           a card's two heads, a row's bare glyph (.icon-btn), and can't act: .btn / .chip sunk, .disc faded -->
      <details class="card dense"><summary class="row"><span class="prl">summary.row<small>.chev turns</small></span><span class="chev" aria-hidden="true"></span></summary><div class="row">body</div></details>
      <div class="card dense"><button type="button" class="row" data-sfx="page">button.row<span class="chev" aria-hidden="true"></span></button><div class="row"><span>.icon-btn</span><button type="button" class="icon-btn" aria-label="remove" data-sfx="tick"><Icon name="close" size={18} /></button><button type="button" class="icon-btn" aria-label="remove" aria-disabled="true" data-sfx="tick"><Icon name="trash" size={20} /></button></div></div>
      <button type="button" class="sec-label fold" aria-expanded={sw} data-sfx="tick" onclick={() => (sw = !sw)}>.sec-label.fold<span class="chev" aria-hidden="true"></span></button>
      <div class="card pad"><h3 class="card-title">.card-title 18</h3><h4 class="group-head">.group-head 15</h4></div>
      <div class="row-x"><button type="button" class="btn small" disabled>.btn</button><button type="button" class="chip s" aria-disabled="true">.chip</button><button type="button" class="disc" aria-label="next" aria-disabled="true"><Icon name="chevron-right" size={20} /></button><button type="button" class="disc pill" aria-disabled="true"><span>今日</span></button></div>
      <div class="row-x"><ProgressBar value={12} max={35} label="12 / 35" /><span class="sticker">今日</span><span class="sticker coral">行ってきた</span><NavButton kind="close" onclick={() => {}} /></div>
      <div class="icons">{#each ICONS as n (n)}<Icon name={n} size={22} /><Icon name={n} size={22} soft />{/each}</div>
      <LoadError text="読み込めませんでした（オフライン）" onretry={() => {}} />
      <div class="card pad prows">
        <button type="button" class="prow" role="switch" aria-checked={sw} data-sfx="self" onclick={() => (sw = !sw)}><span class="prl">.prow + .sw<small>.card.pad · .prows</small></span><span class="sw" aria-hidden="true"><i></i></span></button>
        <div class="row-x"><span class="tag">.tag</span><span class="tag new">NEW</span></div>
      </div>
      <div class="row-x"><button type="button" class="btn small sky" data-sfx="tick">.btn.sky</button><button type="button" class="btn sky" data-sfx="tick">意味を見る</button><button type="button" class="quiet" data-sfx="tick">.quiet</button></div>
      <p class="note" lang="en">KeyedText: <KeyedText text="I *made* it *up* on the spot." /></p>
      <PhraseCard k="kit" en={keyed('*make* something *up*')} ja="（話などを）でっちあげる" line="I *made* it *up* on the spot." mean="その場ででっちあげた" title="kit" seg={[0, 3]} onshow={() => {}}>
        {#snippet head()}<p class="note">PhraseCard · head</p>{/snippet}
        {#snippet actions()}<button type="button" class="quiet" data-sfx="tick">actions</button>{/snippet}
      </PhraseCard>
      <div class="card form"><label class="fld">.card.form · .input<input class="input" type="text" placeholder="メモ" /></label><div class="fld">.input.num · .btn-step<span class="u"><button type="button" class="btn-step" data-sfx="tick" aria-label="less">−</button><input class="input num" type="text" inputmode="numeric" value="8,000" aria-label="steps" />歩<button type="button" class="btn-step" data-sfx="tick" aria-label="more" aria-disabled="true">＋</button></span></div><label class="fld">aria-invalid<input class="input" type="text" aria-invalid="true" /></label></div>
      <div class="row-x"><button type="button" class="chip big" aria-pressed={sw} data-sfx="tick" onclick={() => (sw = !sw)}>.chip.big[aria-pressed]</button><button type="button" class="text-link" data-sfx="tick">.text-link</button></div>
      <div class="row-x readonly" inert><button type="button" class="btn small" data-sfx="tick">.readonly .btn</button><button type="button" class="btn small paper" data-sfx="tick">inert</button></div>
      <hr class="stitch" />
      <p class="grain note">Body text in --font-body 15/1.45; a note in --fs-s.</p>
    </div>
    <TabBar items={[{ id: 'plan', label: 'プラン', icon: 'list' }, { id: 'map', label: '地図', icon: 'map' }, { id: 'pack', label: '持ち物', icon: 'backpack' }]} value={tab.current} label="tabs" attr="kit-tab" onpick={(v) => (tab.current = v)} />
  </div>
</Sheet>

<ActionSheet name="kit.acts" bind:open={acts} title="現金" groups={[[{ id: 'edit', label: '編集', icon: 'edit' }, { id: 'up', label: '上へ', icon: 'up', off: true }], [{ id: 'rm', label: '削除', icon: 'trash', danger: true }]]} onpick={() => {}} />

<Sheet name="kit.form" bind:open={form} label="タスク" title="タスク" focusField dirty={() => draft !== ''} verb={{ label: '保存', onclick: () => ((draft = ''), (form = false)) }}>
  <label class="fld">タイトル<input class="input" type="text" bind:value={draft} /></label>
</Sheet>

{#if !open}<button type="button" class="btn small" data-sfx="open" onclick={() => (open = true)}>open</button>{/if}

<style>
  .col { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .ttl { font: 700 var(--fs-talk)/1.2 var(--font-ui); }
  .scroll { flex: 1; min-height: 0; overflow: auto; padding: 0 12px 16px; display: grid; gap: 8px; align-content: start; }
  .row-x { display: flex; align-items: center; gap: 10px; padding: 8px 0; }
  .world { padding: 8px 12px; background: var(--sea-flat); }
  .icons { display: flex; flex-wrap: wrap; gap: 8px; color: var(--text); }
  .note { margin: 0; padding: 12px; border-radius: var(--r-row); }
  .fld { display: grid; gap: 6px; }
  .u { display: flex; align-items: center; gap: 6px; }
</style>
