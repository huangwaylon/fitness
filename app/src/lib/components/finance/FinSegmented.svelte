<script lang="ts" generics="T extends string">
  // A segmented radio group named by its field label: a person each, a split's mode. `mark`: an emoji before the label
  // (hidden: the name says it); `attr`: each option's data hook; `children`: more of the same field.
  import Phrases from '../ui/Phrases.svelte';
  import type { Snippet } from 'svelte';

  interface Props {
    name: string;
    label: string;
    value: T;
    /** (`lang`: an option's own language, 言語's names: VoiceOver reads it in that voice) */
    options: readonly { id: T; label: string; mark?: string; lang?: string }[];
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
      <label class="segmented__option" lang={o.lang} {...{ [`data-${attr}`]: o.id }} data-checked={value === o.id || undefined}>
        <input type="radio" name="{uid}-{name}" value={o.id} checked={value === o.id} onchange={() => onpick(o.id)} data-sfx="tick" />
        {#if o.mark}<span aria-hidden="true">{o.mark}</span>{/if}{o.label}
      </label>
    {/each}
  </div>
  {@render children?.()}
  {#if hint}<p class="field__hint"><Phrases text={hint} /></p>{/if}
</div>
