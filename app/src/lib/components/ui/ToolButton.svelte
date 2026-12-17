<script lang="ts">
  // NavButton's `tool` (⚙ ＋ ⋯…: the lead slot on a top level, or before ✕) with its ui/Icon: the icon table comes with
  // the sheets that use one, never in the island's first load (NavButton's ‹ ✕ are ui/Glyph's).
  //   <ToolButton icon="gear" label="設定" sfx="open" onclick={…} />
  import type { ComponentProps } from 'svelte';
  import NavButton from './NavButton.svelte';
  import Icon, { type IconName } from './Icon.svelte';

  let { icon, ...rest }: Omit<ComponentProps<typeof NavButton>, 'kind' | 'glyph'> & { icon: IconName } = $props();
</script>

<NavButton kind="tool" {...rest}>{#snippet glyph()}<Icon name={icon} size={18} stroke={2.4} />{/snippet}</NavButton>
