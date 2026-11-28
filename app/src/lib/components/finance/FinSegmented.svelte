<script lang="ts" generics="T extends string">
  // The old app's segmented radio group (Segmented.jsx), its field label naming it (role="radiogroup" +
  // aria-labelledby): one option a person, a split's mode. `mark`: an emoji before the label (a payer's 🐼 / 🐻, hidden:
  // the name says it). `attr`: each option's data hook (`data-fin-payer="A"`); `children`: more of the same field (the
  // split's custom control).
  import Phrases from '../ui/Phrases.svelte';
  import type { Snippet } from 'svelte';

  interface Props {
    name: string;
    label: string;
    value: T;
    options: readonly { id: T; label: string; mark?: string }[];
    onpick: (id: T) => void;
    attr: string;
    hint?: string | null;
    children?: Snippet;
  }
  let { name, label, value, options, onpick, attr, hint = null, children }: Props = $props();
  const uid = $props.id();
</script>

<div class="field">
  <span class="field__label" id="{uid}-l">{label}</span>
  <div class="segmented" role="radiogroup" aria-labelledby="{uid}-l">
    {#each options as o (o.id)}
      <label class="segmented__option" {...{ [`data-${attr}`]: o.id }} data-checked={value === o.id || undefined}>
        <input type="radio" name="{uid}-{name}" value={o.id} checked={value === o.id} onchange={() => onpick(o.id)} data-sfx="tick" />
        {#if o.mark}<span aria-hidden="true">{o.mark}</span>{/if}{o.label}
      </label>
    {/each}
  </div>
  {@render children?.()}
  {#if hint}<p class="field__hint"><Phrases text={hint} /></p>{/if}
</div>
