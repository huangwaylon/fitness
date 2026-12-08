<script lang="ts">
  // カテゴリー as chips (the entry and cost forms): Settings' categories in a row, one picked (radios in the memo chips'
  // look), every one in sight and a tap away, never a picker wheel. `attr`: the group's data-fin-field.
  let { label, value, cats, onpick, attr }: { label: string; value: string; cats: readonly string[]; onpick: (c: string) => void; attr: string } = $props();
  const uid = $props.id();
</script>

<div class="field">
  <span class="field__label" id="{uid}-l">{label}</span>
  <div class="frow" role="radiogroup" aria-labelledby="{uid}-l" data-fin-field={attr}>
    {#each cats as c (c)}
      <label class="fbtn fbtn--sm fbtn--ghost fchip" data-fin-cat={c} data-checked={value === c || undefined}>
        <input class="sr-only" type="radio" name="{uid}-cat" value={c} checked={value === c} data-sfx="tick" onchange={() => onpick(c)} />{c}
      </label>
    {/each}
  </div>
</div>
