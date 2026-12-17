<script lang="ts">
  // A calendar's whole title, once, under the title bar, only when the bar cut it short (its one line ellipsized:
  // NavBar's .ttl): measured as it's drawn and again when the title or the width changes. `root`: where the bar is.
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { title, root }: { title: string; root: HTMLElement | undefined } = $props();
  let cut = $state(false);
  $effect(() => {
    void title;
    const ttl = root?.querySelector<HTMLElement>('.navbar .ttl');
    if (!ttl) return;
    const measure = () => (cut = ttl.scrollWidth > ttl.clientWidth + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ttl);
    return () => ro.disconnect();
  });
</script>

{#if cut}<p class="full" data-cal-full-title><Phrases text={title} /></p>{/if}

<style>
  .full { margin: 0 4px; font: 700 var(--fs-body)/1.35 var(--font-ui); overflow-wrap: anywhere; }
</style>
