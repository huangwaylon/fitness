<script module lang="ts">
  export interface Action {
    id: string;
    label: string;
    icon?: import('./Icon.svelte').IconName;
    /** A destructive action (削除): coral. */
    danger?: boolean;
    /** Shown but can't act now (上へ on the first row): it boops. */
    off?: boolean;
    /** A `data-` attribute on its row (the e2e's hook), without the prefix. */
    hook?: string;
    /** Its pick opens a follow-up sheet (a confirm, a form): that one replaces this in place (Sheet replaceSheet). */
    swap?: boolean;
  }
</script>

<script lang="ts">
  // An action sheet (docs/design.md "Unified kit"): the app's sheet (ui/Sheet: its title bar with ✕, the scrim, a swipe
  // down and Esc close it) with the actions in dense cards, one a group; 削除 coral; no キャンセル row (✕ is it:
  // nav.test). A pick closes it, then calls `onpick`; a pick that opens a follow-up (an action's `swap`, or `swap` for
  // all) has that sheet replace this one in place, no sink and no rise. `note`: a line under the title (what a
  // confirmation's 削除 takes with it), wrapped by phrase (Phrases).
  //   <ActionSheet bind:open name="cash" title="現金" groups={[[rename, up, down], [remove]]} onpick={(id) => …} />
  import Sheet, { replaceSheet } from './Sheet.svelte';
  import Icon from './Icon.svelte';
  import Phrases from './Phrases.svelte';

  interface Props {
    open: boolean;
    /** The title bar's title (what it acts on: the row's name). */
    title: string;
    groups: readonly (readonly Action[])[];
    onpick: (id: string) => void;
    /** Its usage counter's id (Sheet `name`: `sheet:<name>`, a stable token). */
    name: string;
    /** The sheet's accessible name (defaults to the title). */
    label?: string;
    /** A line under the title. */
    note?: string;
    /** Every pick opens a follow-up sheet in its place. */
    swap?: boolean;
  }
  let { open = $bindable(), title, groups, onpick, name, label, note, swap = false }: Props = $props();

  function pick(a: Action) {
    if (a.off) return;
    if (swap || a.swap) replaceSheet();
    open = false;
    onpick(a.id);
  }
</script>

<Sheet bind:open label={label ?? title} {title} {name}>
  <div class="acts">
    {#if note}<p class="note"><Phrases text={note} /></p>{/if}
    {#each groups as g, gi (gi)}
      <div class="card dense">
        {#each g as a (a.id)}
          <button type="button" class="row" class:danger={a.danger} aria-disabled={a.off ? 'true' : undefined} data-action={a.id} {...a.hook ? { [`data-${a.hook}`]: '' } : {}} data-sfx="tick" onclick={() => pick(a)}>
            {#if a.icon}<Icon name={a.icon} size={20} />{/if}<span>{a.label}</span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
</Sheet>

<style>
  .acts { display: grid; gap: 8px; padding-bottom: 4px; }
  .note { margin: -4px 4px 4px; text-align: center; font-size: var(--fs-s); color: var(--text-soft); }
  .row { min-height: 52px; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  .row :global(svg) { color: var(--text-soft); }
  .danger, .danger :global(svg) { color: var(--coral-text); }
  .row[aria-disabled='true'] { opacity: .45; }
</style>
