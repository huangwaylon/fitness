<script lang="ts">
  // One of お金's sheets (the old app's BottomSheet: a title, ✕, the body, a footer of its buttons) in the app's frame
  // (ui/Sheet's paper: its title bar and ✕ are the app's chrome). Open while mounted: the page shows one at a time
  // (MoneyView's `overlay`), and a close (✕, the backdrop, Esc) is `onclose`. `busy`: nothing closes it.
  import type { Snippet } from 'svelte';
  import Sheet from '../ui/Sheet.svelte';

  interface Props {
    title: string;
    name: string;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    focusField?: boolean;
  }
  let { title, name, onclose, children, footer, focusField = false }: Props = $props();
  let open = $state(true);
</script>

{#snippet foot()}<div class="fin sheet-foot">{@render footer?.()}</div>{/snippet}

<Sheet bind:open {title} name={name} {onclose} {focusField} footer={footer ? foot : undefined}>
  <div class="fin fin-sheet" data-fin-sheet={name}>{@render children()}</div>
</Sheet>

<style>
  .fin-sheet { padding: 4px 0 8px; }
</style>
